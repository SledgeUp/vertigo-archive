// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {UUPSUpgradeable} from "@openzeppelin/contracts/proxy/utils/UUPSUpgradeable.sol";

/// @notice Shared per-human spending gate for every Vertigo engine.
/// @dev The backend verifies World proofs and signs CapacityVoucher; this contract keeps the
/// authoritative counters. A voucher grants capacity against persistent per-day counters and
/// never resets consumed spend. Claims do not restore allowance.
/// Deployed behind an ERC1967 (UUPS) proxy; the owner authorizes upgrades. Storage is
/// append-only: never reorder or remove the variables below.
contract CapacityGate is EIP712, Initializable, UUPSUpgradeable {
    struct CapacityVoucher {
        bytes32 poolId;
        bytes32 humanId;
        address wallet;
        uint8 tier;
        uint64 epoch;
        uint256 maxSpend;
        uint64 expiresAt;
        uint256 nonce;
    }

    struct Pool {
        bytes32 poolId;
        uint128 personalCap;
        bool promotional;
        bool registered;
    }

    bytes32 public constant VOUCHER_TYPEHASH = keccak256(
        "CapacityVoucher(bytes32 poolId,bytes32 humanId,address wallet,uint8 tier,uint64 epoch,uint256 maxSpend,uint64 expiresAt,uint256 nonce)"
    );
    /// @notice Tier 1 = verified World Proof of Human in the current issuer.
    uint8 public constant MIN_TIER = 1;

    error Unauthorized();
    error Paused();
    error InvalidConfiguration();
    error UnregisteredEngine(address engine);
    error InvalidSignature();
    error VoucherMismatch();
    error VoucherExpired();
    error WrongEpoch(uint64 expected, uint64 actual);
    error InsufficientTier(uint8 tier);
    error NonceConflict(uint256 nonce);
    error WalletAlreadyBound(bytes32 humanId, address wallet);
    error PersonalCapExceeded(uint256 spent, uint256 cap);
    error PromotionalCapExceeded(uint256 spent, uint256 cap);

    event EngineRegistered(address indexed engine, bytes32 poolId, uint128 cap, bool promotional);
    event SignerRotated(address indexed signer);
    event RegistrarSet(address indexed registrar, bool allowed);
    event PausedSet(bool paused);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event Consumed(
        address indexed engine,
        bytes32 indexed humanId,
        address indexed wallet,
        uint64 epoch,
        uint256 amount,
        uint256 poolSpent
    );

    address public owner;
    uint128 public promotionalCap;
    address public signer;
    bool public paused;

    mapping(address engine => Pool) public pools;
    /// @notice Contracts (the engine factory) allowed to register engines they create.
    mapping(address => bool) public registrars;
    mapping(bytes32 humanId => address) public walletOf;
    mapping(address wallet => bytes32) public humanOf;
    mapping(bytes32 humanId => mapping(uint256 nonce => bytes32 digest)) public nonceDigest;
    mapping(bytes32 poolId => mapping(bytes32 humanId => mapping(uint64 epoch => uint256))) public
        poolSpent;
    mapping(bytes32 humanId => mapping(uint64 epoch => uint256)) public promotionalSpent;

    /// @dev The EIP-712 name/version are constants; the domain uses the proxy address.
    constructor() EIP712("VertigoCapacity", "1") {
        _disableInitializers();
    }

    function initialize(address owner_, address signer_, uint128 promotionalCap_)
        external
        initializer
    {
        if (owner_ == address(0) || signer_ == address(0) || promotionalCap_ == 0) {
            revert InvalidConfiguration();
        }
        owner = owner_;
        signer = signer_;
        promotionalCap = promotionalCap_;
        emit OwnershipTransferred(address(0), owner_);
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    // ---------------------------------------------------------------- admin

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert InvalidConfiguration();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    function _authorizeUpgrade(address) internal view override onlyOwner {}

    function setRegistrar(address registrar, bool allowed) external onlyOwner {
        if (registrar == address(0)) revert InvalidConfiguration();
        registrars[registrar] = allowed;
        emit RegistrarSet(registrar, allowed);
    }

    function registerEngine(address engine, uint128 personalCap, bool promotional) external {
        if (msg.sender != owner && !registrars[msg.sender]) revert Unauthorized();
        if (engine == address(0) || personalCap == 0 || pools[engine].registered) {
            revert InvalidConfiguration();
        }
        bytes32 poolId = poolIdOf(engine);
        pools[engine] = Pool(poolId, personalCap, promotional, true);
        emit EngineRegistered(engine, poolId, personalCap, promotional);
    }

    function rotateSigner(address signer_) external onlyOwner {
        if (signer_ == address(0)) revert InvalidConfiguration();
        signer = signer_;
        emit SignerRotated(signer_);
    }

    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit PausedSet(paused_);
    }

    // ---------------------------------------------------------------- views

    /// @notice Matches the issuer: keccak256 of the lowercase 0x-prefixed engine address string.
    function poolIdOf(address engine) public pure returns (bytes32) {
        return keccak256(bytes(Strings.toHexString(engine)));
    }

    function currentEpoch() public view returns (uint64) {
        return uint64(block.timestamp / 1 days);
    }

    function digest(CapacityVoucher memory v) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    VOUCHER_TYPEHASH,
                    v.poolId,
                    v.humanId,
                    v.wallet,
                    v.tier,
                    v.epoch,
                    v.maxSpend,
                    v.expiresAt,
                    v.nonce
                )
            )
        );
    }

    /// @notice Reverts unless `wallet` may spend `amount` in the calling engine's pool now.
    function check(address engine, address wallet, uint256 amount, bytes calldata auth)
        public
        view
        returns (bytes32 humanId, bytes32 hash, uint256 nextPool, uint256 nextPromotional)
    {
        if (paused) revert Paused();
        Pool memory pool = pools[engine];
        if (!pool.registered) revert UnregisteredEngine(engine);
        (CapacityVoucher memory v, bytes memory signature) =
            abi.decode(auth, (CapacityVoucher, bytes));
        hash = digest(v);
        if (ECDSA.recover(hash, signature) != signer) revert InvalidSignature();
        if (v.poolId != pool.poolId || v.wallet != wallet) revert VoucherMismatch();
        if (v.expiresAt < block.timestamp) revert VoucherExpired();
        uint64 epoch = currentEpoch();
        if (v.epoch != epoch) revert WrongEpoch(epoch, v.epoch);
        if (v.tier < MIN_TIER) revert InsufficientTier(v.tier);
        bytes32 seen = nonceDigest[v.humanId][v.nonce];
        if (seen != 0 && seen != hash) revert NonceConflict(v.nonce);
        address bound = walletOf[v.humanId];
        bytes32 boundHuman = humanOf[wallet];
        if (
            (bound != address(0) && bound != wallet) || (boundHuman != 0 && boundHuman != v.humanId)
        ) {
            revert WalletAlreadyBound(v.humanId, wallet);
        }
        humanId = v.humanId;
        uint256 cap = v.maxSpend < pool.personalCap ? v.maxSpend : pool.personalCap;
        nextPool = poolSpent[pool.poolId][humanId][epoch] + amount;
        if (nextPool > cap) revert PersonalCapExceeded(nextPool, cap);
        if (pool.promotional) {
            nextPromotional = promotionalSpent[humanId][epoch] + amount;
            if (nextPromotional > promotionalCap) {
                revert PromotionalCapExceeded(nextPromotional, promotionalCap);
            }
        }
    }

    // ---------------------------------------------------------------- engine entry

    /// @notice Called by a registered engine inside its atomic trade.
    function consume(address wallet, uint256 amount, bytes calldata auth) external {
        (bytes32 humanId, bytes32 hash, uint256 nextPool, uint256 nextPromotional) =
            check(msg.sender, wallet, amount, auth);
        Pool storage pool = pools[msg.sender];
        uint64 epoch = currentEpoch();
        (CapacityVoucher memory v,) = abi.decode(auth, (CapacityVoucher, bytes));
        nonceDigest[humanId][v.nonce] = hash;
        walletOf[humanId] = wallet;
        humanOf[wallet] = humanId;
        poolSpent[pool.poolId][humanId][epoch] = nextPool;
        if (pool.promotional) promotionalSpent[humanId][epoch] = nextPromotional;
        emit Consumed(msg.sender, humanId, wallet, epoch, amount, nextPool);
    }
}

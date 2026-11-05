// SPDX-License-Identifier: LicenseRef-Degensoft-SwapVM-1.1
pragma solidity 0.8.30;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Create2} from "@openzeppelin/contracts/utils/Create2.sol";
import {BeaconProxy} from "@openzeppelin/contracts/proxy/beacon/BeaconProxy.sol";
import {IBeacon} from "@openzeppelin/contracts/proxy/beacon/IBeacon.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {UUPSUpgradeable} from "@openzeppelin/contracts/proxy/utils/UUPSUpgradeable.sol";
import {IAqua} from "aqua/src/interfaces/IAqua.sol";

import {LopmmPricing as Pricing} from "../lopmm/LopmmPricing.sol";
import {LopmmEngine} from "../engine/LopmmEngine.sol";
import {VertigoPositions} from "../engine/VertigoPositions.sol";
import {CapacityGate} from "../identity/CapacityGate.sol";

/// @notice Creates public and squad engines as beacon proxies of one upgradeable implementation.
/// @dev One transaction deploys a positions proxy and an engine proxy (CREATE2), initializes both
/// (events and the shipped Aqua strategy), registers the engine at the shared gate and funds it
/// from the creator. Any failure reverts the whole creation. Each engine owns its books,
/// collateral and positions; this factory cannot move an engine's funds. Upgrading the engine or
/// positions beacon (owner) upgrades every engine at once. The factory itself sits behind a UUPS
/// proxy. Storage is append-only: never reorder or remove the variables below.
/// Vertigo integration added 2026-11-06; upstream license retained for SwapVM-dependent code.
contract VertigoFactory is Initializable, UUPSUpgradeable {
    using SafeERC20 for IERC20;

    struct CreateParams {
        string name;
        /// @dev ENS namehash B links to this engine; metadata only, no ENS calls here.
        bytes32 ensNode;
        Pricing.Config config;
        LopmmEngine.EventSpec[] events;
        uint256 funding;
    }

    struct Squad {
        address engine;
        address positions;
        address admin;
        bytes32 ensNode;
        uint64 createdAt;
        bool promotional;
        string name;
    }

    error Unauthorized();
    error InvalidParams();

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    event SquadCreated(
        uint256 indexed index,
        address indexed engine,
        address indexed admin,
        address positions,
        bytes32 ensNode,
        bool promotional,
        uint256 funding,
        string name
    );

    /// @notice UpgradeableBeacons that every engine / positions proxy delegates through.
    address public engineBeacon;
    address public positionsBeacon;
    IAqua public aqua;
    address public router;
    IERC20 public collateral;
    CapacityGate public gate;
    address public owner;
    /// @notice Fee-inclusive personal allowance per engine per UTC day registered at the gate.
    uint128 public personalCap;

    Squad[] private squads;
    /// @notice 1-based index into squads; zero means not created by this factory.
    mapping(address engine => uint256) public indexOf;
    mapping(address creator => uint256) public creatorNonce;

    constructor() {
        _disableInitializers();
    }

    function initialize(
        address engineBeacon_,
        address positionsBeacon_,
        IAqua aqua_,
        address router_,
        IERC20 collateral_,
        CapacityGate gate_,
        address owner_,
        uint128 personalCap_
    ) external initializer {
        if (
            engineBeacon_.code.length == 0 || positionsBeacon_.code.length == 0
                || owner_ == address(0) || personalCap_ == 0
        ) revert InvalidParams();
        engineBeacon = engineBeacon_;
        positionsBeacon = positionsBeacon_;
        aqua = aqua_;
        router = router_;
        collateral = collateral_;
        gate = gate_;
        owner = owner_;
        personalCap = personalCap_;
        emit OwnershipTransferred(address(0), owner_);
    }

    function transferOwnership(address newOwner) external {
        if (msg.sender != owner) revert Unauthorized();
        if (newOwner == address(0)) revert InvalidParams();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    function _authorizeUpgrade(address) internal view override {
        if (msg.sender != owner) revert Unauthorized();
    }

    /// @notice Current logic behind every engine proxy.
    function engineImplementation() external view returns (address) {
        return IBeacon(engineBeacon).implementation();
    }

    function positionsImplementation() external view returns (address) {
        return IBeacon(positionsBeacon).implementation();
    }

    /// @notice Application-funded public engine; consumes the global promotional allowance.
    function createPublicEngine(CreateParams calldata p)
        external
        returns (address engine, address positions)
    {
        if (msg.sender != owner) revert Unauthorized();
        return _create(p, true);
    }

    /// @notice Privately funded squad engine; the caller becomes its admin and funds it.
    function createSquad(CreateParams calldata p)
        external
        returns (address engine, address positions)
    {
        return _create(p, false);
    }

    function squadCount() external view returns (uint256) {
        return squads.length;
    }

    function squadAt(uint256 index) external view returns (Squad memory) {
        return squads[index];
    }

    function isEngine(address engine) external view returns (bool) {
        return indexOf[engine] != 0;
    }

    /// @notice Addresses the creator's next engine and positions proxies will have.
    function predictNext(address creator)
        external
        view
        returns (address engine, address positions)
    {
        (bytes32 engineSalt, bytes32 positionsSalt) = _salts(creator, creatorNonce[creator]);
        engine = Create2.computeAddress(engineSalt, _proxyCodeHash(engineBeacon));
        positions = Create2.computeAddress(positionsSalt, _proxyCodeHash(positionsBeacon));
    }

    function _create(CreateParams calldata p, bool promotional)
        private
        returns (address engine, address positions)
    {
        if (p.funding == 0 || bytes(p.name).length == 0 || bytes(p.name).length > 64) {
            revert InvalidParams();
        }
        (bytes32 engineSalt, bytes32 positionsSalt) = _salts(msg.sender, creatorNonce[msg.sender]++);
        positions = address(new BeaconProxy{salt: positionsSalt}(positionsBeacon, ""));
        engine = address(new BeaconProxy{salt: engineSalt}(engineBeacon, ""));
        VertigoPositions(positions).initialize(engine, p.name, "VPOS");
        LopmmEngine(engine)
            .initialize(
                LopmmEngine.InitParams({
                    aqua: aqua,
                    router: router,
                    collateral: collateral,
                    positions: VertigoPositions(positions),
                    gate: gate,
                    owner: msg.sender,
                    config: p.config
                }),
                p.events
            );
        gate.registerEngine(engine, personalCap, promotional);
        collateral.safeTransferFrom(msg.sender, engine, p.funding);
        squads.push(
            Squad({
                engine: engine,
                positions: positions,
                admin: msg.sender,
                ensNode: p.ensNode,
                createdAt: uint64(block.timestamp),
                promotional: promotional,
                name: p.name
            })
        );
        indexOf[engine] = squads.length;
        emit SquadCreated(
            squads.length - 1,
            engine,
            msg.sender,
            positions,
            p.ensNode,
            promotional,
            p.funding,
            p.name
        );
    }

    function _proxyCodeHash(address beacon) private pure returns (bytes32) {
        return keccak256(abi.encodePacked(type(BeaconProxy).creationCode, abi.encode(beacon, "")));
    }

    function _salts(address creator, uint256 nonce) private pure returns (bytes32, bytes32) {
        bytes32 salt = keccak256(abi.encode(creator, nonce));
        return (salt, keccak256(abi.encode(salt, "positions")));
    }
}

// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BeforeSwapDelta, toBeforeSwapDelta} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";

/// @notice Uniswap v4 periphery routers expose the account that started the call.
interface IMsgSender {
    function msgSender() external view returns (address);
}

/// @notice The part of LopmmEngine the hook uses.
interface IVertigoEngine {
    function collateral() external view returns (address);
    function positions() external view returns (address);
    function tradeFromHook(address taker, bytes calldata takerData, uint256 payment)
        external
        returns (uint256 positionId);
    function sellFromHook(address seller, uint256 positionId, uint256 refund, address to) external;
}

/// @notice Uniswap v4 venue for Vertigo engines. Each engine gets one pool (collateral / its
/// position token). A swap on that pool is a prediction trade: in beforeSwap the hook takes the
/// trader's whole exact-input payment from the PoolManager into the engine, the engine prices the
/// trade from hookData and mints the position NFT to the trader, and the hook returns a delta that
/// consumes the input with zero output, so the pool curve never runs and holds no liquidity.
/// A sell is an exact-output swap to collateral: hookData is the position ID, the engine takes the
/// position from the seller (who approved the engine) and pays the exact refund into the
/// PoolManager, and the hook's delta hands that refund to the swapper with zero input.
/// @dev Routers must settle the payment before a buy (V4Router actions SETTLE then
/// SWAP_EXACT_IN_SINGLE) so the PoolManager holds the collateral the hook moves; a sell is
/// SWAP_EXACT_OUT_SINGLE then TAKE_ALL. The trader is the allowlisted router's msgSender(), which
/// binds the World ID allowance to the paying wallet and a sale to the position's holder.
contract VertigoUniswapHook {
    using PoolIdLibrary for PoolKey;

    uint160 public constant FLAGS = Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG
        | Hooks.BEFORE_SWAP_FLAG | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG;
    uint160 internal constant SQRT_PRICE_1_1 = 79_228_162_514_264_337_593_543_950_336;

    IPoolManager public immutable poolManager;
    address public owner;
    mapping(address => bool) public trustedRouter;
    mapping(PoolId => address) public engineOf;
    mapping(address => PoolKey) internal keys;
    bool private registering;

    error Unauthorized();
    error NotPoolManager();
    error UntrustedRouter(address router);
    error UnknownPool();
    error WrongSwapKind();
    error WrongInput();
    error NoLiquidity();
    error AlreadyRegistered(address engine);

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event RouterTrusted(address indexed router, bool trusted);
    event EngineRegistered(address indexed engine, PoolId indexed poolId);
    event HookTrade(
        address indexed engine, address indexed trader, uint256 indexed positionId, uint256 payment
    );
    event HookSale(
        address indexed engine, address indexed seller, uint256 indexed positionId, uint256 refund
    );

    modifier onlyPoolManager() {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        _;
    }

    constructor(IPoolManager manager, address owner_) {
        Hooks.validateHookPermissions(
            IHooks(address(this)),
            Hooks.Permissions({
                beforeInitialize: true,
                afterInitialize: false,
                beforeAddLiquidity: true,
                afterAddLiquidity: false,
                beforeRemoveLiquidity: false,
                afterRemoveLiquidity: false,
                beforeSwap: true,
                afterSwap: false,
                beforeDonate: false,
                afterDonate: false,
                beforeSwapReturnDelta: true,
                afterSwapReturnDelta: false,
                afterAddLiquidityReturnDelta: false,
                afterRemoveLiquidityReturnDelta: false
            })
        );
        poolManager = manager;
        owner = owner_;
        emit OwnershipTransferred(address(0), owner_);
    }

    // ---------------------------------------------------------------- admin

    function transferOwnership(address newOwner) external {
        if (msg.sender != owner || newOwner == address(0)) revert Unauthorized();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    function setRouter(address router, bool trusted) external {
        if (msg.sender != owner) revert Unauthorized();
        trustedRouter[router] = trusted;
        emit RouterTrusted(router, trusted);
    }

    /// @notice Creates the engine's pool: collateral / position token, fee 0, this hook.
    function registerEngine(IVertigoEngine engine) external returns (PoolId id) {
        if (msg.sender != owner) revert Unauthorized();
        if (address(keys[address(engine)].hooks) != address(0)) {
            revert AlreadyRegistered(address(engine));
        }
        PoolKey memory key = poolKeyFor(engine);
        id = key.toId();
        engineOf[id] = address(engine);
        keys[address(engine)] = key;
        registering = true;
        poolManager.initialize(key, SQRT_PRICE_1_1);
        registering = false;
        emit EngineRegistered(address(engine), id);
    }

    // ---------------------------------------------------------------- views

    function poolKeyFor(IVertigoEngine engine) public view returns (PoolKey memory key) {
        address a = engine.collateral();
        address b = engine.positions();
        (address c0, address c1) = a < b ? (a, b) : (b, a);
        key = PoolKey({
            currency0: Currency.wrap(c0),
            currency1: Currency.wrap(c1),
            fee: 0,
            tickSpacing: 1,
            hooks: IHooks(address(this))
        });
    }

    function poolKeyOf(address engine) external view returns (PoolKey memory) {
        return keys[engine];
    }

    // ---------------------------------------------------------------- hooks

    /// @dev Only registerEngine may create pools that use this hook.
    function beforeInitialize(address sender, PoolKey calldata, uint160)
        external
        view
        onlyPoolManager
        returns (bytes4)
    {
        if (sender != address(this) || !registering) revert Unauthorized();
        return this.beforeInitialize.selector;
    }

    /// @dev Prices come from the engine, never from pool liquidity.
    function beforeAddLiquidity(
        address,
        PoolKey calldata,
        IPoolManager.ModifyLiquidityParams calldata,
        bytes calldata
    ) external view onlyPoolManager returns (bytes4) {
        revert NoLiquidity();
    }

    function beforeSwap(
        address sender,
        PoolKey calldata key,
        IPoolManager.SwapParams calldata params,
        bytes calldata hookData
    ) external onlyPoolManager returns (bytes4, BeforeSwapDelta, uint24) {
        if (!trustedRouter[sender]) revert UntrustedRouter(sender);
        address engine = engineOf[key.toId()];
        if (engine == address(0)) revert UnknownPool();
        Currency input = params.zeroForOne ? key.currency0 : key.currency1;
        Currency output = params.zeroForOne ? key.currency1 : key.currency0;
        address collateral = IVertigoEngine(engine).collateral();
        address trader = IMsgSender(sender).msgSender();
        if (params.amountSpecified > 0) {
            // Sell: exact output of collateral equal to the engine's refund.
            if (Currency.unwrap(output) != collateral || hookData.length != 32) {
                revert WrongSwapKind();
            }
            uint256 refund = uint256(params.amountSpecified);
            if (refund > uint256(uint128(type(int128).max))) revert WrongInput();
            uint256 soldId = abi.decode(hookData, (uint256));
            poolManager.sync(output);
            IVertigoEngine(engine).sellFromHook(trader, soldId, refund, address(poolManager));
            poolManager.settle();
            emit HookSale(engine, trader, soldId, refund);
            // forge-lint: disable-next-line(unsafe-typecast)
            return (this.beforeSwap.selector, toBeforeSwapDelta(-int128(int256(refund)), 0), 0);
        }
        if (Currency.unwrap(input) != collateral) revert WrongInput();

        uint256 payment = uint256(-params.amountSpecified);
        if (payment > uint256(uint128(type(int128).max))) revert WrongInput();
        poolManager.take(input, engine, payment);
        uint256 positionId = IVertigoEngine(engine).tradeFromHook(trader, hookData, payment);
        emit HookTrade(engine, trader, positionId, payment);
        // forge-lint: disable-next-line(unsafe-typecast)
        return (this.beforeSwap.selector, toBeforeSwapDelta(int128(int256(payment)), 0), 0);
    }
}

// SPDX-License-Identifier: LicenseRef-Degensoft-Aqua-Source-1.1
pragma solidity 0.8.30;

import {IAqua} from "aqua/src/interfaces/IAqua.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {AquaSmokeVault} from "./AquaSmokeVault.sol";

/// @notice Controlled premium/delayed-payout smoke test. Not LOPMM, World-gated or SwapVM.
/// @dev Vertigo integration added 2026-11-05. The test operator resolves a single synthetic round.
contract AquaSmokeApp is ReentrancyGuard {
    using SafeERC20 for IERC20;

    error Unauthorized();
    error InvalidConfiguration();
    error NotInitialized();
    error AlreadyInitialized();
    error RoundClosed();
    error Unresolved();
    error InsufficientReserve();
    error InvalidTransfer();
    error AlreadyClaimed();

    struct Position {
        address owner;
        bool claimed;
    }

    IAqua public immutable aqua;
    IERC20 public immutable collateral;
    address public immutable operator;
    uint256 public immutable premium;
    uint256 public immutable maximumPayout;
    AquaSmokeVault public vault;
    bytes32 public strategyHash;
    uint256 public nextPositionId;
    uint256 public reserved;
    bool public resolved;
    bool public pays;
    mapping(uint256 => Position) public positions;

    event Purchased(
        uint256 indexed positionId, address indexed buyer, uint256 premium, uint256 maximumPayout
    );
    event Resolved(bool pays);
    event Claimed(uint256 indexed positionId, address indexed owner, uint256 payout);

    constructor(
        IAqua aqua_,
        IERC20 collateral_,
        address operator_,
        uint256 premium_,
        uint256 maximumPayout_
    ) {
        if (
            address(aqua_).code.length == 0 || address(collateral_).code.length == 0
                || operator_ == address(0) || premium_ == 0 || maximumPayout_ == 0
        ) revert InvalidConfiguration();
        aqua = aqua_;
        collateral = collateral_;
        operator = operator_;
        premium = premium_;
        maximumPayout = maximumPayout_;
    }

    function initialize(AquaSmokeVault vault_) external {
        if (msg.sender != operator) revert Unauthorized();
        if (address(vault) != address(0)) revert AlreadyInitialized();
        if (
            address(vault_) == address(0) || vault_.app() != address(this) || !vault_.activated()
                || address(vault_.aqua()) != address(aqua)
                || address(vault_.collateral()) != address(collateral)
        ) {
            revert InvalidConfiguration();
        }
        vault = vault_;
        strategyHash = vault_.strategyHash();
    }

    function buy() external nonReentrant returns (uint256 positionId) {
        if (address(vault) == address(0)) revert NotInitialized();
        if (resolved) revert RoundClosed();
        // Effects precede transfers; any payment or funding failure reverts the whole purchase.
        uint256 newReserve = reserved + maximumPayout;
        reserved = newReserve;
        positionId = ++nextPositionId;
        positions[positionId] = Position(msg.sender, false);
        emit Purchased(positionId, msg.sender, premium, maximumPayout);
        uint256 beforeApp = collateral.balanceOf(address(this));
        uint256 beforeVault = collateral.balanceOf(address(vault));
        collateral.safeTransferFrom(msg.sender, address(this), premium);
        // Exact receipt is intentional: this spike rejects fee-on-transfer/rebasing collateral.
        // forge-lint: disable-next-line(incorrect-strict-equality)
        if (collateral.balanceOf(address(this)) != beforeApp + premium) revert InvalidTransfer();
        collateral.forceApprove(address(aqua), premium);
        // All position effects are set above; OpenZeppelin nonReentrant holds through settlement.
        // forge-lint: disable-next-line(reentrancy-no-eth)
        aqua.push(address(vault), address(this), strategyHash, address(collateral), premium);
        // Reject collateral whose transfer delivers a different amount to the maker.
        // forge-lint: disable-next-line(incorrect-strict-equality)
        if (collateral.balanceOf(address(vault)) != beforeVault + premium) {
            revert InvalidTransfer();
        }
        if (collateral.balanceOf(address(vault)) < newReserve) revert InsufficientReserve();
    }

    function resolve(bool pays_) external {
        if (msg.sender != operator) revert Unauthorized();
        if (address(vault) == address(0)) revert NotInitialized();
        if (resolved) revert RoundClosed();
        resolved = true;
        pays = pays_;
        emit Resolved(pays_);
    }

    function claim(uint256 positionId) external nonReentrant returns (uint256 payout) {
        Position storage position = positions[positionId];
        if (position.owner != msg.sender) revert Unauthorized();
        if (!resolved) revert Unresolved();
        if (position.claimed) revert AlreadyClaimed();
        position.claimed = true;
        reserved -= maximumPayout;
        payout = pays ? maximumPayout : 0;
        emit Claimed(positionId, msg.sender, payout);
        if (payout != 0) {
            // The claim/reserve effects precede this call; nonReentrant holds until it returns.
            // forge-lint: disable-next-line(reentrancy-no-eth)
            aqua.pull(address(vault), strategyHash, address(collateral), payout, msg.sender);
        }
    }
}

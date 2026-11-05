// SPDX-License-Identifier: LicenseRef-Degensoft-Aqua-Source-1.1
pragma solidity 0.8.30;

import {IAqua} from "aqua/src/interfaces/IAqua.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @notice One-strategy maker for the plumbing spike. No owner withdrawals or arbitrary approvals.
/// @dev Vertigo integration added 2026-11-05; upstream license retained for Aqua-dependent code.
contract AquaSmokeVault {
    using SafeERC20 for IERC20;

    error Unauthorized();
    error InvalidConfiguration();
    error AlreadyActivated();
    error Unfunded();

    IAqua public immutable aqua;
    IERC20 public immutable collateral;
    address public immutable app;
    address public immutable owner;
    bytes32 public strategyHash;
    bool public activated;

    constructor(IAqua aqua_, IERC20 collateral_, address app_, address owner_) {
        if (
            address(aqua_).code.length == 0 || address(collateral_).code.length == 0
                || app_ == address(0) || app_.code.length == 0 || owner_ == address(0)
        ) revert InvalidConfiguration();
        aqua = aqua_;
        collateral = collateral_;
        app = app_;
        owner = owner_;
    }

    function activate() external {
        if (msg.sender != owner) revert Unauthorized();
        if (activated) revert AlreadyActivated();
        uint256 amount = collateral.balanceOf(address(this));
        if (amount == 0) revert Unfunded();
        activated = true;
        collateral.forceApprove(address(aqua), type(uint256).max);
        address[] memory tokens = new address[](1);
        tokens[0] = address(collateral);
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = amount;
        // Maker and app are bound into the shipped bytes; one immutable smoke strategy.
        strategyHash = aqua.ship(
            app,
            abi.encode(address(this), app, address(collateral), keccak256("VERTIGO_SMOKE_V1")),
            tokens,
            amounts
        );
    }
}

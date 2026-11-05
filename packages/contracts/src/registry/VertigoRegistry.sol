// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {UUPSUpgradeable} from "@openzeppelin/contracts/proxy/utils/UUPSUpgradeable.sol";

interface IEngineView {
    struct EventInfo {
        bytes32 criteriaHash;
        uint64 closesAt;
        bool resolved;
        uint8 outcome;
        address resolver;
    }

    function owner() external view returns (address);
    function eventInfo(uint8 eventId) external view returns (EventInfo memory info, uint8 state);
}

/// @notice Squad membership via signed invite links, readable event criteria and parlay presets.
/// @dev An engine's admins are the registry owner (god mode) and the engine owner (squad admin).
/// Invites are EIP-712 signatures by an admin, so links cost no gas to create; joining is one
/// transaction from the member's wallet. Event text is accepted from anyone because it must hash
/// to the engine's frozen criteriaHash. Behind a UUPS proxy; storage is append-only.
contract VertigoRegistry is EIP712, Initializable, UUPSUpgradeable {
    struct Invite {
        address engine;
        uint256 nonce;
        uint64 expiresAt;
        /// @dev Zero means unlimited uses.
        uint32 maxUses;
    }

    struct Parlay {
        uint16 mask;
        uint8 side;
        bool active;
        string title;
    }

    bytes32 public constant INVITE_TYPEHASH =
        keccak256("Invite(address engine,uint256 nonce,uint64 expiresAt,uint32 maxUses)");

    error Unauthorized();
    error InvalidParams();
    error InviteExpired();
    error InviteRevoked();
    error InviteExhausted();
    error InvalidSignature();
    error AlreadyMember();
    error CriteriaMismatch();

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event MemberJoined(address indexed engine, address indexed member, uint256 inviteNonce);
    event MemberAdded(address indexed engine, address indexed member, address indexed admin);
    event MemberRemoved(address indexed engine, address indexed member, address indexed admin);
    event InviteRevokedEvent(address indexed engine, uint256 nonce);
    event EventTextSet(address indexed engine, uint8 indexed eventId, string criteria);
    event ParlayAdded(address indexed engine, uint256 index, uint16 mask, uint8 side, string title);
    event ParlayRemoved(address indexed engine, uint256 index);

    address public owner;
    mapping(address engine => mapping(address member => bool)) public isMember;
    mapping(address engine => address[]) private memberList;
    mapping(address engine => mapping(uint256 nonce => uint32)) public inviteUses;
    mapping(address engine => mapping(uint256 nonce => bool)) public inviteRevoked;
    mapping(address engine => mapping(uint8 eventId => string)) public eventText;
    mapping(address engine => Parlay[]) private parlays;

    constructor() EIP712("VertigoRegistry", "1") {
        _disableInitializers();
    }

    function initialize(address owner_) external initializer {
        if (owner_ == address(0)) revert InvalidParams();
        owner = owner_;
        emit OwnershipTransferred(address(0), owner_);
    }

    modifier onlyAdmin(address engine) {
        if (!isAdmin(engine, msg.sender)) revert Unauthorized();
        _;
    }

    function isAdmin(address engine, address who) public view returns (bool) {
        return who == owner || (engine.code.length != 0 && IEngineView(engine).owner() == who);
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

    // ---------------------------------------------------------------- membership

    function inviteDigest(Invite calldata invite) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    INVITE_TYPEHASH, invite.engine, invite.nonce, invite.expiresAt, invite.maxUses
                )
            )
        );
    }

    /// @notice Join a squad with an admin-signed invite link.
    function join(Invite calldata invite, bytes calldata signature) external {
        if (!isAdmin(invite.engine, ECDSA.recover(inviteDigest(invite), signature))) {
            revert InvalidSignature();
        }
        if (invite.expiresAt < block.timestamp) revert InviteExpired();
        if (inviteRevoked[invite.engine][invite.nonce]) revert InviteRevoked();
        uint32 used = inviteUses[invite.engine][invite.nonce];
        if (invite.maxUses != 0 && used >= invite.maxUses) revert InviteExhausted();
        inviteUses[invite.engine][invite.nonce] = used + 1;
        _add(invite.engine, msg.sender);
        emit MemberJoined(invite.engine, msg.sender, invite.nonce);
    }

    function addMembers(address engine, address[] calldata accounts) external onlyAdmin(engine) {
        for (uint256 i; i < accounts.length; i++) {
            if (accounts[i] == address(0)) revert InvalidParams();
            if (isMember[engine][accounts[i]]) continue;
            _add(engine, accounts[i]);
            emit MemberAdded(engine, accounts[i], msg.sender);
        }
    }

    function removeMember(address engine, address member) external onlyAdmin(engine) {
        if (!isMember[engine][member]) revert InvalidParams();
        isMember[engine][member] = false;
        address[] storage list = memberList[engine];
        for (uint256 i; i < list.length; i++) {
            if (list[i] == member) {
                list[i] = list[list.length - 1];
                list.pop();
                break;
            }
        }
        emit MemberRemoved(engine, member, msg.sender);
    }

    function revokeInvite(address engine, uint256 nonce) external onlyAdmin(engine) {
        inviteRevoked[engine][nonce] = true;
        emit InviteRevokedEvent(engine, nonce);
    }

    function members(address engine) external view returns (address[] memory) {
        return memberList[engine];
    }

    function memberCount(address engine) external view returns (uint256) {
        return memberList[engine].length;
    }

    function _add(address engine, address member) private {
        if (isMember[engine][member]) revert AlreadyMember();
        isMember[engine][member] = true;
        memberList[engine].push(member);
    }

    // ---------------------------------------------------------------- event text

    /// @notice Publish an event's human-readable criteria; must hash to its frozen criteriaHash.
    function setEventText(address engine, uint8 eventId, string calldata criteria) external {
        (IEngineView.EventInfo memory info,) = IEngineView(engine).eventInfo(eventId);
        if (info.criteriaHash == 0 || keccak256(bytes(criteria)) != info.criteriaHash) {
            revert CriteriaMismatch();
        }
        eventText[engine][eventId] = criteria;
        emit EventTextSet(engine, eventId, criteria);
    }

    // ---------------------------------------------------------------- parlay presets

    /// @notice Featured multi-leg selection (sorted mask, side pattern) shown to traders.
    function addParlay(address engine, uint16 mask, uint8 side, string calldata title)
        external
        onlyAdmin(engine)
        returns (uint256 index)
    {
        uint256 legs;
        for (uint16 m = mask; m != 0; m &= m - 1) {
            legs++;
        }
        if (
            legs < 1 || legs > 3 || mask >= 256 || side >= (1 << legs) || bytes(title).length == 0
                || bytes(title).length > 96
        ) revert InvalidParams();
        index = parlays[engine].length;
        parlays[engine].push(Parlay(mask, side, true, title));
        emit ParlayAdded(engine, index, mask, side, title);
    }

    function removeParlay(address engine, uint256 index) external onlyAdmin(engine) {
        parlays[engine][index].active = false;
        emit ParlayRemoved(engine, index);
    }

    function parlaysOf(address engine) external view returns (Parlay[] memory) {
        return parlays[engine];
    }
}

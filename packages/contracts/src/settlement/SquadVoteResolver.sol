// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {UUPSUpgradeable} from "@openzeppelin/contracts/proxy/utils/UUPSUpgradeable.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {EnsOutcomeCodec} from "./EnsOutcomeCodec.sol";

interface IVoteEngine {
    struct EventInfo {
        bytes32 criteriaHash;
        uint64 closesAt;
        bool resolved;
        uint8 outcome;
        address resolver;
    }

    function eventInfo(uint8 eventId) external view returns (EventInfo memory info, uint8 state);
    function resolve(uint8 eventId, uint8 outcome) external;
}

interface IVoteRegistry {
    function isAdmin(address engine, address who) external view returns (bool);
    function members(address engine) external view returns (address[] memory);
}

interface IVoteGate {
    function humanOf(address wallet) external view returns (bytes32);
}

interface IVoteFactory {
    struct Squad {
        address engine;
        address positions;
        address admin;
        bytes32 ensNode;
        uint64 createdAt;
        bool promotional;
        string name;
    }

    function indexOf(address engine) external view returns (uint256);
    function squadAt(uint256 index) external view returns (Squad memory);
}

interface IUniversalResolver {
    function findResolver(bytes calldata name)
        external
        view
        returns (address resolver, bytes32 node, uint256 offset);
}

interface IExtendedResolver {
    function resolve(bytes calldata name, bytes calldata data) external view returns (bytes memory);
}

/// @notice Subjective squad resolution (team plan section 20) acting as an event's resolver.
/// @dev Electorate: registry members whose wallet the CapacityGate has bound to a World-verified
/// human, one per human, frozen when the vote opens (at least three). The designated proposer
/// posts Yes/No with evidence within 10 minutes after close; any elector may challenge once
/// within 2 minutes, which opens a 5-minute Yes/No/Void vote. An option wins only with strictly
/// more than half of the whole electorate; no proposal or no majority finalizes Void. Finalization
/// calls engine.resolve and keeps the record. Behind a UUPS proxy: the owner can upgrade code but
/// no function lets anyone choose or change an outcome. Storage is append-only.
///
/// ENS import (v2): the proposer may instead publish the proposal as two text records on
/// `event<id>.<squad name>` (see docs/ENS_OUTCOME_SIGNATURE.md). Anyone may import it with
/// `proposeFromEns`. ENS write access is not trusted (the shared resolver's role grants are not
/// per name): the outcome must carry the designated proposer's EIP-712 signature, bound to the
/// event context and the exact payload. Routing is checked through the Universal Resolver and
/// offchain lookups fail closed. The imported payload is snapshotted; later edits change nothing.
contract SquadVoteResolver is Initializable, UUPSUpgradeable {
    enum Phase {
        None,
        Open,
        Proposed,
        Challenged,
        Finalized
    }

    struct Vote {
        Phase phase;
        address proposer;
        uint64 closesAt;
        uint64 proposedAt;
        uint64 challengedAt;
        uint8 proposal;
        uint8 outcome;
        address challenger;
        uint32 electorateSize;
        uint32[3] tally;
        string evidence;
        string challengeReason;
    }

    uint8 internal constant NO = 0;
    uint8 internal constant YES = 1;
    uint8 internal constant VOID = 2;
    uint64 public constant PROPOSAL_WINDOW = 10 minutes;
    uint64 public constant CHALLENGE_WINDOW = 2 minutes;
    uint64 public constant VOTE_WINDOW = 5 minutes;
    uint256 public constant MIN_ELECTORATE = 3;

    error Unauthorized();
    error InvalidParams();
    error InvalidEvent();
    error InvalidPhase(Phase phase);
    error TooFewVerified(uint256 count);
    error OutsideWindow();
    error NotEligible();
    error AlreadyVoted();
    error InvalidOutcome();
    error NotFinalizable();
    error EnsNotConfigured();
    error EnsNameMismatch();
    error EnsRouting();
    error EnsLookupFailed();
    error SignatureExpired();
    error BadSignature();

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event VoteOpened(
        address indexed engine, uint8 indexed eventId, address proposer, uint256 electorate
    );
    event Proposed(address indexed engine, uint8 indexed eventId, uint8 outcome, string evidence);
    event Challenged(
        address indexed engine, uint8 indexed eventId, address challenger, string reason
    );
    event VoteCast(address indexed engine, uint8 indexed eventId, address voter, uint8 outcome);
    event Finalized(address indexed engine, uint8 indexed eventId, uint8 outcome, uint8 path);
    event EnsConfigured(address factory, address universalResolver);
    event EnsNameRegistered(address indexed engine, bytes32 indexed node, bytes dnsName);
    event ProposedFromEns(
        address indexed engine,
        uint8 indexed eventId,
        bytes32 eventNode,
        bytes32 payloadHash,
        address resolver
    );

    struct EnsProposal {
        bytes32 eventNode;
        bytes32 payloadHash;
        address resolver;
        uint64 deadline;
    }

    string public constant OUTCOME_KEY = "org.vertigo.outcome";
    string public constant SIGNATURE_KEY = "org.vertigo.outcome.signature";
    bytes32 public constant ENS_OUTCOME_TYPEHASH = keccak256(
        "EnsOutcome(address engine,uint8 eventId,bytes32 eventNode,bytes32 criteriaHash,uint64 closesAt,bytes32 payloadHash,uint64 deadline)"
    );
    bytes32 private constant DOMAIN_TYPEHASH = keccak256(
        "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"
    );

    address public owner;
    IVoteRegistry public registry;
    IVoteGate public gate;
    mapping(bytes32 key => Vote) private votes;
    mapping(bytes32 key => address[]) private electors;
    mapping(bytes32 key => mapping(address wallet => bool)) public isElector;
    mapping(bytes32 key => mapping(address wallet => bool)) public hasVoted;
    // v2 (ENS import), appended.
    IVoteFactory public factory;
    IUniversalResolver public universalResolver;
    mapping(address engine => bytes) public ensNameOf;
    mapping(bytes32 key => EnsProposal) private ensProposals;

    constructor() {
        _disableInitializers();
    }

    function initialize(address owner_, IVoteRegistry registry_, IVoteGate gate_)
        external
        initializer
    {
        if (
            owner_ == address(0) || address(registry_).code.length == 0
                || address(gate_).code.length == 0
        ) revert InvalidParams();
        owner = owner_;
        registry = registry_;
        gate = gate_;
        emit OwnershipTransferred(address(0), owner_);
    }

    function transferOwnership(address newOwner) external {
        if (msg.sender != owner) revert Unauthorized();
        if (newOwner == address(0)) revert InvalidParams();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    /// @notice v2 setup, run atomically with the upgrade (upgradeToAndCall) by the owner.
    function initializeEns(IVoteFactory factory_, IUniversalResolver universalResolver_)
        external
        reinitializer(2)
    {
        if (msg.sender != owner) revert Unauthorized();
        if (address(factory_).code.length == 0 || address(universalResolver_).code.length == 0) {
            revert InvalidParams();
        }
        factory = factory_;
        universalResolver = universalResolver_;
        emit EnsConfigured(address(factory_), address(universalResolver_));
    }

    function _authorizeUpgrade(address) internal view override {
        if (msg.sender != owner) revert Unauthorized();
    }

    function keyOf(address engine, uint8 eventId) public pure returns (bytes32) {
        return keccak256(abi.encode(engine, eventId));
    }

    // ---------------------------------------------------------------- lifecycle

    /// @notice Freezes the verified electorate for an event that uses this contract as resolver.
    function openVote(address engine, uint8 eventId, address proposer) external {
        if (!registry.isAdmin(engine, msg.sender)) revert Unauthorized();
        if (proposer == address(0)) revert InvalidParams();
        bytes32 key = keyOf(engine, eventId);
        Vote storage v = votes[key];
        if (v.phase != Phase.None) revert InvalidPhase(v.phase);
        (IVoteEngine.EventInfo memory info,) = IVoteEngine(engine).eventInfo(eventId);
        if (
            info.criteriaHash == 0 || info.resolved || info.resolver != address(this)
                || block.timestamp >= info.closesAt
        ) revert InvalidEvent();

        address[] memory members = registry.members(engine);
        bytes32[] memory humans = new bytes32[](members.length);
        uint256 count;
        for (uint256 i; i < members.length; i++) {
            bytes32 human = gate.humanOf(members[i]);
            if (human == 0) continue;
            bool duplicate;
            for (uint256 j; j < count; j++) {
                if (humans[j] == human) {
                    duplicate = true;
                    break;
                }
            }
            if (duplicate) continue;
            humans[count++] = human;
            isElector[key][members[i]] = true;
            electors[key].push(members[i]);
        }
        if (count < MIN_ELECTORATE) revert TooFewVerified(count);
        v.phase = Phase.Open;
        v.proposer = proposer;
        v.closesAt = info.closesAt;
        v.electorateSize = uint32(count);
        emit VoteOpened(engine, eventId, proposer, count);
    }

    /// @notice Designated proposer posts Yes/No with evidence within the window after close.
    function propose(address engine, uint8 eventId, uint8 outcome, string calldata evidence)
        external
    {
        Vote storage v = votes[keyOf(engine, eventId)];
        if (v.phase != Phase.Open) revert InvalidPhase(v.phase);
        if (msg.sender != v.proposer) revert Unauthorized();
        if (outcome > YES) revert InvalidOutcome();
        _propose(v, engine, eventId, outcome, evidence);
    }

    /// @notice Binds a squad engine to its DNS-encoded ENS name. Anyone may call: the name is
    /// accepted only if its namehash equals the ensNode the factory stored at creation.
    function registerEnsName(address engine, bytes calldata dnsName) external {
        if (address(factory) == address(0)) revert EnsNotConfigured();
        uint256 index = factory.indexOf(engine);
        if (index == 0) revert InvalidParams();
        bytes32 node = factory.squadAt(index - 1).ensNode;
        if (node == 0 || EnsOutcomeCodec.namehash(dnsName) != node) revert EnsNameMismatch();
        ensNameOf[engine] = dnsName;
        emit EnsNameRegistered(engine, node, dnsName);
    }

    /// @notice Imports the designated proposer's signed outcome from ENS. Callable by anyone;
    /// the caller cannot choose or alter the outcome. Same window and phase rules as `propose`.
    function proposeFromEns(address engine, uint8 eventId) external {
        bytes32 key = keyOf(engine, eventId);
        Vote storage v = votes[key];
        if (v.phase != Phase.Open) revert InvalidPhase(v.phase);
        _checkWindow(v);
        (uint8 outcome, string memory evidence, EnsProposal memory p) =
            _readEnsProposal(v, engine, eventId);
        ensProposals[key] = p;
        _propose(v, engine, eventId, outcome, evidence);
        emit ProposedFromEns(engine, eventId, p.eventNode, p.payloadHash, p.resolver);
    }

    function _propose(
        Vote storage v,
        address engine,
        uint8 eventId,
        uint8 outcome,
        string memory evidence
    ) private {
        _checkWindow(v);
        v.phase = Phase.Proposed;
        v.proposal = outcome;
        v.proposedAt = uint64(block.timestamp);
        v.evidence = evidence;
        emit Proposed(engine, eventId, outcome, evidence);
    }

    function _checkWindow(Vote storage v) private view {
        if (block.timestamp < v.closesAt || block.timestamp > v.closesAt + PROPOSAL_WINDOW) {
            revert OutsideWindow();
        }
    }

    function _readEnsProposal(Vote storage v, address engine, uint8 eventId)
        private
        view
        returns (uint8 outcome, string memory evidence, EnsProposal memory p)
    {
        if (address(universalResolver) == address(0)) revert EnsNotConfigured();
        bytes memory name = eventNameOf(engine, eventId);
        p.eventNode = EnsOutcomeCodec.namehash(name);
        bytes32 routed;
        try universalResolver.findResolver(name) returns (address r, bytes32 n, uint256) {
            (p.resolver, routed) = (r, n);
        } catch {
            revert EnsRouting();
        }
        if (p.resolver.code.length == 0 || routed != p.eventNode) revert EnsRouting();

        string memory payload = _text(p.resolver, name, p.eventNode, OUTCOME_KEY);
        (outcome, evidence) = EnsOutcomeCodec.parseOutcome(payload, engine, eventId);
        bytes memory signature;
        (p.deadline, signature) =
            EnsOutcomeCodec.parseSignature(_text(p.resolver, name, p.eventNode, SIGNATURE_KEY));
        if (block.timestamp > p.deadline || p.deadline > v.closesAt + PROPOSAL_WINDOW) {
            revert SignatureExpired();
        }
        p.payloadHash = keccak256(bytes(payload));
        bytes32 digest = ensOutcomeDigest(engine, eventId, p.payloadHash, p.deadline);
        if (!SignatureChecker.isValidSignatureNow(v.proposer, digest, signature)) {
            revert BadSignature();
        }
    }

    /// @dev ENSIP-10 text read. Reverts (including OffchainLookup) fail closed.
    function _text(address resolver, bytes memory name, bytes32 node, string memory key)
        private
        view
        returns (string memory)
    {
        try IExtendedResolver(resolver)
            .resolve(name, abi.encodeWithSignature("text(bytes32,string)", node, key)) returns (
            bytes memory result
        ) {
            return abi.decode(result, (string));
        } catch {
            revert EnsLookupFailed();
        }
    }

    /// @notice Any elector may challenge the proposal once, within the challenge window.
    function challenge(address engine, uint8 eventId, string calldata reason) external {
        bytes32 key = keyOf(engine, eventId);
        Vote storage v = votes[key];
        if (v.phase != Phase.Proposed) revert InvalidPhase(v.phase);
        if (!isElector[key][msg.sender]) revert NotEligible();
        if (block.timestamp > v.proposedAt + CHALLENGE_WINDOW) revert OutsideWindow();
        v.phase = Phase.Challenged;
        v.challenger = msg.sender;
        v.challengedAt = uint64(block.timestamp);
        v.challengeReason = reason;
        emit Challenged(engine, eventId, msg.sender, reason);
    }

    /// @notice One immutable vote per elector: 0 No, 1 Yes, 2 Void.
    function vote(address engine, uint8 eventId, uint8 outcome) external {
        bytes32 key = keyOf(engine, eventId);
        Vote storage v = votes[key];
        if (v.phase != Phase.Challenged) revert InvalidPhase(v.phase);
        if (!isElector[key][msg.sender]) revert NotEligible();
        if (hasVoted[key][msg.sender]) revert AlreadyVoted();
        if (outcome > VOID) revert InvalidOutcome();
        if (block.timestamp > v.challengedAt + VOTE_WINDOW) revert OutsideWindow();
        hasVoted[key][msg.sender] = true;
        v.tally[outcome]++;
        emit VoteCast(engine, eventId, msg.sender, outcome);
    }

    /// @notice Anyone settles once the rules determine the outcome; the record is permanent.
    /// @dev Paths: 0 missing proposal (Void), 1 unchallenged proposal, 2 majority, 3 no majority.
    function finalize(address engine, uint8 eventId) external returns (uint8 outcome) {
        Vote storage v = votes[keyOf(engine, eventId)];
        uint8 path;
        if (v.phase == Phase.Open) {
            if (block.timestamp <= v.closesAt + PROPOSAL_WINDOW) revert NotFinalizable();
            (outcome, path) = (VOID, 0);
        } else if (v.phase == Phase.Proposed) {
            if (block.timestamp <= v.proposedAt + CHALLENGE_WINDOW) revert NotFinalizable();
            (outcome, path) = (v.proposal, 1);
        } else if (v.phase == Phase.Challenged) {
            (bool decided, uint8 winner) = _majority(v);
            if (decided) {
                (outcome, path) = (winner, 2);
            } else {
                if (block.timestamp <= v.challengedAt + VOTE_WINDOW) revert NotFinalizable();
                (outcome, path) = (VOID, 3);
            }
        } else {
            revert InvalidPhase(v.phase);
        }
        v.phase = Phase.Finalized;
        v.outcome = outcome;
        IVoteEngine(engine).resolve(eventId, outcome);
        emit Finalized(engine, eventId, outcome, path);
    }

    // ---------------------------------------------------------------- views

    function voteOf(address engine, uint8 eventId) external view returns (Vote memory) {
        return votes[keyOf(engine, eventId)];
    }

    /// @notice The snapshot taken when a proposal was imported from ENS (zero for direct ones).
    function ensProposalOf(address engine, uint8 eventId)
        external
        view
        returns (EnsProposal memory)
    {
        return ensProposals[keyOf(engine, eventId)];
    }

    /// @notice DNS-encoded `event<id>.<registered squad name>`.
    function eventNameOf(address engine, uint8 eventId) public view returns (bytes memory) {
        bytes memory squadName = ensNameOf[engine];
        if (squadName.length == 0) revert EnsNotConfigured();
        if (eventId > 7) revert InvalidEvent();
        return abi.encodePacked(uint8(6), "event", bytes1(0x30 + eventId), squadName);
    }

    function domainSeparator() public view returns (bytes32) {
        return keccak256(
            abi.encode(
                DOMAIN_TYPEHASH,
                keccak256("VertigoEnsOutcome"),
                keccak256("1"),
                block.chainid,
                address(this)
            )
        );
    }

    /// @notice The EIP-712 digest the proposer signs for an ENS-published outcome.
    function ensOutcomeDigest(address engine, uint8 eventId, bytes32 payloadHash, uint64 deadline)
        public
        view
        returns (bytes32)
    {
        (IVoteEngine.EventInfo memory info,) = IVoteEngine(engine).eventInfo(eventId);
        bytes32 structHash = keccak256(
            abi.encode(
                ENS_OUTCOME_TYPEHASH,
                engine,
                eventId,
                EnsOutcomeCodec.namehash(eventNameOf(engine, eventId)),
                info.criteriaHash,
                info.closesAt,
                payloadHash,
                deadline
            )
        );
        return keccak256(abi.encodePacked("\x19\x01", domainSeparator(), structHash));
    }

    /// @notice Dry run of `proposeFromEns` for UIs: the outcome and evidence that would be
    /// imported now, or the revert explaining why not.
    function previewEnsProposal(address engine, uint8 eventId)
        external
        view
        returns (uint8 outcome, string memory evidence, EnsProposal memory snapshot)
    {
        Vote storage v = votes[keyOf(engine, eventId)];
        if (v.phase != Phase.Open) revert InvalidPhase(v.phase);
        _checkWindow(v);
        return _readEnsProposal(v, engine, eventId);
    }

    function electorate(address engine, uint8 eventId) external view returns (address[] memory) {
        return electors[keyOf(engine, eventId)];
    }

    /// @notice Whether the vote can be finalized right now and with which outcome.
    function finalizable(address engine, uint8 eventId)
        external
        view
        returns (bool ready, uint8 outcome)
    {
        Vote storage v = votes[keyOf(engine, eventId)];
        if (v.phase == Phase.Open) return (block.timestamp > v.closesAt + PROPOSAL_WINDOW, VOID);
        if (v.phase == Phase.Proposed) {
            return (block.timestamp > v.proposedAt + CHALLENGE_WINDOW, v.proposal);
        }
        if (v.phase == Phase.Challenged) {
            (bool decided, uint8 winner) = _majority(v);
            if (decided) return (true, winner);
            return (block.timestamp > v.challengedAt + VOTE_WINDOW, VOID);
        }
        return (false, v.outcome);
    }

    /// @dev Strictly more than half of the whole electorate, not of votes cast.
    function _majority(Vote storage v) private view returns (bool, uint8) {
        for (uint8 option; option <= VOID; option++) {
            if (uint256(v.tally[option]) * 2 > v.electorateSize) return (true, option);
        }
        return (false, 0);
    }
}

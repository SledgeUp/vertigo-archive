// SPDX-License-Identifier: LicenseRef-Degensoft-SwapVM-1.1
pragma solidity 0.8.30;

import {LopmmEngine} from "../../src/engine/LopmmEngine.sol";
import {VertigoFactory} from "../../src/squads/VertigoFactory.sol";
import {
    SquadVoteResolver,
    IVoteFactory,
    IUniversalResolver
} from "../../src/settlement/SquadVoteResolver.sol";
import {EnsOutcomeCodec} from "../../src/settlement/EnsOutcomeCodec.sol";
import {SquadVotingFixture} from "./SquadVoting.t.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";

/// @dev ENSIP-10 resolver whose records are selected by DNS name, like the live permissioned one.
contract MockEnsResolver {
    mapping(bytes32 => mapping(string => string)) internal texts;
    bool public offchain;

    error OffchainLookup(address sender, string[] urls, bytes callData, bytes4 cb, bytes extra);

    function setText(bytes calldata name, string calldata key, string calldata value) external {
        texts[keccak256(name)][key] = value;
    }

    function setOffchain(bool value) external {
        offchain = value;
    }

    function resolve(bytes calldata name, bytes calldata data)
        external
        view
        returns (bytes memory)
    {
        if (offchain) {
            revert OffchainLookup(address(this), new string[](0), data, 0, "");
        }
        (, string memory key) = abi.decode(data[4:], (bytes32, string));
        return abi.encode(texts[keccak256(name)][key]);
    }
}

contract MockUniversalResolver {
    struct Route {
        address resolver;
        bytes32 node;
    }

    mapping(bytes32 => Route) internal routes;
    bool public broken;

    function route(bytes calldata name, address resolver, bytes32 node) external {
        routes[keccak256(name)] = Route(resolver, node);
    }

    function setBroken(bool value) external {
        broken = value;
    }

    function findResolver(bytes calldata name) external view returns (address, bytes32, uint256) {
        require(!broken, "unavailable");
        Route memory r = routes[keccak256(name)];
        return (r.resolver, r.node, 0);
    }
}

contract SquadVotingEnsTest is SquadVotingFixture {
    // mumbai.vertigo-mumbai-2026.eth, the live squad name.
    bytes internal constant SQUAD_DNS =
        hex"066d756d626169137665727469676f2d6d756d6261692d323032360365746800";
    bytes32 internal constant SQUAD_NODE =
        0x7668f96f9e1d27c74fed6c3158390a045ef7d122f510ab2ab4949c54f676593f;
    uint256 internal constant PROPOSER_KEY = 0xA11CE5;
    string internal constant EVIDENCE =
        "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";

    MockEnsResolver internal ens;
    MockUniversalResolver internal ur;
    LopmmEngine internal ensSquad;
    address internal proposer;
    bytes internal event0;

    function setUp() public override {
        super.setUp();
        ens = new MockEnsResolver();
        ur = new MockUniversalResolver();
        proposer = vm.addr(PROPOSER_KEY);

        vm.prank(operator);
        voter.initializeEns(IVoteFactory(address(factory)), IUniversalResolver(address(ur)));

        usdc.mint(carol, 500e6);
        vm.startPrank(carol);
        usdc.approve(address(factory), 500e6);
        VertigoFactory.CreateParams memory p = createParams("Mumbai", address(voter), 500e6);
        p.ensNode = SQUAD_NODE;
        (address created,) = factory.createSquad(p);
        address[] memory accounts = new address[](3);
        accounts[0] = alice;
        accounts[1] = bob;
        accounts[2] = dave;
        registry.addMembers(created, accounts);
        voter.openVote(created, 0, proposer);
        vm.stopPrank();
        ensSquad = LopmmEngine(created);

        voter.registerEnsName(created, SQUAD_DNS);
        event0 = voter.eventNameOf(created, 0);
        ur.route(event0, address(ens), EnsOutcomeCodec.namehash(event0));
    }

    function payload(address target, uint8 eventId, string memory outcome)
        internal
        pure
        returns (string memory)
    {
        return string.concat(
            "v1;engine=",
            _lower(target),
            ";event=",
            vm.toString(eventId),
            ";outcome=",
            outcome,
            ";evidence=",
            EVIDENCE
        );
    }

    function sign(uint256 key, string memory record, uint64 deadline)
        internal
        view
        returns (string memory)
    {
        bytes32 digest =
            voter.ensOutcomeDigest(address(ensSquad), 0, keccak256(bytes(record)), deadline);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return string.concat(
            "v1;deadline=",
            vm.toString(deadline),
            ";signature=",
            vm.toLowercase(vm.toString(abi.encodePacked(r, s, v)))
        );
    }

    function publish(string memory record, string memory signature) internal {
        ens.setText(event0, voter.OUTCOME_KEY(), record);
        ens.setText(event0, voter.SIGNATURE_KEY(), signature);
    }

    function publishSigned(string memory outcome) internal returns (string memory record) {
        record = payload(address(ensSquad), 0, outcome);
        publish(record, sign(PROPOSER_KEY, record, closesAt + 600));
    }

    function _lower(address a) internal pure returns (string memory) {
        return vm.toLowercase(vm.toString(a));
    }

    // ------------------------------------------------------------------ names

    function testNamehashMatchesLiveFactoryNode() public view {
        assertEq(EnsOutcomeCodec.namehash(SQUAD_DNS), SQUAD_NODE);
        // event2.mumbai.vertigo-mumbai-2026.eth, as returned by the live Universal Resolver.
        assertEq(
            EnsOutcomeCodec.namehash(voter.eventNameOf(address(ensSquad), 2)),
            0x18099a841430686d67e9e924e86b872b27cfd3e044d602d12ecc4241019ed9a0
        );
        assertEq(
            voter.eventNameOf(address(ensSquad), 2),
            abi.encodePacked(hex"066576656e7432", SQUAD_DNS)
        );
    }

    function testRegisterEnsNameIsBoundToTheFactoryNode() public {
        vm.expectRevert(SquadVoteResolver.EnsNameMismatch.selector);
        voter.registerEnsName(address(ensSquad), hex"04746573740365746800");
        // A squad created without an ENS node cannot be bound to any name.
        vm.expectRevert(SquadVoteResolver.EnsNameMismatch.selector);
        voter.registerEnsName(address(squad), SQUAD_DNS);
        vm.expectRevert(SquadVoteResolver.InvalidParams.selector);
        voter.registerEnsName(address(0xdead), SQUAD_DNS);
        vm.expectRevert(EnsOutcomeCodec.MalformedName.selector);
        voter.registerEnsName(address(ensSquad), hex"066d756d626169");
        vm.expectRevert(SquadVoteResolver.InvalidEvent.selector);
        voter.eventNameOf(address(ensSquad), 8);
    }

    function testInitializeEnsIsOwnerOnlyAndOnce() public {
        vm.prank(operator);
        vm.expectRevert(); // reinitializer(2) already consumed
        voter.initializeEns(IVoteFactory(address(factory)), IUniversalResolver(address(ur)));
    }

    function testUpgradeAndCallConfiguresEnsAtomically() public {
        vm.startPrank(operator);
        address v3 = address(new SquadVoteResolver());
        vm.stopPrank();
        // A fresh proxy at v1 state, upgraded the way the live one will be.
        SquadVoteResolver legacy = SquadVoteResolver(
            address(
                new ERC1967Proxy(
                    address(new SquadVoteResolver()),
                    abi.encodeCall(
                        SquadVoteResolver.initialize, (operator, voter.registry(), voter.gate())
                    )
                )
            )
        );
        bytes memory init = abi.encodeCall(
            SquadVoteResolver.initializeEns,
            (IVoteFactory(address(factory)), IUniversalResolver(address(ur)))
        );
        vm.prank(carol);
        vm.expectRevert(SquadVoteResolver.Unauthorized.selector);
        legacy.upgradeToAndCall(v3, init);
        vm.prank(operator);
        legacy.upgradeToAndCall(v3, init);
        assertEq(address(legacy.factory()), address(factory));
        assertEq(address(legacy.universalResolver()), address(ur));
    }

    // ------------------------------------------------------------------ import

    function testSignedOutcomeImportsSnapshotsAndFinalizes() public {
        use(ensSquad);
        (uint256 id,) = buy(alice, 1, 1, 6e17);
        string memory record = publishSigned("YES");
        vm.warp(closesAt);

        (uint8 previewOutcome, string memory previewEvidence,) =
            voter.previewEnsProposal(address(ensSquad), 0);
        assertEq(previewOutcome, 1);
        assertEq(previewEvidence, EVIDENCE);

        vm.prank(eve); // anyone may import; the caller cannot pick the outcome
        voter.proposeFromEns(address(ensSquad), 0);
        SquadVoteResolver.Vote memory v = voter.voteOf(address(ensSquad), 0);
        assertEq(uint8(v.phase), uint8(SquadVoteResolver.Phase.Proposed));
        assertEq(v.proposal, 1);
        assertEq(v.evidence, EVIDENCE);
        SquadVoteResolver.EnsProposal memory snap = voter.ensProposalOf(address(ensSquad), 0);
        assertEq(snap.payloadHash, keccak256(bytes(record)));
        assertEq(snap.eventNode, EnsOutcomeCodec.namehash(event0));
        assertEq(snap.resolver, address(ens));
        assertEq(snap.deadline, closesAt + 600);

        // Later record edits change nothing; the regular challenge path still applies.
        publish(payload(address(ensSquad), 0, "NO"), "");
        vm.expectRevert(
            abi.encodeWithSelector(
                SquadVoteResolver.InvalidPhase.selector, SquadVoteResolver.Phase.Proposed
            )
        );
        voter.proposeFromEns(address(ensSquad), 0);
        vm.warp(block.timestamp + voter.CHALLENGE_WINDOW() + 1);
        assertEq(voter.finalize(address(ensSquad), 0), 1);
        vm.prank(alice);
        assertGt(ensSquad.claim(id), 0);
    }

    function testChallengeStillOverridesAnImportedProposal() public {
        publishSigned("YES");
        vm.warp(closesAt);
        voter.proposeFromEns(address(ensSquad), 0);
        vm.prank(alice);
        voter.challenge(address(ensSquad), 0, "evidence shows No");
        vm.prank(alice);
        voter.vote(address(ensSquad), 0, 0);
        vm.prank(bob);
        voter.vote(address(ensSquad), 0, 0);
        assertEq(voter.finalize(address(ensSquad), 0), 0);
    }

    function testRecordWriterCannotForgeTheProposer() public {
        string memory record = payload(address(ensSquad), 0, "NO");
        // Any other key holder with write access to the shared resolver.
        publish(record, sign(0xBAD, record, closesAt + 600));
        vm.warp(closesAt);
        vm.expectRevert(SquadVoteResolver.BadSignature.selector);
        voter.proposeFromEns(address(ensSquad), 0);

        // A valid proposer signature over a different payload does not transfer.
        string memory signedYes = payload(address(ensSquad), 0, "YES");
        publish(record, sign(PROPOSER_KEY, signedYes, closesAt + 600));
        vm.expectRevert(SquadVoteResolver.BadSignature.selector);
        voter.proposeFromEns(address(ensSquad), 0);
    }

    function testDeadlineIsEnforced() public {
        string memory record = payload(address(ensSquad), 0, "YES");
        publish(record, sign(PROPOSER_KEY, record, closesAt + 601));
        vm.warp(closesAt);
        vm.expectRevert(SquadVoteResolver.SignatureExpired.selector);
        voter.proposeFromEns(address(ensSquad), 0);

        publish(record, sign(PROPOSER_KEY, record, closesAt + 10));
        vm.warp(closesAt + 11);
        vm.expectRevert(SquadVoteResolver.SignatureExpired.selector);
        voter.proposeFromEns(address(ensSquad), 0);
    }

    function testWindowAndPhaseMatchDirectPropose() public {
        publishSigned("YES");
        vm.expectRevert(SquadVoteResolver.OutsideWindow.selector);
        voter.proposeFromEns(address(ensSquad), 0);
        vm.warp(closesAt + voter.PROPOSAL_WINDOW() + 1);
        vm.expectRevert(SquadVoteResolver.OutsideWindow.selector);
        voter.proposeFromEns(address(ensSquad), 0);
        vm.expectRevert(
            abi.encodeWithSelector(
                SquadVoteResolver.InvalidPhase.selector, SquadVoteResolver.Phase.None
            )
        );
        voter.proposeFromEns(address(ensSquad), 1);
    }

    function testWrongTargetAndEmptyRecordsAreRejected() public {
        vm.warp(closesAt);
        vm.expectRevert(EnsOutcomeCodec.MalformedRecord.selector); // empty is not a proposal
        voter.proposeFromEns(address(ensSquad), 0);

        string memory otherEvent = payload(address(ensSquad), 1, "YES");
        publish(otherEvent, sign(PROPOSER_KEY, otherEvent, closesAt + 600));
        vm.expectRevert(EnsOutcomeCodec.WrongTarget.selector);
        voter.proposeFromEns(address(ensSquad), 0);

        string memory otherEngine = payload(address(squad), 0, "YES");
        publish(otherEngine, sign(PROPOSER_KEY, otherEngine, closesAt + 600));
        vm.expectRevert(EnsOutcomeCodec.WrongTarget.selector);
        voter.proposeFromEns(address(ensSquad), 0);
    }

    function testNoncanonicalRecordsAreRejected() public {
        vm.warp(closesAt);
        string memory e = _lower(address(ensSquad));
        string[9] memory bad = [
            string.concat(
                "v1;engine=",
                vm.toString(address(ensSquad)),
                ";event=0;outcome=YES;evidence=ipfs://x"
            ),
            string.concat("v1;engine=", e, ";event=0;outcome=VOID;evidence=ipfs://x"),
            string.concat("v1;engine=", e, ";event=0;outcome=yes;evidence=ipfs://x"),
            string.concat("v1;engine=", e, ";event=0;outcome=YES;evidence=http://x"),
            string.concat("v1;engine=", e, ";event=0;outcome=YES;evidence=ipfs://"),
            string.concat("v1;engine=", e, ";event=0;outcome=YES;evidence=ipfs://a;b"),
            string.concat("v1;engine=", e, ";event=00;outcome=YES;evidence=ipfs://x"),
            string.concat("v2;engine=", e, ";event=0;outcome=YES;evidence=ipfs://x"),
            string.concat("v1;engine=", e, ";event=0;outcome=YES;evidence=ipfs://x y")
        ];
        for (uint256 i; i < bad.length; i++) {
            publish(bad[i], sign(PROPOSER_KEY, bad[i], closesAt + 600));
            vm.expectRevert(EnsOutcomeCodec.MalformedRecord.selector);
            voter.proposeFromEns(address(ensSquad), 0);
        }
        string memory record = payload(address(ensSquad), 0, "YES");
        string memory good = sign(PROPOSER_KEY, record, closesAt + 600);
        string[4] memory badSignatures = [
            string.concat("v1;deadline=0", vm.toString(uint256(closesAt + 600)), ";signature=0x00"),
            "v1;deadline=;signature=0x00",
            "v1;deadline=18446744073709551616;signature=0x00",
            vm.toUppercase(good)
        ];
        for (uint256 i; i < badSignatures.length; i++) {
            publish(record, badSignatures[i]);
            vm.expectRevert(EnsOutcomeCodec.MalformedRecord.selector);
            voter.proposeFromEns(address(ensSquad), 0);
        }
        // An over-long payload is rejected before anything else.
        string memory longEvidence = "ipfs://";
        for (uint256 i; i < 25; i++) {
            longEvidence = string.concat(longEvidence, "aaaaaaaaaa");
        }
        string memory tooLong =
            string.concat("v1;engine=", e, ";event=0;outcome=YES;evidence=", longEvidence);
        publish(tooLong, good);
        vm.expectRevert(EnsOutcomeCodec.MalformedRecord.selector);
        voter.proposeFromEns(address(ensSquad), 0);
    }

    function testRoutingAndOffchainLookupsFailClosed() public {
        publishSigned("YES");
        vm.warp(closesAt);

        ur.route(event0, address(ens), bytes32(uint256(1)));
        vm.expectRevert(SquadVoteResolver.EnsRouting.selector);
        voter.proposeFromEns(address(ensSquad), 0);

        // Name re-routed to another resolver: the old records are not read.
        MockEnsResolver other = new MockEnsResolver();
        ur.route(event0, address(other), EnsOutcomeCodec.namehash(event0));
        vm.expectRevert(EnsOutcomeCodec.MalformedRecord.selector);
        voter.proposeFromEns(address(ensSquad), 0);

        ur.route(event0, address(0), EnsOutcomeCodec.namehash(event0));
        vm.expectRevert(SquadVoteResolver.EnsRouting.selector);
        voter.proposeFromEns(address(ensSquad), 0);

        ur.route(event0, address(ens), EnsOutcomeCodec.namehash(event0));
        ur.setBroken(true);
        vm.expectRevert(SquadVoteResolver.EnsRouting.selector);
        voter.proposeFromEns(address(ensSquad), 0);

        ur.setBroken(false);
        ens.setOffchain(true);
        vm.expectRevert(SquadVoteResolver.EnsLookupFailed.selector);
        voter.proposeFromEns(address(ensSquad), 0);

        ens.setOffchain(false);
        voter.proposeFromEns(address(ensSquad), 0);
    }

    function testDirectProposeStillWorksAsFallback() public {
        vm.warp(closesAt);
        vm.prank(proposer);
        voter.propose(address(ensSquad), 0, 0, "https://example.org/recording");
        assertEq(voter.voteOf(address(ensSquad), 0).proposal, 0);
        assertEq(voter.ensProposalOf(address(ensSquad), 0).payloadHash, 0);
    }
}

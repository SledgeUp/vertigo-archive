// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {LopmmEngine} from "../../src/engine/LopmmEngine.sol";
import {VertigoRegistry} from "../../src/registry/VertigoRegistry.sol";
import {
    SquadVoteResolver,
    IVoteFactory,
    IUniversalResolver,
    IVoteGate
} from "../../src/settlement/SquadVoteResolver.sol";

interface ILiveEnsResolver {
    function setText(bytes calldata name, string calldata key, string calldata value) external;
}

/// @dev Rehearses the live upgrade on a Sepolia fork against the real Universal Resolver, Engineer
/// B's real permissioned resolver and the deployed proxies. Impersonation is fork-only.
contract SquadVotingEnsForkTest is Test {
    using stdJson for string;

    address constant UNIVERSAL_RESOLVER = 0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe;
    address constant ENS_RESOLVER = 0xFb1dbd6d6a93cB1724909D4C8A2370FfbfA91ed6;
    address constant ENS_OWNER = 0x034501cA001DcD286D9705AdaFbA21416c7734A0;
    bytes constant SQUAD_DNS =
        hex"066d756d626169137665727469676f2d6d756d6261692d323032360365746800";
    uint8 constant EVENT_ID = 7;
    uint256 constant PROPOSER_KEY = 0xA11CE5;

    function setUp() public {
        string memory rpc = vm.envOr("SEPOLIA_RPC", string(""));
        if (bytes(rpc).length == 0) vm.skip(true);
        uint256 pinned = vm.envOr("SEPOLIA_FORK_BLOCK", uint256(0));
        if (pinned == 0) vm.createSelectFork(rpc);
        else vm.createSelectFork(rpc, pinned);
    }

    function testLiveUpgradeImportsSignedEnsOutcome() public {
        string memory json = vm.readFile("../../deployments/11155111.json");
        SquadVoteResolver voter = SquadVoteResolver(json.readAddress(".voteResolver"));
        LopmmEngine mumbai = LopmmEngine(json.readAddress(".squadEngine"));
        VertigoRegistry registry = VertigoRegistry(json.readAddress(".registry"));
        address owner = voter.owner();

        // 1. Upgrade exactly as script/UpgradeVotingEns.s.sol does.
        vm.startPrank(owner);
        voter.upgradeToAndCall(
            address(new SquadVoteResolver()),
            address(voter.factory()) == address(0)
                ? abi.encodeCall(
                    SquadVoteResolver.initializeEns,
                    (
                        IVoteFactory(json.readAddress(".factory")),
                        IUniversalResolver(UNIVERSAL_RESOLVER)
                    )
                )
                : bytes("")
        );
        voter.registerEnsName(address(mumbai), SQUAD_DNS);

        // 2. A short squad-vote event with three verified members (gate binding mocked on fork).
        uint64 closesAt = uint64(block.timestamp + 300);
        mumbai.defineEvent(EVENT_ID, keccak256("fork ens event"), closesAt, address(voter));
        address[] memory members = new address[](3);
        for (uint256 i; i < 3; i++) {
            members[i] = makeAddr(string.concat("member", vm.toString(i)));
            vm.mockCall(
                address(voter.gate()),
                abi.encodeCall(IVoteGate.humanOf, (members[i])),
                abi.encode(keccak256(abi.encode(i)))
            );
        }
        registry.addMembers(address(mumbai), members);
        address proposer = vm.addr(PROPOSER_KEY);
        voter.openVote(address(mumbai), EVENT_ID, proposer);
        vm.stopPrank();

        // 3. Publish the two records on the real resolver (as the name owner) and import.
        bytes memory name = voter.eventNameOf(address(mumbai), EVENT_ID);
        string memory record = string.concat(
            "v1;engine=",
            vm.toLowercase(vm.toString(address(mumbai))),
            ";event=7;outcome=YES;evidence=https://ethglobal.com/events/mumbai"
        );
        uint64 deadline = closesAt + 600;
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(
            PROPOSER_KEY,
            voter.ensOutcomeDigest(address(mumbai), EVENT_ID, keccak256(bytes(record)), deadline)
        );
        vm.startPrank(ENS_OWNER);
        ILiveEnsResolver(ENS_RESOLVER).setText(name, voter.OUTCOME_KEY(), record);
        ILiveEnsResolver(ENS_RESOLVER)
            .setText(
                name,
                voter.SIGNATURE_KEY(),
                string.concat(
                    "v1;deadline=",
                    vm.toString(deadline),
                    ";signature=",
                    vm.toLowercase(vm.toString(abi.encodePacked(r, s, v)))
                )
            );
        vm.stopPrank();

        vm.warp(closesAt);
        voter.proposeFromEns(address(mumbai), EVENT_ID);
        SquadVoteResolver.EnsProposal memory snap = voter.ensProposalOf(address(mumbai), EVENT_ID);
        assertEq(snap.resolver, ENS_RESOLVER);
        assertEq(snap.payloadHash, keccak256(bytes(record)));
        assertEq(voter.voteOf(address(mumbai), EVENT_ID).proposal, 1);

        vm.warp(block.timestamp + voter.CHALLENGE_WINDOW() + 1);
        assertEq(voter.finalize(address(mumbai), EVENT_ID), 1);
        (LopmmEngine.EventInfo memory info,) = mumbai.eventInfo(EVENT_ID);
        assertTrue(info.resolved);
        assertEq(info.outcome, 1);
    }
}

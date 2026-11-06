// SPDX-License-Identifier: LicenseRef-Degensoft-SwapVM-1.1
pragma solidity 0.8.30;

import {Script} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {LopmmPricing as Pricing} from "../src/lopmm/LopmmPricing.sol";
import {LopmmEngine} from "../src/engine/LopmmEngine.sol";
import {VertigoFactory} from "../src/squads/VertigoFactory.sol";
import {VertigoRegistry} from "../src/registry/VertigoRegistry.sol";

/// @notice Creates one demo squad per ETHGlobal 2026 hackathon, each with eight connected mock
/// events (published criteria text) and five featured parlay presets. The deployer funds each
/// squad from its test collateral and is the resolver, so the admin portal can settle events.
/// Reads MANIFEST_PATH, DEPLOYER_PRIVATE_KEY, SQUAD_FUNDING (default 10,000) and EVENT_DURATION
/// (default 3 days).
contract CreateHackathonSquads is Script {
    using stdJson for string;

    function run() external {
        string memory path = vm.envOr("MANIFEST_PATH", string("../../deployments/11155111.json"));
        string memory json = vm.readFile(path);
        require(json.readUint(".chainId") == block.chainid, "Manifest is for another chain");
        VertigoFactory factory = VertigoFactory(json.readAddress(".factory"));
        VertigoRegistry registry = VertigoRegistry(json.readAddress(".registry"));
        IERC20 collateral = IERC20(json.readAddress(".collateral"));
        uint256 key = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address operator = vm.addr(key);
        uint256 funding = vm.envOr("SQUAD_FUNDING", uint256(10_000e6));
        uint64 closesAt = uint64(block.timestamp + vm.envOr("EVENT_DURATION", uint256(3 days)));

        string[5] memory cities = ["Tokyo", "Cannes", "New York", "Lisbon", "HackMoney"];

        // Idempotent: reuse squads that already exist (by name) and fill in only what is missing.
        address[5] memory engines;
        uint256 missing;
        for (uint256 c; c < cities.length; c++) {
            engines[c] = findSquad(factory, string.concat(cities[c], " Squad"));
            if (engines[c] == address(0)) missing++;
        }
        require(collateral.balanceOf(operator) >= funding * missing, "Fund the deployer first");

        vm.startBroadcast(key);
        if (missing > 0 && collateral.allowance(operator, address(factory)) < funding * missing) {
            collateral.approve(address(factory), funding * missing);
        }
        for (uint256 c; c < cities.length; c++) {
            string[8] memory questions = questionsFor(cities[c]);
            if (engines[c] == address(0)) {
                VertigoFactory.CreateParams memory p;
                p.name = string.concat(cities[c], " Squad");
                p.config = Pricing.Config(8, 100e18, 30, 2e16);
                p.funding = funding;
                p.events = new LopmmEngine.EventSpec[](8);
                for (uint8 i; i < 8; i++) {
                    p.events[i] = LopmmEngine.EventSpec(
                        i, keccak256(bytes(questions[i])), closesAt, operator
                    );
                }
                (engines[c],) = factory.createSquad(p);
            }
            address engine = engines[c];
            for (uint8 i; i < 8; i++) {
                if (bytes(registry.eventText(engine, i)).length == 0) {
                    registry.setEventText(engine, i, questions[i]);
                }
            }
            if (registry.parlaysOf(engine).length == 0) {
                // Connected presets: masks over event IDs, side bits with the lowest ID first.
                registry.addParlay(
                    engine, 0x11, 3, "Packed house: 1,000+ hackers and 300+ projects"
                );
                registry.addParlay(engine, 0x06, 3, "Frontier finals: AI and ZK finalists");
                registry.addParlay(engine, 0x28, 3, "DeFi dynasty: DeFi wins with a 4+ team");
                registry.addParlay(engine, 0xC0, 2, "Smooth show: on time and no demo crash");
                registry.addParlay(engine, 0x13, 7, "Full send: 300+ projects, AI finalist, crowd");
            }
        }
        vm.stopBroadcast();
    }

    function findSquad(VertigoFactory factory, string memory name) internal view returns (address) {
        uint256 count = factory.squadCount();
        for (uint256 i; i < count; i++) {
            VertigoFactory.Squad memory squad = factory.squadAt(i);
            if (keccak256(bytes(squad.name)) == keccak256(bytes(name))) return squad.engine;
        }
        return address(0);
    }

    /// @dev Eight related questions per hackathon so subsets combine into meaningful parlays.
    function questionsFor(string memory city) internal pure returns (string[8] memory q) {
        q[0] = string.concat("ETHGlobal ", city, ": more than 300 projects are submitted");
        q[1] = string.concat("ETHGlobal ", city, ": an AI-agent project reaches the finals");
        q[2] = string.concat("ETHGlobal ", city, ": a zero-knowledge project reaches the finals");
        q[3] = string.concat("ETHGlobal ", city, ": a DeFi project wins first place overall");
        q[4] = string.concat("ETHGlobal ", city, ": more than 1,000 hackers attend");
        q[5] = string.concat("ETHGlobal ", city, ": the winning team has four or more members");
        q[6] = string.concat("ETHGlobal ", city, ": the opening ceremony starts on time");
        q[7] = string.concat("ETHGlobal ", city, ": a finalist live demo crashes on stage");
    }
}

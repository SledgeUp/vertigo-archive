// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {LopmmPricing as Pricing} from "../src/lopmm/LopmmPricing.sol";
import {LopmmEngine} from "../src/engine/LopmmEngine.sol";
import {VertigoFactory} from "../src/squads/VertigoFactory.sol";
import {VertigoRegistry} from "../src/registry/VertigoRegistry.sol";
import {VertigoUniswapHook, IVertigoEngine} from "../src/adapters/uniswap/VertigoUniswapHook.sol";

/// @notice Fills the live deployment with current markets (idempotent; reruns only add what is
/// missing):
///   - Public engine: five market events in its free slots 3-7, with published criteria and presets.
///   - Mumbai squad: three ETHGlobal Mumbai finale events in slots 5-7, with presets.
///   - Three new funded city squads (Bengaluru, Singapore, Dubai), eight events and presets each,
///     registered with the Uniswap v4 hook (venue stays 1inch until switched in the admin portal).
/// The deployer is the resolver of every new event. Env: DEPLOYER_PRIVATE_KEY, optional
/// SQUAD_FUNDING (default 10,000 vTEST).
contract PopulateMarkets is Script {
    using stdJson for string;

    uint64 internal constant SUN_NOV_8_1200_UTC = 1_794_139_200;
    uint64 internal constant MON_NOV_9_1200_UTC = 1_794_225_600;

    VertigoRegistry internal registry;
    address internal operator;

    function run() external {
        string memory path = vm.envOr("MANIFEST_PATH", string("../../deployments/11155111.json"));
        string memory json = vm.readFile(path);
        require(json.readUint(".chainId") == block.chainid, "Manifest is for another chain");
        VertigoFactory factory = VertigoFactory(json.readAddress(".factory"));
        registry = VertigoRegistry(json.readAddress(".registry"));
        IERC20 collateral = IERC20(json.readAddress(".collateral"));
        VertigoUniswapHook hook = VertigoUniswapHook(json.readAddress(".uniswap.hook"));
        uint256 key = vm.envUint("DEPLOYER_PRIVATE_KEY");
        operator = vm.addr(key);
        uint256 funding = vm.envOr("SQUAD_FUNDING", uint256(10_000e6));
        require(block.timestamp < SUN_NOV_8_1200_UTC - 1 hours, "Close times have passed");

        string[3] memory cities = ["Bengaluru", "Singapore", "Dubai"];
        address[3] memory squads;
        uint256 missing;
        for (uint256 c; c < 3; c++) {
            squads[c] = findSquad(factory, string.concat(cities[c], " Squad"));
            if (squads[c] == address(0)) missing++;
        }

        vm.startBroadcast(key);
        populatePublic(LopmmEngine(json.readAddress(".engine")));
        populateMumbai(LopmmEngine(json.readAddress(".squadEngine")));

        if (missing > 0 && collateral.allowance(operator, address(factory)) < funding * missing) {
            collateral.approve(address(factory), funding * missing);
        }
        for (uint256 c; c < 3; c++) {
            string[8] memory q = cityQuestions(cities[c]);
            if (squads[c] == address(0)) {
                VertigoFactory.CreateParams memory p;
                p.name = string.concat(cities[c], " Squad");
                p.config = Pricing.Config(8, 100e18, 30, 2e16);
                p.funding = funding;
                p.events = new LopmmEngine.EventSpec[](8);
                for (uint8 i; i < 8; i++) {
                    p.events[i] = LopmmEngine.EventSpec(
                        i, keccak256(bytes(q[i])), MON_NOV_9_1200_UTC, operator
                    );
                }
                (squads[c],) = factory.createSquad(p);
            }
            address engine = squads[c];
            for (uint8 i; i < 8; i++) {
                publish(engine, i, q[i]);
            }
            if (registry.parlaysOf(engine).length == 0) {
                registry.addParlay(engine, 0x03, 3, "Market up: ETH and BTC both rise");
                registry.addParlay(engine, 0x0C, 3, "Builder weekend: meetup fills and demo ships");
                registry.addParlay(engine, 0x15, 7, "Full send: ETH up, sold out, 25+ members");
            }
            if (address(hook.poolKeyOf(engine).hooks) == address(0)) {
                hook.registerEngine(IVertigoEngine(engine));
            }
        }
        vm.stopBroadcast();
    }

    function populatePublic(LopmmEngine engine) internal {
        string[5] memory q = [
            "ETH/USD (Chainlink) is higher at 2026-11-09 12:00 UTC than at 2026-11-06 16:00 UTC",
            "BTC/USD (Chainlink) is higher at 2026-11-09 12:00 UTC than at 2026-11-06 16:00 UTC",
            "SOL/USD (Chainlink) is higher at 2026-11-09 12:00 UTC than at 2026-11-06 16:00 UTC",
            "Ethereum mainnet average base fee on 2026-11-08 (UTC, Etherscan daily) is below 5 gwei",
            "Ethereum mainnet processes over 1.5 million transactions on 2026-11-08 (UTC, Etherscan)"
        ];
        for (uint8 i; i < 5; i++) {
            defineIfFree(engine, i + 3, q[i], MON_NOV_9_1200_UTC);
        }
        if (registry.parlaysOf(address(engine)).length == 0) {
            registry.addParlay(address(engine), 0x18, 3, "Majors rally: ETH and BTC both up");
            registry.addParlay(address(engine), 0x38, 7, "Risk-on: ETH, BTC and SOL all up");
            registry.addParlay(address(engine), 0xC0, 3, "Busy but cheap: low fees, high activity");
        }
    }

    function populateMumbai(LopmmEngine engine) internal {
        string[3] memory q = [
            "Vertigo is announced as an ETHGlobal Mumbai 2026 finalist by 2026-11-08 12:00 UTC",
            "The Mumbai squad engine mints its 10th position NFT before 2026-11-08 12:00 UTC",
            "Vertigo wins a 1inch or Uniswap Foundation prize at ETHGlobal Mumbai 2026"
        ];
        for (uint8 i; i < 3; i++) {
            defineIfFree(engine, i + 5, q[i], SUN_NOV_8_1200_UTC);
        }
        if (registry.parlaysOf(address(engine)).length == 0) {
            registry.addParlay(address(engine), 0xA0, 3, "Podium run: finalist and a partner prize");
            registry.addParlay(address(engine), 0xE0, 7, "Clean sweep: finalist, 10 NFTs, prize");
        }
    }

    function defineIfFree(LopmmEngine engine, uint8 id, string memory question, uint64 closesAt)
        internal
    {
        (LopmmEngine.EventInfo memory info,) = engine.eventInfo(id);
        if (info.criteriaHash == 0) {
            engine.defineEvent(id, keccak256(bytes(question)), closesAt, operator);
        }
        publish(address(engine), id, question);
    }

    function publish(address engine, uint8 id, string memory question) internal {
        if (bytes(registry.eventText(engine, id)).length == 0) {
            registry.setEventText(engine, id, question);
        }
    }

    function findSquad(VertigoFactory factory, string memory name) internal view returns (address) {
        uint256 count = factory.squadCount();
        for (uint256 i; i < count; i++) {
            VertigoFactory.Squad memory squad = factory.squadAt(i);
            if (keccak256(bytes(squad.name)) == keccak256(bytes(name))) return squad.engine;
        }
        return address(0);
    }

    /// @dev Eight connected questions per city squad; ids 0-1 market, 2-3 builder weekend,
    /// 4-7 local squad milestones, so presets combine across groups.
    function cityQuestions(string memory city) internal pure returns (string[8] memory q) {
        q[0] = string.concat(
            city,
            " squad: ETH/USD (Chainlink) is higher at 2026-11-09 12:00 UTC than at 2026-11-06 16:00 UTC"
        );
        q[1] = string.concat(
            city,
            " squad: BTC/USD (Chainlink) is higher at 2026-11-09 12:00 UTC than at 2026-11-06 16:00 UTC"
        );
        q[2] = string.concat(city, " squad: the weekend builder meetup reaches its RSVP cap");
        q[3] = string.concat(city, " squad: a squad member ships a live mainnet demo this weekend");
        q[4] = string.concat(
            city, " squad: the squad pool reaches 25 members before Monday 12:00 UTC"
        );
        q[5] = string.concat(city, " squad: more than 50 positions are opened in this pool");
        q[6] = string.concat(city, " squad: a member's parlay pays out over 5x");
        q[7] = string.concat(city, " squad: every event in this pool resolves without a Void");
    }
}

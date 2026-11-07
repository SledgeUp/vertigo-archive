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

/// @notice Creates the funded "ETH Mumbai" squad (idempotent): eight ETHGlobal Mumbai 2026
/// hackathon events with published criteria and parlay presets, a Uniswap v4 pool, Uniswap-only
/// venue and graded payouts. The deployer is owner and resolver. Env: DEPLOYER_PRIVATE_KEY,
/// optional SQUAD_FUNDING (default 10,000 vTEST).
contract CreateEthMumbaiSquad is Script {
    using stdJson for string;

    string internal constant NAME = "ETH Mumbai";
    uint64 internal constant MON_NOV_9_1200_UTC = 1_794_225_600;

    function run() external {
        string memory path = vm.envOr("MANIFEST_PATH", string("../../deployments/11155111.json"));
        string memory json = vm.readFile(path);
        require(json.readUint(".chainId") == block.chainid, "Manifest is for another chain");
        VertigoFactory factory = VertigoFactory(json.readAddress(".factory"));
        VertigoRegistry registry = VertigoRegistry(json.readAddress(".registry"));
        IERC20 collateral = IERC20(json.readAddress(".collateral"));
        VertigoUniswapHook hook = VertigoUniswapHook(json.readAddress(".uniswap.hook"));
        uint256 key = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address operator = vm.addr(key);
        uint256 funding = vm.envOr("SQUAD_FUNDING", uint256(10_000e6));
        require(block.timestamp < MON_NOV_9_1200_UTC - 1 hours, "Close time has passed");

        string[8] memory q = questions();
        address engine = findSquad(factory);

        vm.startBroadcast(key);
        if (engine == address(0)) {
            if (collateral.allowance(operator, address(factory)) < funding) {
                collateral.approve(address(factory), funding);
            }
            VertigoFactory.CreateParams memory p;
            p.name = NAME;
            p.config = Pricing.Config(8, 100e18, 30, 2e16);
            p.funding = funding;
            p.events = new LopmmEngine.EventSpec[](8);
            for (uint8 i; i < 8; i++) {
                p.events[i] =
                    LopmmEngine.EventSpec(i, keccak256(bytes(q[i])), MON_NOV_9_1200_UTC, operator);
            }
            (engine,) = factory.createSquad(p);
        }
        for (uint8 i; i < 8; i++) {
            if (bytes(registry.eventText(engine, i)).length == 0) {
                registry.setEventText(engine, i, q[i]);
            }
        }
        if (registry.parlaysOf(engine).length == 0) {
            registry.addParlay(engine, 0x09, 3, "Big weekend: 100+ Uniswap projects, 400+ total");
            registry.addParlay(engine, 0x07, 7, "Sponsor rush: Uniswap, 1inch and ENS all busy");
            registry.addParlay(engine, 0xA1, 7, "Hook season: 100+ projects, hooks finalist, win");
            registry.addParlay(engine, 0xC0, 3, "Vertigo run: finalist and a Uniswap prize");
        }
        if (address(hook.poolKeyOf(engine).hooks) == address(0)) {
            hook.registerEngine(IVertigoEngine(engine));
        }
        LopmmEngine squad = LopmmEngine(engine);
        if (squad.venueMode() != 1) squad.setVenue(1, address(hook));
        if (!squad.gradedTargets()) squad.enableGradedTargets();
        vm.stopBroadcast();

        vm.writeJson(vm.toString(engine), path, ".ethMumbai.engine");
    }

    function findSquad(VertigoFactory factory) internal view returns (address) {
        uint256 count = factory.squadCount();
        for (uint256 i; i < count; i++) {
            VertigoFactory.Squad memory squad = factory.squadAt(i);
            if (keccak256(bytes(squad.name)) == keccak256(bytes(NAME))) return squad.engine;
        }
        return address(0);
    }

    /// @dev Ids 0-3 submission counts, 4-5 judging, 6-7 Vertigo's own result, so presets mix
    /// groups.
    function questions() internal pure returns (string[8] memory q) {
        q[0] =
            "ETH Mumbai: the Uniswap Foundation prize track at ETHGlobal Mumbai 2026 receives 100 or more project submissions";
        q[1] =
            "ETH Mumbai: the 1inch prize track at ETHGlobal Mumbai 2026 receives 50 or more project submissions";
        q[2] =
            "ETH Mumbai: the ENS prize track at ETHGlobal Mumbai 2026 receives 75 or more project submissions";
        q[3] = "ETH Mumbai: ETHGlobal Mumbai 2026 receives 400 or more total project submissions";
        q[4] = "ETH Mumbai: ETHGlobal Mumbai 2026 announces 10 or more finalists";
        q[5] =
            "ETH Mumbai: a project built on Uniswap v4 hooks is named an ETHGlobal Mumbai 2026 finalist";
        q[6] = "ETH Mumbai: Vertigo is named an ETHGlobal Mumbai 2026 finalist";
        q[7] = "ETH Mumbai: Vertigo wins a Uniswap Foundation prize at ETHGlobal Mumbai 2026";
    }
}

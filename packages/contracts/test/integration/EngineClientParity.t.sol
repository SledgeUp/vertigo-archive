// SPDX-License-Identifier: LicenseRef-Degensoft-SwapVM-1.1
pragma solidity 0.8.30;

import {stdJson} from "forge-std/StdJson.sol";
import {Aqua} from "aqua/src/Aqua.sol";
import {IAqua} from "aqua/src/interfaces/IAqua.sol";
import {ISwapVM} from "swap-vm/src/interfaces/ISwapVM.sol";
import {AquaSwapVMRouter} from "swap-vm/src/routers/AquaSwapVMRouter.sol";
import {TakerTraitsLib} from "swap-vm/src/libs/TakerTraits.sol";
import {LopmmEngine} from "../../src/engine/LopmmEngine.sol";
import {CapacityGate} from "../../src/identity/CapacityGate.sol";
import {VertigoFactory} from "../../src/squads/VertigoFactory.sol";
import {LopmmPricing as Pricing} from "../../src/lopmm/LopmmPricing.sol";
import {EngineFixture} from "./LopmmEngine.t.sol";

/// @dev Byte parity between @vertigo/protocol-client/engine and the Solidity encoders that the
/// executing engine tests use. Regenerate with `node test/engine-fixture.mjs --write`.
contract EngineClientParityTest is EngineFixture {
    using stdJson for string;

    string internal json;
    address internal fixtureEngine;

    function setUp() public {
        IAqua local = IAqua(address(new Aqua()));
        deploy(
            local,
            new AquaSwapVMRouter(
                address(local), address(0xBEEF), address(this), "Vertigo SwapVM", "1.0.2"
            )
        );
        json = vm.readFile("test/fixtures/engine-client.json");
        fixtureEngine = json.readAddress(".engine");
        // Real engine runtime at the fixture address, so order() embeds that address.
        vm.etch(fixtureEngine, address(engine).code);
    }

    function fixtureVoucher() internal view returns (CapacityGate.CapacityVoucher memory v) {
        v.poolId = json.readBytes32(".voucher.poolId");
        v.humanId = json.readBytes32(".voucher.humanId");
        v.wallet = json.readAddress(".voucher.wallet");
        v.tier = uint8(json.readUint(".voucher.tier"));
        v.epoch = uint64(json.readUint(".voucher.epoch"));
        v.maxSpend = json.readUint(".voucher.maxSpend");
        v.expiresAt = uint64(json.readUint(".voucher.expiresAt"));
        v.nonce = json.readUint(".voucher.nonce");
    }

    function testClientEncodingMatchesSolidityByteForByte() public view {
        ISwapVM.Order memory fixtureOrder = LopmmEngine(fixtureEngine).order();
        assertEq(abi.encode(fixtureOrder), json.readBytes(".encodedOrder"), "order");

        bytes memory auth = abi.encode(fixtureVoucher(), json.readBytes(".signature"));
        assertEq(auth, json.readBytes(".auth"), "auth");

        bytes memory instructionsArgs = abi.encodePacked(
            uint16(json.readUint(".mask")),
            uint8(json.readUint(".side")),
            uint64(json.readUint(".stateVersion")),
            json.readUint(".requestedWad"),
            uint16(auth.length),
            auth
        );
        assertEq(instructionsArgs, json.readBytes(".instructionsArgs"), "instructionsArgs");

        TakerTraitsLib.Args memory args;
        args.isExactIn = false;
        args.isFirstTransferFromTaker = true;
        args.useTransferFromAndAquaPush = true;
        args.threshold = abi.encode(json.readUint(".maxPaymentUsdc"));
        args.deadline = uint40(json.readUint(".deadline"));
        args.instructionsArgs = instructionsArgs;
        bytes memory takerData = TakerTraitsLib.build(args);

        address collateral = json.readAddress(".collateral");
        address positionToken = json.readAddress(".positions");
        uint256 positionId = json.readUint(".positionId");
        assertEq(
            abi.encodeCall(
                ISwapVM.swap, (fixtureOrder, collateral, positionToken, positionId, takerData)
            ),
            json.readBytes(".swapCalldata"),
            "swap"
        );
        assertEq(
            abi.encodeCall(
                ISwapVM.quote, (fixtureOrder, collateral, positionToken, positionId, takerData)
            ),
            json.readBytes(".quoteCalldata"),
            "quote"
        );
        assertEq(abi.encodeCall(LopmmEngine.claim, (positionId)), json.readBytes(".claimCalldata"));
    }

    function testCreateSquadCalldataMatchesSolidity() public view {
        VertigoFactory.CreateParams memory p;
        p.name = json.readString(".squad.name");
        p.ensNode = json.readBytes32(".squad.ensNode");
        p.config = Pricing.Config(
            uint8(json.readUint(".squad.eventCount")),
            uint128(json.readUint(".squad.liquidityWad")),
            uint16(json.readUint(".squad.feeBps")),
            uint64(json.readUint(".squad.floorWad"))
        );
        p.funding = json.readUint(".squad.funding");
        p.events = new LopmmEngine.EventSpec[](2);
        for (uint256 i; i < 2; i++) {
            string memory key = string.concat(".squad.events[", vm.toString(i), "]");
            p.events[i] = LopmmEngine.EventSpec(
                uint8(json.readUint(string.concat(key, ".eventId"))),
                json.readBytes32(string.concat(key, ".criteriaHash")),
                uint64(json.readUint(string.concat(key, ".closesAt"))),
                json.readAddress(string.concat(key, ".resolver"))
            );
        }
        assertEq(
            abi.encodeCall(VertigoFactory.createSquad, (p)), json.readBytes(".createSquadCalldata")
        );
    }
}

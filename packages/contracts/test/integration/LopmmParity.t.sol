// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {LopmmPricing} from "../../src/lopmm/LopmmPricing.sol";
import {LopmmQuoter} from "../../src/lopmm/LopmmQuoter.sol";
import {LopmmEngineLens} from "../../src/lopmm/LopmmEngineLens.sol";

/// @notice 10,000 exact TS/Solidity comparisons, reproducibly generated before tests. Mode 0 is a
/// distribution trade, 1 a proportional order and 2 a graded order (whose feasible maximum is
/// compared too).
contract LopmmParityTest is Test {
    struct Case {
        uint8 mode;
        LopmmPricing.Config config;
        uint16 mask;
        uint128[][] blocks;
        uint256[] target;
        uint8 side;
        uint256 requested;
        bytes32 expectedHash;
        uint256 boundsMax;
    }
    LopmmQuoter private quoter;
    LopmmEngineLens private lens;

    function setUp() public {
        quoter = new LopmmQuoter();
        lens = new LopmmEngineLens();
    }

    function batch(uint256 index) private view {
        string memory suffix = index < 10
            ? string.concat("00", vm.toString(index))
            : string.concat("0", vm.toString(index));
        bytes memory data = vm.readFileBinary(
            string.concat("test/fixtures/generated/lopmm-parity/batch-", suffix, ".bin")
        );
        Case[] memory cases = abi.decode(data, (Case[]));
        assertEq(cases.length, 100, "Regenerate the full 10,000-case fixture set");
        for (uint256 i; i < cases.length; i++) {
            Case memory c = cases[i];
            LopmmPricing.Preview memory actual;
            if (c.mode == 0) {
                actual = quoter.previewDistribution(c.config, c.mask, c.blocks, c.target);
            } else if (c.mode == 1) {
                actual = quoter.previewOrder(c.config, c.mask, c.blocks, c.side, c.requested);
            } else {
                (actual,,) =
                    lens.previewOrder(c.config, c.mask, c.blocks, c.side, c.requested, 0, 0, true);
                LopmmPricing.Bounds memory b = lens.bounds(
                    lens.quote(c.config, c.mask, c.blocks), c.side, c.config.floorWad, true
                );
                assertEq(
                    b.available ? uint256(b.maximumWad) : 0,
                    c.boundsMax,
                    string.concat("Graded bounds case ", vm.toString(index * 100 + i))
                );
            }
            assertEq(
                keccak256(abi.encode(actual)),
                c.expectedHash,
                string.concat("Parity case ", vm.toString(index * 100 + i))
            );
        }
    }

    function testParityBatch000() public view {
        batch(0);
    }

    function testParityBatch001() public view {
        batch(1);
    }

    function testParityBatch002() public view {
        batch(2);
    }

    function testParityBatch003() public view {
        batch(3);
    }

    function testParityBatch004() public view {
        batch(4);
    }

    function testParityBatch005() public view {
        batch(5);
    }

    function testParityBatch006() public view {
        batch(6);
    }

    function testParityBatch007() public view {
        batch(7);
    }

    function testParityBatch008() public view {
        batch(8);
    }

    function testParityBatch009() public view {
        batch(9);
    }

    function testParityBatch010() public view {
        batch(10);
    }

    function testParityBatch011() public view {
        batch(11);
    }

    function testParityBatch012() public view {
        batch(12);
    }

    function testParityBatch013() public view {
        batch(13);
    }

    function testParityBatch014() public view {
        batch(14);
    }

    function testParityBatch015() public view {
        batch(15);
    }

    function testParityBatch016() public view {
        batch(16);
    }

    function testParityBatch017() public view {
        batch(17);
    }

    function testParityBatch018() public view {
        batch(18);
    }

    function testParityBatch019() public view {
        batch(19);
    }

    function testParityBatch020() public view {
        batch(20);
    }

    function testParityBatch021() public view {
        batch(21);
    }

    function testParityBatch022() public view {
        batch(22);
    }

    function testParityBatch023() public view {
        batch(23);
    }

    function testParityBatch024() public view {
        batch(24);
    }

    function testParityBatch025() public view {
        batch(25);
    }

    function testParityBatch026() public view {
        batch(26);
    }

    function testParityBatch027() public view {
        batch(27);
    }

    function testParityBatch028() public view {
        batch(28);
    }

    function testParityBatch029() public view {
        batch(29);
    }

    function testParityBatch030() public view {
        batch(30);
    }

    function testParityBatch031() public view {
        batch(31);
    }

    function testParityBatch032() public view {
        batch(32);
    }

    function testParityBatch033() public view {
        batch(33);
    }

    function testParityBatch034() public view {
        batch(34);
    }

    function testParityBatch035() public view {
        batch(35);
    }

    function testParityBatch036() public view {
        batch(36);
    }

    function testParityBatch037() public view {
        batch(37);
    }

    function testParityBatch038() public view {
        batch(38);
    }

    function testParityBatch039() public view {
        batch(39);
    }

    function testParityBatch040() public view {
        batch(40);
    }

    function testParityBatch041() public view {
        batch(41);
    }

    function testParityBatch042() public view {
        batch(42);
    }

    function testParityBatch043() public view {
        batch(43);
    }

    function testParityBatch044() public view {
        batch(44);
    }

    function testParityBatch045() public view {
        batch(45);
    }

    function testParityBatch046() public view {
        batch(46);
    }

    function testParityBatch047() public view {
        batch(47);
    }

    function testParityBatch048() public view {
        batch(48);
    }

    function testParityBatch049() public view {
        batch(49);
    }

    function testParityBatch050() public view {
        batch(50);
    }

    function testParityBatch051() public view {
        batch(51);
    }

    function testParityBatch052() public view {
        batch(52);
    }

    function testParityBatch053() public view {
        batch(53);
    }

    function testParityBatch054() public view {
        batch(54);
    }

    function testParityBatch055() public view {
        batch(55);
    }

    function testParityBatch056() public view {
        batch(56);
    }

    function testParityBatch057() public view {
        batch(57);
    }

    function testParityBatch058() public view {
        batch(58);
    }

    function testParityBatch059() public view {
        batch(59);
    }

    function testParityBatch060() public view {
        batch(60);
    }

    function testParityBatch061() public view {
        batch(61);
    }

    function testParityBatch062() public view {
        batch(62);
    }

    function testParityBatch063() public view {
        batch(63);
    }

    function testParityBatch064() public view {
        batch(64);
    }

    function testParityBatch065() public view {
        batch(65);
    }

    function testParityBatch066() public view {
        batch(66);
    }

    function testParityBatch067() public view {
        batch(67);
    }

    function testParityBatch068() public view {
        batch(68);
    }

    function testParityBatch069() public view {
        batch(69);
    }

    function testParityBatch070() public view {
        batch(70);
    }

    function testParityBatch071() public view {
        batch(71);
    }

    function testParityBatch072() public view {
        batch(72);
    }

    function testParityBatch073() public view {
        batch(73);
    }

    function testParityBatch074() public view {
        batch(74);
    }

    function testParityBatch075() public view {
        batch(75);
    }

    function testParityBatch076() public view {
        batch(76);
    }

    function testParityBatch077() public view {
        batch(77);
    }

    function testParityBatch078() public view {
        batch(78);
    }

    function testParityBatch079() public view {
        batch(79);
    }

    function testParityBatch080() public view {
        batch(80);
    }

    function testParityBatch081() public view {
        batch(81);
    }

    function testParityBatch082() public view {
        batch(82);
    }

    function testParityBatch083() public view {
        batch(83);
    }

    function testParityBatch084() public view {
        batch(84);
    }

    function testParityBatch085() public view {
        batch(85);
    }

    function testParityBatch086() public view {
        batch(86);
    }

    function testParityBatch087() public view {
        batch(87);
    }

    function testParityBatch088() public view {
        batch(88);
    }

    function testParityBatch089() public view {
        batch(89);
    }

    function testParityBatch090() public view {
        batch(90);
    }

    function testParityBatch091() public view {
        batch(91);
    }

    function testParityBatch092() public view {
        batch(92);
    }

    function testParityBatch093() public view {
        batch(93);
    }

    function testParityBatch094() public view {
        batch(94);
    }

    function testParityBatch095() public view {
        batch(95);
    }

    function testParityBatch096() public view {
        batch(96);
    }

    function testParityBatch097() public view {
        batch(97);
    }

    function testParityBatch098() public view {
        batch(98);
    }

    function testParityBatch099() public view {
        batch(99);
    }
}

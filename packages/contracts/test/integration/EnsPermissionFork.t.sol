// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;
import {Test} from "forge-std/Test.sol";

interface IEnsPermissionResolver {
    function grantSetterRoles(bytes calldata setter, address account) external returns (bool);
    function revokeRoles(uint256 resource, uint256 roles, address account) external returns (bool);
    function grantRootRoles(uint256 roles, address account) external returns (bool);
    function setText(bytes calldata name, string calldata key, string calldata value) external;
    function roles(uint256 resource, address account) external view returns (uint256);
    function hasRoles(uint256 resource, uint256 role, address account) external view returns (bool);
    function resolve(bytes calldata name, bytes calldata data) external view returns (bytes memory);
}

/// Real Sepolia resolver in an isolated fork. Impersonation is test-only; never broadcasts.
contract EnsPermissionForkTest is Test {
    IEnsPermissionResolver resolver =
        IEnsPermissionResolver(0xFb1dbd6d6a93cB1724909D4C8A2370FfbfA91ed6);
    address owner = 0x034501cA001DcD286D9705AdaFbA21416c7734A0;
    address delegate = address(0xBEEF);
    bytes name = hex"066d756d626169137665727469676f2d6d756d6261692d323032360365746800";
    string key = "org.vertigo.evidence";
    uint256 role = 1 << 4;

    function setUp() public {
        string memory rpc = vm.envOr("SEPOLIA_RPC", string(""));
        if (bytes(rpc).length == 0) vm.skip(true);
        vm.createSelectFork(rpc, vm.envOr("ENS_FORK_BLOCK", uint256(12_071_003)));
    }

    function testGrantWriteRevokeAndRejectedWrites() public {
        uint256 resource = uint256(keccak256(bytes(key)));
        bytes memory setter = abi.encodeCall(resolver.setText, (name, key, "delegate proof"));
        vm.prank(delegate);
        vm.expectRevert();
        resolver.setText(name, key, "before grant");
        vm.prank(delegate);
        vm.expectRevert();
        resolver.grantSetterRoles(setter, address(0xCAFE));
        vm.prank(owner);
        resolver.grantSetterRoles(setter, delegate);
        assertTrue(resolver.hasRoles(resource, role, delegate));
        assertEq(resolver.roles(0, delegate) & role, 0);
        vm.prank(delegate);
        resolver.setText(name, key, "delegate proof");
        bytes memory result = resolver.resolve(
            name, abi.encodeWithSignature("text(bytes32,string)", bytes32(0), key)
        );
        assertEq(abi.decode(result, (string)), "delegate proof");
        vm.prank(delegate);
        vm.expectRevert();
        resolver.setText(name, "org.vertigo.chain", "wrong key");
        vm.prank(owner);
        resolver.revokeRoles(resource, role, delegate);
        assertFalse(resolver.hasRoles(resource, role, delegate));
        vm.prank(delegate);
        vm.expectRevert();
        resolver.setText(name, key, "after revoke");
        result = resolver.resolve(
            name, abi.encodeWithSignature("text(bytes32,string)", bytes32(0), key)
        );
        assertEq(abi.decode(result, (string)), "delegate proof");
    }

    function testOutcomeGrantIsNotIsolatedToOneEventName() public {
        bytes memory event1 = abi.encodePacked(hex"066576656e7431", name);
        bytes memory event2 = abi.encodePacked(hex"066576656e7432", name);
        string memory outcomeKey = "org.vertigo.outcome";
        vm.prank(owner);
        resolver.grantSetterRoles(
            abi.encodeCall(resolver.setText, (event1, outcomeKey, "")), delegate
        );
        vm.startPrank(delegate);
        resolver.setText(event1, outcomeKey, "event one");
        // The same grant authorizes the other event: names are not part of the role resource.
        resolver.setText(event2, outcomeKey, "event two");
        vm.expectRevert();
        resolver.setText(event2, "org.vertigo.chain", "wrong key");
        vm.stopPrank();
        assertEq(
            abi.decode(
                resolver.resolve(
                    event1, abi.encodeWithSignature("text(bytes32,string)", bytes32(0), outcomeKey)
                ),
                (string)
            ),
            "event one"
        );
        assertEq(
            abi.decode(
                resolver.resolve(
                    event2, abi.encodeWithSignature("text(bytes32,string)", bytes32(0), outcomeKey)
                ),
                (string)
            ),
            "event two"
        );
    }

    function testScopedRevocationDoesNotRemoveBroaderRootAccess() public {
        uint256 resource = uint256(keccak256(bytes(key)));
        vm.startPrank(owner);
        resolver.grantRootRoles(role, delegate);
        resolver.grantSetterRoles(abi.encodeCall(resolver.setText, (name, key, "")), delegate);
        resolver.revokeRoles(resource, role, delegate);
        vm.stopPrank();
        assertEq(resolver.roles(resource, delegate) & role, 0);
        assertTrue(resolver.hasRoles(resource, role, delegate));
    }
}

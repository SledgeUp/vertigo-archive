// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @notice Strict parsers for the ENS outcome records and DNS-encoded name hashing.
/// @dev Mirrors packages/ens/src/outcomes.ts. Every accepted string has exactly one encoding, so
/// the payload hash the proposer signs is unambiguous.
///   org.vertigo.outcome:           v1;engine=<0x lowercase>;event=<0-7>;outcome=YES|NO;evidence=<uri>
///   org.vertigo.outcome.signature: v1;deadline=<canonical uint64>;signature=<0x lowercase hex>
library EnsOutcomeCodec {
    uint256 internal constant MAX_PAYLOAD = 256;
    uint256 internal constant MAX_SIGNATURE_RECORD = 1024;

    error MalformedName();
    error MalformedRecord();
    error WrongTarget();

    /// @notice ENS namehash of a DNS wire-format name (length-prefixed labels, zero terminator).
    function namehash(bytes memory name) internal pure returns (bytes32 node) {
        uint256[] memory starts = new uint256[](name.length);
        uint256 count;
        uint256 i;
        while (true) {
            if (i >= name.length) revert MalformedName();
            uint256 len = uint8(name[i]);
            if (len == 0) break;
            if (len > 63 || i + 1 + len >= name.length) revert MalformedName();
            starts[count++] = i;
            i += 1 + len;
        }
        if (i != name.length - 1 || count == 0) revert MalformedName();
        while (count > 0) {
            uint256 start = starts[--count];
            uint256 len = uint8(name[start]);
            bytes32 label;
            assembly ("memory-safe") {
                label := keccak256(add(add(name, 0x21), start), len)
            }
            node = keccak256(abi.encodePacked(node, label));
        }
    }

    function parseOutcome(string memory record, address engine, uint8 eventId)
        internal
        pure
        returns (uint8 outcome, string memory evidence)
    {
        bytes memory s = bytes(record);
        if (s.length == 0 || s.length > MAX_PAYLOAD) revert MalformedRecord();
        uint256 i = _expect(s, 0, "v1;engine=0x");
        uint160 parsed;
        for (uint256 end = i + 40; i < end; i++) {
            parsed = (parsed << 4) | uint160(_lowerHex(s, i));
        }
        if (parsed == 0) revert MalformedRecord();
        i = _expect(s, i, ";event=");
        if (i >= s.length || s[i] < "0" || s[i] > "7") revert MalformedRecord();
        uint8 id = uint8(s[i]) - 0x30;
        i = _expect(s, i + 1, ";outcome=");
        if (_startsWith(s, i, "YES")) {
            (outcome, i) = (1, i + 3);
        } else if (_startsWith(s, i, "NO")) {
            (outcome, i) = (0, i + 2);
        } else {
            revert MalformedRecord();
        }
        i = _expect(s, i, ";evidence=");
        uint256 begin = i;
        if (_startsWith(s, i, "https://")) i += 8;
        else if (_startsWith(s, i, "ipfs://")) i += 7;
        else if (_startsWith(s, i, "ar://")) i += 5;
        else revert MalformedRecord();
        if (i >= s.length) revert MalformedRecord();
        for (uint256 j = i; j < s.length; j++) {
            bytes1 c = s[j];
            if (c < 0x21 || c > 0x7e || c == ";") revert MalformedRecord();
        }
        if (address(parsed) != engine || id != eventId) revert WrongTarget();
        evidence = _slice(s, begin, s.length);
    }

    function parseSignature(string memory record)
        internal
        pure
        returns (uint64 deadline, bytes memory signature)
    {
        bytes memory s = bytes(record);
        if (s.length == 0 || s.length > MAX_SIGNATURE_RECORD) revert MalformedRecord();
        uint256 i = _expect(s, 0, "v1;deadline=");
        uint256 begin = i;
        uint256 value;
        while (i < s.length && s[i] >= "0" && s[i] <= "9") {
            value = value * 10 + (uint8(s[i]) - 0x30);
            if (value > type(uint64).max) revert MalformedRecord();
            i++;
        }
        // Canonical decimal: at least one digit, no leading zero.
        if (i == begin || (s[begin] == "0" && i - begin > 1)) revert MalformedRecord();
        deadline = uint64(value);
        i = _expect(s, i, ";signature=0x");
        uint256 hexLen = s.length - i;
        if (hexLen == 0 || hexLen % 2 != 0) revert MalformedRecord();
        signature = new bytes(hexLen / 2);
        for (uint256 k; k < signature.length; k++) {
            signature[k] = bytes1((_lowerHex(s, i + 2 * k) << 4) | _lowerHex(s, i + 2 * k + 1));
        }
    }

    function _expect(bytes memory s, uint256 i, bytes memory literal)
        private
        pure
        returns (uint256)
    {
        if (!_startsWith(s, i, literal)) revert MalformedRecord();
        return i + literal.length;
    }

    function _startsWith(bytes memory s, uint256 i, bytes memory literal)
        private
        pure
        returns (bool)
    {
        if (i + literal.length > s.length) return false;
        for (uint256 k; k < literal.length; k++) {
            if (s[i + k] != literal[k]) return false;
        }
        return true;
    }

    function _lowerHex(bytes memory s, uint256 i) private pure returns (uint8) {
        if (i >= s.length) revert MalformedRecord();
        uint8 c = uint8(s[i]);
        if (c >= 0x30 && c <= 0x39) return c - 0x30;
        if (c >= 0x61 && c <= 0x66) return c - 0x57;
        revert MalformedRecord();
    }

    function _slice(bytes memory s, uint256 from, uint256 to) private pure returns (string memory) {
        bytes memory out = new bytes(to - from);
        for (uint256 k; k < out.length; k++) {
            out[k] = s[from + k];
        }
        return string(out);
    }
}

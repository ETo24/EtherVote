// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @dev TESTS ONLY, never deployed. Mimics a smart-account wallet (e.g. MetaMask's EIP-7702
///      DelegationManager): the transaction goes to this contract, which then calls EtherVote,
///      so the transaction's `to` is not the EtherVote address.
contract TestForwarder {
    function forward(address target, bytes calldata data) external returns (bytes memory) {
        (bool ok, bytes memory ret) = target.call(data);
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
        return ret;
    }
}

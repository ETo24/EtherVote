require("@nomicfoundation/hardhat-toolbox");
const { subtask } = require("hardhat/config");
const { TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD } = require("hardhat/builtin-tasks/task-names");
const path = require("path");

// Use the solc-js (WebAssembly) compiler from npm instead of downloading a native binary.
// This keeps compilation working in locked-down CI / cloud environments.
subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD, async (args, hre, runSuper) => {
  if (args.solcVersion === "0.8.24") {
    const compilerPath = path.join(__dirname, "node_modules", "solc", "soljson.js");
    return { compilerPath, isSolcJs: true, version: args.solcVersion, longVersion: "0.8.24+commit.e11b9ed9" };
  }
  return runSuper();
});

// Compiler settings mirror what the deployment guide tells you to select in Remix:
// Solidity 0.8.24, optimizer enabled with 200 runs, EVM version "cancun".
module.exports = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: { enabled: true, runs: 200 },
      evmVersion: "cancun",
    },
  },
  networks: {
    // Local chain for tests. HH_INTERVAL_MINING=1 makes `npx hardhat node` also mine a block every
    // second (like a real network) so "wait for N confirmations" works in browser end-to-end tests.
    hardhat: process.env.HH_INTERVAL_MINING
      ? { chainId: 31337, mining: { auto: true, interval: 1000 } }
      : { chainId: 31337 },
  },
  mocha: { timeout: 60000 },
};

// LOCAL TESTING ONLY: deploys to a local Hardhat node for automated end-to-end tests.
// Real deployments use Remix + MetaMask (docs/DEPLOYMENT.md); this script is never used for Sepolia.
const { ethers, network } = require("hardhat");

async function main() {
  if (Number((await ethers.provider.getNetwork()).chainId) !== 31337) throw new Error("deploy-local.js is for the local Hardhat network only");
  const [owner] = await ethers.getSigners();
  const c = await (await ethers.getContractFactory("EtherVote")).deploy(owner.address);
  const r = await c.deploymentTransaction().wait();
  console.log(JSON.stringify({ address: await c.getAddress(), block: r.blockNumber, owner: owner.address }));
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});

// Copies the compiled ABI into the backend and both front-end apps so all parts of
// EtherVote use exactly the same contract interface. Run after `npx hardhat compile`.
// CI runs this and fails if the committed copies are out of date.
const fs = require("fs");
const path = require("path");

const artifact = require("../artifacts/contracts/EtherVote.sol/EtherVote.json");
const json = JSON.stringify(artifact.abi, null, 2) + "\n";
const root = path.join(__dirname, "..", "..");
const targets = [
  "contracts/abi/EtherVote.abi.json",
  "backend/src/abi/EtherVote.abi.json",
  "voter-app/src/abi/EtherVote.abi.json",
  "admin-app/src/abi/EtherVote.abi.json",
];
for (const t of targets) {
  const p = path.join(root, t);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, json);
  console.log("wrote", t);
}

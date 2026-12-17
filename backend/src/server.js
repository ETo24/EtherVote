// Local / container entry point. On Vercel, api/index.js is used instead.
import "./config/loadEnv.js";
import { config } from "./config/env.js";
import app from "./app.js";

app.listen(config.port, () => {
  console.log(`EtherVote API listening on :${config.port} (chain ${config.chainId}, contract ${config.contractAddress || "not set"})`);
});

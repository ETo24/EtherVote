// Loads backend/.env for local runs (Node 20.12+ built-in). Vercel injects env vars directly.
import { existsSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { reloadConfig } from "./env.js";

const file = join(dirname(fileURLToPath(import.meta.url)), "..", "..", ".env");
if (existsSync(file) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(file);
  reloadConfig();
}

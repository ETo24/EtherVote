/**
 * Browser end-to-end test of BOTH apps against a local Hardhat node, the real backend and MongoDB.
 *
 * MetaMask cannot run headless, so a minimal EIP-1193 provider is injected as window.ethereum.
 * It forwards every request to the local Hardhat node, whose built-in development accounts sign
 * (eth_sendTransaction / personal_sign). The apps' code paths are exactly the ones used with MetaMask.
 *
 * Usage (see docs/TESTING.md):  node e2e/browser-e2e.mjs
 * Env: ADMIN_URL (http://localhost:5174), VOTER_URL (http://localhost:5173), RPC (http://127.0.0.1:8545), SHOTS (dir)
 */
import { createRequire } from "node:module";
// Resolved via require so a globally installed Playwright (NODE_PATH) also works.
const { chromium } = createRequire(import.meta.url)("playwright");
import assert from "node:assert/strict";

const ADMIN = process.env.ADMIN_URL || "http://localhost:5174";
const VOTER = process.env.VOTER_URL || "http://localhost:5173";
const RPC = process.env.RPC || "http://127.0.0.1:8545";
const SHOTS = process.env.SHOTS || "docs/screenshots";
const ACCOUNTS = {
  owner: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
  voter1: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
  voter2: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
};

function injectWallet({ account, rpc }) {
  let id = 0;
  const call = async (method, params = []) => {
    const res = await fetch(rpc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) });
    const j = await res.json();
    if (j.error) {
      const e = new Error(j.error.message);
      e.code = j.error.code;
      e.data = j.error.data;
      throw e;
    }
    return j.result;
  };
  window.ethereum = {
    isMetaMask: true,
    on() {},
    removeListener() {},
    async request({ method, params }) {
      if (method === "eth_requestAccounts" || method === "eth_accounts") return [account];
      if (method === "wallet_switchEthereumChain" || method === "wallet_addEthereumChain") return null;
      if (method === "eth_sendTransaction") params = [{ ...params[0], from: account }];
      return call(method, params);
    },
  };
}

const log = (...a) => console.log("•", ...a);

async function newPage(browser, account, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, timezoneId: "Asia/Kuala_Lumpur", ...opts });
  await ctx.addInitScript(injectWallet, { account, rpc: RPC });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.error("PAGE ERROR:", e.message));
  return page;
}

async function finishTxModal(page) {
  const close = page.locator("button.btn-primary", { hasText: /^Close$/ });
  await close.waitFor({ timeout: 120_000 });
  const errors = await page.locator("li .text-red-700").allTextContents();
  assert.equal(errors.length, 0, `transaction step failed: ${errors.join("; ")}`);
  await close.click();
}

async function confirmAction(page, name) {
  await page.getByRole("button", { name, exact: true }).first().click();
  await page.getByRole("button", { name: "Continue to MetaMask" }).click();
  await finishTxModal(page);
}

function localInput(date) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(date);
  const o = Object.fromEntries(p.map((x) => [x.type, x.value]));
  return `${o.year}-${o.month}-${o.day}T${o.hour}:${o.minute}`;
}

const browser = await chromium.launch();
try {
  // ---------------------------------------------------------------- admin sign-in
  const admin = await newPage(browser, ACCOUNTS.owner);
  await admin.goto(ADMIN);
  await admin.screenshot({ path: `${SHOTS}/admin-signin.png` });
  await admin.getByRole("button", { name: "Sign in with wallet" }).click();
  await admin.getByRole("heading", { name: "Dashboard" }).waitFor();
  log("admin signed in with wallet signature");

  // ---------------------------------------------------------------- create election
  await admin.goto(`${ADMIN}/elections/new`);
  await admin.getByLabel("Title", { exact: true }).fill("Student Representative Council 2026");
  await admin.getByLabel("Description", { exact: true }).fill("Election of the SRC president for the 2026/2027 session.");
  await admin.getByLabel("Category", { exact: true }).fill("Student council");
  await admin.getByLabel("Time zone").selectOption("Asia/Kuala_Lumpur");
  const now = Date.now();
  await admin.getByLabel(/^Start/).fill(localInput(new Date(now - 5 * 60_000)));
  await admin.getByLabel(/^End/).fill(localInput(new Date(now + 3 * 3600_000)));
  await admin.getByPlaceholder("Candidate 1 name").fill("Aisyah Rahman");
  await admin.getByPlaceholder("Candidate 2 name").fill("Daniel Tan");
  await admin.getByRole("button", { name: "+ Add candidate" }).click();
  await admin.getByPlaceholder("Candidate 3 name").fill("Priya Nair");
  await admin.getByRole("button", { name: "Use election window" }).click();
  await admin.screenshot({ path: `${SHOTS}/admin-create-election.png`, fullPage: true });
  await admin.getByRole("button", { name: /Create election \(5 transactions\)/ }).click();
  await admin.locator("button.btn-primary", { hasText: /^Close$/ }).waitFor({ timeout: 180_000 });
  await admin.screenshot({ path: `${SHOTS}/admin-tx-progress.png` });
  await finishTxModal(admin);
  await admin.waitForURL(/\/elections\/\d+/);
  const EID = admin.url().match(/elections\/(\d+)/)[1];
  log(`election #${EID} with 3 candidates and 1 session created on-chain`);

  // ---------------------------------------------------------------- lifecycle
  await confirmAction(admin, "Schedule (lock configuration)");
  await confirmAction(admin, "Open election");
  await admin.getByRole("tab", { name: "Voting sessions" }).click();
  await confirmAction(admin, "Schedule");
  await confirmAction(admin, "Open");
  await admin.getByRole("button", { name: "Refresh" }).first().click();
  await admin.getByText("OPEN", { exact: true }).first().waitFor();
  await admin.screenshot({ path: `${SHOTS}/admin-sessions.png`, fullPage: true });
  log("election and session opened");

  // ---------------------------------------------------------------- voters
  for (const [who, name] of [["voter1", "Aisyah Rahman"], ["voter2", "Daniel Tan"]]) {
    const v = await newPage(browser, ACCOUNTS[who]);
    await v.goto(`${VOTER}/elections/${EID}`);
    await v.getByText("is eligible to vote").waitFor({ timeout: 30_000 });
    await v.getByRole("radio", { name: new RegExp(name) }).check();
    await v.getByRole("button", { name: "Review vote" }).click();
    if (who === "voter1") await v.screenshot({ path: `${SHOTS}/voter-confirm.png` });
    await v.getByRole("button", { name: "Confirm and open MetaMask" }).click();
    await v.getByText(/Your vote is confirmed on/).waitFor({ timeout: 120_000 });
    const verified = await v.getByText("Confirmed on-chain and verified by EtherVote").count();
    assert.equal(verified, 1, "backend verification shown");
    if (who === "voter1") {
      await v.screenshot({ path: `${SHOTS}/voter-vote-confirmed.png`, fullPage: true });
      // A second attempt is blocked by the contract (canVote reports already voted)
      await v.reload();
      await v.getByText("already voted in this election").waitFor({ timeout: 30_000 });
      await v.goto(`${VOTER}/history`);
      await v.getByText("Student Representative Council 2026").first().waitFor();
      await v.screenshot({ path: `${SHOTS}/voter-history.png`, fullPage: true });
      await v.goto(VOTER);
      await v.getByText("Current voting").waitFor();
      await v.screenshot({ path: `${SHOTS}/voter-home.png`, fullPage: true });
    }
    await v.context().close();
    log(`${who} voted for ${name}; confirmed on-chain and verified by backend`);
  }

  // mobile layout check
  const m = await newPage(browser, ACCOUNTS.voter2, { viewport: { width: 390, height: 844 }, isMobile: true });
  await m.goto(`${VOTER}/elections/${EID}`);
  await m.getByText("Results").first().waitFor();
  await m.screenshot({ path: `${SHOTS}/voter-mobile.png`, fullPage: true });
  await m.context().close();

  // ---------------------------------------------------------------- integrity commitment
  await admin.goto(`${ADMIN}/elections/${EID}?tab=integrity`);
  await admin.getByRole("button", { name: "Prepare commitment" }).click();
  await admin.getByText("recomputed in this browser matches").waitFor({ timeout: 60_000 });
  await admin.screenshot({ path: `${SHOTS}/admin-commitment-review.png` });
  await admin.getByRole("button", { name: "Sign in MetaMask and anchor" }).click();
  await finishTxModal(admin);
  await admin.getByRole("button", { name: "Verify", exact: true }).first().click();
  await admin.getByText("INTEGRITY VERIFIED").first().waitFor({ timeout: 60_000 });
  await admin.screenshot({ path: `${SHOTS}/admin-integrity-verified.png`, fullPage: true });
  log("SHA-256 commitment anchored; verification = INTEGRITY_VERIFIED");

  // ---------------------------------------------------------------- tampering simulation
  await admin.goto(`${ADMIN}/simulation?electionId=${EID}`);
  await admin.getByRole("button", { name: "Create isolated copy" }).click();
  await admin.waitForURL(/\/simulation\/[0-9a-f]{24}/);
  await admin.getByRole("button", { name: "Verify now" }).click();
  await admin.getByText("INTEGRITY VERIFIED").first().waitFor();
  await admin.getByLabel("Field").selectOption("candidateId");
  await admin.getByLabel("New value").fill("2");
  await admin.getByRole("button", { name: "Modify field" }).click();
  await admin.getByText(/record 0\.candidateId/).waitFor();
  await admin.getByRole("button", { name: "Verify now" }).click();
  await admin.getByText("TAMPERING DETECTED").first().waitFor();
  await admin.getByRole("cell", { name: "candidateId" }).first().waitFor();
  await admin.screenshot({ path: `${SHOTS}/admin-tampering-detected.png`, fullPage: true });
  log("simulated tampering: verification = TAMPERING_DETECTED with field-level discrepancy");

  // ---------------------------------------------------------------- monitoring pages
  await admin.goto(`${ADMIN}/integrity`);
  await admin.getByText("TAMPERING DETECTED").first().waitFor();
  await admin.screenshot({ path: `${SHOTS}/admin-integrity-monitor.png`, fullPage: true });
  await admin.goto(ADMIN);
  await admin.getByText("Elections by status").waitFor();
  await admin.screenshot({ path: `${SHOTS}/admin-dashboard.png`, fullPage: true });
  await admin.goto(`${ADMIN}/elections/${EID}?tab=results`);
  await admin.getByText("Votes by candidate").waitFor();
  await admin.screenshot({ path: `${SHOTS}/admin-results.png`, fullPage: true });

  // ---------------------------------------------------------------- non-admin cannot sign in
  const intruder = await newPage(browser, ACCOUNTS.voter1);
  await intruder.goto(ADMIN);
  await intruder.getByRole("button", { name: "Sign in with wallet" }).click();
  await intruder.getByText("not an administrator").waitFor();
  log("non-admin wallet refused by the admin app");
  console.log("\nBROWSER E2E PASSED");
} finally {
  await browser.close();
}

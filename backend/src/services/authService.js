/**
 * Wallet-based administrator authentication (Sign-In With Ethereum, EIP-4361 message format).
 * No passwords, no JWT. Flow:
 *   1. GET  /api/auth/nonce          -> single-use random nonce, valid 5 minutes
 *   2. Admin signs the EIP-4361 message in MetaMask (personal_sign)
 *   3. POST /api/auth/login          -> backend recovers the signer, checks domain, chain id,
 *                                       nonce (atomically consumed), issued/expiry times, and
 *                                       isAdmin(address) ON THE CONTRACT; then issues an opaque
 *                                       random session token (only its SHA-256 is stored)
 *   4. Every admin request re-checks isAdmin on-chain (cached 30 s), so removing an admin on-chain
 *      revokes API access as well.
 */
import { randomBytes, createHash } from "crypto";
import { getAddress, verifyMessage } from "ethers";
import { config } from "../config/env.js";
import { chain } from "../config/chain.js";
import { AdminSession, AuthNonce } from "../models/index.js";
import { badRequest, forbidden, unauthorized } from "../utils/errors.js";

const sha = (s) => createHash("sha256").update(s).digest("hex");

export async function issueNonce() {
  const nonce = randomBytes(16).toString("hex");
  const expiresAt = new Date(Date.now() + config.nonceTtlMinutes * 60_000);
  await AuthNonce.create({ nonce, expiresAt });
  return { nonce, expiresAt, chainId: config.chainId, domains: config.siweDomains };
}

export function parseSiweMessage(message) {
  if (typeof message !== "string" || message.length > 2000) throw badRequest("Invalid sign-in message");
  const lines = message.split("\n");
  const m = /^(.+) wants you to sign in with your Ethereum account:$/.exec(lines[0] || "");
  if (!m) throw badRequest("Malformed sign-in message (header)");
  const field = (name) => {
    const line = lines.find((l) => l.startsWith(name + ": "));
    return line ? line.slice(name.length + 2).trim() : null;
  };
  let address;
  try {
    address = getAddress((lines[1] || "").trim());
  } catch {
    throw badRequest("Malformed sign-in message (address)");
  }
  return {
    domain: m[1].trim(),
    address,
    uri: field("URI"),
    version: field("Version"),
    chainId: Number(field("Chain ID")),
    nonce: field("Nonce"),
    issuedAt: field("Issued At"),
    expirationTime: field("Expiration Time"),
  };
}

const adminCache = new Map();
export async function isAdminOnChain(address) {
  const key = address.toLowerCase();
  const hit = adminCache.get(key);
  if (hit && Date.now() - hit.at < 30_000) return hit.value;
  const value = await chain().contract.isAdmin(address);
  adminCache.set(key, { value, at: Date.now() });
  return value;
}
export function clearAdminCache() {
  adminCache.clear();
}
export async function revokeSessionsOf(address) {
  await AdminSession.updateMany({ address: address.toLowerCase(), revoked: false }, { $set: { revoked: true } });
}

export async function login({ message, signature, userAgent }) {
  if (typeof signature !== "string" || !/^0x[0-9a-fA-F]{130}$/.test(signature)) throw badRequest("Invalid signature format");
  const msg = parseSiweMessage(message);
  if (!config.siweDomains.includes(msg.domain)) throw unauthorized(`Sign-in domain "${msg.domain}" is not allowed`);
  if (msg.version !== "1") throw badRequest("Unsupported message version");
  if (msg.chainId !== config.chainId) throw unauthorized(`Wrong chain id (expected ${config.chainId})`);
  const now = Date.now();
  const issued = Date.parse(msg.issuedAt || "");
  const expires = Date.parse(msg.expirationTime || "");
  if (!Number.isFinite(issued) || issued > now + 60_000 || now - issued > config.nonceTtlMinutes * 60_000)
    throw unauthorized("Sign-in message is too old or not yet valid");
  if (!Number.isFinite(expires) || expires <= now) throw unauthorized("Sign-in message has expired");

  let recovered;
  try {
    recovered = verifyMessage(message, signature);
  } catch {
    throw unauthorized("Signature could not be verified");
  }
  if (recovered.toLowerCase() !== msg.address.toLowerCase()) throw unauthorized("Signature does not match the address");

  // Consume the nonce atomically: a replayed signature finds it already used.
  const nonceDoc = await AuthNonce.findOneAndUpdate(
    { nonce: String(msg.nonce), used: false, expiresAt: { $gt: new Date() } },
    { $set: { used: true } }
  );
  if (!nonceDoc) throw unauthorized("Nonce is invalid, expired or already used");

  clearAdminCache();
  if (!(await isAdminOnChain(msg.address))) throw forbidden("This wallet is not an administrator on the EtherVote contract");

  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(now + config.sessionTtlMinutes * 60_000);
  await AdminSession.create({ tokenHash: sha(token), address: msg.address.toLowerCase(), expiresAt, userAgent: String(userAgent || "").slice(0, 200) });
  return { token, address: msg.address, expiresAt };
}

export async function resolveSession(token) {
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const s = await AdminSession.findOne({ tokenHash: sha(token), revoked: false, expiresAt: { $gt: new Date() } }).lean();
  return s;
}

export async function logout(token) {
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return;
  await AdminSession.updateOne({ tokenHash: sha(token) }, { $set: { revoked: true } });
}

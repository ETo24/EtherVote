// Helpers for converting ethers values into plain JSON-safe values.
export const num = (v) => (v === null || v === undefined ? v : Number(v));
export const lower = (v) => (v ? String(v).toLowerCase() : v);
export const toDate = (unixSeconds) => (unixSeconds ? new Date(Number(unixSeconds) * 1000) : null);

export function plainArgs(fragment, args) {
  const out = {};
  fragment.inputs.forEach((input, i) => {
    const v = args[i];
    out[input.name] = typeof v === "bigint" ? v.toString() : typeof v === "string" ? v.toLowerCase() : v;
  });
  return out;
}

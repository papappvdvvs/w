import { tokenInfo, collectionStats, fail } from './_chain.js';

export default async function handler(req, res) {
  const out = { ok: true };
  const errors = [];

  try {
    Object.assign(out, await tokenInfo());
  } catch (e) {
    errors.push(e.message);
  }

  try {
    const s = await collectionStats();
    if (s) for (const [k, v] of Object.entries(s)) if (v != null) out[k] = v;
  } catch (e) {
    errors.push(e.message);
  }

  if (out.floor == null && out.supply == null) {
    return fail(res, 502, 'No on-chain source reachable', { errors });
  }

  if (out.owners != null && out.supply) {
    out.ownerRatio = +((out.owners / out.supply) * 100).toFixed(1);
  }

  if (errors.length) out.partial = errors;

  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');
  res.status(200).json(out);
}

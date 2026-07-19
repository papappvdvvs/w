/**
 * Gemeinsame On-Chain-Schicht. Kein Demo-Fallback: was nicht von der Chain
 * kommt, wird als Fehler gemeldet statt erfunden.
 */

export const CFG = {
  slug: process.env.COLLECTION_SLUG || 'py0py0py0py0',
  contract: (process.env.COLLECTION_CONTRACT || '0x6bd4d575f3b832d19d1acd48dc17de4a821e6ff3').toLowerCase(),
  chain: process.env.OPENSEA_CHAIN || 'robinhood',
  blockscout: process.env.BLOCKSCOUT_BASE || 'https://robinhoodchain.blockscout.com',
  maxPages: Number(process.env.MAX_PAGES || 12),
};

export const ADDR_RE = /^0x[a-fA-F0-9]{40}$/;

export async function timed(url, opts = {}, ms = 9000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { ...opts, signal: ctrl.signal });
    return r;
  } finally {
    clearTimeout(t);
  }
}

/* ─────────────────────────────────────────────────────────────
 * ACHTUNG: Key fest im Code. Er landet damit in der Git-History
 * und in jedem Fork. Env-Var hat Vorrang — sobald OPENSEA_API_KEY
 * in Vercel gesetzt ist, wird die Konstante ignoriert.
 * Diese Datei liegt unter /api und wird NICHT an den Browser
 * ausgeliefert. Niemals nach /public kopieren.
 * ───────────────────────────────────────────────────────────── */
const OPENSEA_KEY_FALLBACK = 'd343299004f44ec59fbdcde75e841fd2';

export function apiKey() {
  return process.env.OPENSEA_API_KEY || OPENSEA_KEY_FALLBACK;
}

export function hasKey() {
  return Boolean(apiKey());
}

/* ── Blockscout: keyless Basisdaten ───────────────────────── */

export async function tokenInfo() {
  const r = await timed(`${CFG.blockscout}/api/v2/tokens/${CFG.contract}`);
  if (!r.ok) throw new Error(`blockscout token ${r.status}`);
  const j = await r.json();
  return {
    name: j.name || null,
    symbol: j.symbol || null,
    supply: j.total_supply ? Number(j.total_supply) : null,
    owners: j.holders ? Number(j.holders) : null,
  };
}

export async function holdings(address) {
  const url = `${CFG.blockscout}/api/v2/addresses/${address}/nft?type=ERC-721`;
  const r = await timed(url);
  if (!r.ok) throw new Error(`blockscout nft ${r.status}`);
  const j = await r.json();
  return (j.items || [])
    .filter((i) => (i.token?.address || '').toLowerCase() === CFG.contract)
    .map((i) => String(i.id));
}

/* ── OpenSea: Verkaufsevents mit Preis ────────────────────── */

export async function sales(sinceSec) {
  if (!hasKey()) {
    const e = new Error('OPENSEA_API_KEY missing — no price source, cost basis cannot be derived');
    e.code = 'NO_PRICE_SOURCE';
    throw e;
  }

  const key = apiKey();
  const out = [];
  let cursor = null;

  for (let p = 0; p < CFG.maxPages; p++) {
    const u = new URL(`https://api.opensea.io/api/v2/events/collection/${CFG.slug}`);
    u.searchParams.set('event_type', 'sale');
    u.searchParams.set('limit', '50');
    if (sinceSec) u.searchParams.set('after', String(sinceSec));
    if (cursor) u.searchParams.set('next', cursor);

    const r = await timed(u, { headers: { 'x-api-key': key, accept: 'application/json' } });
    if (r.status === 401 || r.status === 403) throw new Error('OpenSea rejected the API key');
    if (!r.ok) throw new Error(`opensea events ${r.status}`);

    const j = await r.json();
    for (const e of j.asset_events || []) {
      const pay = e.payment || {};
      if (!pay.quantity) continue;
      out.push({
        tokenId: String(e.nft?.identifier ?? ''),
        seller: (e.seller || '').toLowerCase(),
        buyer: (e.buyer || '').toLowerCase(),
        price: Number(pay.quantity) / 10 ** (pay.decimals ?? 18),
        ts: e.event_timestamp,
      });
    }
    cursor = j.next;
    if (!cursor) break;
  }

  out.sort((a, b) => a.ts - b.ts);
  return out;
}

export async function collectionStats() {
  if (!hasKey()) return null;
  const r = await timed(`https://api.opensea.io/api/v2/collections/${CFG.slug}/stats`, {
    headers: { 'x-api-key': apiKey(), accept: 'application/json' },
  });
  if (!r.ok) throw new Error(`opensea stats ${r.status}`);
  const j = await r.json();
  const t = j.total || {};
  const d = (j.intervals || []).find((i) => i.interval === 'one_day') || {};
  return {
    floor: t.floor_price ?? null,
    floorChange24h: d.volume_change ?? null,
    volume24h: d.volume ?? null,
    volumeTotal: t.volume ?? null,
    sales24h: d.sales ?? null,
    owners: t.num_owners ?? null,
  };
}

/* ── FIFO ─────────────────────────────────────────────────── */

/**
 * Kauf legt ein Lot ab, Verkauf raeumt das Lot mit passender Token-ID.
 * Token ohne Kaufhistorie (Mint, Airdrop, Wallet-Umzug) laufen mit Basis 0 —
 * das faerbt solche Wallets zu optimistisch und ist bewusst so markiert.
 */
export function fifo(events, floor) {
  const m = new Map();
  const get = (a) => {
    if (!m.has(a)) m.set(a, { addr: a, lots: [], realized: 0, buys: 0, sells: 0, wins: 0, losses: 0, zeroBasis: 0 });
    return m.get(a);
  };

  for (const e of events) {
    const b = get(e.buyer);
    b.lots.push({ id: e.tokenId, cost: e.price });
    b.buys++;

    const s = get(e.seller);
    s.sells++;
    const i = s.lots.findIndex((l) => l.id === e.tokenId);
    let basis = 0;
    if (i >= 0) basis = s.lots.splice(i, 1)[0].cost;
    else s.zeroBasis++;
    const g = e.price - basis;
    s.realized += g;
    if (g >= 0) s.wins++;
    else s.losses++;
  }

  return [...m.values()].map((w) => {
    const held = w.lots.length;
    const spent = w.lots.reduce((a, l) => a + l.cost, 0);
    return {
      address: w.addr,
      held,
      avgCost: held ? +(spent / held).toFixed(6) : null,
      realized: +w.realized.toFixed(6),
      unrealized: +(held * floor - spent).toFixed(6),
      total: +(w.realized + held * floor - spent).toFixed(6),
      buys: w.buys,
      sells: w.sells,
      wins: w.wins,
      losses: w.losses,
      winRate: w.wins + w.losses ? +(w.wins / (w.wins + w.losses)).toFixed(3) : null,
      zeroBasisSales: w.zeroBasis,
    };
  });
}

export function fail(res, status, message, extra = {}) {
  return res.status(status).json({ ok: false, error: message, ...extra });
}

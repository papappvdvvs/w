import { sales, fifo, collectionStats, fail } from './_chain.js';

const WINDOWS = { '24h': 86400, '7d': 604800, '30d': 2592000, all: null };

export default async function handler(req, res) {
  const win = String(req.query.window || '24h');
  if (!(win in WINDOWS)) return fail(res, 400, 'Unknown window');

  const span = WINDOWS[win];
  const since = span ? Math.floor(Date.now() / 1000) - span : null;

  try {
    let floor = Number(req.query.floor);
    if (!floor) {
      const s = await collectionStats();
      floor = s?.floor || 0;
    }

    const events = await sales(since);
    if (!events.length) {
      return res.status(200).json({ ok: true, window: win, floor, sampleSize: 0, wallets: [] });
    }

    const wallets = fifo(events, floor)
      .filter((w) => w.buys + w.sells > 0)
      .sort((a, b) => b.total - a.total)
      .slice(0, 50)
      .map((w, i) => ({ ...w, rank: i + 1 }));

    res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=600');
    res.status(200).json({ ok: true, window: win, floor, sampleSize: events.length, wallets });
  } catch (e) {
    const status = e.code === 'NO_PRICE_SOURCE' ? 503 : 502;
    return fail(res, status, e.message, { code: e.code || null });
  }
}

import { sales, fifo, collectionStats, holdings, ADDR_RE, fail } from './_chain.js';

const ROYALTY = Number(process.env.ROYALTY_BPS || 0) / 10000;

export default async function handler(req, res) {
  const address = String(req.query.address || '').trim().toLowerCase();
  if (!ADDR_RE.test(address)) return fail(res, 400, 'Not a valid EVM address');

  try {
    const stats = await collectionStats();
    const floor = stats?.floor || 0;

    let events;
    try {
      events = await sales(null);
    } catch (e) {
      // Ohne Preisquelle: wenigstens den Bestand von der Chain zeigen
      if (e.code === 'NO_PRICE_SOURCE') {
        const ids = await holdings(address);
        return res.status(200).json({
          ok: true,
          address,
          floor,
          held: ids.length,
          tokenIds: ids.slice(0, 100),
          costBasisAvailable: false,
          reason: e.message,
        });
      }
      throw e;
    }

    const all = fifo(events, floor).sort((a, b) => b.total - a.total);
    const idx = all.findIndex((w) => w.address === address);

    if (idx === -1) {
      const ids = await holdings(address);
      return res.status(200).json({
        ok: true,
        address,
        floor,
        held: ids.length,
        tokenIds: ids.slice(0, 100),
        costBasisAvailable: false,
        reason: ids.length
          ? 'Holds items but no purchase on record — minted, airdropped or transferred in'
          : 'No activity in this collection',
      });
    }

    const w = all[idx];
    const breakEven = w.avgCost != null ? +(w.avgCost * (1 + ROYALTY)).toFixed(6) : null;

    res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=600');
    res.status(200).json({
      ok: true,
      address,
      floor,
      rank: idx + 1,
      totalRanked: all.length,
      costBasisAvailable: true,
      breakEven,
      roi: w.avgCost && w.held ? +((w.total / (w.avgCost * w.held)) * 100).toFixed(1) : null,
      ...w,
    });
  } catch (e) {
    return fail(res, 502, e.message, { code: e.code || null });
  }
}

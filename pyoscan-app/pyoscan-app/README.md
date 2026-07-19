# pyoscan

Wallet P&L for **pyopyopyopyo** — Robinhood Chain (id 4663), contract `0x6bd4…6ff3`.

Search any wallet address. No connect, no demo data: every number is derived
from on-chain activity at request time.

```
api/_chain.js       shared: fetchers + FIFO cost basis
api/collection.js   floor, volume, owners, supply
api/leaderboard.js  top wallets per window
api/wallet.js       single address lookup
public/index.html   frontend, zero external requests
```

## Keys

The browser never sees a key. It only calls `/api/*` on its own origin; the
serverless functions read `OPENSEA_API_KEY` from `process.env`. The CSP in
`vercel.json` sets `connect-src 'self'`, so the frontend cannot reach a foreign
domain even by mistake.

Use `OPENSEA_API_KEY` — never a `NEXT_PUBLIC_*` or `VITE_*` prefix, those get
inlined into the client bundle.

```bash
vercel env add OPENSEA_API_KEY production
vercel --prod
```

Local: `cp .env.example .env.local`, then `vercel dev`.

## Sources

| Source | Key | Provides |
|---|---|---|
| Blockscout | no | supply, holders, per-address NFTs |
| OpenSea `/collections/{slug}/stats` | yes | floor, volume |
| OpenSea `/events/collection/{slug}` | yes | sales with price → cost basis |

Without a price source there is no cost basis: an ERC-721 transfer only says
"token X moved from A to B" — the amount paid sits in the marketplace contract
logs. In that state the endpoints return holdings and say `costBasisAvailable:
false` rather than inventing zeros.

Keyless alternative: pull Seaport `OrderFulfilled` logs via `eth_getLogs` and
sum the consideration. No account, no rate limit, more work.

## FIFO

A buy pushes a lot at its price, a sale pops the lot with the matching token id.
Realised = sale price − basis. Unrealised = held × floor − capital in.

Two deliberate gaps:

- Gas is not included. Real break-even sits above the shown value.
  Royalties are applied only if `ROYALTY_BPS` is set.
- Tokens with no purchase on record (mints, airdrops, wallet moves) carry a zero
  basis and read as pure profit. Affected wallets are flagged in the response
  via `zeroBasisSales`.

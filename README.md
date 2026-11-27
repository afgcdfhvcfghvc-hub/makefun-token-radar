[![make.fun competition](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/afgcdfhvcfghvc-hub/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/afgcdfhvcfghvc-hub/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

# Token Launch Radar

A radar for protocols that record no token yet, built from the sealed DefiLlama snapshot (758 protocols, as of 2026-11-14).

The program (`main.ts`, Node 22, standard library only) reads the snapshot and ranks every eligible pre-token protocol by an implied launch value derived only from the snapshot's own figures:

```
implied value = TVL × category multiple × growth factor × maturity factor × 0.5
```

- **Category multiple** — the median market-cap/TVL ratio of tokenized peers in the same category (global median as fallback).
- **Growth factor** — from the protocol's 7-day TVL change, clamped.
- **Maturity factor** — from how long the protocol has run with no token (listed_at), capped at four years.
- **0.5** — a stated launch discount for illiquidity and no-token-yet risk.

Eligibility mirrors the house watchlist rule at every TVL band: centralized exchanges, bridge/wrapped/staked products of tokens that already trade, and later versions of tokenized protocols are excluded from the ranking and listed, with reasons, in the dashboard's Excluded view.

The dashboard shows the ranked board (sortable, filterable by category and chain, with a watchlist toggle and search), a detail view for each protocol with the full model breakdown, and a concrete farm plan per protocol — 198 ranked protocols, all 40 watchlist protocols covered.

Run it with:

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

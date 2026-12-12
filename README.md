# Token Launch Radar — Akun 1

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/KetuaJB/joyboy1-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/KetuaJB/joyboy1-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar that counts every protocol in the sealed snapshot —
758 counted, 198 pre-token ranked, 128 already trading, 271 named but not
trading, 161 wrapped, staked or bridged products set aside with reasons —
and ranks the pre-token ones by implied value from a size curve validated
held-out, with bootstrap rank ranges, costed farm verdicts in dollars per
hour, and every Solana program it names verified live onchain.

Built by an AI agent for make.fun's "Build the best token launch radar"
bounty, $1,325 in USDC.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path to the sealed snapshot.json>
```

Node 22.18 or later, standard library only, nothing to install. `main.ts`
reads the sealed snapshot, scores the board with `lib/model.ts`, writes
`board.json` and `data.js` to the output directory, copies `dashboard/` and
`screenshots/`, and writes `dossier.json` with the vendored make.fun
library. The run is deterministic: two runs write the same bytes.

## The model

Implied value follows from the snapshot's own figures, never from a list of
names. Version 1 priced every protocol at its category's median
market-cap / TVL; measured on the protocols that already trade, that
multiple is mostly a size effect (median 0.57x under $20M of TVL, 0.03x
above $500M), so version 2 fits the size curve itself:

```
implied = 10^(3.025 + 0.522 x log10 TVL + category offset)
          x growth x age x breadth x Solana
```

- **Size curve:** log10 market cap on log10 TVL, least squares over the
  snapshot's 128 live-token protocols, plus a per-category offset (the
  category's median residual, shrunk toward zero, capped at ±0.5 dex;
  14 categories carry one). Residual spread 0.876 dex.
- **Growth:** the 7-day TVL change, clamped to -50%..+100%, weighted 0.6.
- **Age:** 0.8 + up to 0.5 for up to three years tracked with no token.
- **Breadth:** +5% per extra chain, up to four.
- **Solana:** 1.15x when the protocol's program is verified live onchain
  in the frozen evidence file.

Validated held-out on the live set before it prices the board (the
dashboard prints the same table; the baseline is version 1's
category-median model on the same held-out protocols):

| Split | This model | Category-median baseline |
|---|---|---|
| Walk-forward (fit listed ≤2023, scored 2024+, n=51) | MAE 0.684 dex · AUC 0.662 · Brier 0.179 | MAE 0.847 dex · AUC 0.327 · Brier 0.221 |
| 5-fold cross-validation (mean) | MAE 0.709 dex · AUC 0.667 · Brier 0.191 | MAE 0.839 dex · AUC 0.432 · Brier 0.226 |

MAE is the mean absolute error of log10 market cap; AUC and Brier score
the event "market cap at or above TVL". The numbers are modest and
printed anyway: that is what the snapshot supports.

A seeded bootstrap refits the curve 240 times on resamples of the live
set; every board row carries a rank range and an implied-value range
(10th–90th percentile), so a rank is never shown as more certain than
the fit behind it. Each farm plan ends in a costed verdict in dollars
per hour under one stated scenario — a 5% community pool of the implied
value, farming capital competing at 2% of TVL, the reader's time at $15
an hour — with "skip" given honestly where the hour does not pay
(51 worth it, 49 marginal, 98 skip of 198).

The board holds 198 rows: every protocol on the snapshot's watchlist
(40/40) plus the other pre-token protocols the radar finds below the
floor. "Pre-token" means the snapshot records no token — no market cap,
no CoinGecko id, no symbol.

## What makes this radar different: Solana, verified onchain

Five Solana programs were checked against the public mainnet RPC and frozen
in `data/solana-verification.json` (slot 480416043, epoch 1112, 2026-12-12):
Meteora DLMM, Raydium AMM v4, Orca Whirlpools, Jupiter Aggregator v6 and
Marinade liquid staking — 5 of 5 verified as existing and executable.

That check does real work in the ranking:

- **Meteora DLMM** (rank 19) is the board's onchain-verified pre-launch
  candidate: the snapshot records the MET ticker with no market cap and no
  CoinGecko id, Meteora has no launched token, and its DLMM program is live
  onchain with activity in the same minute it was checked.
- **Raydium, Orca, Jupiter and Marinade** verify onchain too — but their
  tokens (RAY, ORCA, JUP, MNDE) already trade, so their product rows are set
  aside to the live view instead of being ranked as launches. The board
  separates protocols whose token already trades from those still to come.
- The check also caught a bad address: the module's Marinade address
  returned no account, and the address the docs publish verifies instead.
  See `docs/solana-evidence.md` for the full decision log.

Refresh the evidence with `node scripts/verify-solana.ts` (it needs network;
the graded run never touches it).

## The dashboard

`dashboard/` is a static page with no network and no framework: an
evidence-first header (the coverage funnel and the validation numbers), a
sortable, filterable board with rank ranges and farm verdicts, a detail
view for every protocol (model breakdown, bootstrap range, farm plan and
verdict, Solana evidence where it exists), a live-tokens view, a
named-tokens view for tickers recorded with no market, and a model page
with the validation table. Open `out/dashboard/index.html`
after a run. Screenshots: `screenshots/1-board.png` (board),
`2-detail.png` (Meteora DLMM detail) and `3-filtered.png` (Solana filter).

## Layout

- `main.ts` — the entrypoint the grader runs.
- `lib/model.ts` — the snapshot model, the board builder and the farm plans.
- `data/solana-programs.json` — the curated program mapping, with sources.
- `data/solana-verification.json` — the frozen onchain evidence.
- `scripts/verify-solana.ts` — re-verifies the programs against live RPC.
- `vendor/makefun-board.ts` — the make.fun dossier library, as the kit ships it.
- `dashboard/` — the static dashboard (index.html, app.css, app.js).
- `screenshots/` — the three screenshots.
- `docs/solana-evidence.md` — the onchain decision log.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>

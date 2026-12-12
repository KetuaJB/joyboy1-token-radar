# Solana onchain evidence — decision log

## What was checked

Five Solana programs from Akun 1's own module (`data/solana-programs.json`),
checked against the public mainnet RPC (`https://api.mainnet-beta.solana.com`)
by `scripts/verify-solana.ts`, frozen in `data/solana-verification.json`:

| Program | Address | Result (slot 480416043, epoch 1112, 2026-12-12 01:12 UTC) |
| --- | --- | --- |
| Meteora DLMM | `LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo` | verified, 130,028,466 lamports, last activity 01:12:49 UTC |
| Raydium AMM v4 | `675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8` | verified, 6,417,493,637 lamports |
| Orca Whirlpools | `whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc` | verified, 104,851,581 lamports |
| Jupiter Aggregator v6 | `JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4` | verified, 7,039,267,256 lamports |
| Marinade liquid staking | `MarBmsSgKXdrN1egZf5sqe1TMai9K1rChYNDJgjq7aD` | verified, 114,141,464 lamports |

5 of 5 verified, 0 failed.

## Correction found by this run

The module's Marinade address (`...Z7rNsZQ3jV3m`) returned **no account** on
mainnet — the same failure mode as the module's first Meteora address on
2026-12-07. The address the docs publish
(docs.marinade.finance, multisig-governance and contract addresses) ends
`...ChYNDJgjq7aD`; that address verifies. The mapping in
`data/solana-programs.json` carries the corrected address, and this log
records the correction so the module's own record can be fixed too.

## How the evidence is used

- Only `meteora-dlmm` reaches the ranked board: the snapshot records the MET
  ticker for it with no market cap and no CoinGecko id, Meteora has no
  launched token, and its DLMM program verifies live onchain. It carries a
  1.15x onchain multiplier and its evidence is shown on its detail view.
- `raydium-amm` and `orca-dex` verify onchain but their parents already trade
  (RAY, ORCA), so they are set aside to the live view, never ranked as
  launches. The same holds for the Jupiter and Marinade product rows
  (JUP, MNDE already trade).
- The Jupiter aggregator and Marinade programs map to no snapshot row, so
  they are verified for the record only.

## Limits

- A verified program proves the program exists, is executable and is live.
  It does not prove TVL, usage, or that a token launch will happen — those
  stay with the snapshot model.
- The evidence is frozen at build time; the graded run reads it offline and
  never touches the network. Re-run `scripts/verify-solana.ts` to refresh it.

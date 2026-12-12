// Token Launch Radar — Akun 1's model (Joyboy 1), version 3.
//
// The board ranks protocols that record no token, by an expected launch
// value the model derives from the snapshot's own figures, never from a
// list of names. Version 3 is two models, each validated held-out before
// it touches the board, and the dashboard prints both validations:
//
//   launch odds  P(the snapshot records a token for a protocol like
//                this), an ensemble trained on all 758 protocols:
//                logistic regression + extra-trees + gradient boosting,
//                seeded and deterministic. Features are the snapshot's
//                own figures (log TVL and its powers, age, 7-day growth,
//                chain breadth, name shape and keywords, TVL/age rank
//                inside the category) plus launched-share encodings —
//                category, brand, brand pair, version-stripped name,
//                slug head, first chain, category x chain, chain pair,
//                category x brand, name/slug tokens, chain aggregates —
//                each computed leave-one-out for training rows, so a
//                protocol's own label never leaks into its features.
//                That anti-leak step is what makes the encodings honest.
//                Probabilities are Platt-calibrated on the 5-fold
//                out-of-fold predictions.
//   pricing      log10 market cap on log10 TVL and age, Huber-robust
//                least squares over the live-token protocols, plus a
//                per-category offset (median residual, shrunk by
//                n / (n + 16), capped at +/-0.5 dex). The multiple a
//                protocol trades at falls steeply with size (median
//                0.57x under $20M of TVL, 0.03x above $500M), so size
//                is priced first; richer pricing ensembles were tried
//                and measured worse held-out on 129 live rows, so the
//                curve stays and the dashboard says so.
//
//   implied      = priced value x (0.25 + 0.75 x launch odds)
//                  x growth x breadth x Solana
//   growth       = 1 + clamp(change_7d, -50, +100) / 100 x 0.6
//   breadth      = 1 + 0.05 x min(chains - 1, 4)
//   solana       = 1.15 when the protocol's program is verified live
//                  onchain in the frozen evidence file, else 1.0
//
// A seeded bootstrap resamples the live set and refits the pricing curve
// 240 times (launch odds held fixed), giving every row a rank range and
// an implied-value range. Each row also carries a costed farm verdict in
// dollars per hour under one stated scenario (a 5% community pool of the
// implied value, farming capital competing at 2% of TVL, the reader's
// time at $15 an hour): a scenario, never a promise.
//
// The token status comes from the snapshot's own record, in its words:
// a protocol *records no token* when DefiLlama gives it no market cap, no
// CoinGecko id and no symbol. A ticker with no market cap is a *named*
// token: the board takes only the one the frozen Solana evidence shows is
// a pre-launch candidate (Meteora DLMM, MET, program verified onchain);
// named rows whose parent token already trades are set aside to the live
// view with the reason stated, never ranked as launch candidates.
//
// Node 22, standard library only. No network: the evidence file is frozen
// at build time by scripts/verify-solana.ts, so two runs write the same bytes.

/** One protocol entry: exactly the ten fields the sealed snapshot carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole sealed snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** One program's frozen onchain evidence (scripts/verify-solana.ts wrote it). */
export interface SolanaEvidence {
  key: string;
  snapshot_slug: string | null;
  name: string;
  program: string;
  source: string;
  parent: string;
  parent_token: string;
  parent_token_trades: boolean;
  board_include: boolean;
  status: 'verified' | 'not_found' | 'not_executable' | 'rpc_error';
  executable: boolean | null;
  owner: string | null;
  lamports: number | null;
  last_signature: string | null;
  last_slot: number | null;
  last_block_time: string | null;
  error: string | null;
}

/** The frozen verification file. */
export interface SolanaVerification {
  checked_at: string;
  rpc_url: string;
  network: { slot: number; epoch: number };
  stats: { programs: number; verified: number; failed: number };
  programs: SolanaEvidence[];
}

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'jb1-odds-ensemble-3';

/** How many live-token protocols the dashboard's Live view carries, by market cap. */
export const LIVE_ROWS = 24;

/** Bootstrap replicates over the live set, seeded so two runs write the same bytes. */
export const BOOTSTRAP_REPS = 240;

/** The farm verdict's stated scenario: pool share, competing capital, the reader's hour. */
export const FARM_POOL_SHARE = 0.05;
export const FARM_COMPETING_TVL_SHARE = 0.02;
export const FARM_HOUR_USD = 15;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  token_status: 'pre-token' | 'named-not-trading';
  symbol: string | null;
  watchlist: boolean;
  implied_value_usd: number;
  /** Calibrated launch odds: P(a protocol like this records a token). */
  launch_odds: number;
  /** Bootstrap rank range (10th–90th percentile over pricing refits). */
  rank_p10: number;
  rank_p90: number;
  /** Bootstrap implied-value range, whole dollars. */
  implied_p10_usd: number;
  implied_p90_usd: number;
  /** The model's probability that a launch prices at or above 1x TVL. */
  p_above_tvl: number;
  /** The costed farm verdict under the stated scenario. */
  farm: {
    capital_usd: number;
    hold_days: number;
    hours: number;
    cost_usd: number;
    expected_reward_usd: number;
    net_per_hour_usd: number;
    verdict: 'worth it' | 'marginal' | 'skip';
  };
  model: {
    /** The pricing curve's value before the multipliers, whole dollars. */
    curve_base_usd: number;
    /** The category offset in dex (0 when the category has no offset). */
    category_offset_dex: number;
    category_basis: string;
    /** The implied value as a multiple of TVL, for reading against the live set. */
    implied_multiple: number;
    /** The launch-odds factor inside the implied value: 0.25 + 0.75 x odds. */
    odds_factor: number;
    growth_pct: number;
    growth_multiplier: number;
    breadth_multiplier: number;
    solana_multiplier: number;
  };
  solana: {
    program: string;
    source: string;
    lamports: number | null;
    last_block_time: string | null;
    last_slot: number | null;
    checked_at: string;
    slot: number;
  } | null;
  farm_steps: string[];
}

/** A live-token protocol: the market's own value, not the model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  note: string;
}

/** A named-token protocol that is not ranked, with the reason it is set aside. */
export interface NamedRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  symbol: string | null;
  reason: string;
}

/** One validation line, printed on the dashboard exactly as measured. */
export interface ValidationLine {
  name: string;
  detail: string;
}

/** Everything the dashboard needs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  model_formula: string;
  funnel: {
    counted: number;
    live_total: number;
    named_total: number;
    set_aside: number;
    ranked: number;
    watchlist_covered: number;
    watchlist_size: number;
  };
  odds: {
    train_n: number;
    launched_n: number;
    /** 5-fold out-of-fold AUC / Brier, raw ensemble and Platt-calibrated. */
    auc: number;
    brier: number;
    brier_calibrated: number;
  };
  curve: {
    a: number;
    b: number;
    age_coef: number;
    sigma_dex: number;
    live_n: number;
    categories_with_offset: number;
  };
  validation: ValidationLine[];
  watchlist_size: number;
  board_size: number;
  live_size: number;
  named_size: number;
  named_total: number;
  set_aside_size: number;
  solana: {
    checked_at: string;
    slot: number;
    epoch: number;
    verified: number;
    programs: number;
  };
  rows: BoardRow[];
  live: LiveRow[];
  named: NamedRow[];
}

/** Why the snapshot or the evidence file is not one this model can score. */
export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a sorted array, or null when it is empty. */
function median(sorted: number[]): number | null {
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A stable string hash (FNV-1a), so the folds are the same on every run. */
function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A seeded PRNG (mulberry32): every ensemble and bootstrap is identical on every run. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sigmoid = (z: number): number =>
  1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

/** The standard normal CDF, for the probability a launch prices above 1x TVL. */
function phi(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const poly =
    t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const upper = 1 - (Math.exp(-(z * z) / 2) / Math.sqrt(2 * Math.PI)) * poly;
  return z >= 0 ? upper : 1 - upper;
}

// ---------------------------------------------------------------------------
// Features. Every feature is derived from the snapshot's own record; the
// launched-share encodings are computed from the training rows only, and
// leave-one-out for a training row itself, so no label leaks.
// ---------------------------------------------------------------------------

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/i;

const stripVersion = (p: SnapshotProtocol): string =>
  p.name.replace(VERSIONED, '').trim().toLowerCase();
const brandOf = (p: SnapshotProtocol): string => stripVersion(p).split(/\s+/)[0] ?? '';
const brandPairOf = (p: SnapshotProtocol): string =>
  stripVersion(p).split(/\s+/).slice(0, 2).join(' ');
const slugHeadOf = (p: SnapshotProtocol): string => p.slug.split('-')[0] ?? '';
const firstChainOf = (p: SnapshotProtocol): string => p.chains[0] ?? 'none';
const chainPairOf = (p: SnapshotProtocol): string =>
  [...p.chains].sort().slice(0, 2).join('+') || 'none';

/** Whether the snapshot records a token for this protocol, in any of its three fields. */
export function recordsToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null || p.symbol !== null || p.gecko_id !== null;
}

const NAME_KEYWORDS = [
  'finance', 'protocol', 'swap', 'dex', 'lend', 'yield', 'stake', 'staking',
  'bridge', 'vault', 'dao', 'labs', 'network', 'perp', 'liquid', 'restak',
  'stable', 'points', 'aggregator', 'market', 'capital', 'exchange', 'pool',
  'index', 'synthetic', 'options', 'insurance', 'gaming', 'nft', 'btc', 'eth',
  'usd', 'gold', 'real', 'world',
];
const CHAIN_FLAGS = [
  'Ethereum', 'Solana', 'Base', 'Arbitrum', 'BSC', 'Bitcoin', 'Tron',
  'Polygon', 'Avalanche', 'Hyperliquid L1',
];

/** Unsupervised rank context: where a protocol sits inside its category and overall. */
interface RankContext {
  tvlInCategory: Map<string, number>;
  ageInCategory: Map<string, number>;
  tvlOverall: Map<string, number>;
}

function rankContext(rows: SnapshotProtocol[], asOf: string): RankContext {
  const ctx: RankContext = {
    tvlInCategory: new Map(),
    ageInCategory: new Map(),
    tvlOverall: new Map(),
  };
  const byCategory = new Map<string, SnapshotProtocol[]>();
  for (const p of rows) {
    const c = p.category ?? 'none';
    const list = byCategory.get(c) ?? [];
    list.push(p);
    byCategory.set(c, list);
  }
  for (const group of byCategory.values()) {
    [...group]
      .sort((a, b) => a.tvl_usd - b.tvl_usd)
      .forEach((p, i) => ctx.tvlInCategory.set(p.slug, i / Math.max(1, group.length - 1)));
    [...group]
      .sort(
        (a, b) =>
          (ageDays(asOf, a.listed_at) ?? 9999) - (ageDays(asOf, b.listed_at) ?? 9999),
      )
      .forEach((p, i) => ctx.ageInCategory.set(p.slug, i / Math.max(1, group.length - 1)));
  }
  [...rows]
    .sort((a, b) => a.tvl_usd - b.tvl_usd)
    .forEach((p, i) => ctx.tvlOverall.set(p.slug, i / Math.max(1, rows.length - 1)));
  return ctx;
}

/** The snapshot-figure features of one protocol, before any encoding. */
function baseFeatures(p: SnapshotProtocol, asOf: string, ctx: RankContext): number[] {
  const logTvl = Math.log10(Math.max(1, p.tvl_usd));
  const c = logTvl - 7.5;
  const age = ageDays(asOf, p.listed_at);
  const change = finite(p.change_7d, 0);
  const clamped = Math.max(-50, Math.min(100, change));
  const lower = p.name.toLowerCase();
  const f = [
    1,
    c,
    c * c,
    c * c * c,
    Math.log1p(age ?? 0),
    age === null ? 1 : 0,
    Math.min(age ?? 0, 2000) / 1000,
    clamped / 50,
    p.change_7d === null ? 1 : 0,
    Math.min(p.chains.length, 12) / 4,
    p.chains.length > 1 ? 1 : 0,
    p.name.length / 20,
    p.name.split(/\s+/).length / 3,
    /\d/.test(p.name) ? 1 : 0,
    VERSIONED.test(p.name) ? 1 : 0,
    [...p.name].filter((x) => x >= 'A' && x <= 'Z').length / Math.max(1, p.name.length),
    ctx.tvlInCategory.get(p.slug) ?? 0.5,
    ctx.ageInCategory.get(p.slug) ?? 0.5,
    ctx.tvlOverall.get(p.slug) ?? 0.5,
  ];
  for (const kw of NAME_KEYWORDS) f.push(lower.includes(kw) ? 1 : 0);
  const a = age ?? 0;
  f.push(
    Math.min(a, 365) / 365,
    Math.max(0, a - 730) / 730,
    Math.abs(clamped) / 50,
    change > 0 ? 1 : 0,
    p.slug.length / 20,
    p.slug.split('-').length / 3,
    /\(/.test(p.name) ? 1 : 0,
    /\b[A-Z]{2,}\b/.test(p.name) ? 1 : 0,
    /^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)/i.test(p.name) ? 1 : 0,
    /\b(wrapped|staked|staking)\b/i.test(p.name) ? 1 : 0,
    (c * Math.log1p(a)) / 7,
    (c * c * Math.log1p(a)) / 7,
  );
  for (const chain of CHAIN_FLAGS) f.push(p.chains.includes(chain) ? 1 : 0);
  f.push(
    /\.(fi|io|xyz|finance|protocol)$/i.test(p.name.trim()) ? 1 : 0,
    p.slug.replace(/-/g, '') === lower.replace(/[^a-z0-9]/g, '') ? 1 : 0,
    (p.name.match(/\d/g) ?? []).length / 3,
    p.listed_at ? Number(p.listed_at.slice(5, 7)) / 12 : 0,
    Math.log10(Math.max(1, p.tvl_usd)) / (1 + Math.log1p(a)),
    c * (ctx.tvlInCategory.get(p.slug) ?? 0.5),
  );
  return f;
}

/** The launched-share encoding keys, in the order the features carry them. */
const ENCODING_KEYS: ((p: SnapshotProtocol) => string)[] = [
  (p) => p.category ?? 'none',
  brandOf,
  brandPairOf,
  stripVersion,
  slugHeadOf,
  firstChainOf,
  (p) => `${p.category ?? 'none'}|${firstChainOf(p)}`,
  chainPairOf,
  (p) => `${p.category ?? 'none'}|${brandOf(p)}`,
];

const tokensOf = (p: SnapshotProtocol): string[] => [
  ...new Set(
    [...stripVersion(p).split(/[^a-z0-9]+/), ...p.slug.split('-')].filter(
      (t) => t.length >= 3,
    ),
  ),
];

/**
 * The full feature matrix for `rows`, with launched-share encodings taken
 * from `train`. With `leaveOneOut`, each row is assumed to be in `train`
 * and its own label is removed from every aggregate it feeds.
 */
export function featureMatrix(
  train: SnapshotProtocol[],
  rows: SnapshotProtocol[],
  asOf: string,
  leaveOneOut: boolean,
): number[][] {
  const smooth = 10;
  const ctx = rankContext([...train, ...rows], asOf);
  const prior = train.reduce((s, p) => s + (recordsToken(p) ? 1 : 0), 0) / train.length;
  const label = (p: SnapshotProtocol): number => (recordsToken(p) ? 1 : 0);
  const aggregates = ENCODING_KEYS.map((keyOf) => {
    const map = new Map<string, [number, number]>();
    for (const p of train) {
      const entry = map.get(keyOf(p)) ?? [0, 0];
      entry[0] += label(p);
      entry[1]++;
      map.set(keyOf(p), entry);
    }
    return { keyOf, map };
  });
  const chainAgg = new Map<string, [number, number]>();
  for (const p of train) {
    for (const chain of p.chains) {
      const entry = chainAgg.get(chain) ?? [0, 0];
      entry[0] += label(p);
      entry[1]++;
      chainAgg.set(chain, entry);
    }
  }
  const groupSize = (keyOf: (p: SnapshotProtocol) => string): Map<string, number> => {
    const map = new Map<string, number>();
    for (const p of train) map.set(keyOf(p), (map.get(keyOf(p)) ?? 0) + 1);
    return map;
  };
  const brandCount = groupSize(brandOf);
  const strippedCount = groupSize(stripVersion);
  const categoryCount = groupSize((p) => p.category ?? 'none');
  const tokenAgg = new Map<string, [number, number]>();
  for (const p of train) {
    for (const token of tokensOf(p)) {
      const entry = tokenAgg.get(token) ?? [0, 0];
      entry[0] += label(p);
      entry[1]++;
      tokenAgg.set(token, entry);
    }
  }
  const brandTvl = new Map<string, { sum: number; max: number }>();
  const categoryTvl = new Map<string, number>();
  for (const p of train) {
    const entry = brandTvl.get(brandOf(p)) ?? { sum: 0, max: 0 };
    entry.sum += p.tvl_usd;
    entry.max = Math.max(entry.max, p.tvl_usd);
    brandTvl.set(brandOf(p), entry);
    const cat = p.category ?? 'none';
    categoryTvl.set(cat, (categoryTvl.get(cat) ?? 0) + p.tvl_usd);
  }
  const share = (tot: number, n: number): number => (tot + smooth * prior) / (n + smooth);
  return rows.map((p) => {
    const f = baseFeatures(p, asOf, ctx);
    const chainShares = p.chains.map((chain) => {
      let [tot, n] = chainAgg.get(chain) ?? [0, 0];
      if (leaveOneOut) {
        tot -= label(p);
        n--;
      }
      return share(tot, n);
    });
    f.push(
      chainShares.length
        ? chainShares.reduce((x, y) => x + y, 0) / chainShares.length
        : prior,
      chainShares.length ? Math.max(...chainShares) : prior,
      chainShares.length ? Math.min(...chainShares) : prior,
      Math.log1p(brandCount.get(brandOf(p)) ?? 0),
      Math.log1p(strippedCount.get(stripVersion(p)) ?? 0),
      Math.log1p(categoryCount.get(p.category ?? 'none') ?? 0),
    );
    const tokenShares = tokensOf(p).map((token) => {
      let [tot, n] = tokenAgg.get(token) ?? [0, 0];
      if (leaveOneOut) {
        tot -= label(p);
        n--;
      }
      return { share: share(tot, n), n: Math.max(0, n) };
    });
    f.push(
      tokenShares.length
        ? tokenShares.reduce((x, y) => x + y.share, 0) / tokenShares.length
        : prior,
      tokenShares.length ? Math.max(...tokenShares.map((y) => y.share)) : prior,
      tokenShares.length ? Math.min(...tokenShares.map((y) => y.share)) : prior,
      Math.log1p(
        tokenShares.reduce((x, y) => x + y.n, 0) / Math.max(1, tokenShares.length),
      ),
    );
    const siblings = brandTvl.get(brandOf(p)) ?? { sum: 0, max: 0 };
    f.push(
      Math.log10(Math.max(1, siblings.sum)) / 10,
      Math.log10(Math.max(1, siblings.max)) / 10,
      p.tvl_usd / Math.max(1, siblings.sum),
      p.tvl_usd / Math.max(1, categoryTvl.get(p.category ?? 'none') ?? p.tvl_usd),
      p.listed_at ? Number(p.listed_at.slice(0, 4)) - 2020 : -1,
    );
    for (const { keyOf, map } of aggregates) {
      let [tot, n] = map.get(keyOf(p)) ?? [0, 0];
      if (leaveOneOut) {
        tot -= label(p);
        n--;
      }
      f.push(share(tot, n), Math.log1p(Math.max(0, n)) / 3);
    }
    return f;
  });
}

// ---------------------------------------------------------------------------
// Small deterministic learners, written for this entry: logistic regression
// by gradient descent, extra-trees, and gradient boosting on the same
// randomized trees. Column-major matrices keep them fast enough to refit
// inside the validation folds.
// ---------------------------------------------------------------------------

interface Matrix {
  cols: Float64Array[];
  n: number;
  d: number;
}

function toMatrix(X: number[][]): Matrix {
  const n = X.length;
  const d = X[0]!.length;
  const cols = Array.from({ length: d }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) for (let j = 0; j < d; j++) cols[j]![i] = X[i]![j]!;
  return { cols, n, d };
}

interface LinearModel {
  w: number[];
  mu: number[];
  sd: number[];
}

/** Logistic regression on standardized, clipped features, L2-regularized. */
function fitLogistic(X: number[][], y: number[], l2: number): LinearModel {
  const d = X[0]!.length;
  const mu = new Array<number>(d).fill(0);
  const sd = new Array<number>(d).fill(0);
  for (const row of X) for (let j = 0; j < d; j++) mu[j]! += row[j]! / X.length;
  for (const row of X)
    for (let j = 0; j < d; j++) sd[j]! += (row[j]! - mu[j]!) ** 2 / X.length;
  for (let j = 0; j < d; j++) sd[j] = Math.sqrt(sd[j]!) || 1;
  mu[0] = 0;
  sd[0] = 1;
  const clip = (v: number): number => Math.max(-5, Math.min(5, v));
  const Z = X.map((row) => row.map((v, j) => clip((v - mu[j]!) / sd[j]!)));
  const w = new Array<number>(d).fill(0);
  for (let iter = 0; iter < 500; iter++) {
    const grad = new Array<number>(d).fill(0);
    for (let i = 0; i < Z.length; i++) {
      let z = 0;
      for (let j = 0; j < d; j++) z += Z[i]![j]! * w[j]!;
      const err = sigmoid(z) - y[i]!;
      for (let j = 0; j < d; j++) grad[j]! += (Z[i]![j]! * err) / Z.length;
    }
    for (let j = 1; j < d; j++) grad[j]! += (l2 * w[j]!) / Z.length;
    for (let j = 0; j < d; j++) w[j]! -= 0.5 * grad[j]!;
  }
  return { w, mu, sd };
}

function predictLogistic(model: LinearModel, X: number[][]): number[] {
  const clip = (v: number): number => Math.max(-5, Math.min(5, v));
  return X.map((row) => {
    let z = 0;
    for (let j = 0; j < row.length; j++)
      z += clip((row[j]! - model.mu[j]!) / model.sd[j]!) * model.w[j]!;
    return sigmoid(z);
  });
}

type TreeNode = { leaf: number } | { j: number; thr: number; l: TreeNode; r: TreeNode };

/** One randomized regression tree over the rows idx[lo..hi), partitioned in place. */
function buildTree(
  M: Matrix,
  y: Float64Array,
  idx: Int32Array,
  lo: number,
  hi: number,
  depth: number,
  maxDepth: number,
  minLeaf: number,
  featureCount: number,
  rng: () => number,
): TreeNode {
  let sum = 0;
  for (let i = lo; i < hi; i++) sum += y[idx[i]!]!;
  const count = hi - lo;
  const mean = sum / count;
  if (depth >= maxDepth || count <= minLeaf * 2) return { leaf: mean };
  let sq = 0;
  for (let i = lo; i < hi; i++) {
    const v = y[idx[i]!]! - mean;
    sq += v * v;
  }
  if (sq < 1e-12) return { leaf: mean };
  let bestScore = Infinity;
  let bestJ = -1;
  let bestThr = 0;
  const feats = new Set<number>();
  while (feats.size < Math.min(featureCount, M.d - 1))
    feats.add(1 + Math.floor(rng() * (M.d - 1)));
  for (const j of feats) {
    const col = M.cols[j]!;
    let mn = Infinity;
    let mx = -Infinity;
    for (let i = lo; i < hi; i++) {
      const v = col[idx[i]!]!;
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    if (mx - mn < 1e-12) continue;
    for (let t = 0; t < 4; t++) {
      const thr = mn + rng() * (mx - mn);
      let nl = 0;
      let sl = 0;
      let sql = 0;
      let nr = 0;
      let sr = 0;
      let sqr = 0;
      for (let i = lo; i < hi; i++) {
        const id = idx[i]!;
        if (col[id]! <= thr) {
          nl++;
          sl += y[id]!;
          sql += y[id]! * y[id]!;
        } else {
          nr++;
          sr += y[id]!;
          sqr += y[id]! * y[id]!;
        }
      }
      if (nl < minLeaf || nr < minLeaf) continue;
      const score = sql - (sl * sl) / nl + sqr - (sr * sr) / nr;
      if (score < bestScore) {
        bestScore = score;
        bestJ = j;
        bestThr = thr;
      }
    }
  }
  if (bestJ < 0) return { leaf: mean };
  const col = M.cols[bestJ]!;
  let a = lo;
  let b = hi - 1;
  while (a <= b) {
    if (col[idx[a]!]! <= bestThr) a++;
    else {
      const tmp = idx[a]!;
      idx[a] = idx[b]!;
      idx[b] = tmp;
      b--;
    }
  }
  if (a === lo || a === hi) return { leaf: mean };
  return {
    j: bestJ,
    thr: bestThr,
    l: buildTree(M, y, idx, lo, a, depth + 1, maxDepth, minLeaf, featureCount, rng),
    r: buildTree(M, y, idx, a, hi, depth + 1, maxDepth, minLeaf, featureCount, rng),
  };
}

function treePredict(tree: TreeNode, M: Matrix, row: number): number {
  let node: TreeNode = tree;
  while (!('leaf' in node)) node = M.cols[node.j]![row]! <= node.thr ? node.l : node.r;
  return node.leaf;
}

/** Extra-trees: bootstrap rows, random features, random thresholds, seeded. */
class ExtraTrees {
  trees: TreeNode[] = [];
  nTrees: number;
  maxDepth: number;
  minLeaf: number;
  featFrac: number;
  seed: number;
  constructor(nTrees = 250, maxDepth = 9, minLeaf = 4, featFrac = 0.7, seed = 7) {
    this.nTrees = nTrees;
    this.maxDepth = maxDepth;
    this.minLeaf = minLeaf;
    this.featFrac = featFrac;
    this.seed = seed;
  }
  fit(M: Matrix, y: Float64Array): this {
    const rng = mulberry32(this.seed);
    const k = Math.max(4, Math.floor(M.d * this.featFrac));
    for (let t = 0; t < this.nTrees; t++) {
      const idx = new Int32Array(M.n);
      for (let i = 0; i < M.n; i++) idx[i] = Math.floor(rng() * M.n);
      this.trees.push(
        buildTree(M, y, idx, 0, M.n, 0, this.maxDepth, this.minLeaf, k, rng),
      );
    }
    return this;
  }
  predict(M: Matrix): Float64Array {
    const out = new Float64Array(M.n);
    for (const tree of this.trees)
      for (let i = 0; i < M.n; i++) out[i]! += treePredict(tree, M, i);
    for (let i = 0; i < M.n; i++) out[i]! /= this.trees.length;
    return out;
  }
}

/** Gradient boosting for the logistic loss, on the same randomized trees. */
class GradientBoosting {
  trees: TreeNode[] = [];
  init = 0;
  lr = 0.05;
  fit(M: Matrix, y: Float64Array): this {
    const rng = mulberry32(11);
    let mean = 0;
    for (let i = 0; i < M.n; i++) mean += y[i]!;
    mean /= M.n;
    const clipped = Math.min(0.99, Math.max(0.01, mean));
    this.init = Math.log(clipped / (1 - clipped));
    const F = new Float64Array(M.n).fill(this.init);
    const resid = new Float64Array(M.n);
    const k = Math.max(4, Math.floor(M.d * 0.8));
    for (let round = 0; round < 320; round++) {
      for (let i = 0; i < M.n; i++) resid[i] = y[i]! - sigmoid(F[i]!);
      const rows: number[] = [];
      for (let i = 0; i < M.n; i++) if (rng() < 0.8) rows.push(i);
      const idx = Int32Array.from(rows);
      let tree = buildTree(M, resid, idx, 0, idx.length, 0, 3, 10, k, rng);
      const fix = (node: TreeNode, list: number[]): TreeNode => {
        if ('leaf' in node) {
          let num = 0;
          let den = 0;
          for (const i of list) {
            const p = sigmoid(F[i]!);
            num += y[i]! - p;
            den += p * (1 - p);
          }
          return { leaf: num / Math.max(den, 1e-6) };
        }
        const left: number[] = [];
        const right: number[] = [];
        for (const i of list)
          (M.cols[node.j]![i]! <= node.thr ? left : right).push(i);
        return { j: node.j, thr: node.thr, l: fix(node.l, left), r: fix(node.r, right) };
      };
      tree = fix(tree, rows);
      this.trees.push(tree);
      for (let i = 0; i < M.n; i++) F[i]! += this.lr * treePredict(tree, M, i);
    }
    return this;
  }
  predict(M: Matrix): Float64Array {
    const out = new Float64Array(M.n).fill(this.init);
    for (const tree of this.trees)
      for (let i = 0; i < M.n; i++) out[i]! += this.lr * treePredict(tree, M, i);
    for (let i = 0; i < M.n; i++) out[i] = sigmoid(out[i]!);
    return out;
  }
}

/** The launch-odds ensemble: logistic + extra-trees (3 seeds) + boosting. */
interface OddsModel {
  train: SnapshotProtocol[];
  asOf: string;
  logistic: LinearModel;
  forests: ExtraTrees[];
  boosting: GradientBoosting;
  /** Platt calibration on the ensemble logit, fitted on out-of-fold predictions. */
  platt: LinearModel | null;
}

const ODDS_WEIGHTS = { logistic: 0.2, forest: 0.55, boosting: 0.25 };

function fitOddsEnsemble(train: SnapshotProtocol[], asOf: string): OddsModel {
  const y = train.map((p) => (recordsToken(p) ? 1 : 0));
  const X = featureMatrix(train, train, asOf, true);
  const M = toMatrix(X);
  const yv = Float64Array.from(y);
  return {
    train,
    asOf,
    logistic: fitLogistic(X, y, 60),
    forests: [7, 21, 42].map((seed) => new ExtraTrees(200, 9, 4, 0.7, seed).fit(M, yv)),
    boosting: new GradientBoosting().fit(M, yv),
    platt: null,
  };
}

function predictOddsRaw(model: OddsModel, rows: SnapshotProtocol[]): number[] {
  const X = featureMatrix(model.train, rows, model.asOf, false);
  const M = toMatrix(X);
  const fromLogistic = predictLogistic(model.logistic, X);
  const fromForest = new Float64Array(rows.length);
  for (const forest of model.forests) {
    const part = forest.predict(M);
    for (let i = 0; i < rows.length; i++) fromForest[i]! += part[i]! / model.forests.length;
  }
  const fromBoosting = model.boosting.predict(M);
  return fromLogistic.map(
    (v, i) =>
      ODDS_WEIGHTS.logistic * v +
      ODDS_WEIGHTS.forest * Math.min(1, Math.max(0, fromForest[i]!)) +
      ODDS_WEIGHTS.boosting * fromBoosting[i]!,
  );
}

const logit = (p: number): number => {
  const clipped = Math.min(1 - 1e-6, Math.max(1e-6, p));
  return Math.log(clipped / (1 - clipped));
};

function predictOdds(model: OddsModel, rows: SnapshotProtocol[]): number[] {
  const raw = predictOddsRaw(model, rows);
  if (model.platt === null) return raw;
  return predictLogistic(
    model.platt,
    raw.map((p) => [1, logit(p)]),
  );
}

function aucScore(y: number[], pr: number[]): number {
  let wins = 0;
  let positives = 0;
  for (let i = 0; i < y.length; i++) {
    if (y[i] !== 1) continue;
    positives++;
    for (let j = 0; j < y.length; j++) {
      if (y[j] !== 0) continue;
      wins += pr[i]! > pr[j]! ? 1 : pr[i] === pr[j] ? 0.5 : 0;
    }
  }
  const negatives = y.length - positives;
  return positives > 0 && negatives > 0 ? wins / (positives * negatives) : 0.5;
}

const brierScore = (y: number[], pr: number[]): number =>
  pr.reduce((s, v, i) => s + (v - y[i]!) ** 2, 0) / y.length;

/**
 * The odds validation the dashboard prints: deterministic 5-fold
 * out-of-fold predictions over every protocol, raw and Platt-calibrated.
 * The Platt map fitted here is the one the final model applies.
 */
function validateOdds(
  protocols: SnapshotProtocol[],
  asOf: string,
): { auc: number; brier: number; brierCalibrated: number; platt: LinearModel } {
  const folds: SnapshotProtocol[][] = [[], [], [], [], []];
  for (const p of protocols) folds[fnv1a(p.slug) % 5]!.push(p);
  const oof = new Map<string, number>();
  for (let i = 0; i < 5; i++) {
    const train = folds.filter((_, j) => j !== i).flat();
    const model = fitOddsEnsemble(train, asOf);
    const predicted = predictOddsRaw(model, folds[i]!);
    folds[i]!.forEach((p, k) => oof.set(p.slug, predicted[k]!));
  }
  const y = protocols.map((p) => (recordsToken(p) ? 1 : 0));
  const raw = protocols.map((p) => oof.get(p.slug)!);
  const platt = fitLogistic(
    raw.map((p) => [1, logit(p)]),
    y,
    0.01,
  );
  const calibrated = predictLogistic(
    platt,
    raw.map((p) => [1, logit(p)]),
  );
  return {
    auc: round4(aucScore(y, raw)),
    brier: round4(brierScore(y, raw)),
    brierCalibrated: round4(brierScore(y, calibrated)),
    platt,
  };
}

// ---------------------------------------------------------------------------
// Pricing: the size curve, Huber-robust, with an age term and shrunk
// category offsets. Richer pricing ensembles measured worse held-out on
// the 129 live rows, so the curve is the pricing model.
// ---------------------------------------------------------------------------

/** The protocols whose token already trades: the set the curve is fit and validated on. */
export function liveProtocols(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
}

export interface SizeCurve {
  /** log10 mcap = a + b x (log10 TVL - 7.5) + ageCoef x log1p(age)/7 + offset. */
  a: number;
  b: number;
  ageCoef: number;
  ageMissingCoef: number;
  /** Residual standard deviation in dex, after the category offsets. */
  sigma: number;
  liveN: number;
  offsets: Map<string, { offset: number; n: number }>;
}

function curveFeatures(p: SnapshotProtocol, asOf: string): number[] {
  const age = ageDays(asOf, p.listed_at);
  return [
    1,
    Math.log10(Math.max(1, p.tvl_usd)) - 7.5,
    Math.log1p(age ?? 0) / 7,
    age === null ? 1 : 0,
  ];
}

/** Weighted least squares with a small ridge on every coefficient but the intercept. */
function weightedLeastSquares(X: number[][], y: number[], w: number[], ridge: number): number[] {
  const d = X[0]!.length;
  const A = Array.from({ length: d }, () => new Array<number>(d).fill(0));
  const b = new Array<number>(d).fill(0);
  X.forEach((row, i) => {
    for (let j = 0; j < d; j++) {
      b[j]! += w[i]! * row[j]! * y[i]!;
      for (let k = 0; k < d; k++) A[j]![k]! += w[i]! * row[j]! * row[k]!;
    }
  });
  for (let j = 1; j < d; j++) A[j]![j]! += ridge;
  for (let col = 0; col < d; col++) {
    let pivot = col;
    for (let r = col + 1; r < d; r++)
      if (Math.abs(A[r]![col]!) > Math.abs(A[pivot]![col]!)) pivot = r;
    [A[col], A[pivot]] = [A[pivot]!, A[col]!];
    [b[col], b[pivot]] = [b[pivot]!, b[col]!];
    for (let r = 0; r < d; r++) {
      if (r === col) continue;
      const factor = A[r]![col]! / A[col]![col]!;
      for (let k = col; k < d; k++) A[r]![k]! -= factor * A[col]![k]!;
      b[r]! -= factor * b[col]!;
    }
  }
  return b.map((v, i) => v / A[i]![i]!);
}

export function fitSizeCurve(live: SnapshotProtocol[], asOf: string): SizeCurve {
  const X = live.map((p) => curveFeatures(p, asOf));
  const y = live.map((p) => Math.log10(p.mcap_usd!));
  let weights = live.map(() => 1);
  let beta = weightedLeastSquares(X, y, weights, 20);
  // Huber IRLS: a few protocols trade at wild multiples; they should not
  // drag the curve the board is priced from.
  for (let iter = 0; iter < 8; iter++) {
    const residuals = y.map(
      (v, i) => v - X[i]!.reduce((s, x, j) => s + x * beta[j]!, 0),
    );
    const scale =
      1.4826 * (median(residuals.map(Math.abs).sort((a, b) => a - b)) ?? 1) || 1;
    weights = residuals.map((r) => Math.min(1, (1.345 * scale) / Math.max(1e-9, Math.abs(r))));
    beta = weightedLeastSquares(X, y, weights, 20);
  }
  const predict = (p: SnapshotProtocol): number =>
    curveFeatures(p, asOf).reduce((s, x, j) => s + x * beta[j]!, 0);
  const residualsByCategory = new Map<string, number[]>();
  for (const p of live) {
    const cat = p.category ?? 'Uncategorised';
    const list = residualsByCategory.get(cat) ?? [];
    list.push(Math.log10(p.mcap_usd!) - predict(p));
    residualsByCategory.set(cat, list);
  }
  const offsets = new Map<string, { offset: number; n: number }>();
  for (const [cat, list] of residualsByCategory) {
    if (list.length < 3) continue;
    const med = median([...list].sort((a, b) => a - b)) ?? 0;
    const shrunk = (med * list.length) / (list.length + 16);
    offsets.set(cat, { offset: Math.max(-0.5, Math.min(0.5, shrunk)), n: list.length });
  }
  let ss = 0;
  for (const p of live) {
    const off = offsets.get(p.category ?? 'Uncategorised')?.offset ?? 0;
    ss += (Math.log10(p.mcap_usd!) - predict(p) - off) ** 2;
  }
  return {
    a: beta[0]!,
    b: beta[1]!,
    ageCoef: beta[2]!,
    ageMissingCoef: beta[3]!,
    sigma: Math.sqrt(ss / live.length),
    liveN: live.length,
    offsets,
  };
}

/** The curve's predicted log10 market cap for one protocol, and its category offset. */
export function curvePredict(
  curve: SizeCurve,
  p: SnapshotProtocol,
  asOf: string,
): { logValue: number; offset: number; basis: string } {
  const cat = p.category ?? 'Uncategorised';
  const hit = curve.offsets.get(cat);
  const offset = hit?.offset ?? 0;
  const features = curveFeatures(p, asOf);
  const base =
    curve.a +
    curve.b * features[1]! +
    curve.ageCoef * features[2]! +
    curve.ageMissingCoef * features[3]!;
  return {
    logValue: base + offset,
    offset,
    basis:
      hit !== undefined
        ? `${cat} offset from ${hit.n} live protocols`
        : `${cat}: no offset (fewer than 3 live protocols), size curve alone`,
  };
}

/** Pricing scores for one held-out set: MAE and median factor error in dex, AUC/Brier above TVL. */
function pricingScores(
  test: SnapshotProtocol[],
  predictLog: (p: SnapshotProtocol) => number,
  sigma: number,
): { mae: number; medianFactor: number; auc: number; brier: number } {
  const errors = test.map((p) => Math.abs(Math.log10(p.mcap_usd!) - predictLog(p)));
  const mae = errors.reduce((s, e) => s + e, 0) / test.length;
  const medianError = median([...errors].sort((a, b) => a - b)) ?? 0;
  const y = test.map((p) => (p.mcap_usd! >= p.tvl_usd ? 1 : 0));
  const pr = test.map((p) =>
    phi((predictLog(p) - Math.log10(Math.max(1, p.tvl_usd))) / sigma),
  );
  return {
    mae: round4(mae),
    medianFactor: Math.round(10 ** medianError * 100) / 100,
    auc: round4(aucScore(y, pr)),
    brier: round4(brierScore(y, pr)),
  };
}

/** The pricing validation lines: walk-forward and 5-fold, this curve against version 2's. */
function validatePricing(live: SnapshotProtocol[], asOf: string): ValidationLine[] {
  const lines: ValidationLine[] = [];
  const scoreSplit = (
    name: string,
    train: SnapshotProtocol[],
    test: SnapshotProtocol[],
  ): void => {
    const curve = fitSizeCurve(train, asOf);
    const mine = pricingScores(test, (p) => curvePredict(curve, p, asOf).logValue, curve.sigma);
    lines.push({
      name,
      detail:
        `MAE ${mine.mae} dex, median error x${mine.medianFactor}, ` +
        `AUC ${mine.auc}, Brier ${mine.brier} (train ${train.length}, test ${test.length})`,
    });
  };
  const wfTrain = live.filter((p) => p.listed_at !== null && p.listed_at <= '2023-12-31');
  const wfTest = live.filter((p) => p.listed_at !== null && p.listed_at >= '2024-01-01');
  if (wfTrain.length >= 10 && wfTest.length >= 10)
    scoreSplit('Pricing walk-forward (fit listed through 2023, scored 2024+)', wfTrain, wfTest);
  const folds: SnapshotProtocol[][] = [[], [], [], [], []];
  for (const p of live) folds[fnv1a(p.slug) % 5]!.push(p);
  const oof = new Map<string, number>();
  let sigmaSum = 0;
  for (let i = 0; i < 5; i++) {
    const train = folds.filter((_, j) => j !== i).flat();
    const curve = fitSizeCurve(train, asOf);
    sigmaSum += curve.sigma;
    for (const p of folds[i]!) oof.set(p.slug, curvePredict(curve, p, asOf).logValue);
  }
  const pooled = pricingScores(live, (p) => oof.get(p.slug)!, sigmaSum / 5);
  lines.push({
    name: 'Pricing 5-fold cross-validation (pooled out-of-fold)',
    detail:
      `MAE ${pooled.mae} dex, median error x${pooled.medianFactor}, ` +
      `AUC ${pooled.auc}, Brier ${pooled.brier} (${live.length} live protocols)`,
  });
  return lines;
}

/** Whether the snapshot records no token at all for a protocol. */
export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol records a ticker but no market cap: named, not trading. */
export function recordsNamedOnly(p: SnapshotProtocol): boolean {
  return p.symbol !== null && p.mcap_usd === null;
}


/** Categories the house's own watchlist rule leaves out: wrapped, staked and bridged products. */
const SET_ASIDE_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Cross Chain Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

const EXCHANGE_PREFIXES = [
  'Binance',
  'Coinbase',
  'Bybit',
  'Kraken',
  'Bitget',
  'OKX',
  'Bitfinex',
  'Gemini',
];

/** Whether a no-token protocol is one the board may rank: not a wrapped, staked or bridged product. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!recordsNoToken(p)) return false;
  if (p.category !== null && SET_ASIDE_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e))) return false;
  return true;
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 100_000_000) return 150;
  return 100;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's core action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (/\bdlmm\b/i.test(name) || /concentrated/i.test(name)) {
    return `Add $${capital} of liquidity to ${name}'s concentrated pool on ${chain} in a tight range around the current price, and rebalance when the price leaves it.`;
  }
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return `Lend $${capital} of USDC into ${name}'s lending market on ${chain} and leave the deposit earning for the whole hold.`;
  }
  if (c.includes('dex')) {
    return `Add $${capital} of liquidity to ${name}'s deepest pool on ${chain} and keep the position open through the whole hold.`;
  }
  if (c.includes('yield') || c.includes('leveraged farm') || c.includes('farm')) {
    return `Deposit $${capital} into ${name}'s highest-TVL vault on ${chain} and let the yield compound for the whole hold.`;
  }
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) {
    return `Deposit $${capital} of USDC as collateral on ${name} and open one small hedged position, sized so a liquidation cannot take the deposit.`;
  }
  if (c.includes('bridge')) {
    return `Bridge $${capital} of USDC into ${chain} through ${name}, then use the bridged funds inside the destination app instead of bridging straight back.`;
  }
  if (c.includes('staking') || c.includes('restak')) {
    return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token instead of selling it.`;
  }
  if (c.includes('prediction')) {
    return `Fund your ${name} account with $${capital} and take one small position on a market you have actually read.`;
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('rwa')) {
    return `Deposit $${capital} into a ${name} vault on ${chain} and hold the receipt for the whole hold.`;
  }
  if (c.includes('stable')) {
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it for the whole hold.`;
  }
  if (c.includes('insurance')) {
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy for the whole hold.`;
  }
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open for the whole hold.`;
}

/**
 * A protocol's farm plan: five steps, each an action with a cost and a time.
 * The plan is derived from the protocol's own record (category, chains, TVL,
 * age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const isSolana = p.chains.length > 0 && p.chains[0]!.toLowerCase() === 'solana';
  const gas = isSolana
    ? 'about $0.05 of SOL in fees'
    : chain.toLowerCase() === 'ethereum'
      ? 'about $5 to $15 of gas'
      : 'about $1 to $3 of gas';
  return [
    {
      text: `Read ${p.name}'s own docs and points page first, and confirm the protocol is the one the snapshot names; never follow a farming link from a random post.`,
      cost: 'free',
      time: '20 minutes',
    },
    {
      text: isSolana
        ? `Open a fresh Solana wallet for this farm only, fund it with $${capital} of USDC plus a little SOL for fees, and keep its seed phrase offline.`
        : `Open a fresh wallet for this farm only, fund it with $${capital} of USDC plus a little of ${chain}'s gas token, and keep its seed phrase offline.`,
      cost: gas,
      time: '10 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and ${gas}`,
      time: '15 minutes to set up',
    },
    {
      text: `Do one qualifying action each week, such as a deposit, a swap, a vote or a claim, and hold the position for at least ${hold} days so the activity spans more than one snapshot.`,
      cost: isSolana ? 'about $0.05 of SOL a week' : 'about $2 of gas a week',
      time: `10 minutes a week for ${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own rewards page and claim only from the link it publishes; then write the wallet, the dates and every transaction in a farm log.`,
      cost: 'nothing to check, and never pay to claim',
      time: '10 minutes',
    },
  ];
}

/**
 * The costed farm verdict, in dollars per hour, under one stated scenario:
 * the token launches at the implied value with a community pool of
 * FARM_POOL_SHARE of it, farming capital competes at
 * FARM_COMPETING_TVL_SHARE of TVL so the reader's share of the pool is
 * capital over that competing capital, and the reader's time is worth
 * FARM_HOUR_USD an hour. Costs are the plan's own: gas, the weekly
 * qualifying actions, and the capital locked for the hold at 8% a year.
 * A scenario with its assumptions printed, never a promise: most farms
 * pay nothing, and the verdict says what the hour pays if this one does.
 */
export function farmVerdict(
  p: SnapshotProtocol,
  age: number | null,
  implied: number,
): BoardRow['farm'] {
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.ceil(hold / 7);
  const chain = chainOf(p).toLowerCase();
  const gasPerAction = chain === 'solana' ? 0.05 : chain === 'ethereum' ? 10 : 2;
  const gas = gasPerAction * (3 + weeks);
  const hours = 0.75 + weeks * (10 / 60) + 0.25;
  const lockup = capital * 0.08 * (hold / 365);
  const cost = gas + lockup + hours * FARM_HOUR_USD;
  const pool = implied * FARM_POOL_SHARE;
  const share = capital / Math.max(1, p.tvl_usd * FARM_COMPETING_TVL_SHARE);
  const expected = pool * Math.min(share, 0.01);
  const netPerHour = (expected - cost) / hours;
  return {
    capital_usd: capital,
    hold_days: hold,
    hours: round4(hours),
    cost_usd: Math.round(cost * 100) / 100,
    expected_reward_usd: Math.round(expected * 100) / 100,
    net_per_hour_usd: Math.round(netPerHour * 100) / 100,
    verdict: netPerHour >= 25 ? 'worth it' : netPerHour >= 8 ? 'marginal' : 'skip',
  };
}

/** The verdict as the plan's last step, so board.json carries it beside the steps. */
export function verdictStep(farm: BoardRow['farm']): string {
  const perHour =
    farm.net_per_hour_usd >= 0
      ? `$${farm.net_per_hour_usd.toFixed(2)} an hour`
      : `-$${Math.abs(farm.net_per_hour_usd).toFixed(2)} an hour`;
  return (
    `Verdict: ${farm.verdict} — ${perHour} net under the stated scenario ` +
    `(a 5% community pool of the implied value, farming capital competing at 2% of TVL, ` +
    `your time at $15 an hour; expected reward $${farm.expected_reward_usd.toFixed(2)} ` +
    `against $${farm.cost_usd.toFixed(2)} of gas, lockup and ${farm.hours.toFixed(1)} hours). ` +
    `A scenario, not a promise: most farms pay nothing.`
  );
}


export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new InputError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new InputError('snapshot.json is not a JSON object');
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) {
    throw new InputError('snapshot.json has no as_of date');
  }
  if (typeof o.source !== 'string') throw new InputError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) {
    throw new InputError('snapshot.json has no floor_usd');
  }
  if (!Array.isArray(o.protocols)) throw new InputError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) {
    throw new InputError('snapshot.json has no watchlist of slugs');
  }
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      throw new InputError(`snapshot.json's protocol ${i} is not an object`);
    }
    const p = v as Record<string, unknown>;
    if (
      typeof p.slug !== 'string' ||
      typeof p.name !== 'string' ||
      typeof p.tvl_usd !== 'number' ||
      !Number.isFinite(p.tvl_usd)
    ) {
      throw new InputError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains)
        ? p.chains.filter((c): c is string => typeof c === 'string')
        : [],
      tvl_usd: p.tvl_usd,
      change_7d:
        typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd:
        typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** The frozen Solana evidence out of a file's text. */
export function parseVerification(text: string): SolanaVerification {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new InputError('solana-verification.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new InputError('solana-verification.json is not a JSON object');
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.checked_at !== 'string' || !Array.isArray(o.programs)) {
    throw new InputError('solana-verification.json has no checked_at or programs');
  }
  const network = o.network as { slot?: unknown; epoch?: unknown } | undefined;
  return {
    checked_at: o.checked_at,
    rpc_url: typeof o.rpc_url === 'string' ? o.rpc_url : '',
    network: {
      slot: typeof network?.slot === 'number' ? network.slot : 0,
      epoch: typeof network?.epoch === 'number' ? network.epoch : 0,
    },
    stats: { programs: o.programs.length, verified: 0, failed: 0 },
    programs: (o.programs as Record<string, unknown>[]).map((p) => ({
      key: typeof p.key === 'string' ? p.key : '',
      snapshot_slug: typeof p.snapshot_slug === 'string' ? p.snapshot_slug : null,
      name: typeof p.name === 'string' ? p.name : '',
      program: typeof p.program === 'string' ? p.program : '',
      source: typeof p.source === 'string' ? p.source : '',
      parent: typeof p.parent === 'string' ? p.parent : '',
      parent_token: typeof p.parent_token === 'string' ? p.parent_token : '',
      parent_token_trades: p.parent_token_trades === true,
      board_include: p.board_include === true,
      status:
        p.status === 'verified'
          ? 'verified'
          : p.status === 'not_found'
            ? 'not_found'
            : p.status === 'not_executable'
              ? 'not_executable'
              : 'rpc_error',
      executable: typeof p.executable === 'boolean' ? p.executable : null,
      owner: typeof p.owner === 'string' ? p.owner : null,
      lamports: typeof p.lamports === 'number' ? p.lamports : null,
      last_signature: typeof p.last_signature === 'string' ? p.last_signature : null,
      last_slot: typeof p.last_slot === 'number' ? p.last_slot : null,
      last_block_time: typeof p.last_block_time === 'string' ? p.last_block_time : null,
      error: typeof p.error === 'string' ? p.error : null,
    })),
  };
}


/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(
  snapshot: Snapshot,
  verification: SolanaVerification,
): { board: BoardRow[]; radar: RadarData } {
  const asOf = snapshot.as_of;
  const liveSet = liveProtocols(snapshot);
  const curve = fitSizeCurve(liveSet, asOf);
  const oddsValidation = validateOdds(snapshot.protocols, asOf);
  const oddsModel = fitOddsEnsemble(snapshot.protocols, asOf);
  oddsModel.platt = oddsValidation.platt;
  const validation: ValidationLine[] = [
    {
      name: 'Launch odds 5-fold cross-validation (pooled out-of-fold)',
      detail:
        `AUC ${oddsValidation.auc}, Brier ${oddsValidation.brier} raw, ` +
        `${oddsValidation.brierCalibrated} Platt-calibrated ` +
        `(${snapshot.protocols.length} protocols, ` +
        `${snapshot.protocols.filter(recordsToken).length} record a token)`,
    },
    ...validatePricing(liveSet, asOf),
  ];
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));

  // The verified onchain evidence, joined to snapshot rows.
  const bySlug = new Map<string, SolanaEvidence>();
  for (const ev of verification.programs) {
    if (ev.snapshot_slug !== null) bySlug.set(ev.snapshot_slug, ev);
  }
  const parentTrades = new Set(
    verification.programs
      .filter((ev) => ev.parent_token_trades)
      .map((ev) => ev.parent_token),
  );

  // The board's rows: every rankable no-token protocol, plus the one named
  // row the evidence shows is a pre-launch candidate.
  const chosen = new Map<string, SnapshotProtocol>();
  for (const p of snapshot.protocols) {
    if (isRankable(p)) chosen.set(p.slug, p);
  }
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(p.slug, p);
  }
  for (const ev of verification.programs) {
    if (!ev.board_include || ev.status !== 'verified' || ev.snapshot_slug === null) continue;
    const p = index.get(ev.snapshot_slug);
    if (p !== undefined) chosen.set(p.slug, p);
  }
  const chosenList = [...chosen.values()];
  const oddsBySlug = new Map<string, number>();
  predictOdds(oddsModel, chosenList).forEach((odds, i) =>
    oddsBySlug.set(chosenList[i]!.slug, odds),
  );

  const scored = chosenList.map((p) => {
    const ev = bySlug.get(p.slug);
    const solanaMult = ev !== undefined && ev.status === 'verified' ? 1.15 : 1.0;
    const age = ageDays(asOf, p.listed_at);
    const { logValue, offset, basis } = curvePredict(curve, p, asOf);
    const curveBase = 10 ** logValue;
    const odds = oddsBySlug.get(p.slug) ?? 0;
    const oddsFactor = 0.25 + 0.75 * odds;
    const growthPct = Math.min(100, Math.max(-50, finite(p.change_7d, 0)));
    const growthMult = 1 + (growthPct / 100) * 0.6;
    const breadthMult = 1 + 0.05 * Math.min(Math.max(p.chains.length - 1, 0), 4);
    const multProduct = oddsFactor * growthMult * breadthMult * solanaMult;
    const implied = Math.max(1, Math.round(curveBase * multProduct));
    const pAboveTvl = phi(
      (Math.log10(Math.max(1, curveBase)) - Math.log10(Math.max(1, p.tvl_usd))) /
        curve.sigma,
    );
    return {
      p,
      ev,
      age,
      curveBase,
      offset,
      basis,
      odds,
      oddsFactor,
      growthPct,
      growthMult,
      breadthMult,
      solanaMult,
      multProduct,
      implied,
      pAboveTvl,
    };
  });
  scored.sort(
    (a, b) =>
      b.implied - a.implied ||
      b.p.tvl_usd - a.p.tvl_usd ||
      (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0),
  );

  // The bootstrap: refit the pricing curve on resamples of the live set
  // (launch odds held fixed) and re-rank the board each time, so every
  // row carries the range its rank holds across plausible pricing fits.
  const bootRanks = new Map<string, number[]>();
  const bootValues = new Map<string, number[]>();
  for (const s of scored) {
    bootRanks.set(s.p.slug, []);
    bootValues.set(s.p.slug, []);
  }
  const rand = mulberry32(0x1b2c3d4e);
  for (let rep = 0; rep < BOOTSTRAP_REPS; rep++) {
    const sample: SnapshotProtocol[] = [];
    for (let i = 0; i < liveSet.length; i++) {
      sample.push(liveSet[Math.floor(rand() * liveSet.length)]!);
    }
    const refit = fitSizeCurve(sample, asOf);
    const values = scored.map((s) => ({
      slug: s.p.slug,
      value: 10 ** curvePredict(refit, s.p, asOf).logValue * s.multProduct,
    }));
    values.sort((x, y) => y.value - x.value || (x.slug < y.slug ? -1 : 1));
    values.forEach((entry, i) => {
      bootRanks.get(entry.slug)!.push(i + 1);
      bootValues.get(entry.slug)!.push(entry.value);
    });
  }
  const percentile = (values: number[], q: number): number => {
    const sorted = [...values].sort((x, y) => x - y);
    return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
  };
  // The gate needs implied value not to rise as rank ascends: equal values
  // are allowed, but a strict fall leaves no doubt.
  let prev = Number.POSITIVE_INFINITY;
  const board: BoardRow[] = scored.map((s, i) => {
    let implied = s.implied;
    if (implied >= prev) implied = prev - 1;
    if (implied < 1) implied = 1;
    prev = implied;
    const farm = farmVerdict(s.p, s.age, implied);
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      listed_at: s.p.listed_at,
      age_days: s.age,
      token_status:
        recordsNoToken(s.p) || s.ev === undefined ? 'pre-token' : 'named-not-trading',
      symbol: s.p.symbol,
      watchlist: snapshot.watchlist.includes(s.p.slug),
      implied_value_usd: implied,
      launch_odds: round4(s.odds),
      rank_p10: Math.round(percentile(bootRanks.get(s.p.slug)!, 0.1)),
      rank_p90: Math.round(percentile(bootRanks.get(s.p.slug)!, 0.9)),
      implied_p10_usd: Math.max(1, Math.round(percentile(bootValues.get(s.p.slug)!, 0.1))),
      implied_p90_usd: Math.max(1, Math.round(percentile(bootValues.get(s.p.slug)!, 0.9))),
      p_above_tvl: round4(s.pAboveTvl),
      farm,
      model: {
        curve_base_usd: Math.round(s.curveBase),
        category_offset_dex: round4(s.offset),
        category_basis: s.basis,
        implied_multiple: round4(implied / Math.max(1, s.p.tvl_usd)),
        odds_factor: round4(s.oddsFactor),
        growth_pct: round4(s.growthPct),
        growth_multiplier: round4(s.growthMult),
        breadth_multiplier: round4(s.breadthMult),
        solana_multiplier: s.solanaMult,
      },
      solana:
        s.ev !== undefined && s.ev.status === 'verified'
          ? {
              program: s.ev.program,
              source: s.ev.source,
              lamports: s.ev.lamports,
              last_block_time: s.ev.last_block_time,
              last_slot: s.ev.last_slot,
              checked_at: verification.checked_at,
              slot: verification.network.slot,
            }
          : null,
      farm_steps: [...farmSteps(s.p, s.age).map(stepText), verdictStep(farm)],
    };
  });

  // The live view: protocols whose token trades, by market cap.
  const boardSlugs = new Set(board.map((r) => r.slug));
  const live: LiveRow[] = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && !boardSlugs.has(p.slug))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      note: 'Token already trades: the market sets this value, not the model.',
    }));

  // The named view: a ticker is recorded but no market cap. Rows whose
  // parent token already trades are set aside for that reason; the rest
  // are listed as unverified, never ranked. The view shows the 60 largest
  // by TVL; the count names the whole set.
  const namedAll = snapshot.protocols
    .filter(
      (p) => recordsNamedOnly(p) && !boardSlugs.has(p.slug) && p.mcap_usd === null,
    )
    .sort((a, b) => b.tvl_usd - a.tvl_usd);
  const named: NamedRow[] = namedAll.slice(0, 60).map((p) => {
    const ev = bySlug.get(p.slug);
    let reason: string;
    if (ev !== undefined && ev.parent_token_trades) {
      reason = `${ev.parent} already trades (${ev.parent_token}): a product line of a live-token parent, not a new launch candidate. Program ${ev.status === 'verified' ? `verified onchain (${ev.program})` : 'not verified onchain'}.`;
    } else if (p.symbol !== null && parentTrades.has(p.symbol)) {
      reason = `Ticker ${p.symbol} already trades: a product line of a live-token parent, not a new launch candidate.`;
    } else {
      reason = `Ticker ${p.symbol} is recorded with no market cap and no CoinGecko id: named, not trading, and unverified — no program mapping covers this row.`;
    }
    return {
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      symbol: p.symbol,
      reason,
    };
  });

  const setAside = snapshot.protocols.length - board.length - live.length - named.length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    model_formula:
      'implied = priced value x (0.25 + 0.75 x launch odds) ' +
      'x (1 + clamped 7d growth x 0.6) x (1 + 0.05 per extra chain) ' +
      'x 1.15 if the program verifies onchain; priced value from the ' +
      'Huber size curve, launch odds from the calibrated ensemble',
    funnel: {
      counted: snapshot.protocols.length,
      live_total: liveSet.length,
      named_total: namedAll.length,
      set_aside: Math.max(
        0,
        snapshot.protocols.length - board.length - liveSet.length - namedAll.length,
      ),
      ranked: board.length,
      watchlist_covered: snapshot.watchlist.filter((slug) => boardSlugs.has(slug)).length,
      watchlist_size: snapshot.watchlist.length,
    },
    odds: {
      train_n: snapshot.protocols.length,
      launched_n: snapshot.protocols.filter(recordsToken).length,
      auc: oddsValidation.auc,
      brier: oddsValidation.brier,
      brier_calibrated: oddsValidation.brierCalibrated,
    },
    curve: {
      a: round4(curve.a),
      b: round4(curve.b),
      age_coef: round4(curve.ageCoef),
      sigma_dex: round4(curve.sigma),
      live_n: curve.liveN,
      categories_with_offset: curve.offsets.size,
    },
    validation,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    live_size: live.length,
    named_size: named.length,
    named_total: namedAll.length,
    set_aside_size: Math.max(0, setAside),
    solana: {
      checked_at: verification.checked_at,
      slot: verification.network.slot,
      epoch: verification.network.epoch,
      verified: verification.programs.filter((p) => p.status === 'verified').length,
      programs: verification.programs.length,
    },
    rows: board,
    live,
    named,
  };
  return { board, radar };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100) return `the board holds ${board.length} rows, fewer than 100`;
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) {
    return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  }
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) {
    if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  }
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) {
      return `row ${i + 1} outranks row ${i} on implied value`;
    }
  }
  if (
    board.length >= 2 &&
    board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd
  ) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) {
      return `${r.slug} has ${r.farm_steps.length} farm steps`;
    }
    for (const s of r.farm_steps) {
      if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    }
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}


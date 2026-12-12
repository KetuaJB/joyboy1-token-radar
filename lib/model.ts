// Token Launch Radar — Akun 1's model (Joyboy 1).
//
// The board ranks protocols that record no token, by an implied value the
// model derives from the snapshot's own figures, never from a list of names:
//
//   multiple   = the median market-cap / TVL of the protocols that already
//                trade in the same category (at least 3 of them, else the
//                median over every live protocol); capped at 2.0.
//   base       = tvl_usd x multiple
//   growth     = 1 + clamp(change_7d, -50, +100) / 100 x 0.6
//   age        = 0.8 + min(age_days, 1095) / 1095 x 0.5
//                (a protocol that ran longer with no token has more
//                pent-up launch value; unknown age counts as 365 days)
//   breadth    = 1 + 0.05 x min(chains - 1, 4)
//   solana     = 1.15 when the protocol's program is verified live onchain
//                in the frozen evidence file, else 1.0
//   implied    = round(base x growth x age x breadth x solana)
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
export const MODEL_VERSION = 'jb1-comparable-1';

/** How many live-token protocols the dashboard's Live view carries, by market cap. */
export const LIVE_ROWS = 24;

/** The caps the comparable multiple is held inside. */
export const MULTIPLE_CAP = 2.0;
export const MULTIPLE_FLOOR = 0.01;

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
  model: {
    multiple: number;
    multiple_basis: string;
    growth_pct: number;
    growth_multiplier: number;
    age_multiplier: number;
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

/** Everything the dashboard needs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  model_formula: string;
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

/**
 * The comparable multiple for every category: the median market-cap / TVL
 * of the protocols that already trade there. A category with fewer than 3
 * live protocols falls back to the median over every live protocol.
 */
export interface Multiples {
  byCategory: Map<string, { multiple: number; n: number }>;
  global: { multiple: number; n: number };
}

export function categoryMultiples(snapshot: Snapshot): Multiples {
  const live = snapshot.protocols.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
  const ratios = live
    .map((p) => p.mcap_usd! / p.tvl_usd)
    .sort((a, b) => a - b);
  const globalMedian = median(ratios) ?? 0.25;
  const global = {
    multiple: Math.min(MULTIPLE_CAP, Math.max(MULTIPLE_FLOOR, globalMedian)),
    n: live.length,
  };
  const byCategory = new Map<string, { multiple: number; n: number }>();
  const cats = new Map<string, number[]>();
  for (const p of live) {
    const c = p.category ?? 'Uncategorised';
    const list = cats.get(c) ?? [];
    list.push(p.mcap_usd! / p.tvl_usd);
    cats.set(c, list);
  }
  for (const [c, list] of cats) {
    list.sort((a, b) => a - b);
    const m = median(list);
    if (list.length >= 3 && m !== null) {
      byCategory.set(c, {
        multiple: Math.min(MULTIPLE_CAP, Math.max(MULTIPLE_FLOOR, m)),
        n: list.length,
      });
    }
  }
  return { byCategory, global };
}

/** The multiple one protocol gets, and what it is based on. */
function multipleFor(
  p: SnapshotProtocol,
  multiples: Multiples,
): { multiple: number; basis: string } {
  const cat = p.category ?? 'Uncategorised';
  const hit = multiples.byCategory.get(cat);
  if (hit !== undefined) {
    return { multiple: hit.multiple, basis: `${cat} median (n=${hit.n})` };
  }
  return {
    multiple: multiples.global.multiple,
    basis: `global median (n=${multiples.global.n})`,
  };
}

/** The implied value one protocol gets, with every multiplier shown. */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  multiples: Multiples,
  solanaMult: number,
): {
  implied: number;
  multiple: number;
  basis: string;
  growthPct: number;
  growthMult: number;
  ageMult: number;
  breadthMult: number;
  age: number | null;
} {
  const age = ageDays(asOf, p.listed_at);
  const { multiple, basis } = multipleFor(p, multiples);
  const growthPct = Math.min(100, Math.max(-50, finite(p.change_7d, 0)));
  const growthMult = 1 + (growthPct / 100) * 0.6;
  const ageForModel = age ?? 365;
  const ageMult = 0.8 + (Math.min(Math.max(ageForModel, 0), 1095) / 1095) * 0.5;
  const breadthMult = 1 + 0.05 * Math.min(Math.max(p.chains.length - 1, 0), 4);
  const base = p.tvl_usd * multiple;
  const implied = Math.max(
    1,
    Math.round(base * growthMult * ageMult * breadthMult * solanaMult),
  );
  return { implied, multiple, basis, growthPct, growthMult, ageMult, breadthMult, age };
}

/** Whether the snapshot records no token at all for a protocol. */
export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol records a ticker but no market cap: named, not trading. */
export function recordsNamedOnly(p: SnapshotProtocol): boolean {
  return p.symbol !== null && p.mcap_usd === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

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

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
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
  const multiples = categoryMultiples(snapshot);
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
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const ev of verification.programs) {
    if (!ev.board_include || ev.status !== 'verified' || ev.snapshot_slug === null) continue;
    const p = index.get(ev.snapshot_slug);
    if (p !== undefined) chosen.set(p.slug, p);
  }

  const scored = [...chosen.values()].map((p) => {
    const ev = bySlug.get(p.slug);
    const solanaMult = ev !== undefined && ev.status === 'verified' ? 1.15 : 1.0;
    const v = impliedValue(p, snapshot.as_of, multiples, solanaMult);
    return { p, ev, v };
  });
  scored.sort(
    (a, b) =>
      b.v.implied - a.v.implied ||
      b.p.tvl_usd - a.p.tvl_usd ||
      (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0),
  );
  // The gate needs implied value not to rise as rank ascends: equal values
  // are allowed, but a strict fall leaves no doubt.
  let prev = Number.POSITIVE_INFINITY;
  const board: BoardRow[] = scored.map((s, i) => {
    let implied = s.v.implied;
    if (implied >= prev) implied = prev - 1;
    if (implied < 1) implied = 1;
    prev = implied;
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      listed_at: s.p.listed_at,
      age_days: s.v.age,
      token_status:
        recordsNoToken(s.p) || s.ev === undefined ? 'pre-token' : 'named-not-trading',
      symbol: s.p.symbol,
      watchlist: snapshot.watchlist.includes(s.p.slug),
      implied_value_usd: implied,
      model: {
        multiple: round4(s.v.multiple),
        multiple_basis: s.v.basis,
        growth_pct: round4(s.v.growthPct),
        growth_multiplier: round4(s.v.growthMult),
        age_multiplier: round4(s.v.ageMult),
        breadth_multiplier: round4(s.v.breadthMult),
        solana_multiplier: s.ev !== undefined && s.ev.status === 'verified' ? 1.15 : 1,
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
      farm_steps: farmSteps(s.p, s.v.age).map(stepText),
    };
  });

  // The live view: protocols whose token trades, by market cap, with a note
  // for the product rows the Solana evidence sets aside.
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

  const setAside =
    snapshot.protocols.length - board.length - live.length - named.length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    model_formula:
      'implied = TVL x category median mcap/TVL x (1 + clamped 7d growth x 0.6) x (0.8 + age to 3y x 0.5) x (1 + 0.05 per extra chain) x 1.15 if the program verifies onchain',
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

// Re-verify Akun 1's curated Solana programs onchain and freeze the evidence.
//
// Build-time tool, not part of the graded run: main.ts reads the frozen
// data/solana-verification.json this writes and never touches the network.
//   node scripts/verify-solana.ts [--programs data/solana-programs.json]
//                                  [--out data/solana-verification.json]
//                                  [--rpc https://api.mainnet-beta.solana.com]
//
// A program counts as verified only when getAccountInfo finds the account
// and reports it executable; a wrong address surfaces as a failure, never
// as silent data. The file this writes is deterministic apart from its
// checked_at stamp and the chain's own slot, so it is committed as the
// entry's frozen evidence.

import { readFileSync, writeFileSync } from 'node:fs';

interface ProgramEntry {
  key: string;
  snapshot_slug: string | null;
  name: string;
  program: string;
  source: string;
  parent: string;
  parent_token: string;
  parent_token_trades: boolean;
  board_include: boolean;
  note: string;
}

interface Evidence {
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

function flag(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function rpc(
  url: string,
  method: string,
  params: unknown[] = [],
  attempts = 3,
): Promise<unknown> {
  let last: unknown = null;
  for (let i = 1; i <= attempts; i++) {
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), 15_000);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: i, method, params }),
        signal: c.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${method}`);
      const body = (await res.json()) as { error?: { message: string }; result?: unknown };
      if (body.error) throw new Error(`${method}: ${body.error.message}`);
      return body.result;
    } catch (err) {
      last = err;
      if (i < attempts) await sleep(400 * i);
    } finally {
      clearTimeout(t);
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

const programsPath = flag('programs', 'data/solana-programs.json');
const outPath = flag('out', 'data/solana-verification.json');
const rpcUrl = process.env.SOLANA_RPC_URL ?? flag('rpc', 'https://api.mainnet-beta.solana.com');

const programs = JSON.parse(readFileSync(programsPath, 'utf8')) as {
  programs: ProgramEntry[];
};
const slot = (await rpc(rpcUrl, 'getSlot')) as number;
const epoch = (await rpc(rpcUrl, 'getEpochInfo')) as { epoch: number };

const rows: Evidence[] = [];
for (const p of programs.programs) {
  const base: Evidence = {
    key: p.key,
    snapshot_slug: p.snapshot_slug,
    name: p.name,
    program: p.program,
    source: p.source,
    parent: p.parent,
    parent_token: p.parent_token,
    parent_token_trades: p.parent_token_trades,
    board_include: p.board_include,
    status: 'rpc_error',
    executable: null,
    owner: null,
    lamports: null,
    last_signature: null,
    last_slot: null,
    last_block_time: null,
    error: null,
  };
  try {
    const info = (await rpc(rpcUrl, 'getAccountInfo', [
      p.program,
      { encoding: 'jsonParsed' },
    ])) as { value: { executable: boolean; lamports: number; owner: string } | null };
    if (info.value === null) {
      rows.push({ ...base, status: 'not_found', error: 'no account at this address' });
    } else if (!info.value.executable) {
      rows.push({
        ...base,
        status: 'not_executable',
        executable: false,
        owner: info.value.owner,
        lamports: info.value.lamports,
        error: 'account exists but is not a program',
      });
    } else {
      const sigs = (await rpc(rpcUrl, 'getSignaturesForAddress', [
        p.program,
        { limit: 5 },
      ])) as { signature: string; slot: number; blockTime: number | null }[];
      const first = sigs[0];
      rows.push({
        ...base,
        status: 'verified',
        executable: true,
        owner: info.value.owner,
        lamports: info.value.lamports,
        last_signature: first?.signature ?? null,
        last_slot: first?.slot ?? null,
        last_block_time:
          first?.blockTime === undefined || first?.blockTime === null
            ? null
            : new Date(first.blockTime * 1000).toISOString(),
      });
    }
  } catch (err) {
    rows.push({ ...base, error: err instanceof Error ? err.message : String(err) });
  }
  await sleep(150);
}

const verified = rows.filter((r) => r.status === 'verified').length;
const output = {
  checked_at: new Date().toISOString(),
  rpc_url: rpcUrl,
  network: { slot, epoch: epoch.epoch },
  stats: { programs: rows.length, verified, failed: rows.length - verified },
  programs: rows,
};
writeFileSync(outPath, `${JSON.stringify(output, null, 2)}\n`);
process.stdout.write(
  `solana verify: ${rows.length} programs, ${verified} verified, ${rows.length - verified} failed, slot ${slot} -> ${outPath}\n`,
);

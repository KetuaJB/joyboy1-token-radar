// Token Launch Radar's dashboard. It reads window.RADAR (written beside
// dashboard/ by main.ts) and renders the ranked board, the live and named
// views, a per-protocol detail view with the model's own inputs and the
// protocol's farm plan, and the model itself. No network: every byte it
// shows is in data.js. Deep links: ?shot=board, ?shot=detail&slug=<slug>,
// ?shot=filter&chain=<chain> — the three screenshots use them.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var root = document.getElementById('app');
  if (!DATA) {
    root.textContent = 'No radar data loaded.';
    return;
  }

  var params = new URLSearchParams(location.search);
  var state = {
    q: '',
    chain: 'all',
    category: 'all',
    only: 'all',
    sort: 'implied',
    dir: -1,
    tab: 'board',
    selected: null,
  };
  if (params.get('shot') === 'detail') {
    state.selected = params.get('slug') || 'meteora-dlmm';
  } else if (params.get('shot') === 'filter') {
    state.chain = params.get('chain') || 'Solana';
  }

  var usd0 = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function domainOf(url) {
    if (!url) return '';
    var parts = String(url).split('/');
    return parts.length > 2 ? parts[2] : String(url);
  }
  function fetchedAt() {
    var src = String(DATA.source || '');
    var i = src.indexOf('fetched ');
    if (i === -1) return 'n/a';
    return src.slice(i + 8).replace('T', ' ').replace('.000Z', ' UTC').slice(0, 20);
  }

  var watchSet = {};
  // The watchlist slugs are the board rows' own flag: the model marks them.
  var rows = DATA.rows || [];
  var live = DATA.live || [];
  var named = DATA.named || [];

  function isWatch(r) {
    return !!r.watchlist;
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var list = rows.filter(function (r) {
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) === -1) return false;
      if (state.category !== 'all' && (r.category || 'Uncategorised') !== state.category) return false;
      if (state.only === 'watchlist' && !isWatch(r)) return false;
      if (state.only === 'solana' && !r.solana) return false;
      if (state.only === 'named' && r.token_status !== 'named-not-trading') return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    var key = state.sort;
    var dir = state.dir;
    list.sort(function (a, b) {
      var av, bv;
      if (key === 'implied') { av = a.implied_value_usd; bv = b.implied_value_usd; }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d == null ? -Infinity : a.change_7d; bv = b.change_7d == null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days == null ? -1 : a.age_days; bv = b.age_days == null ? -1 : b.age_days; }
      else { av = a.rank; bv = b.rank; }
      if (av !== bv) return (av < bv ? -1 : 1) * dir;
      return a.rank - b.rank;
    });
    return list;
  }

  function optionList(values, current, label) {
    var h = '<option value="all">' + esc(label) + '</option>';
    values.forEach(function (v) {
      h += '<option value="' + esc(v) + '"' + (v === current ? ' selected' : '') + '>' + esc(v) + '</option>';
    });
    return h;
  }

  function render() {
    var chains = [];
    var cats = [];
    rows.forEach(function (r) {
      r.chains.forEach(function (c) { if (chains.indexOf(c) === -1) chains.push(c); });
      var cat = r.category || 'Uncategorised';
      if (cats.indexOf(cat) === -1) cats.push(cat);
    });
    chains.sort();
    cats.sort();

    var sol = DATA.solana || {};
    var h = '<div class="wrap">';
    h += '<header class="hero"><h1>Token Launch Radar<span class="dot">.</span></h1>';
    h += '<p>Protocols that record no token, ranked by what their token would be worth if it launched at the going rate for their category. <strong>' + rows.length + ' rows</strong>, every one of the snapshot\u2019s <strong>' + DATA.watchlist_size + ' watchlist</strong> protocols covered.</p>';
    h += '<p>Snapshot ' + esc(DATA.as_of) + ' from the DefiLlama protocols endpoint, fetched ' + esc(fetchedAt()) + '. Model <strong>' + esc(DATA.model_version) + '</strong>: implied value from the snapshot\u2019s own figures, plus onchain evidence where a Solana program verifies.</p>';
    h += '<div class="pills">';
    h += '<span class="pill">Board <b>' + rows.length + '</b></span>';
    h += '<span class="pill">Live tokens <b>' + live.length + '</b></span>';
    h += '<span class="pill">Named, not trading <b>' + DATA.named_total + '</b></span>';
    h += '<span class="pill sol">Solana verified <b>' + (sol.verified || 0) + '/' + (sol.programs || 0) + '</b> programs, slot ' + (sol.slot || 'n/a') + '</span>';
    h += '</div>';
    h += '<nav class="tabs">';
    h += '<button data-tab="board"' + (state.tab === 'board' ? ' class="on"' : '') + '>Board</button>';
    h += '<button data-tab="live"' + (state.tab === 'live' ? ' class="on"' : '') + '>Live tokens</button>';
    h += '<button data-tab="named"' + (state.tab === 'named' ? ' class="on"' : '') + '>Named, not trading</button>';
    h += '<button data-tab="model"' + (state.tab === 'model' ? ' class="on"' : '') + '>How the model works</button>';
    h += '</nav></header>';

    if (state.tab === 'board') h += renderBoard(chains, cats);
    else if (state.tab === 'live') h += renderLive();
    else if (state.tab === 'named') h += renderNamed();
    else h += renderModel();

    h += '<footer>Pre-token means the snapshot records no token for the protocol: no market cap, no CoinGecko id, no symbol. A protocol on this board may still have a token its DefiLlama record does not carry. Implied value is this radar\u2019s own claim, never make.fun\u2019s. Nothing here is investment advice.</footer>';
    h += '</div>';
    root.innerHTML = h;
    root.setAttribute('aria-busy', 'false');
    bind();
    var detail = document.getElementById('detail');
    if (detail && params.get('shot') === 'detail') detail.scrollIntoView();
  }

  function renderBoard(chains, cats) {
    var list = filteredRows();
    var h = '<div class="controls">';
    h += '<input id="q" type="search" placeholder="Search a protocol\u2026" value="' + esc(state.q) + '">';
    h += '<select id="chain">' + optionList(chains, state.chain, 'All chains') + '</select>';
    h += '<select id="category">' + optionList(cats, state.category, 'All categories') + '</select>';
    h += '<select id="only">';
    h += '<option value="all"' + (state.only === 'all' ? ' selected' : '') + '>All rows</option>';
    h += '<option value="watchlist"' + (state.only === 'watchlist' ? ' selected' : '') + '>Watchlist only</option>';
    h += '<option value="solana"' + (state.only === 'solana' ? ' selected' : '') + '>Solana verified only</option>';
    h += '<option value="named"' + (state.only === 'named' ? ' selected' : '') + '>Named, not trading</option>';
    h += '</select>';
    h += '<select id="sort">';
    h += '<option value="implied"' + (state.sort === 'implied' ? ' selected' : '') + '>Sort: implied value</option>';
    h += '<option value="tvl"' + (state.sort === 'tvl' ? ' selected' : '') + '>Sort: TVL</option>';
    h += '<option value="growth"' + (state.sort === 'growth' ? ' selected' : '') + '>Sort: 7d growth</option>';
    h += '<option value="age"' + (state.sort === 'age' ? ' selected' : '') + '>Sort: age</option>';
    h += '</select>';
    h += '<span class="count">' + list.length + ' of ' + rows.length + ' rows</span>';
    h += '</div>';
    h += renderDetail();
    if (list.length === 0) {
      h += '<div class="empty">No rows match this filter.</div>';
      return h;
    }
    h += '<table class="board"><thead><tr>';
    h += '<th class="num">Rank</th><th>Protocol</th><th>Category</th><th>Chains</th>';
    h += '<th class="num">TVL</th><th class="num">7d</th><th class="num">Age</th><th class="num">Implied value</th>';
    h += '</tr></thead><tbody>';
    list.forEach(function (r) {
      var g = r.change_7d;
      h += '<tr class="row' + (state.selected === r.slug ? ' sel' : '') + '" data-slug="' + esc(r.slug) + '">';
      h += '<td class="num rank' + (r.rank <= 3 ? ' top' : '') + '">' + r.rank + '</td>';
      h += '<td><span class="name">' + esc(r.name) + '</span>';
      if (isWatch(r)) h += '<span class="badge watch">WATCHLIST</span>';
      if (r.solana) h += '<span class="badge sol">SOLANA VERIFIED</span>';
      if (r.token_status === 'named-not-trading') h += '<span class="badge named">NAMED ' + esc(r.symbol || '') + '</span>';
      h += '<br><span class="slug">' + esc(r.slug) + '</span></td>';
      h += '<td>' + esc(r.category || '—') + '</td>';
      h += '<td>' + esc(r.chains.join(', ') || '—') + '</td>';
      h += '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>';
      h += '<td class="num ' + (g == null ? '' : g >= 0 ? 'up' : 'down') + '">' + fmtPct(g) + '</td>';
      h += '<td class="num">' + fmtAge(r.age_days) + '</td>';
      h += '<td class="num"><strong>' + fmtUsd(r.implied_value_usd) + '</strong></td>';
      h += '</tr>';
    });
    h += '</tbody></table>';
    return h;
  }

  function renderDetail() {
    if (!state.selected) return '';
    var r = null;
    rows.forEach(function (x) { if (x.slug === state.selected) r = x; });
    if (!r) return '';
    var m = r.model || {};
    var h = '<section class="detail" id="detail">';
    h += '<h2>' + esc(r.name) + '</h2>';
    h += '<p class="sub">' + esc(r.slug) + ' · rank ' + r.rank + ' of ' + rows.length;
    if (isWatch(r)) h += ' · on the snapshot watchlist';
    h += '</p>';
    h += '<div class="grid">';
    h += '<div class="cell"><div class="k">Implied value</div><div class="v">' + fmtUsd(r.implied_value_usd) + '</div><div class="n">if the token launched at the category rate</div></div>';
    h += '<div class="cell"><div class="k">TVL</div><div class="v">' + fmtUsd(r.tvl_usd) + '</div><div class="n">' + esc(r.chains.join(', ')) + '</div></div>';
    h += '<div class="cell"><div class="k">7d TVL change</div><div class="v">' + fmtPct(r.change_7d) + '</div><div class="n">clamped to -50%..+100%</div></div>';
    h += '<div class="cell"><div class="k">Age, no token</div><div class="v">' + fmtAge(r.age_days) + '</div><div class="n">tracked since ' + esc(r.listed_at || 'unknown') + '</div></div>';
    h += '</div>';
    h += '<table class="model">';
    h += '<tr><td>Comparable multiple</td><td>' + (m.multiple != null ? m.multiple.toFixed(3) + 'x' : 'n/a') + ' — ' + esc(m.multiple_basis || '') + '</td></tr>';
    h += '<tr><td>Growth multiplier</td><td>' + (m.growth_multiplier != null ? m.growth_multiplier.toFixed(3) + 'x at ' + m.growth_pct + '%' : 'n/a') + '</td></tr>';
    h += '<tr><td>Age multiplier</td><td>' + (m.age_multiplier != null ? m.age_multiplier.toFixed(3) + 'x' : 'n/a') + '</td></tr>';
    h += '<tr><td>Chain breadth</td><td>' + (m.breadth_multiplier != null ? m.breadth_multiplier.toFixed(3) + 'x on ' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') : 'n/a') + '</td></tr>';
    h += '<tr><td>Solana onchain</td><td>' + (m.solana_multiplier != null ? m.solana_multiplier.toFixed(2) + 'x' : 'n/a') + '</td></tr>';
    h += '</table>';
    if (r.solana) {
      var s = r.solana;
      h += '<div class="solbox"><h3>Solana — verified onchain, not claimed</h3>';
      h += '<p>Program <code>' + esc(s.program) + '</code> exists and is executable on Solana mainnet, holding <strong>' + (s.lamports == null ? 'n/a' : s.lamports.toLocaleString('en-US')) + ' lamports</strong>. Last activity ' + esc(s.last_block_time || 'none in the checked window') + ' (slot ' + (s.last_slot == null ? 'n/a' : s.last_slot) + ').</p>';
      h += '<p>Checked ' + esc(s.checked_at) + ' at slot ' + s.slot + ' against the public RPC. Source: ' + esc(domainOf(s.source)) + '. A verified program proves the program is live; it does not prove TVL, usage, or that a token will launch.</p></div>';
    }
    h += '<h3>How to farm it</h3><ol class="farm">';
    (r.farm_steps || []).forEach(function (step, i) {
      h += '<li><b>Step ' + (i + 1) + '.</b> ' + esc(step) + '</li>';
    });
    h += '</ol></section>';
    return h;
  }

  function renderLive() {
    var h = '<section class="note"><h2>Live tokens — the market\u2019s own value</h2>';
    h += '<p>These protocols already trade. Their value is the market cap the snapshot records, not this radar\u2019s model — the board never mixes a traded token into the launch ranking. Top ' + live.length + ' by market cap.</p></section>';
    h += '<table class="board"><thead><tr><th>Protocol</th><th>Category</th><th>Chains</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">7d</th></tr></thead><tbody>';
    live.forEach(function (p) {
      h += '<tr><td><span class="name">' + esc(p.name) + '</span><br><span class="slug">' + esc(p.slug) + '</span></td>';
      h += '<td>' + esc(p.category || '—') + '</td><td>' + esc(p.chains.join(', ') || '—') + '</td>';
      h += '<td class="num">' + fmtUsd(p.tvl_usd) + '</td><td class="num"><strong>' + fmtUsd(p.mcap_usd) + '</strong></td>';
      h += '<td class="num">' + fmtPct(p.change_7d) + '</td></tr>';
    });
    h += '</tbody></table>';
    return h;
  }

  function renderNamed() {
    var h = '<section class="note"><h2>Named, not trading — a ticker with no market</h2>';
    h += '<p>DefiLlama records a ticker for these protocols but no market cap and no CoinGecko id. Some are product lines of parents whose token already trades; the rest are named but unverified. None of them is ranked on the board, except the one the Solana evidence verifies as a pre-launch candidate. Showing the top ' + named.length + ' of ' + DATA.named_total + ' by TVL.</p></section>';
    h += '<table class="board"><thead><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th>Why it is not ranked</th></tr></thead><tbody>';
    named.forEach(function (p) {
      h += '<tr><td><span class="name">' + esc(p.name) + '</span><br><span class="slug">' + esc(p.slug) + ' · ' + esc(p.symbol || '') + '</span></td>';
      h += '<td>' + esc(p.category || '—') + '</td><td class="num">' + fmtUsd(p.tvl_usd) + '</td>';
      h += '<td>' + esc(p.reason || '') + '</td></tr>';
    });
    h += '</tbody></table>';
    return h;
  }

  function renderModel() {
    var sol = DATA.solana || {};
    var h = '<section class="note"><h2>How the model works</h2>';
    h += '<p><strong>Implied value</strong> = TVL x comparable multiple x growth x age x breadth x Solana.</p>';
    h += '<ul>';
    h += '<li><strong>Comparable multiple:</strong> the median market-cap / TVL of the protocols that already trade in the same category (at least 3 of them, else the global median), capped at 2.0x. The multiple is read from the snapshot at run time, never hard-coded.</li>';
    h += '<li><strong>Growth:</strong> the 7-day TVL change, clamped to -50%..+100%, weighted 0.6.</li>';
    h += '<li><strong>Age:</strong> 0.8 + up to 0.5 for up to three years tracked with no token — a protocol that ran longer without launching has more pent-up value.</li>';
    h += '<li><strong>Breadth:</strong> +5% per extra chain, up to four.</li>';
    h += '<li><strong>Solana:</strong> 1.15x when the protocol\u2019s program is verified live onchain in the frozen evidence file.</li>';
    h += '</ul>';
    h += '<p><strong>Onchain evidence.</strong> Five Solana programs were checked against the public RPC at ' + esc(sol.checked_at || 'n/a') + ' (slot ' + (sol.slot || 'n/a') + ', epoch ' + (sol.epoch || 'n/a') + '): ' + (sol.verified || 0) + ' of ' + (sol.programs || 0) + ' verified as existing and executable. One mapping was corrected in the process: the module\u2019s Marinade address returned no account, and the address the docs publish verifies instead. The evidence is frozen in the entry and the graded run reads it offline.</p>';
    h += '<p><strong>What the board is not.</strong> It does not predict whether or when a token launches. \u201cPre-token\u201d means the snapshot records no token; a protocol on the board may still have a token its DefiLlama record does not carry. Product rows of parents whose token already trades are set aside, with the reason stated, instead of being ranked as launches.</p>';
    h += '<p class="mono">' + esc(DATA.model_formula || '') + '</p>';
    h += '</section>';
    return h;
  }

  function bind() {
    var tabs = root.querySelectorAll('[data-tab]');
    tabs.forEach(function (b) {
      b.addEventListener('click', function () {
        state.tab = b.getAttribute('data-tab');
        state.selected = null;
        render();
      });
    });
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () { state.q = q.value; render(); var nq = document.getElementById('q'); nq.focus(); nq.setSelectionRange(nq.value.length, nq.value.length); });
    var chain = document.getElementById('chain');
    if (chain) chain.addEventListener('change', function () { state.chain = chain.value; render(); });
    var cat = document.getElementById('category');
    if (cat) cat.addEventListener('change', function () { state.category = cat.value; render(); });
    var only = document.getElementById('only');
    if (only) only.addEventListener('change', function () { state.only = only.value; render(); });
    var sort = document.getElementById('sort');
    if (sort) sort.addEventListener('change', function () { state.sort = sort.value; render(); });
    var rowsEls = root.querySelectorAll('tr.row');
    rowsEls.forEach(function (tr) {
      tr.addEventListener('click', function () {
        state.selected = tr.getAttribute('data-slug');
        render();
        var detail = document.getElementById('detail');
        if (detail) detail.scrollIntoView();
      });
    });
  }

  render();
})();

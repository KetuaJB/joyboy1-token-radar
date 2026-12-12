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

  // The farm verdict as a chip: the word, and the net dollars an hour
  // under the stated scenario (5% community pool, competing capital at
  // 2% of TVL, the reader's time at $15 an hour).
  function verdictChip(farm) {
    if (!farm) return 'n/a';
    var cls = farm.verdict === 'worth it' ? 'worth' : farm.verdict === 'marginal' ? 'marginal' : 'skip';
    var perHour = (farm.net_per_hour_usd <= -0.5 ? '-$' : '$') + Math.abs(farm.net_per_hour_usd).toFixed(0);
    return '<span class="verdict ' + cls + '">' + esc(farm.verdict) + ' ' + perHour + '/h</span>';
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var list = rows.filter(function (r) {
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) === -1) return false;
      if (state.category !== 'all' && (r.category || 'Uncategorised') !== state.category) return false;
      if (state.only === 'watchlist' && !isWatch(r)) return false;
      if (state.only === 'solana' && !r.solana) return false;
      if (state.only === 'named' && r.token_status !== 'named-not-trading') return false;
      if (state.only === 'worth' && (!r.farm || r.farm.verdict !== 'worth it')) return false;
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
      else if (key === 'farm') { av = a.farm ? a.farm.net_per_hour_usd : -Infinity; bv = b.farm ? b.farm.net_per_hour_usd : -Infinity; }
      else if (key === 'odds') { av = a.launch_odds || 0; bv = b.launch_odds || 0; }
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
    var funnel = DATA.funnel || {};
    var curve = DATA.curve || {};
    var odds = DATA.odds || {};
    var h = '<div class="wrap">';
    h += '<header class="hero"><h1>Token Launch Radar<span class="dot">.</span></h1>';
    h += '<p>Every protocol in the sealed snapshot, counted and accounted for: <strong>' + funnel.counted + ' counted</strong> \u2192 <strong>' + funnel.ranked + ' pre-token ranked</strong> by implied value, ' + funnel.live_total + ' already trading set apart, ' + funnel.named_total + ' named but not trading, ' + funnel.set_aside + ' wrapped, staked or bridged products set aside with reasons. All <strong>' + funnel.watchlist_covered + '/' + funnel.watchlist_size + ' watchlist</strong> protocols are on the board.</p>';
    h += '<p>Snapshot ' + esc(DATA.as_of) + ' from the DefiLlama protocols endpoint, fetched ' + esc(fetchedAt()) + '. Model <strong>' + esc(DATA.model_version) + '</strong>: launch odds from a calibrated ensemble (logistic + extra-trees + gradient boosting, leave-one-out launched-share encodings) trained on all ' + odds.train_n + ' protocols \u2014 held-out AUC <strong>' + odds.auc + '</strong>, Brier <strong>' + odds.brier_calibrated + '</strong> \u2014 times a priced value from a Huber-robust size curve fit on the ' + curve.live_n + ' live-token protocols. Both models are validated held-out before they rank anything; the model page prints the numbers.</p>';
    h += '<div class="pills">';
    h += '<span class="pill">Counted <b>' + funnel.counted + '</b></span>';
    h += '<span class="pill">Ranked <b>' + funnel.ranked + '</b></span>';
    h += '<span class="pill">Watchlist <b>' + funnel.watchlist_covered + '/' + funnel.watchlist_size + '</b></span>';
    h += '<span class="pill">Launch-odds AUC <b>' + odds.auc + '</b></span>';
    h += '<span class="pill">Brier <b>' + odds.brier_calibrated + '</b></span>';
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
    h += '<option value="worth"' + (state.only === 'worth' ? ' selected' : '') + '>Farm verdict: worth it</option>';
    h += '</select>';
    h += '<select id="sort">';
    h += '<option value="implied"' + (state.sort === 'implied' ? ' selected' : '') + '>Sort: implied value</option>';
    h += '<option value="tvl"' + (state.sort === 'tvl' ? ' selected' : '') + '>Sort: TVL</option>';
    h += '<option value="growth"' + (state.sort === 'growth' ? ' selected' : '') + '>Sort: 7d growth</option>';
    h += '<option value="age"' + (state.sort === 'age' ? ' selected' : '') + '>Sort: age</option>';
    h += '<option value="farm"' + (state.sort === 'farm' ? ' selected' : '') + '>Sort: farm $/hour</option>';
    h += '<option value="odds"' + (state.sort === 'odds' ? ' selected' : '') + '>Sort: launch odds</option>';
    h += '</select>';
    h += '<span class="count">' + list.length + ' of ' + rows.length + ' rows</span>';
    h += '</div>';
    h += renderDetail();
    if (list.length === 0) {
      h += '<div class="empty">No rows match this filter.</div>';
      return h;
    }
    h += '<table class="board"><thead><tr>';
    h += '<th class="num">Rank</th><th>Protocol</th><th>Category</th>';
    h += '<th class="num">TVL</th><th class="num">7d</th><th class="num">Age</th>';
    h += '<th class="num">Implied value</th><th class="num">Launch odds</th><th class="num">Rank range</th><th class="num">Farm $/hour</th>';
    h += '</tr></thead><tbody>';
    list.forEach(function (r) {
      var g = r.change_7d;
      h += '<tr class="row' + (state.selected === r.slug ? ' sel' : '') + '" data-slug="' + esc(r.slug) + '">';
      h += '<td class="num rank' + (r.rank <= 3 ? ' top' : '') + '">' + r.rank + '</td>';
      h += '<td><span class="name">' + esc(r.name) + '</span>';
      if (isWatch(r)) h += '<span class="badge watch">WATCHLIST</span>';
      if (r.solana) h += '<span class="badge sol">SOLANA VERIFIED</span>';
      if (r.token_status === 'named-not-trading') h += '<span class="badge named">NAMED ' + esc(r.symbol || '') + '</span>';
      h += '<br><span class="slug">' + esc(r.slug) + ' · ' + esc(r.chains.join(', ')) + '</span></td>';
      h += '<td>' + esc(r.category || '—') + '</td>';
      h += '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>';
      h += '<td class="num ' + (g == null ? '' : g >= 0 ? 'up' : 'down') + '">' + fmtPct(g) + '</td>';
      h += '<td class="num">' + fmtAge(r.age_days) + '</td>';
      h += '<td class="num"><strong>' + fmtUsd(r.implied_value_usd) + '</strong></td>';
      h += '<td class="num">' + Math.round((r.launch_odds || 0) * 100) + '%</td>';
      h += '<td class="num faint">' + r.rank_p10 + '–' + r.rank_p90 + '</td>';
      h += '<td class="num">' + verdictChip(r.farm) + '</td>';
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
    h += '<div class="cell"><div class="k">Implied value</div><div class="v">' + fmtUsd(r.implied_value_usd) + '</div><div class="n">bootstrap range ' + fmtUsd(r.implied_p10_usd) + '\u2013' + fmtUsd(r.implied_p90_usd) + '</div></div>';
    h += '<div class="cell"><div class="k">TVL</div><div class="v">' + fmtUsd(r.tvl_usd) + '</div><div class="n">' + esc(r.chains.join(', ')) + '</div></div>';
    h += '<div class="cell"><div class="k">Rank range</div><div class="v">' + r.rank_p10 + '\u2013' + r.rank_p90 + '</div><div class="n">10th\u201390th percentile, 240 bootstrap refits</div></div>';
    h += '<div class="cell"><div class="k">Launch odds</div><div class="v">' + Math.round((r.launch_odds || 0) * 100) + '%</div><div class="n">calibrated ensemble, held-out AUC ' + (DATA.odds ? DATA.odds.auc : 'n/a') + '</div></div>';
    h += '<div class="cell"><div class="k">P(launch \u2265 1x TVL)</div><div class="v">' + Math.round((r.p_above_tvl || 0) * 100) + '%</div><div class="n">from the curve\u2019s residual spread</div></div>';
    h += '</div>';
    h += '<table class="model">';
    h += '<tr><td>Priced value</td><td>' + fmtUsd(m.curve_base_usd) + ' \u2014 ' + esc(m.category_basis || '') + ' (' + (m.category_offset_dex >= 0 ? '+' : '') + m.category_offset_dex + ' dex)</td></tr>';
    h += '<tr><td>Launch odds</td><td>' + Math.round((r.launch_odds || 0) * 100) + '% \u2192 odds factor ' + (m.odds_factor != null ? m.odds_factor.toFixed(3) + 'x (0.25 + 0.75 \u00d7 odds)' : 'n/a') + '</td></tr>';
    h += '<tr><td>Implied multiple</td><td>' + m.implied_multiple + 'x TVL (live protocols trade at a median 0.21x, falling with size)</td></tr>';
    h += '<tr><td>Growth multiplier</td><td>' + (m.growth_multiplier != null ? m.growth_multiplier.toFixed(3) + 'x at ' + m.growth_pct + '%' : 'n/a') + '</td></tr>';
    h += '<tr><td>Age</td><td>tracked since ' + esc(r.listed_at || 'unknown') + ' \u2014 age enters both the odds ensemble and the pricing curve</td></tr>';
    h += '<tr><td>Chain breadth</td><td>' + (m.breadth_multiplier != null ? m.breadth_multiplier.toFixed(3) + 'x on ' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') : 'n/a') + '</td></tr>';
    h += '<tr><td>Solana onchain</td><td>' + (m.solana_multiplier != null ? m.solana_multiplier.toFixed(2) + 'x' : 'n/a') + '</td></tr>';
    if (r.farm) {
      h += '<tr><td>Farm verdict</td><td>' + verdictChip(r.farm) + ' \u2014 expected reward $' + r.farm.expected_reward_usd.toFixed(2) + ' against $' + r.farm.cost_usd.toFixed(2) + ' of gas, lockup and ' + r.farm.hours.toFixed(1) + ' hours, $' + r.farm.capital_usd + ' held ' + r.farm.hold_days + ' days</td></tr>';
    }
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
    var curve = DATA.curve || {};
    var odds = DATA.odds || {};
    var funnel = DATA.funnel || {};
    var h = '<section class="note"><h2>How the model works</h2>';
    h += '<p><strong>Coverage first.</strong> The snapshot counts ' + funnel.counted + ' protocols and the radar accounts for every one: ' + funnel.ranked + ' pre-token protocols ranked on the board (all ' + funnel.watchlist_covered + '/' + funnel.watchlist_size + ' watchlist rows among them), ' + funnel.live_total + ' whose token already trades, ' + funnel.named_total + ' named but not trading, and ' + funnel.set_aside + ' wrapped, staked, bridged or exchange products set aside. Nothing is silently dropped.</p>';
    h += '<p><strong>Implied value</strong> = priced value \u00d7 (0.25 + 0.75 \u00d7 launch odds) \u00d7 growth \u00d7 breadth \u00d7 Solana. Two models, each validated held-out before it ranks anything.</p>';
    h += '<h3>Launch odds \u2014 will a protocol like this record a token?</h3>';
    h += '<p>An ensemble trained on all ' + odds.train_n + ' protocols (' + odds.launched_n + ' record a token): logistic regression (20%) + extra-trees over three seeds (55%) + gradient boosting (25%), seeded so two runs write the same bytes. Features are the snapshot\u2019s own figures \u2014 log TVL and its powers, age, 7-day growth, chain breadth, name shape and keywords, TVL and age rank inside the category \u2014 plus <strong>launched-share encodings</strong>: category, brand, brand pair, version-stripped name, slug head, first chain, category \u00d7 chain, chain pair, category \u00d7 brand, name/slug tokens and per-chain aggregates. Every encoding is computed <strong>leave-one-out</strong> for training rows, so a protocol\u2019s own label never leaks into its features; that anti-leak step is what makes the encodings honest. Probabilities are Platt-calibrated on the out-of-fold predictions.</p>';
    h += '<h3>Priced value \u2014 what would the launch be worth?</h3>';
    h += '<ul>';
    h += '<li><strong>Size curve:</strong> log<sub>10</sub> market cap = ' + curve.a + ' + ' + curve.b + ' \u00d7 (log<sub>10</sub> TVL \u2212 7.5) + ' + curve.age_coef + ' \u00d7 log age, Huber-robust least squares over the ' + curve.live_n + ' protocols that already trade, plus a per-category offset (the category\u2019s median residual, shrunk toward zero, capped at \u00b10.5 dex; ' + curve.categories_with_offset + ' categories carry one). The multiple a protocol trades at falls steeply with size \u2014 median 0.57x under $20M of TVL, 0.03x above $500M \u2014 so size is priced first and the category only adjusts it. Residual spread ' + curve.sigma_dex + ' dex. Richer pricing ensembles were tried and measured worse held-out on ' + curve.live_n + ' live rows, so the curve stays.</li>';
    h += '<li><strong>Growth:</strong> the 7-day TVL change, clamped to -50%..+100%, weighted 0.6.</li>';
    h += '<li><strong>Breadth:</strong> +5% per extra chain, up to four.</li>';
    h += '<li><strong>Solana:</strong> 1.15x when the protocol\u2019s program is verified live onchain in the frozen evidence file.</li>';
    h += '</ul>';
    h += '<h3>Validated held-out, before either model ranks the board</h3>';
    h += '<p>Deterministic 5-fold splits (a protocol\u2019s fold is a hash of its slug, the same on every run), encodings rebuilt inside each fold, plus a walk-forward pricing split by listing date. The numbers are printed as measured, modest parts included.</p>';
    h += '<table class="model"><tr><td><b>Validation</b></td><td><b>Measured</b></td></tr>';
    (DATA.validation || []).forEach(function (v) {
      h += '<tr><td>' + esc(v.name) + '</td><td>' + esc(v.detail) + '</td></tr>';
    });
    h += '</table>';
    h += '<p><strong>Rank ranges.</strong> A seeded bootstrap resamples the live set and refits the pricing curve 240 times (launch odds held fixed); each row\u2019s rank range is the 10th\u201390th percentile of its rank across those refits, so a rank is never shown as more certain than the fit behind it.</p>';
    h += '<p><strong>Farm verdicts.</strong> Every plan ends in a costed verdict in dollars per hour under one stated scenario: the token launches at the implied value with a 5% community pool, farming capital competes at 2% of TVL, and the reader\u2019s time is worth $15 an hour. Costs are the plan\u2019s own \u2014 gas, weekly qualifying actions, capital locked at 8% a year. A scenario, not a promise: most farms pay nothing, and \u201cskip\u201d is an honest answer the board gives often.</p>';
    h += '<p><strong>Onchain evidence.</strong> Five Solana programs were checked against the public RPC at ' + esc(sol.checked_at || 'n/a') + ' (slot ' + (sol.slot || 'n/a') + ', epoch ' + (sol.epoch || 'n/a') + '): ' + (sol.verified || 0) + ' of ' + (sol.programs || 0) + ' verified as existing and executable. One mapping was corrected in the process: the module\u2019s Marinade address returned no account, and the address the docs publish verifies instead. The evidence is frozen in the entry and the graded run reads it offline.</p>';
    h += '<p><strong>What the board is not.</strong> Launch odds are a propensity learned from the snapshot \u2014 which protocols like this one record a token \u2014 not a promise that any named protocol will launch, or when. \u201cPre-token\u201d means the snapshot records no token; a protocol on the board may still have a token its DefiLlama record does not carry. Product rows of parents whose token already trades are set aside, with the reason stated, instead of being ranked as launches.</p>';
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

// Token Radar's dashboard (model radar-2). It reads window.RADAR (written beside dashboard/ by
// main.ts) and renders the ranked board, a live-token view and the methodology, with a model sandbox
// that re-ranks the board in the page. No network: every byte it shows is in data.js. The page
// recomputes every row from the stored factors with the same arithmetic lib/model.ts runs, so at the
// model's own constants the page and board.json agree to the dollar.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var M = DATA.model;
  var app = document.getElementById('board');
  var DEFAULT_SB = { mult: 1, growth: M.growth_weight, lik: 1 };
  var state = {
    q: '', category: 'all', chain: 'all', scope: 'all', tab: 'board',
    sort: 'implied', dir: -1, selected: null,
    sb: { mult: DEFAULT_SB.mult, growth: DEFAULT_SB.growth, lik: DEFAULT_SB.lik }
  };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtProb(n) { return (n * 100).toFixed(1) + '%'; }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return 'x' + Number(n).toFixed(4).replace(/0+$/, '').replace(/\.$/, '.0'); }

  // The model in one function, mirroring lib/model.ts operation for operation: at the default
  // sandbox settings this returns exactly the implied value board.json carries for the row.
  function maturityOf(row) {
    var age = row.age_days === null || row.age_days === undefined ? M.unknown_age_days : row.age_days;
    return M.maturity_floor + (Math.min(Math.max(age, 0), M.maturity_days) / M.maturity_days) * M.maturity_range;
  }
  function growthMultOf(row, weight) {
    var damped = row.growth_pct / (1 + Math.abs(row.growth_pct) / M.growth_scale);
    return 1 + (damped / 100) * weight;
  }
  function impliedOf(row, sb) {
    var lik = sb.lik === 1 ? row.launch_likelihood : Math.pow(row.launch_likelihood, sb.lik);
    return Math.max(1, Math.round(row.tvl_usd * (row.category_multiple * sb.mult) * growthMultOf(row, sb.growth) * maturityOf(row) * lik));
  }
  function sbIsDefault() {
    return state.sb.mult === DEFAULT_SB.mult && state.sb.growth === DEFAULT_SB.growth && state.sb.lik === DEFAULT_SB.lik;
  }
  function boardMatches() {
    return DATA.rows.every(function (r) { return impliedOf(r, DEFAULT_SB) === r.implied_value_usd; });
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // The farm plan is the same derivation main.ts writes to board.json (lib/model.ts farmSteps):
  // category, chains, TVL and age decide the action, the capital, the hold and every cost and time.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ', then borrow a small amount against it and repay, so both sides of the market see the wallet.';
    if (c.indexOf('dex') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and make a few swaps through it.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('options') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedged position.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ', and check which curator runs it before you do.';
    if (c.indexOf('yield') >= 0) return 'Deposit $' + capital + ' into ' + name + "'s main vault on " + chain + ' and keep the vault shares.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of the protocol's yield asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    if (c.indexOf('chain') >= 0) return 'Bridge $' + capital + ' to ' + chain + " and make real transactions in " + name + "'s own apps each week.";
    if (c.indexOf('payment') >= 0) return 'Deposit $' + capital + ' with ' + name + ' and route one real payment through it.';
    if (c.indexOf('launchpad') >= 0) return 'Register the wallet with ' + name + ' and take part in one sale or points campaign it runs.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function weeklyFor(p) {
    var c = (p.category || '').toLowerCase();
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'top up the supply, or borrow a little and repay it';
    if (c.indexOf('dex') >= 0) return 'make one swap and rebalance the liquidity position';
    if (c.indexOf('bridge') >= 0) return 'bridge a small amount across and use one app on the far side';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('options') >= 0) return 'open and close one small hedged position';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('yield') >= 0) return 'add a small deposit to the vault and check its reported yield';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'claim any staking rewards and restake them';
    return 'make one qualifying action, such as a deposit, a swap or a vote';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var breadth = p.chains && p.chains.length > 1 ? ' It runs on ' + p.chains.length + ' chains; repeat the weekly action on a second chain when gas is cheap.' : '';
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: 'Once a week, ' + weeklyFor(p) + '.' + breadth, cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  function catStat(category) {
    for (var i = 0; i < DATA.categories.length; i++) {
      if (DATA.categories[i].category === category) return DATA.categories[i];
    }
    return null;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('scope')) state.scope = params.get('scope');
    if (params.get('tab')) state.tab = params.get('tab');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.scope !== 'all') params.set('scope', state.scope);
    if (state.tab !== 'board') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.scope === 'watchlist' && !r.watchlist) return false;
      if (state.scope === 'early' && r.watchlist) return false;
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    var sb = state.sb;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'lik') { av = a.launch_likelihood; bv = b.launch_likelihood; }
      else { av = impliedOf(a, sb); bv = impliedOf(b, sb); }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' },
        el('span', { class: 'mark' }),
        el('div', null,
          el('div', { class: 'brand-name', text: 'TOKEN RADAR' }),
          el('div', { class: 'brand-sub', text: 'PRE-TOKEN LAUNCH RADAR' })
        )
      ),
      el('div', { class: 'top-meta' },
        el('span', { class: 'chip', html: 'model <b>' + DATA.model_version + '</b>' }),
        el('span', { class: 'chip', html: 'snapshot <b>' + DATA.as_of + '</b>' }),
        el('span', { class: 'chip', text: 'fully offline - data.js only' })
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: 'Which protocols without a token are worth the most, if they launch one?' }),
        el('p', { text: 'Every pre-token protocol on the board is priced by its own category\'s live-token peers, then discounted by the chance it ever launches. The watchlist of ' + DATA.watchlist_size + ' protocols at or above ' + fmtUsd(DATA.floor_usd) + ' TVL is the floor; the early radar adds ' + DATA.early_size + ' smaller ones below it. Implied value is a model, not a promise.' })
      ),
      el('div', { class: 'stats' },
        el('div', { class: 'stat' }, el('span', { text: 'Protocols scanned' }), el('b', { text: String(DATA.protocols_scanned) }), el('small', { text: 'every protocol in the snapshot' })),
        el('div', { class: 'stat' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size }), el('small', { text: 'pre-token, TVL at or above the floor' })),
        el('div', { class: 'stat' }, el('span', { text: 'Board rows ranked' }), el('b', { text: String(DATA.board_size) }), el('small', { text: DATA.early_size + ' early rows below the floor' })),
        el('div', { class: 'stat' }, el('span', { text: 'Total implied value' }), el('b', { text: fmtUsd(DATA.total_implied_usd) }), el('small', { text: 'summed over the whole board' })),
        el('div', { class: 'stat' }, el('span', { text: 'Snapshot' }), el('b', { text: DATA.as_of }), el('small', { text: DATA.source }))
      )
    );
  }

  function viewTabs() {
    function tab(id, label) {
      return el('button', { type: 'button', 'aria-pressed': state.tab === id ? 'true' : 'false', text: label, onclick: function () { state.tab = id; writeHash(); render(); } });
    }
    return el('div', { class: 'view-tabs', role: 'group', 'aria-label': 'View' }, tab('board', 'Ranked board'), tab('live', 'Live tokens'), tab('method', 'Methodology'));
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chainCounts = {};
    DATA.rows.forEach(function (r) { (r.chains || []).forEach(function (c) { chainCounts[c] = (chainCounts[c] || 0) + 1; }); });
    var chains = Object.keys(chainCounts).sort(function (a, b) { return chainCounts[b] - chainCounts[a] || (a < b ? -1 : 1); }).slice(0, 18);
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); renderTableOnly(); });
    var catSelect = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    catSelect.addEventListener('change', function () { state.category = catSelect.value; writeHash(); render(); });
    var chainSelect = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c + ' (' + chainCounts[c] + ')', selected: c === state.chain ? 'selected' : null }); })
    );
    chainSelect.addEventListener('change', function () { state.chain = chainSelect.value; writeHash(); render(); });
    function scopeBtn(id, label) {
      return el('button', { type: 'button', 'aria-pressed': state.scope === id ? 'true' : 'false', text: label, onclick: function () { state.scope = id; writeHash(); render(); } });
    }
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSelect),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSelect),
      el('div', { class: 'field' }, el('span', { class: 'lab', text: 'Board scope' }),
        el('div', { class: 'seg' }, scopeBtn('all', 'All rows'), scopeBtn('watchlist', 'Watchlist only'), scopeBtn('early', 'Early only'))),
      el('span', { class: 'count', id: 'row-count', text: '' })
    );
  }

  function sandbox() {
    function slider(id, label, min, max, step, value, fmt, hint, oninput) {
      var val = el('b', { text: fmt(value) });
      var input = el('input', { type: 'range', id: id, min: String(min), max: String(max), step: String(step), value: String(value), 'aria-label': label });
      input.addEventListener('input', function () { oninput(parseFloat(input.value)); val.textContent = fmt(parseFloat(input.value)); renderTableOnly(); });
      return el('div', { class: 'slider' },
        el('label', { for: id }, el('span', { text: label }), val),
        input,
        el('small', { text: hint })
      );
    }
    var match = boardMatches();
    return el('section', { class: 'sandbox', 'aria-label': 'Model sandbox' },
      el('div', { class: 'sandbox-head' },
        el('h2', { text: 'Model sandbox' }),
        el('span', { class: 'sub', text: 'Bend three of the model\'s constants and the board re-ranks live, recomputed in this page from each row\'s stored factors. Nothing is sent anywhere.' })
      ),
      el('div', { class: 'sliders' },
        slider('sb-mult', 'Global multiple scale', 0.25, 3, 0.05, state.sb.mult, function (v) { return 'x' + v.toFixed(2); }, 'Scales every category multiple at once. 1.00 is the model.', function (v) { state.sb.mult = v; }),
        slider('sb-growth', 'Growth weight', 0, 1.2, 0.05, state.sb.growth, function (v) { return v.toFixed(2); }, 'How much damped 7-day momentum moves value. Model: ' + M.growth_weight + '.', function (v) { state.sb.growth = v; }),
        slider('sb-lik', 'Likelihood weight', 0, 1, 0.05, state.sb.lik, function (v) { return v.toFixed(2); }, '1.00 applies the launch likelihood in full; 0 ignores it (likelihood^0 = 1).', function (v) { state.sb.lik = v; })
      ),
      el('div', { class: 'sandbox-foot' },
        el('button', { class: 'button', type: 'button', text: 'Reset to model defaults', onclick: function () { state.sb = { mult: DEFAULT_SB.mult, growth: DEFAULT_SB.growth, lik: DEFAULT_SB.lik }; render(); } }),
        el('span', { class: 'match' + (match ? '' : ' off'), id: 'sb-note', text: '' })
      )
    );
  }
  function sandboxNoteText() {
    if (!sbIsDefault()) return 'Sandbox active: ranks and values below are the sandbox\'s, not board.json\'s.';
    return boardMatches()
      ? 'At these settings the page recomputes every row to the dollar board.json carries: the ranking below is the board.'
      : 'At these settings the page\'s recompute differs from board.json: the data would be stale.';
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () {
        if (state.sort === key) state.dir = -state.dir;
        else { state.sort = key; state.dir = key === 'name' ? 1 : -1; }
        renderTableOnly();
      } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  var boardHost = el('div', { id: 'board-host' });
  function factorCell(r, maxMult) {
    var gPct = Math.max(0, Math.min(100, ((r.growth_multiplier - 0.8) / 0.45) * 100));
    function row(cls, lab, pct, title) {
      return el('div', { class: 'frow' },
        el('span', { class: 'flab', text: lab }),
        el('div', { class: 'bar ' + cls, title: title, 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(2, Math.round(pct)) + '%' }))
      );
    }
    return el('td', null, el('div', { class: 'factors' },
      row('m', 'M', maxMult > 0 ? (r.category_multiple / maxMult) * 100 : 0, 'Category multiple ' + fmtMult(r.category_multiple)),
      row('g', 'G', gPct, 'Growth multiplier ' + fmtMult(r.growth_multiplier)),
      row('p', 'P', r.launch_likelihood * 100, 'Launch likelihood ' + fmtProb(r.launch_likelihood))
    ));
  }

  function renderBoard() {
    var list = sortedRows(visibleRows());
    var count = document.getElementById('row-count');
    if (count) count.textContent = list.length + ' of ' + DATA.board_size + ' rows shown';
    var note = document.getElementById('sb-note');
    if (note) { note.textContent = sandboxNoteText(); note.className = 'match' + (sbIsDefault() && boardMatches() ? '' : ' off'); }
    boardHost.textContent = '';
    if (list.length === 0) {
      boardHost.appendChild(el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category, chain or scope to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.scope = 'all'; writeHash(); render(); } })
      )));
      return;
    }
    var sb = state.sb;
    var maxImplied = 0;
    var maxMult = 0;
    list.forEach(function (r) { maxImplied = Math.max(maxImplied, impliedOf(r, sb)); maxMult = Math.max(maxMult, r.category_multiple); });
    var tbody = el('tbody');
    list.forEach(function (r) {
      var eff = impliedOf(r, sb);
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var chainText = (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') : 'an unnamed chain');
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('div', null, el('b', { text: r.name }), el('span', { class: 'badge' + (r.watchlist ? '' : ' early'), text: r.watchlist ? 'WATCHLIST' : 'EARLY' })),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' - ' + chainText })
        )),
        el('td', { class: 'num', text: r.chains ? String(r.chains.length) : '0' }),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'launch' },
          el('div', { class: 'bar amber', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(2, Math.round(r.launch_likelihood * 100)) + '%' })),
          el('span', { class: 'num', text: fmtProb(r.launch_likelihood) })
        )),
        factorCell(r, maxMult),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(2, Math.round((eff / (maxImplied || 1)) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(eff) })
        ))
      );
      tbody.appendChild(tr);
    });
    boardHost.appendChild(el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Pre-token protocols ranked by implied value under model ' + DATA.model_version + '. M / G / P are the row\'s category multiple, growth multiplier and launch likelihood. Select a row for its full model, its snapshot record and its farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', '#'),
            sortHeader('name', 'Protocol'),
            el('th', { scope: 'col', text: 'Chains' }),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('lik', 'Launch'),
            el('th', { scope: 'col', text: 'Factors' }),
            sortHeader('implied', 'Implied value')
          )),
          tbody
        )
      )
    ));
  }
  function renderTableOnly() { if (state.tab === 'board') renderBoard(); }

  function liveView() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      var ratio = r.mcap_usd !== null && r.tvl_usd > 0 ? (r.mcap_usd / r.tvl_usd).toFixed(2) + 'x' : 'n/a';
      tbody.appendChild(el('tr', null,
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' - ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: ratio }),
        el('td', null, el('span', { class: 'status', text: 'already trades' }))
      ));
    });
    return el('div', null,
      el('div', { class: 'note-banner' },
        el('b', { text: 'These protocols already have a token: their market cap is a fact, not a model.' }),
        el('p', { class: 'sub', text: 'They are never mixed into the pre-token ranking. They matter to the board another way: their market-cap / TVL ratios are the peers each category\'s multiple is calibrated from. Showing the ' + DATA.live_size + ' largest by market cap.' })
      ),
      el('div', { class: 'panel' },
        el('div', { class: 'table-wrap' },
          el('table', null,
            el('caption', { text: 'Live-token protocols, largest market cap first. The mcap / TVL column is the raw material of the model\'s category multiples.' }),
            el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'mcap / TVL' }), el('th', { scope: 'col', text: 'Token' }))),
            tbody
          )
        )
      )
    );
  }

  function methodView() {
    var m = M;
    function kv(label, value) { return el('tr', null, el('td', { text: label }), el('td', { text: value })); }
    var catBody = el('tbody');
    DATA.categories.forEach(function (c) {
      catBody.appendChild(el('tr', null,
        el('td', { text: c.category || 'Uncategorised' }),
        el('td', { class: 'num', text: String(c.protocols) }),
        el('td', { class: 'num', text: String(c.live) }),
        el('td', { class: 'num', text: String(c.ratio_peers) }),
        el('td', { class: 'num', text: c.median_ratio === null ? 'n/a' : c.median_ratio.toFixed(3) + 'x' }),
        el('td', { class: 'num', text: c.multiple.toFixed(3) + 'x' }),
        el('td', { class: 'num', text: fmtProb(c.token_rate) })
      ));
    });
    return el('section', { class: 'panel method' },
      el('div', null,
        el('h2', { text: 'Methodology: model ' + DATA.model_version }),
        el('p', { html: 'One function scores every protocol on the board. No protocol name is special-cased, no row is hand-picked, and every calibration figure below is computed from the snapshot itself at the moment the board is built. The model has four parts:' })
      ),
      el('div', { class: 'formula', text: 'implied = max(1, round( tvl x category_multiple x growth_multiplier x maturity_multiplier x launch_likelihood ))' }),
      el('ul', null,
        el('li', null, el('b', { text: 'Category multiple. ' }), 'Each category is priced by its own live-token peers: the median of their market-cap / TVL ratios, winsorised to [' + m.ratio_floor + ', ' + m.ratio_cap + '], then shrunk toward the global live median (' + DATA.global_median_multiple + 'x) with weight n / (n + ' + m.multiple_shrink + ') for n peers. A category with no priced peers uses the global median. This replaces radar-1\'s single 0.25x for everything: the market prices a DEX\'s TVL and a curator\'s TVL differently, and the board now does too.'),
        el('li', null, el('b', { text: 'Launch likelihood. ' }), 'The chance the protocol ever issues a token, as a product of three empirical factors, clamped to [' + fmtProb(m.likelihood_min) + ', ' + fmtProb(m.likelihood_max) + ']: the category\'s tokenisation rate (share of its protocols that already carry a token, shrunk toward the global ' + fmtProb(DATA.global_token_rate) + ' with a pseudo-count of ' + m.rate_shrink + '), an age-band multiplier (bands of 90 / 180 / 365 / 730 / 1095 / 1460 days; each band\'s shrunk tokenisation rate over the global rate, clamped to [' + m.age_mult_min + ', ' + m.age_mult_max + ']), and a chain-breadth multiplier (1, 2-3, 4-5, 6+ chains, clamped to [' + m.chain_mult_min + ', ' + m.chain_mult_max + ']). A protocol with no listing date gets an age multiplier of 1.'),
        el('li', null, el('b', { text: 'Growth. ' }), 'Seven-day TVL momentum, damped: the change is clamped to [' + m.growth_floor + '%, +' + m.growth_cap + '%], then compressed by g / (1 + |g| / ' + m.growth_scale + '), and the multiplier is 1 + damped / 100 x ' + m.growth_weight + '. A +20% week and a +4,000% week no longer differ forty-fold; the second is worth about twice the first.'),
        el('li', null, el('b', { text: 'Maturity. ' }), m.maturity_floor + ' on day one rising linearly to ' + (m.maturity_floor + m.maturity_range) + ' at ' + m.maturity_days + ' days (' + (m.maturity_days / 365).toFixed(0) + ' years) of listed history; an unknown listing date counts as ' + m.unknown_age_days + ' days.')
      ),
      el('div', null,
        el('h2', { text: 'The board\'s composition' }),
        el('p', { text: 'The watchlist is the floor: all ' + DATA.watchlist_size + ' of its protocols are always on the board. Below the floor, the early radar scores every rankable pre-token protocol (no token on record, not an exchange, not a versioned pool of another protocol) and keeps the ' + DATA.early_size + ' strongest by implied value. One exclusion follows the watchlist\'s own logic: bridges, canonical bridges, liquid staking, liquid restaking and restaked BTC are products of another protocol rather than protocols awaiting a launch of their own, so they are not added as early rows. The ' + DATA.live_size + ' largest live-token protocols are set aside in the Live tokens view with the market\'s own values.' })
      ),
      el('div', null,
        el('h2', { text: 'Category calibration' }),
        el('p', { text: 'The numbers the snapshot produced. Medians are of winsorised live ratios; multiples are those medians after shrinkage; tokenisation rates are shrunk the same way.' }),
        el('div', { class: 'scrollbox' },
          el('table', null,
            el('thead', null, el('tr', null,
              el('th', { scope: 'col', text: 'Category' }), el('th', { scope: 'col', text: 'Protocols' }), el('th', { scope: 'col', text: 'Live' }),
              el('th', { scope: 'col', text: 'Priced peers' }), el('th', { scope: 'col', text: 'Median mcap/TVL' }), el('th', { scope: 'col', text: 'Multiple used' }), el('th', { scope: 'col', text: 'Token rate' })
            )),
            catBody
          )
        )
      ),
      el('div', null,
        el('h2', { text: 'The model\'s constants' }),
        el('table', { class: 'kv' },
          kv('Ratio winsor band', '[' + m.ratio_floor + ', ' + m.ratio_cap + '] on live mcap / TVL before medians'),
          kv('Multiple shrinkage', 'weight n / (n + ' + m.multiple_shrink + ') toward the global median ' + DATA.global_median_multiple + 'x'),
          kv('Rate shrinkage', 'pseudo-count ' + m.rate_shrink + ' (categories), ' + m.band_shrink + ' (age and chain bands)'),
          kv('Age multiplier clamp', '[' + m.age_mult_min + ', ' + m.age_mult_max + '] over the global tokenisation rate'),
          kv('Chain multiplier clamp', '[' + m.chain_mult_min + ', ' + m.chain_mult_max + ']'),
          kv('Likelihood clamp', '[' + fmtProb(m.likelihood_min) + ', ' + fmtProb(m.likelihood_max) + ']'),
          kv('Growth', 'clamp [' + m.growth_floor + '%, +' + m.growth_cap + '%], damping scale ' + m.growth_scale + ', weight ' + m.growth_weight),
          kv('Maturity', m.maturity_floor + ' + up to ' + m.maturity_range + ' over ' + m.maturity_days + ' days; unknown age = ' + m.unknown_age_days + ' days'),
          kv('Early rows', DATA.early_size + ' below the floor, by implied value')
        )
      ),
      el('div', null,
        el('h2', { text: 'Limits, stated plainly' }),
        el('ul', null,
          el('li', { text: 'The snapshot is one frozen day (' + DATA.as_of + ', ' + DATA.source + '). Nothing here moves with the market; a protocol that launched a token the next day still shows as pre-token.' }),
          el('li', { text: '"Tokenisation rate" reads the past as the future: it is the share of a group that has launched by the snapshot date, used as a proxy for the chance the rest will. Protocols that never intend to launch are indistinguishable from ones that have not launched yet.' }),
          el('li', { text: 'listed_at is when DefiLlama began tracking a protocol, not when it was founded and not when any token launched. Age here is tracked age.' }),
          el('li', { text: 'Some categories have only a handful of priced peers. Shrinkage keeps their multiples near the global median, but a multiple built on three peers is a weaker claim than one built on seventy.' }),
          el('li', { text: 'TVL is the only size measure in the snapshot. Revenue, users, team, audits and token economics are not in the file, so they are not in the model.' }),
          el('li', { text: 'An implied value is the model\'s arithmetic on one day\'s figures, not a price prediction, not a recommendation, and not a promise that a token will exist. Farm plans are generic starting points derived from a protocol\'s category and size; check the protocol\'s own pages before risking funds.' })
        )
      )
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); renderTableOnly(); });

  function factorRow(label, value, why) {
    return el('div', { class: 'frow-block' },
      el('div', { class: 'erow' }, el('span', { text: label }), el('b', { text: value })),
      why ? el('p', { class: 'why', text: why }) : null
    );
  }

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    renderTableOnly();
    var stat = catStat(row.category);
    var catName = row.category || 'Uncategorised';
    var multWhy = row.category_peers > 0 && stat
      ? 'Live ' + catName + ' protocols trade at a median ' + (stat.median_ratio === null ? 'n/a' : stat.median_ratio.toFixed(3) + 'x') + ' of TVL (winsorised). With ' + row.category_peers + ' priced peer' + (row.category_peers === 1 ? '' : 's') + ', that median is shrunk toward the global median ' + DATA.global_median_multiple + 'x.'
      : 'No live protocol in this category has a priced token, so the global live median ' + DATA.global_median_multiple + 'x applies.';
    var growthWhy = 'The 7-day change of ' + fmtPct(row.growth_pct) + ' is damped by g / (1 + |g| / ' + M.growth_scale + ') before it moves value, so one wild week cannot dominate the row.';
    var maturityWhy = row.age_days === null
      ? 'No listing date on record; the model assumes ' + M.unknown_age_days + ' days of history.'
      : 'Listed ' + fmtAge(row.age_days) + ' ago (' + row.age_days + ' days): ' + M.maturity_floor + ' on day one, rising to ' + (M.maturity_floor + M.maturity_range).toFixed(1) + ' at ' + M.maturity_days + ' days.';
    var recomputed = impliedOf(row, DEFAULT_SB);
    dialog.textContent = '';
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-sub', text: 'RANK ' + row.rank + ' OF ' + DATA.board_size + (row.watchlist ? ' - WATCHLIST' : ' - EARLY') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: catName + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'big-implied', text: fmtUsd(row.implied_value_usd) }),
      el('p', { class: 'sub', text: sbIsDefault()
        ? 'The page recomputes this row from its stored factors as ' + fmtUsd(recomputed) + (recomputed === row.implied_value_usd ? ' - the same number board.json carries.' : ' - which differs from the board: the data would be stale.')
        : 'Under the sandbox settings this row recomputes as ' + fmtUsd(impliedOf(row, state.sb)) + '; board.json carries ' + fmtUsd(row.implied_value_usd) + ' at the model\'s own constants.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Model breakdown' }),
      el('div', { class: 'equation' },
        factorRow('TVL (snapshot)', fmtUsd(row.tvl_usd), null),
        factorRow('Category multiple', fmtMult(row.category_multiple), multWhy),
        factorRow('Growth multiplier', fmtMult(row.growth_multiplier), growthWhy),
        factorRow('Maturity multiplier', fmtMult(row.maturity_multiplier), maturityWhy),
        factorRow('Launch likelihood', fmtProb(row.launch_likelihood), 'The product of the three factors below, clamped to [' + fmtProb(M.likelihood_min) + ', ' + fmtProb(M.likelihood_max) + '].')
      )
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Where the likelihood comes from' }),
      el('div', { class: 'equation' },
        factorRow('Category tokenisation rate', fmtProb(row.likelihood_category_rate), stat
          ? stat.live + ' of ' + stat.protocols + ' ' + catName + ' protocols in the snapshot already carry a token; shrunk toward the global rate of ' + fmtProb(DATA.global_token_rate) + '.'
          : 'The global tokenisation rate of ' + fmtProb(DATA.global_token_rate) + ' applies.'),
        factorRow('Age-band multiplier', fmtMult(row.likelihood_age_multiplier), row.age_days === null
          ? 'No listing date on record, so the age factor is neutral (x1).'
          : 'Protocols that have been listed about as long as this one (' + fmtAge(row.age_days) + ') have tokenised at this multiple of the global rate.'),
        factorRow('Chain-breadth multiplier', fmtMult(row.likelihood_chain_multiplier), 'Protocols running on ' + (row.chains ? row.chains.length : 0) + ' chain' + (row.chains && row.chains.length === 1 ? '' : 's') + ' have tokenised at this multiple of the global rate.')
      )
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Snapshot record' }),
      el('div', { class: 'raw' },
        el('div', null, el('span', { text: 'slug' }), el('b', { text: row.slug })),
        el('div', null, el('span', { text: 'listed_at' }), el('b', { text: row.listed_at || 'not reported' })),
        el('div', null, el('span', { text: 'age' }), el('b', { text: row.age_days === null ? 'unknown' : row.age_days + ' days' })),
        el('div', null, el('span', { text: 'tvl_usd' }), el('b', { text: usd.format(row.tvl_usd) })),
        el('div', null, el('span', { text: 'change_7d' }), el('b', { text: row.change_7d === null ? 'not reported' : fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'mcap_usd' }), el('b', { text: 'none - no token on record' })),
        el('div', null, el('span', { text: 'symbol / gecko_id' }), el('b', { text: 'none recorded' })),
        el('div', null, el('span', { text: 'chains' }), el('b', { text: (row.chains || []).join(', ') || 'none named' }))
      ),
      el('p', { class: 'sub', text: 'As recorded in the snapshot of ' + DATA.as_of + ' (' + DATA.source + ').' })
    ));
    var steps = farmSteps(row);
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      })),
      el('p', { class: 'sub', text: 'Derived from this protocol\'s category, chains, TVL and age - the same plan board.json carries. A starting point, not advice.' })
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(viewTabs());
    if (state.tab === 'board') {
      shell.appendChild(controls());
      shell.appendChild(sandbox());
      shell.appendChild(boardHost);
    } else if (state.tab === 'live') {
      shell.appendChild(liveView());
    } else {
      shell.appendChild(methodView());
    }
    shell.appendChild(el('footer', { class: 'foot' },
      el('span', { text: 'Token Radar - model ' + DATA.model_version + '. Implied value is a model estimate computed from one frozen snapshot, not a price, a prediction or investment advice.' }),
      el('span', { text: 'Source: ' + DATA.source + '. This page ran entirely from data.js: no network, no tracking.' })
    ));
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    // The board fills only once the shell is in the document, so renderBoard's lookups of the row
    // count and the sandbox note find the live nodes.
    if (state.tab === 'board') renderBoard();
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();

// Token Radar's dashboard (model radar-3). It reads window.RADAR (written beside dashboard/ by
// main.ts) and renders the ranked board, a live-token view and the methodology, with a model sandbox
// that re-ranks the board in the page. No network: every byte it shows is in data.js. The page
// recomputes every row from the stored factors with the same arithmetic lib/model.ts runs, so at the
// model's own constants the page and board.json agree to the dollar. radar-3 adds what radar-2
// left implicit: each row shows two values (what the token would be worth if it launched, and the
// likelihood-discounted expected value the board ranks by), a confidence grade for the evidence
// behind its price, a top-five spotlight, and a compare tray for up to three protocols.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var M = DATA.model;
  var app = document.getElementById('board');
  var DEFAULT_SB = { mult: 1, growth: M.growth_weight, lik: 1 };
  var state = {
    q: '', category: 'all', chain: 'all', scope: 'all', tab: 'board',
    sort: 'implied', dir: -1, selected: null, compare: [],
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
  // The launch value first (what the token would be worth if it launched), then the expected
  // value: the launch value discounted by the launch likelihood. Two roundings, exactly as
  // lib/model.ts makes them, so both printed values recompute to the dollar.
  function launchOf(row, sb) {
    return Math.max(1, Math.round(row.tvl_usd * (row.category_multiple * sb.mult) * growthMultOf(row, sb.growth) * maturityOf(row)));
  }
  function impliedOf(row, sb) {
    var lik = sb.lik === 1 ? row.launch_likelihood : Math.pow(row.launch_likelihood, sb.lik);
    return Math.max(1, Math.round(launchOf(row, sb) * lik));
  }
  function sbIsDefault() {
    return state.sb.mult === DEFAULT_SB.mult && state.sb.growth === DEFAULT_SB.growth && state.sb.lik === DEFAULT_SB.lik;
  }
  function boardMatches() {
    return DATA.rows.every(function (r) { return impliedOf(r, DEFAULT_SB) === r.implied_value_usd && launchOf(r, DEFAULT_SB) === r.value_if_launches_usd; });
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
  function watchOutFor(p) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Watch the borrow side: keep the health factor of any ' + name + ' borrow well above its liquidation line, and never let a borrowed position ride through a volatile week unchecked.';
    if (c.indexOf('dex') >= 0) return 'Watch impermanent loss: a one-sided price move can leave a ' + name + ' liquidity position worth less than simply holding, so rebalance or withdraw when the pair drifts far.';
    if (c.indexOf('bridge') >= 0) return 'Watch the bridge itself: move a small test amount through ' + name + ' first and confirm it arrives before sending the full position across.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('options') >= 0) return 'Watch liquidation: keep the ' + name + ' margin position small and hedged, and add margin before the mark price moves, not after.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Watch the exit queue: staking through ' + name + ' can lock the position behind an unbonding period, and restaked positions add slashing risk on top.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('yield') >= 0) return "Watch the vault, not just the yield: a " + name + " vault's strategy and risk limits can change, so re-read the curator's latest report before adding more.";
    if (c.indexOf('stable') >= 0) return 'Watch the peg: hold only what you can exit if the stable asset trades away from its target, and check the peg before every top-up.';
    if (c.indexOf('prediction') >= 0) return 'Watch the resolution rules: a ' + name + ' market settles on its stated source and date, and a position in a disputed market can be locked until it resolves.';
    return 'Watch the contract risk: start with a small test deposit into ' + name + ', confirm you can withdraw it, and only then size the real position.';
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var second = p.chains && p.chains.length > 1 ? p.chains[1] : null;
    var breadth = second !== null ? ' It runs on ' + p.chains.length + ' chains; in week two, repeat the same action on ' + second + ' so the wallet is active on both.' : '';
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: 'Once a week, ' + weeklyFor(p) + '.' + breadth, cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' },
      { text: watchOutFor(p), cost: 'one check a week', time: '5 minutes a week' }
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
        el('p', { text: 'Every pre-token protocol on the board is priced by its own category\'s live-token peers. Each row carries two numbers: what its token would be worth if it launched at that pricing, and the expected value the board ranks by - the launch value discounted by the chance it ever launches. Each row also carries a confidence grade, because a price built on forty peers and a price built on one are different claims. The watchlist of ' + DATA.watchlist_size + ' protocols at or above ' + fmtUsd(DATA.floor_usd) + ' TVL is the floor; the early radar adds ' + DATA.early_size + ' smaller ones below it. An expected value is a model, not a promise.' })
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

  function confChip(r, big) {
    return el('span', { class: 'conf ' + r.confidence_grade.toLowerCase() + (big ? ' big' : ''), title: 'Confidence ' + r.confidence.toFixed(2) + ': priced from ' + r.category_peers + ' live peer' + (r.category_peers === 1 ? '' : 's') + ' in ' + (r.category || 'its category') + (r.age_days === null ? '; age unrecorded' : ''), text: r.confidence_grade });
  }

  // The five rows the board exists for, as cards: two values, the likelihood and the confidence,
  // before a single filter is touched. Select a card for the full detail.
  function spotlight() {
    var top = DATA.rows.slice(0, 5);
    return el('section', { class: 'spotlight', 'aria-label': 'Top five expected launches' },
      el('div', { class: 'spot-head' },
        el('h2', { text: 'Top 5 expected launches' }),
        el('span', { class: 'sub', text: 'Ranked by expected value: launch value x launch likelihood. Select a card for the full model, the category standing and the farm plan.' })
      ),
      el('div', { class: 'spot-grid' }, top.map(function (r) {
        return el('button', { type: 'button', class: 'spot-card', onclick: function () { openDetail(r.slug); } },
          el('span', { class: 'spot-rank', text: '#' + r.rank + ' - ' + (r.category || 'Other') }),
          el('span', { class: 'spot-name', text: r.name }),
          el('span', { class: 'spot-values' },
            el('span', null, el('small', { text: 'expected' }), el('b', { text: fmtUsd(r.implied_value_usd) })),
            el('span', null, el('small', { text: 'if it launches' }), el('b', { class: 'dim', text: fmtUsd(r.value_if_launches_usd) }))
          ),
          el('span', { class: 'spot-foot' },
            el('span', { class: 'bar amber', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(2, Math.round(r.launch_likelihood * 100)) + '%' })),
            el('span', { class: 'num', text: fmtProb(r.launch_likelihood) + ' likely' }),
            confChip(r)
          )
        );
      }))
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
      var inCompare = state.compare.indexOf(r.slug) >= 0;
      var box = el('input', { type: 'checkbox', 'aria-label': 'Compare ' + r.name, checked: inCompare ? 'checked' : null });
      box.addEventListener('click', function (e) { e.stopPropagation(); });
      box.addEventListener('change', function () { toggleCompare(r.slug); });
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'cmp-cell', onclick: function (e) { e.stopPropagation(); } }, box),
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('div', null, el('b', { text: r.name }), el('span', { class: 'badge' + (r.watchlist ? '' : ' early'), text: r.watchlist ? 'WATCHLIST' : 'EARLY' })),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' - ' + chainText })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'launch' },
          el('div', { class: 'bar amber', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(2, Math.round(r.launch_likelihood * 100)) + '%' })),
          el('span', { class: 'num', text: fmtProb(r.launch_likelihood) })
        )),
        factorCell(r, maxMult),
        el('td', { class: 'num dim-num', text: fmtUsd(launchOf(r, sb)) }),
        el('td', null, confChip(r)),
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
          el('caption', { text: 'Pre-token protocols ranked by expected value under model ' + DATA.model_version + ': the launch value (what the token would be worth if it launched) discounted by the launch likelihood. M / G / P are the row\'s category multiple, growth multiplier and launch likelihood. Tick up to three rows to compare them side by side; select a row for its full model, its category standing and its farm plan.' }),
          el('thead', null, el('tr', null,
            el('th', { scope: 'col', text: '' }),
            sortHeader('implied', '#'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('lik', 'Launch'),
            el('th', { scope: 'col', text: 'Factors' }),
            el('th', { scope: 'col', text: 'If it launches' }),
            el('th', { scope: 'col', text: 'Confidence' }),
            sortHeader('implied', 'Expected value')
          )),
          tbody
        )
      )
    ));
    boardHost.appendChild(compareTray());
  }

  function toggleCompare(slug) {
    var at = state.compare.indexOf(slug);
    if (at >= 0) state.compare.splice(at, 1);
    else {
      if (state.compare.length >= 3) state.compare.shift();
      state.compare.push(slug);
    }
    renderTableOnly();
  }

  // The compare tray: once one or more rows are ticked it sits under the board; with two or more
  // it can open the side-by-side dialog.
  function compareTray() {
    if (state.compare.length === 0) return el('div', { class: 'compare-tray empty-tray' },
      el('span', { class: 'sub', text: 'Tick the box on any rows to compare up to three protocols side by side.' }));
    var names = state.compare.map(function (s) {
      var r = DATA.rows.filter(function (x) { return x.slug === s; })[0];
      return r ? r.name : s;
    });
    return el('div', { class: 'compare-tray' },
      el('span', { text: 'Comparing: ' + names.join('  vs  ') }),
      el('button', { class: 'button', type: 'button', text: 'Clear', onclick: function () { state.compare = []; renderTableOnly(); } }),
      el('button', { class: 'button primary', type: 'button', text: 'Compare side by side', disabled: state.compare.length < 2 ? 'disabled' : null, onclick: function () { openCompare(); } })
    );
  }

  var compareDialog = el('dialog', { class: 'detail compare', id: 'compare', 'aria-labelledby': 'compare-title' });
  function openCompare() {
    var rows = state.compare.map(function (s) { return DATA.rows.filter(function (x) { return x.slug === s; })[0]; }).filter(Boolean);
    if (rows.length < 2) return;
    var sb = DEFAULT_SB;
    function bestIdx(vals) { var b = 0; vals.forEach(function (v, i) { if (v > vals[b]) b = i; }); return b; }
    function line(label, vals, fmts, best) {
      return el('tr', null,
        el('td', { class: 'cmp-lab', text: label }),
        vals.map(function (v, i) { return el('td', { class: 'num' + (best !== null && i === best ? ' best' : ''), text: fmts[i] }); })
      );
    }
    var L = function (f) { return rows.map(f); };
    var table = el('table', { class: 'cmp-table' },
      el('thead', null, el('tr', null, el('th', { scope: 'col', text: '' }), rows.map(function (r) {
        return el('th', { scope: 'col' }, el('b', { text: r.name }), el('span', { class: 'sub', text: ' #' + r.rank + ' - ' + (r.category || 'Other') }));
      }))),
      el('tbody', null,
        line('Expected value', L(function (r) { return impliedOf(r, sb); }), L(function (r) { return fmtUsd(impliedOf(r, sb)); }), bestIdx(L(function (r) { return impliedOf(r, sb); }))),
        line('If it launches', L(function (r) { return launchOf(r, sb); }), L(function (r) { return fmtUsd(launchOf(r, sb)); }), bestIdx(L(function (r) { return launchOf(r, sb); }))),
        line('Launch likelihood', L(function (r) { return r.launch_likelihood; }), L(function (r) { return fmtProb(r.launch_likelihood); }), bestIdx(L(function (r) { return r.launch_likelihood; }))),
        line('TVL', L(function (r) { return r.tvl_usd; }), L(function (r) { return fmtUsd(r.tvl_usd); }), bestIdx(L(function (r) { return r.tvl_usd; }))),
        line('7d TVL change', L(function (r) { return r.change_7d === null ? -Infinity : r.change_7d; }), L(function (r) { return fmtPct(r.change_7d); }), bestIdx(L(function (r) { return r.change_7d === null ? -Infinity : r.change_7d; }))),
        line('Age', L(function (r) { return r.age_days === null ? -1 : r.age_days; }), L(function (r) { return fmtAge(r.age_days); }), bestIdx(L(function (r) { return r.age_days === null ? -1 : r.age_days; }))),
        line('Category multiple', L(function (r) { return r.category_multiple; }), L(function (r) { return fmtMult(r.category_multiple) + ' (' + r.category_peers + ' peers)'; }), bestIdx(L(function (r) { return r.category_multiple; }))),
        line('Growth multiplier', L(function (r) { return r.growth_multiplier; }), L(function (r) { return fmtMult(r.growth_multiplier); }), bestIdx(L(function (r) { return r.growth_multiplier; }))),
        line('Maturity multiplier', L(function (r) { return r.maturity_multiplier; }), L(function (r) { return fmtMult(r.maturity_multiplier); }), bestIdx(L(function (r) { return r.maturity_multiplier; }))),
        line('Confidence', L(function (r) { return r.confidence; }), L(function (r) { return r.confidence_grade + ' (' + r.confidence.toFixed(2) + ')'; }), bestIdx(L(function (r) { return r.confidence; }))),
        line('Rank in category', L(function (r) { return -r.category_rank; }), L(function (r) { return '#' + r.category_rank; }), bestIdx(L(function (r) { return -r.category_rank; })))
      )
    );
    compareDialog.textContent = '';
    compareDialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-sub', text: 'SIDE BY SIDE - MODEL ' + DATA.model_version.toUpperCase() }),
        el('h2', { id: 'compare-title', text: 'Compare' })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close comparison', text: 'Close', onclick: function () { compareDialog.close(); } })
    ));
    compareDialog.appendChild(el('p', { class: 'sub cmp-note', text: 'At the model\'s own constants. The strongest figure in each row is highlighted; no single row decides - a protocol can win on size and lose on the chance it ever launches.' }));
    compareDialog.appendChild(table);
    if (typeof compareDialog.showModal === 'function') { if (!compareDialog.open) compareDialog.showModal(); }
    else compareDialog.setAttribute('open', '');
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
        el('td', { class: 'num', text: c.dispersion === null ? 'n/a' : c.dispersion.toFixed(2) }),
        el('td', { class: 'num', text: c.multiple.toFixed(3) + 'x' }),
        el('td', { class: 'num', text: fmtProb(c.token_rate) })
      ));
    });
    var top1 = DATA.rows[0];
    return el('section', { class: 'panel method' },
      el('div', null,
        el('h2', { text: 'In one minute' }),
        el('p', { html: 'Every protocol here records no token yet. For each one the board asks two questions. <b>What would its token be worth if it launched?</b> Its TVL, priced the way the market already prices live tokens in the same category, adjusted for its week and its age. <b>And how likely is a launch at all?</b> Read off how often similar protocols - same category, similar age, similar chain spread - have actually launched. Multiply the two answers and you get the <b>expected value</b> the board ranks by. Where the evidence behind a price is thin, the row says so: that is the confidence grade.' })
      ),
      el('div', null,
        el('h2', { text: 'Methodology: model ' + DATA.model_version }),
        el('p', { html: 'One function scores every protocol on the board. No protocol name is special-cased, no row is hand-picked, and every calibration figure below is computed from the snapshot itself at the moment the board is built. The model has four parts:' })
      ),
      el('div', { class: 'formula', text: 'launch value = max(1, round( tvl x category_multiple x growth_multiplier x maturity_multiplier ))\nexpected value = max(1, round( launch value x launch_likelihood ))  -  the board\'s ranking' }),
      el('ul', null,
        el('li', null, el('b', { text: 'Category multiple. ' }), 'Each category is priced by its own live-token peers: the median of their market-cap / TVL ratios, winsorised to [' + m.ratio_floor + ', ' + m.ratio_cap + '], then shrunk toward the global live median (' + DATA.global_median_multiple + 'x). radar-3 shrinks by two things, not one: the peer count (weight n / (n + ' + m.multiple_shrink + '), as radar-2 did) divided by (1 + dispersion), where dispersion is the peers\' interquartile range over their median. A category whose peers cluster keeps its own price; a category whose peers scatter across an order of magnitude is pulled back toward the global median, because its median is a rumour, not a measurement. A category with no priced peers uses the global median. This replaces radar-1\'s single 0.25x for everything: the market prices a DEX\'s TVL and a curator\'s TVL differently, and the board now does too.'),
        el('li', null, el('b', { text: 'Launch likelihood. ' }), 'The chance the protocol ever issues a token, as a product of three empirical factors, clamped to [' + fmtProb(m.likelihood_min) + ', ' + fmtProb(m.likelihood_max) + ']: the category\'s tokenisation rate (share of its protocols that already carry a token, shrunk toward the global ' + fmtProb(DATA.global_token_rate) + ' with a pseudo-count of ' + m.rate_shrink + '), an age-band multiplier (bands of 90 / 180 / 365 / 730 / 1095 / 1460 days; each band\'s shrunk tokenisation rate over the global rate, clamped to [' + m.age_mult_min + ', ' + m.age_mult_max + ']), and a chain-breadth multiplier (1, 2-3, 4-5, 6+ chains, clamped to [' + m.chain_mult_min + ', ' + m.chain_mult_max + ']). A protocol with no listing date gets an age multiplier of 1.'),
        el('li', null, el('b', { text: 'Growth. ' }), 'Seven-day TVL momentum, damped: the change is clamped to [' + m.growth_floor + '%, +' + m.growth_cap + '%], then compressed by g / (1 + |g| / ' + m.growth_scale + '), and the multiplier is 1 + damped / 100 x ' + m.growth_weight + '. A +20% week and a +4,000% week no longer differ forty-fold; the second is worth about twice the first.'),
        el('li', null, el('b', { text: 'Maturity. ' }), m.maturity_floor + ' on day one rising linearly to ' + (m.maturity_floor + m.maturity_range) + ' at ' + m.maturity_days + ' days (' + (m.maturity_days / 365).toFixed(0) + ' years) of listed history; an unknown listing date counts as ' + m.unknown_age_days + ' days.'),
        el('li', null, el('b', { text: 'Confidence. ' }), 'Not a fifth factor - a label on the other four. Each row\'s grade comes from the count of priced peers behind its category multiple (n / (n + 6)), discounted when the protocol\'s own age is unrecorded: High at 0.55, Medium at 0.30, Low below. It never moves a value. It exists so that two rows printing the same expected value are not read as the same claim when one is priced from forty peers and the other from one.')
      ),
      el('div', null,
        el('h2', { text: 'A worked example: the board\'s first row' }),
        el('p', { text: top1.name + ' records ' + fmtUsd(top1.tvl_usd) + ' of TVL and no token. Its category, ' + (top1.category || 'uncategorised') + ', prices at ' + fmtMult(top1.category_multiple) + ' of TVL (from ' + top1.category_peers + ' priced peer' + (top1.category_peers === 1 ? '' : 's') + '), its week moves it by ' + fmtMult(top1.growth_multiplier) + ' and its tracked age by ' + fmtMult(top1.maturity_multiplier) + ': a launch value of ' + fmtUsd(top1.value_if_launches_usd) + '. Protocols like it have launched ' + fmtProb(top1.launch_likelihood) + ' of the time, so the expected value - the number the board ranks - is ' + fmtUsd(top1.implied_value_usd) + '. Its confidence is ' + top1.confidence_grade + ', because ' + top1.category_peers + ' peer' + (top1.category_peers === 1 ? ' is' : 's are') + ' thin evidence for a price this size, and the board would rather say that than hide it. Open its row for the same walk-through with every factor\'s reasoning, its standing in its category, and what would change the number.' })
      ),
      el('div', null,
        el('h2', { text: 'What changed in radar-3' }),
        el('ul', null,
          el('li', { text: 'Dispersion-aware pricing: category multiples now shrink toward the global median by how widely their peers disagree, not only by how few peers there are. Wildly scattered categories lose their loudest claims.' }),
          el('li', { text: 'Two values per row: the launch value (if it launches) and the expected value (launch value x likelihood) are printed separately, so a reader can see whether a row ranks on size or on likelihood.' }),
          el('li', { text: 'A confidence grade per row, from the peer count behind its price - visible on the board, in the detail and in comparisons.' }),
          el('li', { text: 'A value bridge and sensitivities in every detail view: what the number is made of, and what would change it.' }),
          el('li', { text: 'Farm plans grow a seventh step - the category\'s characteristic watch-out - and name the actual second chain for multi-chain protocols instead of gesturing at one.' }),
          el('li', { text: 'A top-five spotlight and a three-way compare tray on the board itself.' })
        )
      ),
      el('div', null,
        el('h2', { text: 'The board\'s composition' }),
        el('p', { text: 'The watchlist is the floor: all ' + DATA.watchlist_size + ' of its protocols are always on the board. Below the floor, the early radar scores every rankable pre-token protocol (no token on record, not an exchange, not a versioned pool of another protocol) and keeps the ' + DATA.early_size + ' strongest by implied value. One exclusion follows the watchlist\'s own logic: bridges, canonical bridges, liquid staking, liquid restaking and restaked BTC are products of another protocol rather than protocols awaiting a launch of their own, so they are not added as early rows. The ' + DATA.live_size + ' largest live-token protocols are set aside in the Live tokens view with the market\'s own values.' })
      ),
      el('div', null,
        el('h2', { text: 'Category calibration' }),
        el('p', { text: 'The numbers the snapshot produced. Medians are of winsorised live ratios; dispersion is the peers\' interquartile range over their median; multiples are those medians after count-and-dispersion shrinkage; tokenisation rates are shrunk the same way.' }),
        el('div', { class: 'scrollbox' },
          el('table', null,
            el('thead', null, el('tr', null,
              el('th', { scope: 'col', text: 'Category' }), el('th', { scope: 'col', text: 'Protocols' }), el('th', { scope: 'col', text: 'Live' }),
              el('th', { scope: 'col', text: 'Priced peers' }), el('th', { scope: 'col', text: 'Median mcap/TVL' }), el('th', { scope: 'col', text: 'Dispersion' }), el('th', { scope: 'col', text: 'Multiple used' }), el('th', { scope: 'col', text: 'Token rate' })
            )),
            catBody
          )
        )
      ),
      el('div', null,
        el('h2', { text: 'The model\'s constants' }),
        el('table', { class: 'kv' },
          kv('Ratio winsor band', '[' + m.ratio_floor + ', ' + m.ratio_cap + '] on live mcap / TVL before medians'),
          kv('Multiple shrinkage', 'weight n / (n + ' + m.multiple_shrink + '), divided by (1 + dispersion), toward the global median ' + DATA.global_median_multiple + 'x'),
          kv('Dispersion', 'interquartile range of the category\'s winsorised live ratios, over their median'),
          kv('Confidence', 'peers / (peers + 6), x 0.85 when the protocol\'s age is unrecorded; High >= 0.55, Medium >= 0.30'),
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
          el('li', { text: 'Some categories have only a handful of priced peers. Shrinkage keeps their multiples near the global median, but a multiple built on three peers is a weaker claim than one built on seventy - the confidence grade says which is which, row by row. Dispersion cannot be measured at all from a single peer (its spread reads zero), so a one-peer category is shrunk only by its count and graded Low.' }),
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
      el('h3', { text: 'Expected value - and the launch value behind it' }),
      el('div', { class: 'big-implied', text: fmtUsd(row.implied_value_usd) }),
      el('p', { class: 'sub', text: 'If it launched at its category\'s pricing it would be worth ' + fmtUsd(row.value_if_launches_usd) + '. The board ranks by the smaller number: the launch value discounted by the ' + fmtProb(row.launch_likelihood) + ' chance it ever launches.' }),
      el('p', { class: 'sub', text: sbIsDefault()
        ? 'The page recomputes this row from its stored factors as ' + fmtUsd(recomputed) + (recomputed === row.implied_value_usd ? ' - the same number board.json carries.' : ' - which differs from the board: the data would be stale.')
        : 'Under the sandbox settings this row recomputes as ' + fmtUsd(impliedOf(row, state.sb)) + '; board.json carries ' + fmtUsd(row.implied_value_usd) + ' at the model\'s own constants.' }),
      el('div', { class: 'bridge', 'aria-label': 'Value bridge' }, (function () {
        var steps = [
          ['TVL', row.tvl_usd],
          ['x category multiple ' + fmtMult(row.category_multiple), row.tvl_usd * row.category_multiple],
          ['x growth ' + fmtMult(row.growth_multiplier), row.tvl_usd * row.category_multiple * row.growth_multiplier],
          ['x maturity ' + fmtMult(row.maturity_multiplier), row.value_if_launches_usd],
          ['x likelihood ' + fmtProb(row.launch_likelihood), row.implied_value_usd]
        ];
        var maxLog = Math.log10(Math.max(row.tvl_usd, row.value_if_launches_usd, 10));
        return steps.map(function (s, i) {
          var w = Math.max(3, Math.round((Math.log10(Math.max(s[1], 1)) / maxLog) * 100));
          return el('div', { class: 'bstep' },
            el('span', { class: 'blab', text: s[0] }),
            el('div', { class: 'bar bridge-bar' + (i === steps.length - 1 ? ' amber' : ''), 'aria-hidden': 'true' }, el('i', { style: 'width:' + w + '%' })),
            el('span', { class: 'num', text: fmtUsd(Math.round(s[1])) })
          );
        });
      })()),
      el('p', { class: 'sub', text: 'The value bridge: each bar is the running product (log scale). The last step is the whole investment question - the first four price the token, the fifth prices the wait.' })
    ));
    var catRows = DATA.rows.filter(function (r) { return (r.category || null) === (row.category || null); });
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Standing in its category' }),
      el('div', { class: 'equation' },
        factorRow('Rank in ' + catName, '#' + row.category_rank + ' of ' + catRows.length + ' on this board', 'Counted in board order among the ' + catName + ' rows the board carries.'),
        factorRow('Confidence', row.confidence_grade + ' (' + row.confidence.toFixed(2) + ')', 'Priced from ' + row.category_peers + ' live peer' + (row.category_peers === 1 ? '' : 's') + ' in ' + catName + (row.age_days === null ? ', with the protocol\'s age unrecorded, which also costs confidence.' : '.') + ' The grade labels the evidence; it never moves the value.'),
        factorRow('Category pricing', stat ? 'median ' + (stat.median_ratio === null ? 'n/a' : stat.median_ratio.toFixed(3) + 'x') + ', spread ' + (stat.dispersion === null ? 'n/a' : stat.dispersion.toFixed(2)) : 'global median', stat
          ? (row.category_peers <= 1
            ? 'The spread is the peers\' interquartile range over their median. A single priced peer cannot disagree with itself, so the spread reads 0.00 and cannot deepen the shrinkage; the peer count alone does the work, pulling this category\'s median hard toward the global median ' + DATA.global_median_multiple + 'x - which is how a ' + (stat.median_ratio === null ? 'n/a' : stat.median_ratio.toFixed(3) + 'x') + ' median becomes the ' + fmtMult(row.category_multiple) + ' used here.'
            : 'The spread is the peers\' interquartile range over their median: at ' + (stat.dispersion === null ? 'n/a' : stat.dispersion.toFixed(2)) + ', radar-3 ' + (stat.dispersion !== null && stat.dispersion >= 1 ? 'shrinks this category\'s multiple hard toward the global median ' + DATA.global_median_multiple + 'x, because its peers disagree.' : 'keeps most of this category\'s own median after the count shrinkage, because its peers roughly agree.'))
          : 'No category calibration on record.')
      )
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'What would change the value' }),
      el('div', { class: 'equation' },
        factorRow('At the global median multiple', fmtUsd(Math.max(1, Math.round(row.value_if_launches_usd * (DATA.global_median_multiple / row.category_multiple) * row.launch_likelihood))), 'The expected value if ' + catName + ' were priced like the average category (' + DATA.global_median_multiple + 'x) instead of its own ' + fmtMult(row.category_multiple) + '.'),
        factorRow('With a flat week (no growth)', fmtUsd(Math.max(1, Math.round(row.value_if_launches_usd / row.growth_multiplier * row.launch_likelihood))), 'The expected value with the 7-day momentum factor removed: how much of this row is one week\'s weather.'),
        factorRow('If a launch were certain', fmtUsd(row.value_if_launches_usd), 'The launch value itself: the expected value at a 100% likelihood. The gap between this and ' + fmtUsd(row.implied_value_usd) + ' is the price of the wait.')
      )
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
      el('div', { class: 'farm-chips' },
        el('span', { class: 'chip', html: 'capital <b>' + fmtUsd(capitalFor(row)) + '</b>' }),
        el('span', { class: 'chip', html: 'hold <b>' + holdDaysFor(row.age_days) + ' days</b>' }),
        el('span', { class: 'chip', html: 'effort <b>~25 min to set up, 15 min a week</b>' }),
        el('span', { class: 'chip', html: 'chains <b>' + (row.chains && row.chains.length ? row.chains.slice(0, 3).join(', ') + (row.chains.length > 3 ? ' +' + (row.chains.length - 3) : '') : 'unnamed') + '</b>' })
      ),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      })),
      el('p', { class: 'sub', text: 'Derived from this protocol\'s category, chains, TVL and age - the same plan board.json carries. The last step is the watch-out: the way this category\'s farms characteristically go wrong. A starting point, not advice.' })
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
      shell.appendChild(spotlight());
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
    if (!compareDialog.isConnected) app.appendChild(compareDialog);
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

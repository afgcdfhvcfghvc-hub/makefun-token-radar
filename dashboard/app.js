// Token Launch Radar's page. It renders window.RADAR (the data.js main.ts writes beside dashboard/
// from the same board it writes to board.json) as a sortable, filterable board with a detail view
// per protocol. The detail view shows the model's own breakdown and the farm plan exactly as
// board.json carries them: the page recomputes nothing, so what it shows is what was scored.
// No network: every byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', watch: false, tab: 'pre', sort: 'rank', dir: 1, selected: null };

  var usdFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usdFmt.format(n);
  }
  function fmtFull(n) { return n === null || n === undefined ? 'n/a' : usdFmt.format(n); }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return n === null || n === undefined ? 'n/a' : n.toFixed(2) + 'x'; }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) node.setAttribute(k, attrs[k]);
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

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('watch') === '1') state.watch = true;
    if (params.get('tab') === 'live' || params.get('tab') === 'excluded') state.tab = params.get('tab');
    if (params.get('p')) state.selected = params.get('p');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.watch) params.set('watch', '1');
    if (state.tab !== 'pre') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
      if (state.category !== 'all' && (r.category || 'Uncategorized') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category || '', (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort, dir = state.dir;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'multiple') { av = a.model.category_multiple; bv = b.model.category_multiple; }
      else if (key === 'age') { av = a.age_days === null ? -1 : a.age_days; bv = b.age_days === null ? -1 : b.age_days; }
      else if (key === 'implied') { av = a.implied_value_usd; bv = b.implied_value_usd; }
      else { av = a.rank; bv = b.rank; }
      if (av < bv) return -dir;
      if (av > bv) return dir;
      return a.rank - b.rank;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' },
        el('span', { class: 'mark' }),
        el('div', null,
          el('div', { class: 'brand-name', text: 'TOKEN LAUNCH RADAR' }),
          el('div', { class: 'brand-sub', text: 'pre-token protocols, ranked by implied value' })
        )
      ),
      el('div', { class: 'top-meta' },
        el('span', { text: 'snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: 'model ' + DATA.model_version })
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', null, 'All ', el('span', { class: 'hl', text: String(DATA.board_size) }), ' launch candidates, ranked by what a token would be worth'),
        el('p', { text: 'The house watchlist of ' + DATA.watchlist_size + ' large pre-token protocols is the floor, not the ceiling: this board ranks every protocol in the snapshot that records no token and passes the eligibility rule below, including ' + DATA.early_size + ' below the $' + Math.round(DATA.floor_usd / 1e6) + 'M floor. The ' + DATA.excluded_size + ' protocols the rule sets aside are listed under Excluded, each with its reason; protocols whose token already trades are never ranked here either, they calibrate the model and are listed apart, at market value.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Candidates ranked' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Set aside by the rule' }), el('b', { text: String(DATA.excluded_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Already tokenized' }), el('b', { text: String(DATA.live_size) }))
      )
    );
  }

  function methodPanel() {
    var m = DATA.model;
    return el('section', { class: 'method' },
      el('h2', { text: 'How the value model works' }),
      el('div', { class: 'formula', text: 'implied value  =  TVL  x  category multiple  x  growth factor  x  maturity factor  x  ' + m.launch_discount.toFixed(2) + ' launch discount' }),
      el('p', { text: 'Category multiple: the median market-cap / TVL of the tokenized protocols in the same category, from this snapshot alone. A category with fewer than ' + m.min_category_peers + ' tokenized peers uses the global median instead, and every multiple is clamped between ' + m.multiple_floor + 'x and ' + m.multiple_cap + 'x so one wild peer cannot set a category.' }),
      el('p', { text: 'Growth factor: 1 + ' + m.growth_weight + ' x the 7-day TVL change, clamped between ' + m.growth_floor_pct + '% and +' + m.growth_cap_pct + '%. Maturity factor: ' + m.maturity_base + ' rising to ' + (m.maturity_base + m.maturity_span).toFixed(1) + ' over ' + m.maturity_days + ' days tracked with no token (an unreported start counts as ' + m.unknown_age_days + ' days). The ' + m.launch_discount.toFixed(2) + ' discount is the stated price of launch, liquidity and contract risk that a trading peer no longer carries. No protocol name is special-cased: open any row to see its own inputs.' }),
      el('p', { text: 'Eligibility, the house watchlist rule applied at every TVL, not only at the watchlist floor: a pre-token protocol is not ranked when its category is Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC or CEX; when its name ends in a version marker (a space, then V2, v2, 2.0 or the like); when its name carries a whole word wrapped, staked or staking; or when its name begins with an exchange\u2019s name (Binance, Coinbase, Bybit, Kraken, Bitget, OKX, Bitfinex or Gemini). Those ' + DATA.excluded_size + ' protocols record no token of their own, but each is a product of one that already trades, an exchange, or a later version, so no launch is coming to price: they are never given an implied value, and the Excluded view lists each with its reason.' })
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Uncategorized'; }))).sort();
    var chainCount = {};
    DATA.rows.forEach(function (r) { (r.chains || []).forEach(function (c) { chainCount[c] = (chainCount[c] || 0) + 1; }); });
    var chains = Object.keys(chainCount).sort(function (a, b) { return chainCount[b] - chainCount[a] || (a < b ? -1 : 1); });
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var catSelect = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { var o = el('option', { value: c, text: c }); if (c === state.category) o.setAttribute('selected', 'selected'); return o; })
    );
    catSelect.addEventListener('change', function () { state.category = catSelect.value; writeHash(); render(); });
    var chainSelect = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { var o = el('option', { value: c, text: c + ' (' + chainCount[c] + ')' }); if (c === state.chain) o.setAttribute('selected', 'selected'); return o; })
    );
    chainSelect.addEventListener('change', function () { state.chain = chainSelect.value; writeHash(); render(); });
    var watchBox = el('input', { type: 'checkbox', id: 'watch' });
    if (state.watch) watchBox.setAttribute('checked', 'checked');
    watchBox.addEventListener('change', function () { state.watch = watchBox.checked; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre' ? 'true' : 'false', text: 'Pre-token board', onclick: function () { state.tab = 'pre'; writeHash(); render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Already tokenized', onclick: function () { state.tab = 'live'; writeHash(); render(); } });
    var excl = el('button', { type: 'button', 'aria-pressed': state.tab === 'excluded' ? 'true' : 'false', text: 'Excluded', onclick: function () { state.tab = 'excluded'; writeHash(); render(); } });
    var countText = state.tab === 'pre'
      ? visibleRows().length + ' of ' + DATA.board_size + ' rows'
      : state.tab === 'live'
        ? DATA.live.length + ' of ' + DATA.live_size + ' tokenized'
        : DATA.excluded.length + ' set aside';
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSelect),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSelect),
      el('div', { class: 'field' }, el('span', { class: 'lab', text: 'Scope' }), el('label', { class: 'check' }, watchBox, ' Watchlist only')),
      el('div', { class: 'field' }, el('span', { class: 'lab', text: 'Board' }), el('div', { class: 'tabs' }, pre, live, excl)),
      el('span', { class: 'count', text: countText })
    );
  }

  function sortHeader(key, label, numeric) {
    var th = el('th', numeric ? { scope: 'col', class: 'num-h' } : { scope: 'col' },
      el('button', { type: 'button', onclick: function () {
        if (state.sort === key) state.dir = -state.dir;
        else { state.sort = key; state.dir = key === 'name' ? 1 : -1; }
        render();
      } }, label + (state.sort === key ? (state.dir < 0 ? ' ↓' : ' ↑') : ''))
    );
    return th;
  }

  function boardTable() {
    var list = sortedRows(visibleRows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { class: 'sub', text: 'Clear the search or pick another category or chain to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.watch = false; writeHash(); render(); } })
      ));
    }
    var max = 0;
    list.forEach(function (r) { if (r.implied_value_usd > max) max = r.implied_value_usd; });
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var nameCell = el('td', null, el('div', { class: 'name' },
        el('b', { text: r.name }),
        r.watchlist ? el('span', { class: 'watch', text: 'WATCHLIST' }) : null,
        el('span', { class: 'sub', text: 'tracked ' + fmtAge(r.age_days) + ' with no token' })
      ));
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        nameCell,
        el('td', { text: r.category || 'Uncategorized' }),
        el('td', { text: (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') : 'n/a') }),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtMult(r.model.category_multiple) }),
        el('td', null, el('div', { class: 'implied' },
          el('span', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(2, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        ))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Every eligible pre-token protocol in the snapshot, ranked by implied value. Select a row for its model breakdown and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('rank', 'Rank', true),
            sortHeader('name', 'Protocol'),
            el('th', { scope: 'col', text: 'Category' }),
            el('th', { scope: 'col', text: 'Chains' }),
            sortHeader('tvl', 'TVL', true),
            sortHeader('growth', '7d', true),
            sortHeader('multiple', 'Multiple', true),
            sortHeader('implied', 'Implied value', true)
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Uncategorized') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'n/a') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: r.tvl_usd > 0 && r.mcap_usd ? fmtMult(r.mcap_usd / r.tvl_usd) : 'n/a' }),
        el('td', null, el('span', { class: 'status', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Already tokenized: these ' + DATA.live_size + ' protocols trade today, so their market cap is a fact, not a model. They are set aside from the ranking; their market-cap / TVL ratios are the peers the value model is calibrated on. The ' + DATA.live_shown + ' largest are shown.' }),
          el('thead', null, el('tr', null,
            el('th', { scope: 'col', text: 'Protocol' }),
            el('th', { scope: 'col', class: 'num-h', text: 'TVL' }),
            el('th', { scope: 'col', class: 'num-h', text: '7d' }),
            el('th', { scope: 'col', class: 'num-h', text: 'Market cap' }),
            el('th', { scope: 'col', class: 'num-h', text: 'Mcap / TVL' }),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function excludedTable() {
    var tbody = el('tbody');
    DATA.excluded.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Uncategorized') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') : 'n/a') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', null, el('span', { class: 'reason', text: r.reason }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', { class: 'plain' },
          el('caption', { class: 'sub', text: 'Not launch candidates: these ' + DATA.excluded.length + ' protocols record no token of their own, but the eligibility rule stated above sets each aside, so it is never ranked and never given an implied value. Shown by TVL, largest first, so the board\u2019s exclusions can be checked, not just trusted.' }),
          el('thead', null, el('tr', null,
            el('th', { scope: 'col', text: 'Protocol' }),
            el('th', { scope: 'col', class: 'num-h', text: 'TVL' }),
            el('th', { scope: 'col', class: 'num-h', text: '7d' }),
            el('th', { scope: 'col', text: 'Why it is set aside' })
          )),
          tbody
        )
      )
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); render(); });

  function eqRow(label, value) {
    return el('div', null, el('span', { text: label }), el('b', { class: 'num', text: value }));
  }
  function openDetail(slug) {
    var row = null;
    DATA.rows.forEach(function (r) { if (r.slug === slug) row = r; });
    if (!row) return;
    state.selected = slug;
    writeHash();
    var m = row.model;
    dialog.textContent = '';
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'sub', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (row.watchlist ? ' · on the house watchlist' : ' · below the watchlist floor') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Uncategorized') + ' · ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'no chains recorded') + ' · records no token' })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value: the model, line by line' }),
      el('div', { class: 'equation' },
        eqRow('TVL (snapshot)', fmtFull(row.tvl_usd)),
        eqRow('Category multiple', m.category_multiple.toFixed(4) + 'x'),
        eqRow('Multiple basis', m.multiple_basis),
        eqRow('7-day TVL change (clamped)', fmtPct(m.growth_pct)),
        eqRow('Growth factor', m.growth_factor.toFixed(4) + 'x'),
        eqRow('Age with no token', row.age_days === null ? 'unreported (counts as ' + DATA.model.unknown_age_days + 'd)' : row.age_days + ' days'),
        eqRow('Maturity factor', m.maturity_factor.toFixed(4) + 'x'),
        eqRow('Launch discount', m.launch_discount.toFixed(2) + 'x'),
        el('div', { class: 'total' }, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtFull(row.implied_value_usd) }))
      ),
      el('p', { class: 'sub', text: 'Multiply the lines: TVL x multiple x growth x maturity x discount, rounded to whole dollars, is exactly the number board.json carries for this row. It is the model estimate of what a token would be worth if the protocol\u2019s record stayed as it is, not a prediction that a token will be issued.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, row.farm_steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    if (!dialog.isConnected) app.appendChild(dialog);
    if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); }
    else dialog.setAttribute('open', '');
  }

  function render() {
    var selected = state.selected;
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(methodPanel());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre' ? boardTable() : state.tab === 'live' ? liveTable() : excludedTable());
    shell.appendChild(el('p', { class: 'foot', text: 'Model ' + DATA.model_version + '. Implied value is this entry\u2019s own model claim, computed in code from the snapshot of ' + DATA.as_of + '; it is not a price, a promise, or a prediction that any protocol will issue a token. Farm plans are starting points: check each protocol\u2019s own pages before acting.' }));
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (selected) openDetail(selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();

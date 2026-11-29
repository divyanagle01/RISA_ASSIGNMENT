/* Growth Center UI: dashboard, campaign/task management and the embedded copilot.
   Every number comes from engine.js; this file only renders, stores edits and talks to the model. */
(() => {
  'use strict';
  const E = window.Engine;
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const N = (x) => (x == null || isNaN(x) ? '–' : Math.round(x).toLocaleString('en-IN'));
  const INR = (x) => (x == null || isNaN(x) ? '–' : (x < 0 ? '−' : '') + '₹' + Math.abs(Math.round(x)).toLocaleString('en-IN'));
  const PCT = (x) => (x == null || isNaN(x) ? '–' : (x * 100).toFixed(1) + '%');
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage blocked: edits live for this visit only */ } },
  };
  const IDB = {
    open() { return new Promise((res, rej) => { const r = indexedDB.open('growth-center', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
    async get(k) { try { const db = await this.open(); return await new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); } catch (e) { return undefined; } },
    async set(k, v) { try { const db = await this.open(); await new Promise((res, rej) => { const tx = db.transaction('kv', 'readwrite'); if (v == null) tx.objectStore('kv').delete(k); else tx.objectStore('kv').put(v, k); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); return true; } catch (e) { return false; } },
  };

  /* ---------- state: what the team changed in the tool (kept apart from the source workbook) ---------- */
  const defaultState = () => ({ v: 1, updatedAt: 0, seeded: false, tasks: [], campaignEdits: {}, campaignsAdded: [], dailyEdits: {}, targetsAdded: [], settings: { showRateOverride: null, thresholds: {} }, log: [] });
  let state = Object.assign(defaultState(), LS.get('gc-state-v1', {}));
  let cloud = null, cloudWrite = Promise.resolve(), cloudNote = '';
  let base = null, data = null, datasetLabel = 'Original dataset', asOf = null, minDay = 0, maxDay = 0;
  let cache = new Map(), sqlCache = { asOf: null };
  const ui = { tab: 'overview', metric: 'registered', sort: { key: 'spend_inr', dir: -1 }, editTask: null, table: 'people', sqlText: '', sqlOut: null, sim: {}, flash: '', dataFilter: '' };

  function recompute() { data = E.applyOverlay(base, state); cache = new Map(); sqlCache = { asOf: null }; const dmax = data.daily.reduce((m, a) => Math.max(m, a.activity_date), 0); minDay = base.event.history_start; maxDay = Math.max(base.event.history_end, dmax, ...data.targets.map((t) => Math.floor(t.effective_at))); }
  const snap = (d) => { d = d == null ? asOf : d; if (!cache.has(d)) cache.set(d, E.snapshot(data, d, state.settings)); return cache.get(d); };
  const thresholds = () => Object.assign({}, E.DEFAULT_THRESHOLDS, state.settings.thresholds || {});
  const verdicts = (d) => E.verdicts(snap(d), thresholds());
  function save(note) {
    state.updatedAt = Date.now();
    if (note) { state.log.unshift({ at: new Date().toISOString(), text: note }); state.log = state.log.slice(0, 60); }
    LS.set('gc-state-v1', state);
    if (cloud) { const body = JSON.parse(JSON.stringify(state)); cloudWrite = cloudWrite.then(() => cloud.doc('app/state').set(body)).catch(() => { cloudNote = 'Shared save failed; changes are kept in this browser.'; }); }
    recompute(); render();
  }
  const owners = () => [...new Set(data.campaigns.map((c) => c.owner_name).concat(state.tasks.map((t) => t.owner)).filter(Boolean))].sort();
  const cName = (id) => { const c = data.campaigns.find((x) => x.campaign_id === id); return c ? c.campaign_name : id || '—'; };
  const uid = (p) => p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  function seedTasks() {
    if (state.seeded) return;
    state.seeded = true;
    const ev = E.iso(base.event.history_end);
    const add = (d) => E.iso(base.event.history_end + d);
    const c = (name) => (base.campaigns.find((x) => x.campaign_name === name) || {}).campaign_id || null;
    const o = (name) => (base.campaigns.find((x) => x.campaign_name === name) || {}).owner_name || null;
    state.tasks = [
      { title: 'Review Paid Social: half of its registrants did not attend', campaign_id: c('Paid Social'), owner: o('Paid Social'), due: add(3), priority: 'high', status: 'todo', rationale: 'Sample task. Registered → attended is the weakest of all campaigns in the final snapshot.' },
      { title: 'Write the referral playbook for next edition', campaign_id: c('Student Referrals'), owner: o('Student Referrals'), due: add(7), priority: 'medium', status: 'doing', rationale: 'Sample task. Lowest cost per verified attendee in the final snapshot.' },
      { title: 'Reconcile vendor credits posted after the event', campaign_id: c('Creator Partners'), owner: o('Creator Partners'), due: add(-1), priority: 'low', status: 'todo', rationale: 'Sample task. Ledger adjustments are posted after event day.' },
      { title: 'Thank-you note to partner colleges with attendance numbers', campaign_id: c('College Partnerships'), owner: o('College Partnerships'), due: add(-3), priority: 'medium', status: 'done', rationale: 'Sample task.' },
    ].map((t) => Object.assign({ id: uid('T'), source: 'sample', created_at: ev }, t));
  }

  /* ---------- workbook loading ---------- */
  function parseWorkbook(buf) {
    const wb = XLSX.read(buf, { type: 'array' });
    const sheets = {};
    for (const n of wb.SheetNames) sheets[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], { raw: true, defval: null });
    return E.normalize(sheets);
  }
  // The bundled copy of the original dataset is JSON (same cell values as the workbook); imports are read from .xlsx.
  async function loadBundled() {
    const r = await fetch('data/attendee.json'); if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json(), sheets = {};
    for (const n in j) sheets[n] = j[n].rows.map((row) => Object.fromEntries(j[n].columns.map((c, i) => [c, row[i]])));
    return E.normalize(sheets);
  }
  async function boot() {
    try {
      const imported = await IDB.get('workbook');
      if (imported && imported.buf) { try { base = parseWorkbook(imported.buf); datasetLabel = 'Imported: ' + imported.name; } catch (e) { base = null; } }
      if (!base) { base = await loadBundled(); datasetLabel = 'Original dataset'; }
    } catch (e) {
      $('#main').innerHTML = '<div class="panel"><h2>The bundled dataset could not be loaded</h2><p class="hint">' + esc(e.message || e) + '. Serve this folder over http (see README) or import the attendee workbook here.</p><p><input type="file" id="importFile" accept=".xlsx"></p></div>';
      $('#dsBadge').textContent = 'no data';
      return;
    }
    start();
    // Shared store (only inside a Claude viewer): adopt it if it is newer than this browser's copy.
    try {
      if (window.claude && window.claude.use) {
        const db = await window.claude.use('db');
        if (db) {
          const d = await db.doc('app/state').get();
          cloud = db;
          if (d.exists && (d.data().updatedAt || 0) > (state.updatedAt || 0)) { state = Object.assign(defaultState(), JSON.parse(JSON.stringify(d.data()))); LS.set('gc-state-v1', state); recompute(); render(); }
        }
      }
    } catch (e) { cloud = null; }
    initLLM();
  }
  function start() {
    seedTasks(); recompute();
    const saved = LS.get('gc-asof', null);
    asOf = saved && saved >= minDay && saved <= maxDay ? saved : base.event.history_end;
    ui.tab = ['overview', 'campaigns', 'decisions', 'execution', 'data'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
    render();
  }
  function setAsOf(d) { asOf = Math.min(maxDay, Math.max(minDay, Math.floor(d))); LS.set('gc-asof', asOf); render(); }

  /* ---------- charts ---------- */
  function funnel(rows) {
    const max = Math.max(1, ...rows.map((r) => r.v));
    return '<div class="funnel">' + rows.map((r, i) => '<div class="frow"><span>' + esc(r.l) + '</span><div class="track" title="' + esc(r.l + ': ' + N(r.v)) + '"><div class="fill" style="width:' + (100 * r.v / max).toFixed(2) + '%"></div></div><span class="v">' + N(r.v) + '</span>' +
      (i ? '<span></span><span class="fstep">' + PCT(rows[i - 1].v ? r.v / rows[i - 1].v : null) + ' of the step above' + (r.loss ? ' · ' + N(rows[i - 1].v - r.v) + ' lost' : '') + '</span>' : '') + '</div>').join('') + '</div>';
  }
  let chartData = null;
  function lineChart(s) {
    const ser = E.series(data, asOf);
    const key = ui.metric, vals = ser[key], n = vals.length;
    const eventIdx = Math.floor(base.event.event_starts_at) - base.event.history_start;
    const g = s.goals, goalV = key === 'registered' ? g.registered_external_people.goal : key === 'identified' ? g.identified_external_people.goal : key === 'attended' ? g.verified_external_visitors.goal : s.budget.budget_inr;
    const xmax = Math.max(n - 1, eventIdx, 1), ymax = Math.max(goalV || 0, vals[n - 1], 1) * 1.1;
    const W = 720, H = 250, L = 52, R = 12, T = 10, B = 26;
    const x = (i) => L + (W - L - R) * i / xmax, y = (v) => T + (H - T - B) * (1 - v / ymax);
    const path = vals.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join('');
    const ticks = [0, .25, .5, .75, 1].map((f) => ymax / 1.1 * f);
    const pace = key !== 'attended' && goalV;
    chartData = { vals, dates: ser.dates, goalV: pace ? goalV : null, eventIdx, x0: L, x1: W - R, W, xmax, unit: key === 'spend_inr' ? '₹' : '' };
    const fmtTick = (v) => (key === 'spend_inr' ? '₹' : '') + (v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1) + 'k' : Math.round(v));
    const months = [];
    for (let i = 0; i <= xmax; i++) { const d = E.iso(base.event.history_start + i); if (d.slice(8) === '01' || i === 0) months.push([i, d.slice(5)]); }
    return '<div class="chartbox" id="chartbox"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Cumulative ' + esc(key) + ' by day">' +
      ticks.map((t) => '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(t) + '" y2="' + y(t) + '" stroke="var(--line)" stroke-width="1"/><text x="' + (L - 6) + '" y="' + (y(t) + 4) + '" text-anchor="end" font-size="11" fill="var(--muted)">' + fmtTick(t) + '</text>').join('') +
      months.map(([i, m]) => '<text x="' + x(i) + '" y="' + (H - 8) + '" font-size="11" fill="var(--muted)" text-anchor="middle">' + m + '</text>').join('') +
      (eventIdx <= xmax ? '<line x1="' + x(eventIdx) + '" x2="' + x(eventIdx) + '" y1="' + T + '" y2="' + (H - B) + '" stroke="var(--accent)" stroke-width="1" stroke-dasharray="2 3"/><text x="' + (x(eventIdx) - 4) + '" y="' + (T + 10) + '" font-size="11" fill="var(--muted)" text-anchor="end">event day</text>' : '') +
      (pace ? '<line x1="' + x(0) + '" y1="' + y(0) + '" x2="' + x(eventIdx) + '" y2="' + y(goalV) + '" stroke="var(--ref)" stroke-width="2" stroke-dasharray="5 4"/>' : '') +
      (key === 'attended' && goalV ? '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(goalV) + '" y2="' + y(goalV) + '" stroke="var(--ref)" stroke-width="2" stroke-dasharray="5 4"/>' : '') +
      '<path d="' + path + '" fill="none" stroke="var(--data)" stroke-width="2" stroke-linejoin="round"/>' +
      '<circle cx="' + x(n - 1) + '" cy="' + y(vals[n - 1]) + '" r="4" fill="var(--data)" stroke="var(--surface)" stroke-width="2"/>' +
      '<line id="xhair" y1="' + T + '" y2="' + (H - B) + '" stroke="var(--muted)" stroke-width="1" visibility="hidden"/>' +
      '</svg><div class="tip" id="tip" hidden></div></div>' +
      '<div class="legend"><span><i></i>Actual, cumulative</span>' + (goalV ? '<span><i class="ref"></i>' + (key === 'attended' ? 'Goal' : 'Straight-line pace to goal') + ' (' + (key === 'spend_inr' ? INR(goalV) : N(goalV)) + ')</span>' : '') + '</div>';
  }
  function costBars(s, vs) {
    const post = s.has_attendance, k = post ? 'cost_per_attendee' : 'cost_per_confirmed';
    const rows = s.campaigns.filter((c) => c.campaign_id && c[k] != null).sort((a, b) => a[k] - b[k]);
    if (!rows.length) return '<p class="hint">No spend with outcomes yet.</p>';
    const blended = post ? s.blended.cost_per_attributed_attendee : s.blended.cost_per_confirmed;
    const max = Math.max(blended || 0, ...rows.map((c) => c[k])) * 1.05;
    return '<div class="funnel" style="position:relative">' + rows.map((c) => '<div class="frow"><span>' + esc(c.campaign_name) + '</span><div class="track" style="position:relative" title="' + esc(c.campaign_name + ': ' + INR(c[k])) + '"><div class="fill" style="width:' + (100 * c[k] / max).toFixed(2) + '%"></div>' +
      (blended ? '<i style="position:absolute;top:-3px;bottom:-3px;left:' + (100 * blended / max).toFixed(2) + '%;border-left:2px dashed var(--ref)"></i>' : '') + '</div><span class="v">' + INR(c[k]) + '</span></div>').join('') +
      '</div><p class="hint">Dashed line: blended ' + INR(blended) + ' (' + (post ? 'spend ÷ campaign-attributed verified attendees' : 'spend ÷ confirmed registrations') + ').</p>';
  }

  /* ---------- views ---------- */
  const vChip = (v) => '<span class="chip ' + ({ Scale: 'good', Cut: 'crit', Fix: 'warn', Hold: 'info' }[v] || '') + '">' + esc(v) + '</span>';
  function vOverview(s) {
    const g = s.goals, pr = s.projection, pre = s.phase === 'pre-event';
    const pace = (o) => (o.goal && o.vs_pace != null && pre ? '<span class="chip ' + (o.vs_pace >= 0 ? 'good' : 'warn') + '">' + (o.vs_pace >= 0 ? N(o.vs_pace) + ' ahead of' : N(-o.vs_pace) + ' behind') + ' straight-line pace</span>' : '');
    const tile = (lab, val, sub, frac, extra) => '<div class="kpi"><span class="lab">' + lab + '</span><span class="val">' + val + '</span>' + (frac != null ? '<div class="meter"><i style="width:' + Math.min(100, frac * 100).toFixed(1) + '%"></i></div>' : '') + '<span class="sub">' + sub + '</span>' + (extra || '') + '</div>';
    const att = g.verified_external_visitors;
    const p = s.people, a = s.anonymous_events;
    const stages = [['Identified → registered', p.identified - p.registered], ['Registered → confirmed', p.registered - p.confirmed]];
    if (s.has_attendance) stages.push(['Confirmed → attended', p.confirmed - (p.attended - p.attended_walk_in)]);
    const worst = stages.sort((x, y) => y[1] - x[1])[0];
    const movers = s.campaigns.filter((c) => c.campaign_id).map((c) => ({ c, d: c.registered_last7 - c.registered_prev7 })).sort((x, y) => Math.abs(y.d) - Math.abs(x.d)).slice(0, 4);
    return '<div class="kpis">' +
      (pre ? tile('Projected verified attendees', pr ? N(pr.projected_attendees) : '–', 'goal ' + N(att.goal) + ' · assumption-based', pr && att.goal ? pr.projected_attendees / att.goal : null, pr && att.goal ? '<span class="chip ' + (pr.projected_attendees >= att.goal ? 'good' : 'warn') + '">' + PCT(pr.projected_attendees / att.goal) + ' of goal</span>' : '')
        : tile('Verified external attendees', N(att.actual), 'goal ' + N(att.goal) + ' · ' + PCT(att.pct_of_goal) + ' of goal', att.pct_of_goal, '<span class="sub">' + N(p.attended_registered) + ' registered + ' + N(p.attended_walk_in) + ' walk-ins</span>')) +
      tile('Registered external people', N(g.registered_external_people.actual), 'goal ' + N(g.registered_external_people.goal) + ' · ' + PCT(g.registered_external_people.pct_of_goal), g.registered_external_people.pct_of_goal, pace(g.registered_external_people)) +
      tile('Identified external people', N(g.identified_external_people.actual), 'goal ' + N(g.identified_external_people.goal) + ' · ' + PCT(g.identified_external_people.pct_of_goal), g.identified_external_people.pct_of_goal, pace(g.identified_external_people)) +
      tile('Marketing spend (net)', INR(s.budget.spend_inr), 'budget ' + INR(s.budget.budget_inr) + ' · ' + PCT(s.budget.pct_used) + ' used', s.budget.pct_used, '<span class="chip ' + (s.budget.remaining_inr < 0 ? 'crit' : 'info') + '">' + INR(s.budget.remaining_inr) + ' remaining</span>') +
      tile(s.has_attendance ? 'Cost per verified attendee' : 'Cost per confirmed registration', INR(s.has_attendance ? s.blended.cost_per_attendee_incl_walk_ins : s.blended.cost_per_confirmed), s.has_attendance ? INR(s.blended.cost_per_attributed_attendee) + ' excluding walk-ins' : 'spend ÷ confirmed registrations', null) +
      '</div>' +
      '<div class="note"><b>' + esc(s.phase === 'pre-event' ? s.days_to_event + ' days to event' : s.phase) + '</b> · targets in force: ' + esc(s.target_version || 'none') + (s.target_effective_from ? ' (from ' + s.target_effective_from + ')' : '') + '. Biggest people leak so far: <b>' + esc(worst[0]) + '</b>, ' + N(worst[1]) + ' people.' +
      (pr ? ' Projection uses ' + pr.registrations_per_day_last14 + ' registrations/day (last 14 days) for ' + pr.registration_days_left + ' more days and ' + PCT(pr.attendee_per_registrant_ratio) + ' attendees per registrant, ' + esc(pr.ratio_basis) + '.' : '') + '</div>' +
      '<div class="grid g2"><section class="panel"><header><h2>People funnel</h2><p>Distinct external people, latest status as of the date</p></header>' +
      funnel([{ l: 'Identified', v: p.identified }, { l: 'Registered', v: p.registered, loss: 1 }, { l: 'Confirmed', v: p.confirmed, loss: 1 }].concat(s.has_attendance ? [{ l: 'Attended (registered)', v: p.attended_registered, loss: 1 }] : [])) +
      '<p class="hint" style="margin-top:8px">Other registration states: ' + N(p.waitlisted) + ' waitlisted, ' + N(p.interested) + ' interested, ' + N(p.cancelled) + ' cancelled.' + (s.has_attendance ? ' Walk-ins without a registration: ' + N(p.attended_walk_in) + '. Attendance by day: ' + Object.entries(p.attended_day).sort().map(([d, v]) => d + ' ' + N(v)).join(', ') + '; both days ' + N(p.attended_both_days) + '.' : '') + '</p></section>' +
      '<section class="panel"><header><h2>Platform activity</h2><p>Anonymous event counts, not people</p></header>' +
      funnel([{ l: 'Impressions', v: a.impressions }, { l: 'Clicks', v: a.clicks }, { l: 'Landing sessions', v: a.landing_page_sessions }, { l: 'Form starts', v: a.registration_starts }]) +
      '<p class="hint" style="margin-top:8px">Reported reach summed across days is ' + N(a.reported_reach_summed) + '; it double-counts people seen on several days, so it is not a unique audience.</p></section></div>' +
      '<section class="panel"><header><h2>Progress against goal</h2><div class="seg" role="group" aria-label="Metric">' + [['registered', 'Registered'], ['identified', 'Identified'], ['attended', 'Attended'], ['spend_inr', 'Spend']].map(([k, l]) => '<button type="button" data-act="metric" data-k="' + k + '" aria-pressed="' + (ui.metric === k) + '">' + l + '</button>').join('') + '</div></header>' + lineChart(s) + '</section>' +
      '<div class="grid g2"><section class="panel"><header><h2>What changed in the last 7 days</h2><p>versus the 7 days before</p></header><table><tr><th>Campaign</th><th>Registrations</th><th>Before</th><th>Spend</th><th>Before</th></tr>' +
      movers.map(({ c }) => '<tr><td>' + esc(c.campaign_name) + '</td><td>' + N(c.registered_last7) + '</td><td>' + N(c.registered_prev7) + '</td><td>' + INR(c.spend_last7) + '</td><td>' + INR(c.spend_prev7) + '</td></tr>').join('') +
      '<tr><td><b>All campaigns</b></td><td><b>' + N(s.last7.registered) + '</b></td><td>' + N(s.last7.registered_prev7) + '</td><td><b>' + INR(s.last7.spend_inr) + '</b></td><td>' + INR(s.last7.spend_prev7_inr) + '</td></tr></table></section>' +
      '<section class="panel"><header><h2>How these numbers are counted</h2></header><ul class="hint" style="margin:0;padding-left:18px"><li>Import copies removed: ' + ['daily_marketing', 'registration_history', 'checkins'].map((k) => (s.data_quality[k] ? s.data_quality[k].duplicate_ids_removed : 0) + ' ' + k.replace('_', ' ')).join(', ') + '.</li><li>Excluded as non-external: ' + N(p.excluded_non_external_people) + ' people (internal, staff, test), of whom ' + N(p.excluded_non_external_registrations) + ' registered and ' + N(p.excluded_non_external_admitted) + ' were admitted.</li><li>Attendance needs an admitted and verified check-in; denied and pending scans do not count.</li><li>Nothing dated after the as-of day is used, so earlier snapshots never see later outcomes.</li></ul></section></div>';
  }
  const COLS = [['campaign_name', 'Campaign', (c) => esc(c.campaign_name)], ['spend_inr', 'Spend', (c) => INR(c.spend_inr)], ['spend_share', 'Share', (c) => PCT(c.spend_share)], ['impressions', 'Impr.', (c) => N(c.impressions)], ['ctr', 'CTR', (c) => PCT(c.ctr)],
    ['identified', 'Identified', (c) => N(c.identified)], ['registered', 'Registered', (c) => N(c.registered)], ['identified_to_registered', 'Id→Reg', (c) => PCT(c.identified_to_registered)], ['confirmed', 'Confirmed', (c) => N(c.confirmed)],
    ['attended', 'Attended', (c) => N(c.attended)], ['show_rate_of_registered', 'Show rate', (c) => PCT(c.show_rate_of_registered)], ['cost_per_registration', '₹/Reg', (c) => INR(c.cost_per_registration)], ['cost_per_confirmed', '₹/Conf', (c) => INR(c.cost_per_confirmed)],
    ['cost_per_attendee', '₹/Attendee', (c) => INR(c.cost_per_attendee)], ['opt_out_rate', 'Opt-out', (c) => PCT(c.opt_out_rate)]];
  function vCampaigns(s) {
    const vs = Object.fromEntries(verdicts().map((v) => [v.campaign_id, v]));
    const rows = s.campaigns.slice().sort((a, b) => { const x = a[ui.sort.key], y = b[ui.sort.key]; return (typeof x === 'string' ? String(x).localeCompare(String(y)) : (x == null ? -Infinity : x) - (y == null ? -Infinity : y)) * ui.sort.dir; });
    return '<section class="panel"><header><h2>Campaign performance</h2><p>Click a column to sort · attendance credited to the registration\'s recorded source</p></header><div class="scroll"><table><tr>' +
      COLS.map(([k, l]) => '<th data-sort="' + k + '">' + l + (ui.sort.key === k ? (ui.sort.dir > 0 ? ' ↑' : ' ↓') : '') + '</th>').join('') + '<th class="l">Verdict</th><th class="l">Weakest stage vs blended</th></tr>' +
      rows.map((c) => { const v = vs[c.campaign_id]; return '<tr>' + COLS.map(([, , f]) => '<td>' + f(c) + '</td>').join('') + '<td class="l">' + (v ? vChip(v.verdict) : '') + '</td><td class="l">' + (v && v.bottleneck ? esc(v.bottleneck.stage) + ': ' + PCT(v.bottleneck.campaign_rate) + ' vs ' + PCT(v.bottleneck.blended_rate) : '<span class="muted">none below 90% of blended</span>') + '</td></tr>'; }).join('') +
      '<tr><td><b>Total</b></td><td><b>' + INR(s.budget.spend_inr) + '</b></td><td></td><td>' + N(s.anonymous_events.impressions) + '</td><td>' + PCT(s.blended.ctr) + '</td><td>' + N(s.people.identified) + '</td><td>' + N(s.people.registered) + '</td><td>' + PCT(s.blended.identified_to_registered) + '</td><td>' + N(s.people.confirmed) + '</td><td>' + N(s.people.attended) + '</td><td>' + PCT(s.blended.show_rate_of_registered) + '</td><td>' + INR(s.blended.cost_per_registration) + '</td><td>' + INR(s.blended.cost_per_confirmed) + '</td><td>' + INR(s.blended.cost_per_attributed_attendee) + '</td><td></td><td></td><td></td></tr>' +
      '</table></div></section><section class="panel"><header><h2>' + (s.has_attendance ? 'Cost per verified attendee' : 'Cost per confirmed registration') + '</h2><p>Lower is better</p></header>' + costBars(s) + '</section>';
  }
  function simResult(s) {
    const post = s.has_attendance, k = post ? 'cost_per_attendee' : 'cost_per_confirmed';
    let net = 0, gain = 0;
    const rows = s.campaigns.filter((c) => c.campaign_id).map((c) => { const d = +ui.sim[c.campaign_id] || 0; const eff = c[k] ? d / c[k] : 0; net += d; gain += eff; return { c, d, eff, cut: Math.min(0, d) < -c.spend_inr }; });
    return { rows, net, gain, unit: post ? 'verified attendees' : 'confirmed registrations', k, remaining: s.budget.remaining_inr };
  }
  function vDecisions(s) {
    const vs = verdicts(), th = thresholds(), sim = simResult(s);
    return '<section class="panel"><header><h2>Scale, fix or cut</h2><p>Rules run on the as-of snapshot · basis: ' + esc(vs[0] ? vs[0].cost_basis : '') + '</p></header><div class="cards">' +
      vs.map((v) => '<div class="card"><div class="row" style="justify-content:space-between"><h3>' + esc(v.campaign_name) + '</h3>' + vChip(v.verdict) + '</div><ul>' + v.reasons.map((r) => '<li>' + esc(r) + '</li>').join('') + (v.bottleneck ? '<li>Weakest stage: ' + esc(v.bottleneck.stage) + ' at ' + PCT(v.bottleneck.campaign_rate) + ' vs ' + PCT(v.bottleneck.blended_rate) + ' blended.</li>' : '') + '</ul><div><button class="btn small" type="button" data-act="taskFromVerdict" data-id="' + esc(v.campaign_id) + '">Add as task</button></div></div>').join('') + '</div></section>' +
      '<section class="panel"><header><h2>Decision thresholds</h2><p>Change a rule and every verdict updates</p></header><form class="form" data-form="thresholds">' +
      [['minRegistrations', 'Minimum registrations to judge', 1], ['scaleCostRatio', 'Scale at ≤ this × blended cost', .05], ['cutCostRatio', 'Cut at ≥ this × blended cost', .05], ['conversionGapPts', 'Fix if Id→Reg trails by (pts)', 1], ['showGapPts', 'Fix if show rate trails by (pts)', 1], ['optOutRate', 'Fix if opt-out rate above', .01]].map(([k, l, st]) => '<label>' + l + '<input type="number" step="' + st + '" min="0" name="' + k + '" id="th_' + k + '" value="' + th[k] + '"></label>').join('') +
      '<label>Attendees per registrant for projections<input type="number" step="0.01" min="0" max="1" name="showRateOverride" id="th_show" placeholder="plan-implied" value="' + (state.settings.showRateOverride == null ? '' : state.settings.showRateOverride) + '"></label><div class="row"><button class="btn primary" type="submit">Apply</button><button class="btn" type="button" data-act="resetThresholds">Defaults</button></div></form></section>' +
      '<section class="panel"><header><h2>Budget shift simulator</h2><p>Enter + or − rupees per campaign · remaining budget ' + INR(sim.remaining) + '</p></header><div class="scroll"><table><tr><th>Campaign</th><th>Spend so far</th><th>' + (s.has_attendance ? '₹ per attendee' : '₹ per confirmed') + '</th><th>Shift (₹)</th><th>Estimated ' + sim.unit + '</th></tr>' +
      sim.rows.map((r) => '<tr><td>' + esc(r.c.campaign_name) + '</td><td>' + INR(r.c.spend_inr) + '</td><td>' + INR(r.c[sim.k]) + '</td><td><input type="number" step="500" style="width:110px" id="sim_' + esc(r.c.campaign_id) + '" data-sim="' + esc(r.c.campaign_id) + '" value="' + (ui.sim[r.c.campaign_id] || '') + '"></td><td>' + (r.d ? (r.eff >= 0 ? '+' : '−') + N(Math.abs(r.eff)) : '–') + '</td></tr>').join('') +
      '<tr><td><b>Net</b></td><td></td><td></td><td><b>' + INR(sim.net) + '</b></td><td><b>' + (sim.gain >= 0 ? '+' : '−') + N(Math.abs(sim.gain)) + '</b></td></tr></table></div>' +
      '<p class="hint">' + (sim.net > sim.remaining ? '<span class="chip crit">Over budget by ' + INR(sim.net - sim.remaining) + '</span> ' : '') + 'Assumption: each campaign keeps its cost per outcome to date. That holds for small shifts only; costs usually rise as a channel is pushed, so read the result as an upper bound.</p></section>';
  }
  function vExecution(s) {
    const today = s.as_of, et = ui.editTask ? state.tasks.find((t) => t.id === ui.editTask) : null;
    const sel = (name, opts, val, id) => '<select name="' + name + '" id="' + id + '">' + opts.map(([v, l]) => '<option value="' + esc(v) + '"' + (String(v) === String(val == null ? '' : val) ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select>';
    const cOpts = [['', 'No campaign']].concat(data.campaigns.map((c) => [c.campaign_id, c.campaign_name]));
    const open = state.tasks.filter((t) => t.status !== 'done'), overdue = open.filter((t) => t.due && t.due < today);
    const manual = data.daily.filter((a) => a.source !== 'dataset').sort((a, b) => b.activity_date - a.activity_date);
    return '<section class="panel"><header><h2>Tasks</h2><p>' + open.length + ' open · ' + overdue.length + ' overdue as of ' + today + '</p></header>' +
      '<form class="form" data-form="task"><label class="wide">Task<input name="title" id="t_title" required value="' + esc(et ? et.title : '') + '"></label><label>Campaign' + sel('campaign_id', cOpts, et && et.campaign_id, 't_camp') + '</label><label>Owner<input name="owner" id="t_owner" list="ownerList" value="' + esc(et ? et.owner : '') + '"></label><label>Due<input type="date" name="due" id="t_due" value="' + esc(et ? et.due : today) + '"></label><label>Priority' + sel('priority', [['high', 'High'], ['medium', 'Medium'], ['low', 'Low']], et ? et.priority : 'medium', 't_prio') + '</label><div class="row"><button class="btn primary" type="submit">' + (et ? 'Save task' : 'Add task') + '</button>' + (et ? '<button class="btn" type="button" data-act="cancelEdit">Cancel</button>' : '') + '</div></form><datalist id="ownerList">' + owners().map((o) => '<option value="' + esc(o) + '">').join('') + '</datalist>' +
      '<div class="scroll" style="margin-top:10px"><table><tr><th>Task</th><th class="l">Campaign</th><th class="l">Owner</th><th class="l">Due</th><th class="l">Priority</th><th class="l">Status</th><th class="l">From</th><th></th></tr>' +
      (state.tasks.length ? state.tasks.slice().sort((a, b) => (a.status === 'done') - (b.status === 'done') || String(a.due).localeCompare(String(b.due))).map((t) => '<tr><td class="wrapc" title="' + esc(t.rationale || '') + '">' + esc(t.title) + '</td><td class="l">' + esc(t.campaign_id ? cName(t.campaign_id) : '—') + '</td><td class="l">' + esc(t.owner || '—') + '</td><td class="l">' + esc(t.due || '—') + (t.due && t.status !== 'done' && t.due < today ? ' <span class="chip crit">overdue</span>' : '') + '</td><td class="l">' + esc(t.priority || '') + '</td><td class="l"><select data-task-status="' + esc(t.id) + '" id="ts_' + esc(t.id) + '" aria-label="Status">' + [['todo', 'To do'], ['doing', 'In progress'], ['done', 'Done']].map(([v, l]) => '<option value="' + v + '"' + (t.status === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></td><td class="l"><span class="chip">' + esc(t.source || 'manual') + '</span></td><td><button class="btn small" type="button" data-act="editTask" data-id="' + esc(t.id) + '">Edit</button> <button class="btn small danger" type="button" data-act="delTask" data-id="' + esc(t.id) + '">Delete</button></td></tr>').join('') : '<tr><td colspan="8" class="l muted">No tasks yet. Add one above, from a verdict on the Decisions tab, or ask the copilot.</td></tr>') + '</table></div></section>' +
      '<section class="panel"><header><h2>Campaigns</h2><p>Edits save as you leave a field · pausing a campaign removes it from scale/cut verdicts</p></header><div class="scroll"><table><tr><th>Campaign</th><th class="l">Channel</th><th class="l">Status</th><th class="l">Owner</th><th>Budget cap (₹)</th><th>Spend</th><th class="l">Notes</th></tr>' +
      data.campaigns.map((c) => { const m = s.campaigns.find((x) => x.campaign_id === c.campaign_id) || {}; const id = esc(c.campaign_id); return '<tr><td>' + esc(c.campaign_name) + ' <span class="muted mono">' + id + '</span></td><td class="l">' + esc(c.channel || '') + '</td><td class="l"><select data-camp="' + id + '" data-f="status" id="cs_' + id + '">' + ['active', 'paused', 'completed'].map((v) => '<option' + (c.status === v ? ' selected' : '') + '>' + v + '</option>').join('') + '</select></td><td class="l"><input data-camp="' + id + '" data-f="owner_name" id="co_' + id + '" list="ownerList" value="' + esc(c.owner_name || '') + '" style="width:130px"></td><td><input type="number" min="0" step="1000" data-camp="' + id + '" data-f="budget_cap_inr" id="cb_' + id + '" value="' + (c.budget_cap_inr == null ? '' : c.budget_cap_inr) + '" placeholder="not set" style="width:110px"></td><td>' + INR(m.spend_inr) + (c.budget_cap_inr && m.spend_inr > c.budget_cap_inr ? ' <span class="chip crit">over cap</span>' : '') + '</td><td class="l"><input data-camp="' + id + '" data-f="notes" id="cn_' + id + '" value="' + esc(c.notes || '') + '" style="width:200px"></td></tr>'; }).join('') + '</table></div>' +
      '<form class="form" data-form="campaign" style="margin-top:10px"><label>New campaign name<input name="campaign_name" id="nc_name" required></label><label>Channel<input name="channel" id="nc_channel"></label><label>Owner<input name="owner_name" id="nc_owner" list="ownerList"></label><label>Budget cap (₹)<input type="number" min="0" name="budget_cap_inr" id="nc_cap"></label><div><button class="btn" type="submit">Add campaign</button></div></form></section>' +
      '<section class="panel"><header><h2>Log daily activity</h2><p>New numbers flow into every chart, verdict and copilot answer</p></header><form class="form" data-form="daily"><label>Campaign' + sel('campaign_id', data.campaigns.map((c) => [c.campaign_id, c.campaign_name]), null, 'd_camp') + '</label><label>Date<input type="date" name="date" id="d_date" value="' + today + '" required></label>' +
      [['impressions', 'Impressions'], ['clicks', 'Clicks'], ['reported_reach', 'Reported reach'], ['landing_page_sessions', 'Landing sessions'], ['registration_starts', 'Form starts'], ['marketing_spend_inr', 'Spend ₹ (negative = credit)']].map(([k, l]) => '<label>' + l + '<input type="number" name="' + k + '" id="d_' + k + '" value="0"></label>').join('') +
      '<label>If that day already has a record' + sel('mode', [['add', 'Add a separate entry'], ['replace', 'Correct the existing record']], 'add', 'd_mode') + '</label><div><button class="btn primary" type="submit">Save activity</button></div></form>' +
      (manual.length ? '<div class="scroll" style="margin-top:10px"><table><tr><th>Changed rows</th><th class="l">Date</th><th>Impr.</th><th>Clicks</th><th>Sessions</th><th>Form starts</th><th>Spend</th><th class="l">Kind</th><th></th></tr>' + manual.map((a) => '<tr><td>' + esc(cName(a.campaign_id)) + '</td><td class="l">' + E.iso(a.activity_date) + '</td><td>' + N(a.impressions) + '</td><td>' + N(a.clicks) + '</td><td>' + N(a.landing_page_sessions) + '</td><td>' + N(a.registration_starts) + '</td><td>' + INR(a.marketing_spend_inr) + '</td><td class="l"><span class="chip">' + esc(a.source) + '</span></td><td><button class="btn small" type="button" data-act="undoDaily" data-id="' + esc(a.activity_id) + '">Undo</button></td></tr>').join('') + '</table></div>' : '') + '</section>' +
      '<section class="panel"><header><h2>Targets and budget</h2><p>A new version applies from its effective date; earlier snapshots keep the older plan</p></header><div class="scroll"><table><tr><th>Version</th><th class="l">Effective</th><th>Identified goal</th><th>Registration goal</th><th>Visitor goal</th><th>Budget</th><th></th></tr>' +
      data.targets.map((t, i) => '<tr><td>' + esc(t.version) + (s.target_version === t.version ? ' <span class="chip info">in force</span>' : '') + '</td><td class="l">' + E.iso(t.effective_at) + '</td><td>' + N(t.identified_goal) + '</td><td>' + N(t.registration_goal) + '</td><td>' + N(t.visitors_goal) + '</td><td>' + INR(t.budget_inr) + '</td><td>' + (t.source === 'added' ? '<button class="btn small danger" type="button" data-act="delTarget" data-id="' + esc(t.id) + '">Remove</button>' : '') + '</td></tr>').join('') + '</table></div>' +
      '<form class="form" data-form="target" style="margin-top:10px"><label>Version label<input name="version" id="tg_v" required placeholder="e.g. Stretch plan"></label><label>Effective date<input type="date" name="date" id="tg_d" value="' + today + '" required></label><label>Identified goal<input type="number" min="0" name="identified_goal" id="tg_i" required></label><label>Registration goal<input type="number" min="0" name="registration_goal" id="tg_r" required></label><label>Visitor goal<input type="number" min="0" name="visitors_goal" id="tg_a" required></label><label>Budget ₹<input type="number" min="0" name="budget_inr" id="tg_b" required></label><div><button class="btn" type="submit">Add target version</button></div></form></section>' +
      '<section class="panel"><header><h2>Change log</h2></header>' + (state.log.length ? '<ul class="hint" style="margin:0;padding-left:18px">' + state.log.slice(0, 12).map((l) => '<li>' + esc(l.at.slice(0, 16).replace('T', ' ')) + ' · ' + esc(l.text) + '</li>').join('') + '</ul>' : '<p class="hint">Changes made in this tool will be listed here.</p>') + '</section>';
  }
  function sqlTablesNow(d) { d = d == null ? asOf : d; if (sqlCache.asOf !== d) { const t = E.sqlTables(data, d, state.tasks); alasql('DROP DATABASE IF EXISTS gc'); const db = new alasql.Database('gc'); for (const k in t) { db.exec('CREATE TABLE ' + k); db.tables[k].data = t[k]; } sqlCache = { asOf: d, db, t }; } return sqlCache; }
  function runSql(sql, d) {
    sql = String(sql || '').trim().replace(/;+\s*$/, '');
    if (!/^(select|with)\b/i.test(sql) || /;/.test(sql) || /\b(insert|update|delete|drop|create|alter|attach|into|require|source)\b/i.test(sql)) throw new Error('Only a single read-only SELECT statement is allowed.');
    const res = sqlTablesNow(d).db.exec(sql);
    const rows = Array.isArray(res) ? res : [{ value: res }];
    return { as_of: E.iso(d == null ? asOf : d), row_count: rows.length, truncated: rows.length > 60, rows: rows.slice(0, 60) };
  }
  const gridOf = (rows) => { if (!rows.length) return '<p class="hint">No rows.</p>'; const cols = Object.keys(rows[0]); return '<div class="scroll" style="max-height:380px;overflow-y:auto"><table><tr>' + cols.map((c) => '<th class="l">' + esc(c) + '</th>').join('') + '</tr>' + rows.map((r) => '<tr>' + cols.map((c) => '<td class="l">' + esc(r[c] == null ? '' : typeof r[c] === 'number' && !Number.isInteger(r[c]) ? +r[c].toFixed(4) : r[c]) + '</td>').join('') + '</tr>').join('') + '</table></div>'; };
  function vData(s) {
    const t = sqlTablesNow().t, names = Object.keys(t);
    const f = ui.dataFilter.toLowerCase();
    const rows = (f ? t[ui.table].filter((r) => Object.values(r).some((v) => String(v).toLowerCase().includes(f))) : t[ui.table]);
    const edits = Object.keys(state.dailyEdits).length + state.targetsAdded.length + state.campaignsAdded.length + Object.keys(state.campaignEdits).length;
    return '<section class="panel"><header><h2>Dataset</h2><p>' + esc(datasetLabel) + ' · ' + edits + ' edit(s) made in this tool</p></header><div class="row"><label class="btn">Import updated workbook (.xlsx)<input type="file" id="importFile" accept=".xlsx" hidden></label><button class="btn" type="button" data-act="resetData">Restore original dataset</button><button class="btn danger" type="button" data-act="resetEdits">Discard edits and tasks</button></div>' +
      (ui.flash ? '<p class="note" style="margin:10px 0 0">' + esc(ui.flash) + '</p>' : '') + (cloudNote ? '<p class="hint">' + esc(cloudNote) + '</p>' : '') +
      '<p class="hint" style="margin-top:8px">The workbook must keep the original sheet names and column headers. The original file ships with the app and is never modified; edits and tasks are stored separately' + (cloud ? ' in this page\'s shared store' : ' in this browser') + '.</p>' +
      '<div class="scroll"><table><tr><th>Source table</th><th>Rows in file</th><th>Kept</th><th>Import copies removed</th></tr>' + Object.entries(base.dq).map(([k, v]) => '<tr><td>' + esc(k) + '</td><td>' + N(v.source_rows) + '</td><td>' + N(v.kept) + '</td><td>' + N(v.duplicate_ids_removed) + '</td></tr>').join('') + '</table></div></section>' +
      '<section class="panel"><header><h2>Ask the data in SQL</h2><p>Read-only · same clean as-of tables the copilot queries: ' + names.join(', ') + '</p></header><form data-form="sql" class="row"><textarea name="sql" id="sqlBox" style="flex:1;min-width:240px;height:64px;font-family:var(--mono);font-size:12px" placeholder="SELECT campaign_name, COUNT(*) AS registered FROM people WHERE person_type = \'external\' AND registered = 1 GROUP BY campaign_name">' + esc(ui.sqlText) + '</textarea><button class="btn primary" type="submit">Run</button></form>' +
      (ui.sqlOut ? (ui.sqlOut.error ? '<p class="note">' + esc(ui.sqlOut.error) + '</p>' : '<p class="hint">' + ui.sqlOut.row_count + ' row(s)' + (ui.sqlOut.truncated ? ', first 60 shown' : '') + '</p>' + gridOf(ui.sqlOut.rows)) : '') + '</section>' +
      '<section class="panel"><header><h2>Browse tables</h2><div class="row"><select id="tblSel" aria-label="Table">' + names.map((n) => '<option' + (n === ui.table ? ' selected' : '') + '>' + n + '</option>').join('') + '</select><input id="tblFilter" placeholder="Filter rows" value="' + esc(ui.dataFilter) + '" aria-label="Filter rows"></div></header><p class="hint">' + N(rows.length) + ' row(s) as of ' + s.as_of + ', first 100 shown</p>' + gridOf(rows.slice(0, 100)) + '</section>';
  }

  function render() {
    if (!data) return;
    const s = snap();
    $('#evName').textContent = base.event.event_name + ' Growth Center';
    $('#dsBadge').textContent = datasetLabel + ' · event ' + s.event_days.join(' to ');
    const di = $('#asofDate'), ri = $('#asofRange');
    di.min = E.iso(minDay); di.max = E.iso(maxDay); di.value = E.iso(asOf);
    ri.min = minDay; ri.max = maxDay; ri.value = asOf;
    const ed = Math.floor(base.event.event_starts_at);
    $('#presets').innerHTML = [['Mid-campaign', Math.round((minDay + ed) / 2)], ['Event eve', ed - 1], ['Day 1', ed], ['Final', maxDay]].map(([l, d]) => '<button class="btn small" type="button" data-act="asof" data-d="' + d + '"' + (d === asOf ? ' style="border-color:var(--accent)"' : '') + '>' + l + '</button>').join('');
    document.querySelectorAll('#tabs a').forEach((a) => { if (a.getAttribute('href') === '#' + ui.tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    const active = document.activeElement, keep = active && active.id && $('#main').contains(active) ? { id: active.id, pos: active.selectionStart } : null;
    $('#main').innerHTML = ({ overview: vOverview, campaigns: vCampaigns, decisions: vDecisions, execution: vExecution, data: vData }[ui.tab])(s);
    if (keep) { const el = document.getElementById(keep.id); if (el) { el.focus(); try { if (keep.pos != null) el.setSelectionRange(keep.pos, keep.pos); } catch (e) { /* not a text field */ } } }
  }

  /* ---------- mutations (shared by the UI and the copilot's confirmed actions) ---------- */
  function addTask(t, source) {
    const task = { id: uid('T'), title: String(t.title || '').trim().slice(0, 200), campaign_id: data.campaigns.some((c) => c.campaign_id === t.campaign_id) ? t.campaign_id : null, owner: String(t.owner || t.owner_name || '').trim() || null, due: /^\d{4}-\d{2}-\d{2}$/.test(t.due || t.due_date || '') ? (t.due || t.due_date) : null, priority: ['high', 'medium', 'low'].includes(t.priority) ? t.priority : 'medium', status: 'todo', source: source || 'manual', rationale: t.rationale ? String(t.rationale).slice(0, 400) : null, created_at: E.iso(asOf) };
    if (!task.title) return null;
    state.tasks.push(task); return task;
  }
  function editCampaign(id, patch) {
    const added = state.campaignsAdded.find((c) => c.campaign_id === id);
    if (added) Object.assign(added, patch); else state.campaignEdits[id] = Object.assign({}, state.campaignEdits[id] || {}, patch);
  }
  function applyAction(a) {
    if (a.type === 'task') { const t = addTask(a, 'copilot'); return t ? 'Task created: ' + t.title : null; }
    if (a.type === 'campaign_update') {
      if (!data.campaigns.some((c) => c.campaign_id === a.campaign_id)) return null;
      const patch = {};
      if (['active', 'paused', 'completed'].includes(a.status)) patch.status = a.status;
      if (a.budget_cap_inr != null && !isNaN(+a.budget_cap_inr)) patch.budget_cap_inr = Math.max(0, Math.round(+a.budget_cap_inr));
      if (!Object.keys(patch).length) return null;
      editCampaign(a.campaign_id, patch);
      return cName(a.campaign_id) + ' updated: ' + Object.entries(patch).map(([k, v]) => k + ' = ' + v).join(', ');
    }
    return null;
  }

  /* ---------- events ---------- */
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); const th = e.target.closest('th[data-sort]');
    if (th) { ui.sort = { key: th.dataset.sort, dir: ui.sort.key === th.dataset.sort ? -ui.sort.dir : -1 }; return render(); }
    if (!b) return;
    const act = b.dataset.act, id = b.dataset.id;
    if (act === 'asof') return setAsOf(+b.dataset.d);
    if (act === 'metric') { ui.metric = b.dataset.k; return render(); }
    if (act === 'editTask') { ui.editTask = id; render(); const el = $('#t_title'); if (el) el.focus(); return; }
    if (act === 'cancelEdit') { ui.editTask = null; return render(); }
    if (act === 'delTask' || act === 'resetEdits' || act === 'resetData' || act === 'delTarget') { // two-step confirm: dialogs are unavailable in embedded viewers
      if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Click again to confirm'; return; }
      if (act === 'delTask') { const t = state.tasks.find((x) => x.id === id); state.tasks = state.tasks.filter((x) => x.id !== id); return save('Task deleted: ' + (t ? t.title : id)); }
      if (act === 'delTarget') { state.targetsAdded = state.targetsAdded.filter((x) => x.id !== id); return save('Target version removed'); }
      if (act === 'resetEdits') { const keep = defaultState(); keep.seeded = true; state = keep; ui.sim = {}; ui.flash = 'Edits and tasks discarded.'; return save('All edits and tasks discarded'); }
      if (act === 'resetData') return IDB.set('workbook', null).then(async () => { base = await loadBundled(); datasetLabel = 'Original dataset'; ui.flash = 'Original dataset restored.'; recompute(); setAsOf(base.event.history_end); }).catch((err) => { ui.flash = 'Could not restore: ' + (err.message || err); render(); });
    }
    if (act === 'undoDaily') { delete state.dailyEdits[id]; return save('Activity change undone (' + id + ')'); }
    if (act === 'resetThresholds') { state.settings = { showRateOverride: null, thresholds: {} }; return save('Decision thresholds reset to defaults'); }
    if (act === 'taskFromVerdict') {
      const v = verdicts().find((x) => x.campaign_id === id); if (!v) return;
      const c = data.campaigns.find((x) => x.campaign_id === id);
      const verb = { Scale: 'Scale', Cut: 'Cut spend on', Fix: 'Fix', Hold: 'Review', 'Too early': 'Re-check' }[v.verdict] || 'Review';
      addTask({ title: verb + ' ' + v.campaign_name + (v.bottleneck ? ': ' + v.bottleneck.stage.toLowerCase() : ''), campaign_id: id, owner: c && c.owner_name, due: E.iso(asOf + 3), priority: v.verdict === 'Cut' || v.verdict === 'Fix' ? 'high' : 'medium', rationale: 'As of ' + E.iso(asOf) + ': ' + v.reasons.join(' ') }, 'verdict');
      ui.tab = 'execution'; location.hash = 'execution'; return save('Task added from verdict: ' + v.campaign_name + ' (' + v.verdict + ')');
    }
    if (act === 'confirmActions' || act === 'dismissActions') return resolveProposal(+b.dataset.i, act === 'confirmActions');
    if (act === 'sug') { $('#chatInput').value = b.textContent; return sendChat(); }
  });
  document.addEventListener('submit', (e) => {
    const f = e.target.closest('form'); if (!f) return;
    e.preventDefault();
    if (f.id === 'chatForm') return sendChat();
    const v = Object.fromEntries(new FormData(f).entries()), kind = f.dataset.form;
    if (kind === 'task') {
      if (ui.editTask) { const t = state.tasks.find((x) => x.id === ui.editTask); if (t) Object.assign(t, { title: v.title.trim(), campaign_id: v.campaign_id || null, owner: v.owner.trim() || null, due: v.due || null, priority: v.priority }); ui.editTask = null; return save('Task edited: ' + v.title); }
      addTask(v, 'manual'); return save('Task added: ' + v.title);
    }
    if (kind === 'campaign') { const id = 'N' + String(state.campaignsAdded.length + 1).padStart(2, '0') + '-' + Date.now().toString(36).slice(-3).toUpperCase(); state.campaignsAdded.push({ campaign_id: id, campaign_name: v.campaign_name.trim(), channel: v.channel.trim() || null, owner_name: v.owner_name.trim() || null, status: 'active', budget_cap_inr: v.budget_cap_inr ? +v.budget_cap_inr : null, planned_start_at: asOf, planned_end_at: base.event.event_ends_at, notes: null }); return save('Campaign added: ' + v.campaign_name); }
    if (kind === 'daily') {
      const day = E.isoToSerial(v.date); if (day == null) return;
      const row = { campaign_id: v.campaign_id, activity_date: day };
      for (const k of ['impressions', 'clicks', 'reported_reach', 'landing_page_sessions', 'registration_starts', 'marketing_spend_inr']) row[k] = Math.round(+v[k] || 0);
      const existing = data.daily.find((a) => a.campaign_id === v.campaign_id && a.activity_date === day);
      if (v.mode === 'replace' && existing) state.dailyEdits[existing.activity_id] = row; else state.dailyEdits['MAN-' + v.campaign_id + '-' + v.date.replace(/-/g, '') + '-' + Date.now().toString(36).slice(-4)] = row;
      return save('Activity ' + (v.mode === 'replace' && existing ? 'corrected' : 'logged') + ': ' + cName(v.campaign_id) + ' ' + v.date + ', spend ' + INR(row.marketing_spend_inr));
    }
    if (kind === 'target') { state.targetsAdded.push({ id: uid('TG'), effective_at: E.isoToSerial(v.date) + 0.375, version: v.version.trim(), identified_goal: +v.identified_goal, registration_goal: +v.registration_goal, visitors_goal: +v.visitors_goal, budget_inr: +v.budget_inr }); return save('Target version added: ' + v.version + ' from ' + v.date); }
    if (kind === 'thresholds') { const th = {}; for (const k in E.DEFAULT_THRESHOLDS) if (v[k] !== '' && !isNaN(+v[k])) th[k] = +v[k]; state.settings = { thresholds: th, showRateOverride: v.showRateOverride === '' ? null : Math.min(1, Math.max(0, +v.showRateOverride)) }; return save('Decision thresholds updated'); }
    if (kind === 'sql') { ui.sqlText = v.sql; try { ui.sqlOut = runSql(v.sql); } catch (err) { ui.sqlOut = { error: String(err.message || err) }; } return render(); }
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'asofDate') { const d = E.isoToSerial(t.value); if (d != null) setAsOf(d); return; }
    if (t.id === 'tblSel') { ui.table = t.value; return render(); }
    if (t.id === 'importFile' && t.files[0]) { const file = t.files[0]; return file.arrayBuffer().then(async (buf) => { const nb = parseWorkbook(buf); base = nb; datasetLabel = 'Imported: ' + file.name; const kept = await IDB.set('workbook', { name: file.name, buf }); ui.flash = 'Imported ' + file.name + '. All metrics now run on it' + (kept ? '.' : ', for this visit only (this browser blocked storage).'); if (!data) return start(); recompute(); setAsOf(base.event.history_end); }).catch((err) => { ui.flash = 'Import failed: ' + (err.message || err); if (data) render(); else $('#main').insertAdjacentHTML('beforeend', '<p class="note">' + esc(ui.flash) + '</p>'); }); }
    if (t.dataset.taskStatus) { const x = state.tasks.find((k) => k.id === t.dataset.taskStatus); if (x) { x.status = t.value; save('Task marked ' + t.value + ': ' + x.title); } return; }
    if (t.dataset.camp) { let val = t.value; if (t.dataset.f === 'budget_cap_inr') val = val === '' ? null : Math.max(0, +val); else if (t.dataset.f !== 'status') val = val.trim() || null; editCampaign(t.dataset.camp, { [t.dataset.f]: val }); return save(cName(t.dataset.camp) + ': ' + t.dataset.f.replace(/_/g, ' ') + ' set to ' + (val == null ? 'empty' : val)); }
    if (t.dataset.sim) { ui.sim[t.dataset.sim] = t.value === '' ? 0 : +t.value; return render(); }
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'asofRange') setAsOf(+e.target.value);
    if (e.target.id === 'tblFilter') { ui.dataFilter = e.target.value; render(); }
  });
  document.addEventListener('mousemove', (e) => {
    const box = e.target.closest && e.target.closest('#chartbox'); const tip = $('#tip'), xh = $('#xhair');
    if (!box || !chartData) { if (tip) tip.hidden = true; if (xh) xh.setAttribute('visibility', 'hidden'); return; }
    const r = box.getBoundingClientRect(), cd = chartData, px = (e.clientX - r.left) / r.width * cd.W;
    const i = Math.round((px - cd.x0) / (cd.x1 - cd.x0) * cd.xmax);
    if (i < 0 || i > cd.xmax) { tip.hidden = true; return; }
    const sx = cd.x0 + (cd.x1 - cd.x0) * i / cd.xmax, f = (v) => cd.unit + Math.round(v).toLocaleString('en-IN');
    xh.setAttribute('x1', sx); xh.setAttribute('x2', sx); xh.setAttribute('visibility', 'visible');
    tip.hidden = false; tip.style.left = (sx / cd.W * r.width) + 'px'; tip.style.top = '24px';
    tip.textContent = E.iso(base.event.history_start + i) + (i < cd.vals.length ? ' · actual ' + f(cd.vals[i]) : ' · no data yet') + (cd.goalV && i <= cd.eventIdx ? ' · pace ' + f(cd.goalV * i / cd.eventIdx) : '');
  });
  window.addEventListener('hashchange', () => { const t = location.hash.slice(1); if (['overview', 'campaigns', 'decisions', 'execution', 'data'].includes(t)) { ui.tab = t; render(); window.scrollTo(0, 0); } });
  $('#chatToggle').onclick = () => $('#chat').classList.add('open');
  $('#chatClose').onclick = () => $('#chat').classList.remove('open');

  /* ---------- copilot ---------- */
  const chat = { turns: [], view: [], busy: false, ctl: null, proposals: [] };
  let llm = { kind: 'none' };
  const GEM = () => LS.get('gc-gemini', { key: '', model: 'gemini-3.8-flash' });
  async function initLLM() {
    try {
      if (window.claude && window.claude.use) {
        const sample = await window.claude.use('sample');
        if (sample) { const lim = await sample.limits().catch(() => null); if (lim && lim.tools) { llm = { kind: 'claude', sample }; return paintChatMode(); } }
      }
    } catch (e) { /* fall through to the Gemini path */ }
    const g = GEM();
    if (g.key) llm = { kind: 'gemini', direct: true };
    else { try { const r = await fetch('api/gemini', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ping: true }) }); llm = r.ok ? { kind: 'gemini', direct: false } : { kind: 'none' }; } catch (e) { llm = { kind: 'none' }; } }
    paintChatMode();
  }
  function paintChatMode() {
    $('#chatMode').textContent = llm.kind === 'claude' ? 'Claude · answers from this workspace\'s data only' : llm.kind === 'gemini' ? 'Gemini (' + GEM().model + ') · answers from this workspace\'s data only' : 'Not connected: open Setup to add a model key';
    $('#chatSettings').hidden = llm.kind === 'claude';
    if (llm.kind === 'claude') $('#chatSetup').hidden = true;
    if (llm.kind === 'none' && !chat.view.length) { $('#chatSetup').hidden = false; paintSetup(); }
  }
  function paintSetup() {
    const g = GEM();
    $('#chatSetup').innerHTML = '<form class="form" id="gemForm"><p class="hint wide">The copilot needs a language model. Paste a Google AI Studio API key (kept in this browser only, sent only to Google) or deploy with the bundled <span class="mono">api/gemini</span> proxy so no key is needed here.</p><label class="wide">Gemini API key<input type="password" id="gemKey" autocomplete="off" value="' + esc(g.key) + '"></label><label>Model<input id="gemModel" value="' + esc(g.model) + '"></label><div><button class="btn primary" type="submit">Save</button></div></form>';
    $('#gemForm').onsubmit = (e) => { e.preventDefault(); e.stopPropagation(); LS.set('gc-gemini', { key: $('#gemKey').value.trim(), model: $('#gemModel').value.trim() || 'gemini-3.8-flash' }); $('#chatSetup').hidden = true; initLLM(); };
  }
  $('#chatSettings').onclick = () => { const el = $('#chatSetup'); el.hidden = !el.hidden; if (!el.hidden) paintSetup(); };
  $('#chatClear').onclick = () => { if (chat.ctl) chat.ctl.abort(); chat.turns = []; chat.view = []; chat.proposals = []; paintChat(); };

  const SCHEMA = 'people(person_id, person_name, person_type[external|internal|staff|test], first_seen_date, first_touch_source[campaign|walk_in|internal_registration|event_access], campaign_id, campaign_name, owner_name, registered 0/1, registration_id, registered_date, reg_status[confirmed|waitlisted|interested|cancelled], days_first_seen_to_registration, days_registered_before_event, attended 0/1, attended_day1 0/1, attended_day2 0/1, first_checkin_at, interactions, brochure_download 0/1, question_submitted 0/1, email_sent 0/1, email_opened 0/1, email_clicked 0/1, opted_out 0/1)\n' +
    'daily(activity_id, activity_date, campaign_id, campaign_name, platform, impressions, clicks, reported_reach, landing_page_sessions, registration_starts, marketing_spend_inr, row_source[dataset|edited|added])\n' +
    'interactions(interaction_id, person_id, person_type, campaign_id, campaign_name, occurred_date, occurred_at, event_type[page_visit|brochure_download|registration_start|event_question_submitted|nurture_email_sent|nurture_email_opened|nurture_email_clicked|opted_out])\n' +
    'checkins(event_id, person_id, person_type, registration_id, campaign_id, campaign_name, occurred_date, occurred_at, checkin_result[admitted|denied|pending], verification[verified|unverified], checkin_source[scanner|manual])\n' +
    'status_history(history_id, registration_id, person_id, person_type, campaign_id, effective_date, effective_at, reg_status)\n' +
    'campaigns(campaign_id, campaign_name, channel, owner_name, campaign_status, budget_cap_inr, planned_start, planned_end, target_audience, objective, notes)\n' +
    'targets(effective_date, target_version, identified_goal, registration_goal, visitors_goal, marketing_budget_inr, in_force_as_of 0/1)\n' +
    'tasks(task_id, title, campaign_id, campaign_name, owner_name, due_date, priority, task_status[todo|doing|done], created_by, rationale, overdue 0/1)';
  const compactSnap = (d) => { const s = snap(d); const r = (x) => (typeof x === 'number' && !Number.isInteger(x) ? +x.toFixed(4) : x); const camp = s.campaigns.map((c) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, r(v)]))); return { as_of: s.as_of, phase: s.phase, days_to_event: s.days_to_event, event_days: s.event_days, target_version: s.target_version, goals: s.goals, budget: s.budget, people_funnel_distinct_external: s.people, anonymous_platform_events: s.anonymous_events, blended_rates_and_costs: Object.fromEntries(Object.entries(s.blended).map(([k, v]) => [k, r(v)])), last_7_days_vs_previous_7: s.last7, projection: s.projection, campaigns: camp, verdicts: verdicts(d).map((v) => ({ campaign: v.campaign_name, verdict: v.verdict, reasons: v.reasons, weakest_stage: v.bottleneck ? v.bottleneck.stage : null })), decision_thresholds: thresholds() }; };
  function rules() {
    const s = snap();
    return 'You are the growth analyst built into the ' + base.event.event_name + ' Growth Center, the tool an attendee-acquisition team uses to run a college festival campaign. You help them understand performance, find problems and decide what to do.\n\n' +
      'GROUNDING RULES\n' +
      '1. Every number you state must come from CURRENT DATA below or from a tool result in this turn. Never invent figures and never present outside benchmarks or general marketing knowledge as facts about this event. If you add reasoning that the data does not prove, label it "Assumption".\n' +
      '2. The workspace has a selected as-of date (' + s.as_of + '). All data is as of the end of that day in Asia/Kolkata; nothing later is visible. For any other date call get_snapshot or pass as_of to run_sql.\n' +
      '3. For anything not already in CURRENT DATA (trends over time, other dates, breakdowns, person-level or check-in questions) call a tool. Use calc for arithmetic rather than doing it in your head. If a query fails, fix it and retry once.\n' +
      '4. Definitions: people counts are distinct external people (internal, staff and test identities are excluded from goals); registration status is the latest version at or before the as-of date; attendance means an admitted AND verified check-in; import copies with the same ID are counted once. Impressions, clicks, sessions and form starts are anonymous event counts, not people. Reported reach summed across days is not a unique audience. Campaign attribution is the recorded source and does not prove the campaign caused the outcome. Spend is net of vendor credits.\n' +
      '5. Say plainly when the data cannot answer. The dataset has no college, city, age, gender, ticket price, revenue, satisfaction, weather, creative-level, device, unique-reach or causal-lift fields, and no sponsor data. Name what is missing, do not guess, and offer the closest question the data can answer.\n' +
      '6. Before the event there is no attendance data; projected attendees are an assumption-based estimate and must be described that way.\n' +
      '7. Recommendations: say scale, fix, cut or hold, give the numbers behind each, and separate evidence from assumptions. Small samples (see decision_thresholds.minRegistrations) are not enough to judge.\n' +
      '8. Actions: when the user asks you to create tasks or change a campaign, or accepts a suggestion of yours, call propose_actions. It only shows a confirmation card; nothing is saved until the user clicks Confirm, so never say something was created or changed. Use real owner names and campaign_ids from the data, and due dates on or after the as-of date.\n' +
      '9. Style: answer first, then the reasoning in a few short bullets. Plain text with simple "- " bullets and **bold** only; no tables, no headings. Use ₹ and Indian digit grouping. End with one line starting "Evidence:" naming the data or tool used, and "Assumptions:" if you made any.\n\n' +
      'SQL TABLES for run_sql (AlaSQL dialect, SELECT only, already de-duplicated and cut off at the as-of date; filter person_type = \'external\' for goal metrics; dates are \'YYYY-MM-DD\' text):\n' + SCHEMA + '\n\n' +
      'CURRENT DATA (as of ' + s.as_of + '):\n' + JSON.stringify(compactSnap()) + '\n\n' +
      'TASKS IN THE TOOL: ' + JSON.stringify(state.tasks.map((t) => ({ title: t.title, campaign: t.campaign_id ? cName(t.campaign_id) : null, owner: t.owner, due: t.due, priority: t.priority, status: t.status, overdue: !!(t.due && t.status !== 'done' && t.due < s.as_of) }))) + '\n' +
      'CAMPAIGN OWNERS: ' + JSON.stringify(data.campaigns.map((c) => ({ campaign_id: c.campaign_id, campaign: c.campaign_name, owner: c.owner_name, status: c.status, budget_cap_inr: c.budget_cap_inr })));
  }
  function tools(trace) {
    const dOf = (v) => { if (v == null || v === '') return asOf; const d = E.isoToSerial(String(v)); if (d == null) throw new Error('as_of must be YYYY-MM-DD'); if (d < minDay || d > maxDay) throw new Error('as_of must be between ' + E.iso(minDay) + ' and ' + E.iso(maxDay) + '; the data does not cover other dates.'); return Math.floor(d); };
    const wrap = (name, fn) => (input) => { try { const out = fn(input || {}); trace.push({ name, input, ok: true, out }); return out; } catch (e) { trace.push({ name, input, ok: false, out: String(e.message || e) }); throw e; } };
    return [
      { name: 'get_snapshot', description: 'Full funnel, goals, budget, projection, per-campaign metrics and scale/fix/cut verdicts as of the end of a given day. Use it to compare dates or see how things stood earlier.', inputSchema: { type: 'object', properties: { as_of: { type: 'string', description: 'YYYY-MM-DD' } }, required: ['as_of'] }, execute: wrap('get_snapshot', (i) => compactSnap(dOf(i.as_of))) },
      { name: 'run_sql', description: 'Run one read-only SELECT over the clean as-of tables (people, daily, interactions, checkins, status_history, campaigns, targets, tasks). Returns up to 60 rows. Use for trends, breakdowns, counts and anything not in CURRENT DATA.', inputSchema: { type: 'object', properties: { sql: { type: 'string' }, as_of: { type: 'string', description: 'Optional YYYY-MM-DD; defaults to the selected as-of date' } }, required: ['sql'] }, execute: wrap('run_sql', (i) => runSql(i.sql, dOf(i.as_of))) },
      { name: 'calc', description: 'Evaluate an arithmetic expression with + - * / and parentheses, for example "(93000-20000)/340". Returns the number.', inputSchema: { type: 'object', properties: { expression: { type: 'string' } }, required: ['expression'] }, execute: wrap('calc', (i) => { const x = String(i.expression || '').replace(/[,₹\s]/g, ''); if (!/^[0-9+\-*/().]+$/.test(x)) throw new Error('Only digits and + - * / ( ) are allowed.'); const v = Function('"use strict";return (' + x + ')')(); if (!isFinite(v)) throw new Error('Result is not a finite number.'); return { expression: x, result: +v.toFixed(6) }; }) },
      { name: 'propose_actions', description: 'Show the user a confirmation card with tasks to create and/or campaign changes. Nothing is saved until the user confirms. Returns whether the card was shown.', inputSchema: { type: 'object', properties: { actions: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['task', 'campaign_update'] }, title: { type: 'string' }, campaign_id: { type: 'string' }, owner_name: { type: 'string' }, due_date: { type: 'string', description: 'YYYY-MM-DD' }, priority: { type: 'string', enum: ['high', 'medium', 'low'] }, status: { type: 'string', enum: ['active', 'paused', 'completed'] }, budget_cap_inr: { type: 'number' }, rationale: { type: 'string', description: 'The data behind this action' } }, required: ['type'] } } }, required: ['actions'] },
        execute: wrap('propose_actions', (i) => { const list = (Array.isArray(i.actions) ? i.actions : []).filter((a) => a && (a.type === 'task' ? a.title : a.type === 'campaign_update' && data.campaigns.some((c) => c.campaign_id === a.campaign_id))).slice(0, 10); if (!list.length) throw new Error('No valid actions. A task needs a title; a campaign_update needs an existing campaign_id.'); chat.proposals.push({ actions: list, state: 'pending' }); trace.proposal = chat.proposals.length - 1; return { shown_to_user: true, count: list.length, note: 'Waiting for the user to click Confirm. Nothing has been saved.' }; }) },
    ];
  }
  async function askClaude(trace, onText, signal) {
    const turns = [{ role: 'user', content: rules() }].concat(chat.turns.slice(-16));
    const r = await llm.sample(turns, { tools: tools(trace), cache: false, signal, onText: ({ text }) => onText(text) });
    return r.text;
  }
  async function askGemini(trace, onText, signal) {
    const g = GEM(), tl = tools(trace);
    const up = (s) => { if (Array.isArray(s)) return s.map(up); if (s && typeof s === 'object') { const o = {}; for (const k in s) o[k] = k === 'type' && typeof s[k] === 'string' ? s[k].toUpperCase() : up(s[k]); return o; } return s; };
    const body = { systemInstruction: { parts: [{ text: rules() }] }, contents: chat.turns.slice(-16).map((t) => ({ role: t.role === 'assistant' ? 'model' : 'user', parts: [{ text: t.content }] })), tools: [{ functionDeclarations: tl.map((t) => ({ name: t.name, description: t.description, parameters: up(t.inputSchema) })) }], generationConfig: { temperature: 0.2 } };
    let text = '';
    for (let round = 0; round < 8; round++) {
      const res = llm.direct
        ? await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(g.model) + ':generateContent', { method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': g.key }, body: JSON.stringify(body) })
        : await fetch('api/gemini', { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: g.model, body }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw { code: 'upstream_error', message: (j.error && j.error.message) || 'Model request failed (HTTP ' + res.status + ')' };
      const content = j.candidates && j.candidates[0] && j.candidates[0].content;
      if (!content || !content.parts) throw { code: 'empty_completion', message: 'The model returned no content.' };
      body.contents.push(content); // returned as-is so any thought signatures on function calls are preserved
      const calls = content.parts.filter((p) => p.functionCall);
      const t = content.parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('');
      if (t) { text += (text ? '\n\n' : '') + t; onText(text); }
      if (!calls.length) return text;
      const parts = [];
      for (const p of calls) { const tool = tl.find((x) => x.name === p.functionCall.name); let response; try { response = { result: tool ? await tool.execute(p.functionCall.args || {}) : 'Unknown tool' }; } catch (e) { response = { error: String(e.message || e) }; } parts.push({ functionResponse: { name: p.functionCall.name, response } }); }
      body.contents.push({ role: 'user', parts });
    }
    return text || 'I could not finish within the tool-call limit. Try a narrower question.';
  }
  const md = (t) => { const out = []; let ul = false; for (const line of esc(t).split('\n')) { const m = /^\s*[-*•]\s+(.*)$/.exec(line); const fmt = (x) => x.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>'); if (m) { if (!ul) { out.push('<ul>'); ul = true; } out.push('<li>' + fmt(m[1]) + '</li>'); } else { if (ul) { out.push('</ul>'); ul = false; } if (line.trim()) out.push('<p>' + fmt(line.replace(/^#+\s*/, '')) + '</p>'); } } if (ul) out.push('</ul>'); return out.join(''); };
  function paintChat() {
    const box = $('#msgs');
    box.innerHTML = chat.view.length ? chat.view.map((m) => {
      if (m.role === 'user') return '<div class="msg user">' + esc(m.text) + '</div>';
      const ev = (m.trace || []).map((t) => '<b>' + esc(t.name) + '</b>' + (t.ok ? '' : ' (failed)') + '<pre>' + esc(t.name === 'run_sql' ? (t.input.sql || '') + (t.input.as_of ? '\n-- as of ' + t.input.as_of : '') : JSON.stringify(t.input)) + '\n→ ' + esc(JSON.stringify(t.out).slice(0, 700)) + '</pre>').join('');
      const p = m.proposal != null ? chat.proposals[m.proposal] : null;
      const card = p ? '<div class="act"><b>' + (p.state === 'pending' ? 'Confirm to save these in the tool' : p.state === 'confirmed' ? 'Saved' : 'Dismissed, nothing saved') + '</b><ul>' + p.actions.map((a) => '<li>' + (a.type === 'task' ? 'Task: ' + esc(a.title) + ' <span class="muted">· ' + esc([a.campaign_id ? cName(a.campaign_id) : null, a.owner_name, a.due_date, a.priority].filter(Boolean).join(' · ')) + '</span>' : 'Campaign: ' + esc(cName(a.campaign_id)) + ' → ' + esc([a.status ? 'status ' + a.status : null, a.budget_cap_inr != null ? 'budget cap ' + INR(a.budget_cap_inr) : null].filter(Boolean).join(', '))) + (a.rationale ? '<br><span class="muted">' + esc(a.rationale) + '</span>' : '') + '</li>').join('') + '</ul>' + (p.state === 'pending' ? '<div class="row"><button class="btn primary small" type="button" data-act="confirmActions" data-i="' + m.proposal + '">Confirm</button><button class="btn small" type="button" data-act="dismissActions" data-i="' + m.proposal + '">Dismiss</button></div>' : '') + '</div>' : '';
      return '<div class="msg bot">' + (m.text ? md(m.text) : '<p class="muted">' + (m.pending ? 'Thinking…' + ((m.trace || []).length ? ' checked ' + m.trace.map((t) => t.name).join(', ') : '') : '') + '</p>') + (m.error ? '<p class="note">' + esc(m.error) + '</p>' : '') + card + (ev ? '<details><summary>Evidence: ' + m.trace.length + ' data lookup(s)</summary>' + ev + '</details>' : '') + '</div>';
    }).join('') : '<div class="msg bot"><p>Ask me about this campaign. I read the same numbers the dashboard shows, as of the date you pick, and I can turn a recommendation into tasks for you to confirm.</p></div>';
    box.scrollTop = box.scrollHeight;
    $('#sugs').innerHTML = chat.view.length ? '' : ['Where is the funnel leaking the most, and which campaign drives it?', 'Which campaigns should we scale, fix or cut? Give the numbers.', 'Compare 15 March with today: what changed?', 'Which college sent the most attendees?', 'Turn your top three recommendations into tasks.'].map((q) => '<button class="btn small" type="button" data-act="sug">' + esc(q) + '</button>').join('');
    $('#chatSend').textContent = chat.busy ? 'Stop' : 'Send';
  }
  const ERR = { not_granted: 'Claude access was not allowed for this page, so the copilot is off for this visit.', rate_limited: 'The model is rate limited right now. Try again in a little while.', session_expired: 'Your session expired. Sign in again and retry.', sampling_disabled: 'Claude is not available for this account.', tools_unavailable: 'This viewer cannot run data tools, so the copilot cannot read the workspace here.', refused: 'The model declined that request. Try rephrasing.', prompt_too_large: 'That conversation is too long. Start a new chat.' };
  async function sendChat() {
    if (chat.busy) { if (chat.ctl) chat.ctl.abort(); return; }
    const box = $('#chatInput'), q = box.value.trim();
    if (!q || !data) return;
    if (llm.kind === 'none') { $('#chatSetup').hidden = false; paintSetup(); return; }
    box.value = '';
    chat.turns.push({ role: 'user', content: q });
    const m = { role: 'bot', text: '', pending: true, trace: [] };
    chat.view.push({ role: 'user', text: q }, m);
    chat.busy = true; chat.ctl = new AbortController(); paintChat();
    const onText = (t) => { m.text = t; paintChat(); };
    try {
      const text = llm.kind === 'claude' ? await askClaude(m.trace, onText, chat.ctl.signal) : await askGemini(m.trace, onText, chat.ctl.signal);
      m.text = text; chat.turns.push({ role: 'assistant', content: text });
    } catch (e) {
      const code = e && e.code ? e.code : e && e.name === 'AbortError' ? 'cancelled' : 'upstream_error';
      if (e && e.text) m.text = e.text;
      m.error = code === 'cancelled' ? 'Stopped.' : ERR[code] || ('The model could not answer (' + ((e && e.message) || code) + '). Try again.');
      chat.turns.push({ role: 'assistant', content: m.text || '(no answer: ' + m.error + ')' });
    }
    if (m.trace.proposal != null) m.proposal = m.trace.proposal;
    m.pending = false; chat.busy = false; chat.ctl = null; paintChat();
  }
  function resolveProposal(i, ok) {
    const p = chat.proposals[i]; if (!p || p.state !== 'pending') return;
    if (!ok) { p.state = 'dismissed'; chat.turns.push({ role: 'user', content: '[The user dismissed the proposed actions. Nothing was saved.]' }, { role: 'assistant', content: 'Understood, nothing was saved.' }); return paintChat(); }
    const done = p.actions.map(applyAction).filter(Boolean);
    p.state = 'confirmed';
    chat.turns.push({ role: 'user', content: '[The user confirmed the proposed actions. Saved in the tool: ' + done.join('; ') + ']' }, { role: 'assistant', content: 'Saved: ' + done.join('; ') + '.' });
    save('Copilot actions confirmed: ' + done.join('; '));
    paintChat();
  }
  $('#chatInput').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(); } });

  window.GC = { snap: () => snap(), runSql, verdicts: () => verdicts(), state: () => state, tools: () => tools([]), rules, mockModel: (fn) => { llm = { kind: 'claude', sample: fn }; paintChatMode(); } }; // for tests and debugging
  paintChat();
  boot();
})();

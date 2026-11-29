/* Growth Center metrics engine. Pure functions, no DOM: the dashboard, the SQL
   console and the AI copilot all read numbers from here, so there is one
   definition of every metric. Dates are Excel serial days in IST wall time
   (the source sheet's native form); "as of D" means everything before D+1. */
(function (root) {
  'use strict';
  const EPOCH = 25569; // serial of 1970-01-01
  const DAY = 86400000;

  function toSerial(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return v;
    if (v instanceof Date) return v.getTime() / DAY + EPOCH + 5.5 / 24;
    const s = String(v).trim();
    let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY + EPOCH;
    const ms = Date.parse(s);
    if (isNaN(ms)) return null;
    // A timestamp with an offset is an instant: shift it to IST wall time.
    if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) return (ms + 5.5 * 3600000) / DAY + EPOCH;
    m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(s);
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) / DAY + EPOCH;
    return null;
  }
  const pad = (n) => String(n).padStart(2, '0');
  function iso(serial) {
    if (serial == null) return null;
    const d = new Date(Math.round((Math.floor(serial) - EPOCH) * DAY));
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  function isoDT(serial) {
    if (serial == null) return null;
    const d = new Date(Math.round((serial - EPOCH) * DAY / 1000) * 1000);
    return iso(serial) + ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
  }
  const isoToSerial = (s) => toSerial(s);
  const num = (v) => (v == null || v === '' || isNaN(+v) ? 0 : +v);
  const str = (v) => (v == null ? null : String(v).trim() || null);

  const SHEETS = {
    event: 'Event', targets: 'Targets', campaigns: 'Campaigns', daily: 'Daily Marketing',
    people: 'People', interactions: 'Interest and Engagement', registrations: 'Registrations',
    history: 'Registration History', checkins: 'Check-ins',
  };

  function dedupe(rows, key, dq, label) {
    const seen = new Map();
    let dups = 0, blank = 0;
    for (const r of rows) {
      const k = r[key];
      if (k == null) { blank++; continue; }
      if (seen.has(k)) dups++; else seen.set(k, r);
    }
    dq[label] = { source_rows: rows.length, kept: seen.size, duplicate_ids_removed: dups, rows_without_id: blank };
    return [...seen.values()];
  }

  /* sheets: { 'Sheet name': [ {header: value, ...}, ... ] } with raw cell values. */
  function normalize(sheets) {
    const missing = Object.values(SHEETS).filter((n) => !Array.isArray(sheets[n]));
    if (missing.length) throw new Error('Workbook is missing sheet(s): ' + missing.join(', '));
    const dq = {};
    const ev = sheets[SHEETS.event][0] || {};
    const event = {
      event_name: str(ev.event_name) || 'Event', history_start: Math.floor(toSerial(ev.history_start)),
      history_end: Math.floor(toSerial(ev.history_end)), event_starts_at: toSerial(ev.event_starts_at),
      event_ends_at: toSerial(ev.event_ends_at), timezone: str(ev.timezone), currency: str(ev.currency) || 'INR',
    };
    const targets = sheets[SHEETS.targets].map((t) => ({
      effective_at: toSerial(t.effective_at), identified_goal: num(t.identified_external_people_goal),
      registration_goal: num(t.registration_goal), visitors_goal: num(t.unique_external_visitors_goal),
      budget_inr: num(t.marketing_budget_inr), version: str(t.target_version) || 'Target', source: 'dataset',
    })).filter((t) => t.effective_at != null);
    const campaigns = dedupe(sheets[SHEETS.campaigns].map((c) => ({
      campaign_id: str(c.campaign_id), campaign_name: str(c.campaign_name), channel: str(c.channel),
      target_audience: str(c.target_audience), objective: str(c.objective), owner_name: str(c.owner_name),
      owner_id: str(c.owner_id), planned_start_at: toSerial(c.planned_start_at), planned_end_at: toSerial(c.planned_end_at),
      status: 'active', budget_cap_inr: null, notes: null, source: 'dataset',
    })), 'campaign_id', dq, 'campaigns');
    const daily = dedupe(sheets[SHEETS.daily].map((a) => ({
      activity_id: str(a.activity_id), campaign_id: str(a.campaign_id), activity_date: Math.floor(toSerial(a.activity_date)),
      impressions: num(a.impressions), clicks: num(a.clicks), reported_reach: num(a.reported_reach),
      landing_page_sessions: num(a.landing_page_sessions), registration_starts: num(a.registration_starts),
      marketing_spend_inr: num(a.marketing_spend_inr), platform: str(a.platform), source: 'dataset',
    })), 'activity_id', dq, 'daily_marketing');
    const people = dedupe(sheets[SHEETS.people].map((p) => ({
      person_id: str(p.person_id), person_name: str(p.person_name), person_type: str(p.person_type),
      first_seen_at: toSerial(p.first_seen_at), first_touch_source: str(p.first_touch_source),
      campaign_id: str(p.first_campaign_id), owner_name: str(p.owner_name),
    })), 'person_id', dq, 'people');
    const interactions = dedupe(sheets[SHEETS.interactions].map((i) => ({
      interaction_id: str(i.interaction_id), person_id: str(i.person_id), campaign_id: str(i.campaign_id),
      occurred_at: toSerial(i.occurred_at), event_type: str(i.event_type),
    })), 'interaction_id', dq, 'interactions');
    const registrations = dedupe(sheets[SHEETS.registrations].map((r) => ({
      registration_id: str(r.registration_id), person_id: str(r.person_id), campaign_id: str(r.campaign_id),
      registered_at: toSerial(r.registered_at),
    })), 'registration_id', dq, 'registrations');
    const history = dedupe(sheets[SHEETS.history].map((h) => ({
      history_id: str(h.history_id), registration_id: str(h.registration_id), person_id: str(h.person_id),
      campaign_id: str(h.campaign_id), effective_at: toSerial(h.effective_at), status: str(h.status),
    })), 'history_id', dq, 'registration_history');
    const checkins = dedupe(sheets[SHEETS.checkins].map((c) => ({
      event_id: str(c.event_id), person_id: str(c.person_id), registration_id: str(c.registration_id),
      campaign_id: str(c.campaign_id), occurred_at: toSerial(c.occurred_at), result: str(c.result),
      verification: str(c.verification), source: str(c.source),
    })), 'event_id', dq, 'checkins');
    return { event, targets, campaigns, daily, people, interactions, registrations, history, checkins, dq };
  }

  /* Merge what the team changed in the tool (overlay) on top of the source workbook. */
  function applyOverlay(base, st) {
    st = st || {};
    const edits = st.campaignEdits || {};
    const campaigns = base.campaigns.concat((st.campaignsAdded || []).map((c) => Object.assign({ source: 'added' }, c)))
      .map((c) => Object.assign({}, c, edits[c.campaign_id] || {}));
    const de = st.dailyEdits || {};
    const daily = [];
    const seen = new Set();
    for (const a of base.daily) {
      seen.add(a.activity_id);
      const e = de[a.activity_id];
      if (!e) daily.push(a); else if (!e._deleted) daily.push(Object.assign({}, a, e, { source: 'edited' }));
    }
    for (const id in de) if (!seen.has(id) && !de[id]._deleted) daily.push(Object.assign({ platform: 'manual entry' }, de[id], { activity_id: id, source: 'added' }));
    const targets = base.targets.concat((st.targetsAdded || []).map((t) => Object.assign({ source: 'added' }, t)))
      .sort((a, b) => a.effective_at - b.effective_at);
    return Object.assign({}, base, { campaigns, daily, targets });
  }

  const STATUS_RANK = { confirmed: 4, waitlisted: 3, interested: 2, cancelled: 1 };
  const pct = (a, b) => (b ? a / b : null);

  /* Person-level state at end of day asOf. Shared by snapshot() and sqlTables(). */
  function personState(data, asOf) {
    const lim = asOf + 1;
    const P = new Map();
    for (const p of data.people) {
      if (p.first_seen_at != null && p.first_seen_at >= lim) continue;
      P.set(p.person_id, {
        p, external: p.person_type === 'external', regs: [], status: null, reg_campaign: null, registered_at: null,
        registration_id: null, attended: false, day_set: new Set(), first_checkin: null, interactions: 0, flags: {},
      });
    }
    const latest = new Map();
    for (const h of data.history) {
      if (h.effective_at >= lim) continue;
      const cur = latest.get(h.registration_id);
      if (!cur || h.effective_at > cur.effective_at || (h.effective_at === cur.effective_at && h.history_id > cur.history_id)) latest.set(h.registration_id, h);
    }
    for (const r of data.registrations) {
      if (r.registered_at >= lim) continue;
      const s = P.get(r.person_id);
      if (!s) continue;
      const st = (latest.get(r.registration_id) || {}).status || 'unknown';
      s.regs.push(r);
      if (s.registered_at == null || r.registered_at < s.registered_at) { s.registered_at = r.registered_at; s.reg_campaign = r.campaign_id; s.registration_id = r.registration_id; }
      if (!s.status || (STATUS_RANK[st] || 0) > (STATUS_RANK[s.status] || 0)) s.status = st;
    }
    for (const c of data.checkins) {
      if (c.occurred_at >= lim) continue;
      const s = P.get(c.person_id);
      if (!s) continue;
      if (c.result === 'admitted' && c.verification === 'verified') {
        s.attended = true;
        s.day_set.add(Math.floor(c.occurred_at));
        if (s.first_checkin == null || c.occurred_at < s.first_checkin) s.first_checkin = c.occurred_at;
        if (!s.checkin_campaign) s.checkin_campaign = c.campaign_id;
      }
    }
    for (const i of data.interactions) {
      if (i.occurred_at >= lim) continue;
      const s = P.get(i.person_id);
      if (!s) continue;
      s.interactions++;
      s.flags[i.event_type] = true;
    }
    return P;
  }
  // Attendance is credited to the registration's recorded source, else the check-in's, else first touch.
  const attCampaign = (s) => s.reg_campaign || s.checkin_campaign || s.p.campaign_id || null;

  function emptyC(c) {
    return {
      campaign_id: c ? c.campaign_id : null, campaign_name: c ? c.campaign_name : 'No campaign (walk-ins)',
      channel: c ? c.channel : null, owner_name: c ? c.owner_name : null, status: c ? c.status : null,
      budget_cap_inr: c ? c.budget_cap_inr : null,
      impressions: 0, reported_reach_summed: 0, clicks: 0, landing_page_sessions: 0, registration_starts: 0, spend_inr: 0,
      identified: 0, registered: 0, confirmed: 0, waitlisted: 0, interested: 0, cancelled: 0, attended: 0, opt_outs: 0,
      registered_last7: 0, registered_prev7: 0, spend_last7: 0, spend_prev7: 0, registered_last14: 0, spend_last14: 0,
    };
  }

  function snapshot(data, asOf, settings) {
    settings = settings || {};
    const lim = asOf + 1;
    const ev = data.event;
    const eventDay = Math.floor(ev.event_starts_at);
    const target = data.targets.filter((t) => t.effective_at < lim).pop() || null;
    const P = personState(data, asOf);
    const C = new Map();
    for (const c of data.campaigns) C.set(c.campaign_id, emptyC(c));
    const none = emptyC(null);
    const get = (id) => C.get(id) || none;
    const tot = { identified: 0, registered: 0, confirmed: 0, waitlisted: 0, interested: 0, cancelled: 0, attended: 0,
      attended_registered: 0, attended_walk_in: 0, attended_day: {}, attended_both_days: 0,
      excluded_non_external_people: 0, excluded_non_external_registrations: 0, excluded_non_external_admitted: 0 };
    for (const s of P.values()) {
      if (!s.external) {
        tot.excluded_non_external_people++;
        if (s.regs.length) tot.excluded_non_external_registrations++;
        if (s.attended) tot.excluded_non_external_admitted++;
        continue;
      }
      tot.identified++; get(s.p.campaign_id).identified++;
      if (s.regs.length) {
        const c = get(s.reg_campaign);
        tot.registered++; c.registered++;
        if (tot[s.status] != null) { tot[s.status]++; c[s.status]++; }
        const age = asOf - Math.floor(s.registered_at);
        if (age < 7) c.registered_last7++; else if (age < 14) c.registered_prev7++;
        if (age < 14) c.registered_last14++;
      }
      if (s.attended) {
        tot.attended++; get(attCampaign(s)).attended++;
        if (s.regs.length) tot.attended_registered++; else tot.attended_walk_in++;
        for (const d of s.day_set) tot.attended_day[iso(d)] = (tot.attended_day[iso(d)] || 0) + 1;
        if (s.day_set.size > 1) tot.attended_both_days++;
      }
    }
    const optSeen = new Set();
    for (const i of data.interactions) {
      if (i.occurred_at >= lim || i.event_type !== 'opted_out') continue;
      const s = P.get(i.person_id);
      if (!s || !s.external || optSeen.has(i.person_id)) continue;
      optSeen.add(i.person_id); get(i.campaign_id).opt_outs++;
    }
    const ev_tot = { impressions: 0, reported_reach_summed: 0, clicks: 0, landing_page_sessions: 0, registration_starts: 0, spend_inr: 0 };
    for (const a of data.daily) {
      if (a.activity_date >= lim) continue;
      const c = get(a.campaign_id);
      c.impressions += a.impressions; c.reported_reach_summed += a.reported_reach; c.clicks += a.clicks;
      c.landing_page_sessions += a.landing_page_sessions; c.registration_starts += a.registration_starts; c.spend_inr += a.marketing_spend_inr;
      const age = asOf - a.activity_date;
      if (age < 7) c.spend_last7 += a.marketing_spend_inr; else if (age < 14) c.spend_prev7 += a.marketing_spend_inr;
      if (age < 14) c.spend_last14 += a.marketing_spend_inr;
    }
    const hasAttendance = tot.attended > 0;
    const rows = [...C.values()];
    if (none.identified || none.attended || none.spend_inr || none.registered) rows.push(none);
    for (const c of rows) {
      for (const k in ev_tot) ev_tot[k] += c[k];
      c.ctr = pct(c.clicks, c.impressions);
      c.form_start_rate = pct(c.registration_starts, c.landing_page_sessions);
      c.identified_to_registered = pct(c.registered, c.identified);
      c.registered_to_confirmed = pct(c.confirmed, c.registered);
      c.show_rate_of_registered = hasAttendance ? pct(c.attended, c.registered) : null;
      c.cost_per_identified = pct(c.spend_inr, c.identified);
      c.cost_per_registration = pct(c.spend_inr, c.registered);
      c.cost_per_confirmed = pct(c.spend_inr, c.confirmed);
      c.cost_per_attendee = hasAttendance ? pct(c.spend_inr, c.attended) : null;
      c.opt_out_rate = pct(c.opt_outs, c.identified);
      c.spend_share = null;
    }
    for (const c of rows) c.spend_share = pct(c.spend_inr, ev_tot.spend_inr);
    const attributed_attended = rows.filter((c) => c.campaign_id).reduce((a, c) => a + c.attended, 0);
    const blended = {
      ctr: pct(ev_tot.clicks, ev_tot.impressions), form_start_rate: pct(ev_tot.registration_starts, ev_tot.landing_page_sessions),
      identified_to_registered: pct(tot.registered, rows.filter((c) => c.campaign_id).reduce((a, c) => a + c.identified, 0)),
      registered_to_confirmed: pct(tot.confirmed, tot.registered),
      show_rate_of_registered: hasAttendance ? pct(attributed_attended, tot.registered) : null,
      show_rate_of_confirmed: hasAttendance ? pct(attributed_attended, tot.confirmed) : null,
      cost_per_registration: pct(ev_tot.spend_inr, tot.registered), cost_per_confirmed: pct(ev_tot.spend_inr, tot.confirmed),
      cost_per_attributed_attendee: hasAttendance ? pct(ev_tot.spend_inr, attributed_attended) : null,
      cost_per_attendee_incl_walk_ins: hasAttendance ? pct(ev_tot.spend_inr, tot.attended) : null,
    };
    // Pace: straight line from the first covered day to the event day. Simple on purpose, and labelled as such.
    const span = Math.max(1, eventDay - ev.history_start);
    const elapsed = Math.min(1, Math.max(0, (asOf - ev.history_start + 1) / span));
    const goal = (actual, g) => (g ? { actual, goal: g, pct_of_goal: actual / g, linear_pace_expected: Math.round(g * elapsed), vs_pace: actual - Math.round(g * elapsed) } : { actual, goal: null });
    const daysToEvent = eventDay - asOf; // 0 on event day 1
    const openDays = Math.max(0, daysToEvent - 1); // registration days left after asOf, up to the eve of the event
    const regLast14 = rows.reduce((a, c) => a + c.registered_last14, 0);
    const spendLast14 = rows.reduce((a, c) => a + c.spend_last14, 0);
    let projection = null;
    if (daysToEvent > 0 && target) {
      const planRatio = target.registration_goal ? target.visitors_goal / target.registration_goal : null;
      const ratio = settings.showRateOverride != null ? +settings.showRateOverride : planRatio;
      const projReg = Math.round(tot.registered + (regLast14 / 14) * openDays);
      projection = {
        method: 'registrations so far + last-14-day daily run-rate x registration days left; attendees = projected registrations x attendee-per-registrant ratio',
        registration_days_left: openDays, registrations_per_day_last14: +(regLast14 / 14).toFixed(2),
        projected_registrations: projReg,
        attendee_per_registrant_ratio: ratio, ratio_basis: settings.showRateOverride != null ? 'user override (assumption)' : 'implied by the target plan in force: visitor goal / registration goal (assumption, not observed)',
        projected_attendees: ratio != null ? Math.round(projReg * ratio) : null,
        projected_spend_inr: Math.round(ev_tot.spend_inr + (spendLast14 / 14) * openDays),
        caveat: 'No attendance exists before the event, so the ratio is an assumption. Walk-ins are not projected.',
      };
    }
    return {
      as_of: iso(asOf), event_name: ev.event_name, event_days: [iso(eventDay), iso(Math.floor(ev.event_ends_at))],
      days_to_event: daysToEvent, phase: daysToEvent > 0 ? 'pre-event' : asOf <= Math.floor(ev.event_ends_at) ? 'event live' : 'post-event',
      target_version: target ? target.version : null, target_effective_from: target ? iso(target.effective_at) : null,
      goals: {
        identified_external_people: goal(tot.identified, target && target.identified_goal),
        registered_external_people: goal(tot.registered, target && target.registration_goal),
        verified_external_visitors: target ? { actual: tot.attended, goal: target.visitors_goal, pct_of_goal: pct(tot.attended, target.visitors_goal) } : { actual: tot.attended, goal: null },
      },
      budget: target ? { spend_inr: ev_tot.spend_inr, budget_inr: target.budget_inr, pct_used: pct(ev_tot.spend_inr, target.budget_inr), remaining_inr: target.budget_inr - ev_tot.spend_inr, linear_pace_expected_inr: Math.round(target.budget_inr * elapsed) } : { spend_inr: ev_tot.spend_inr, budget_inr: null },
      anonymous_events: ev_tot, people: tot, blended, campaigns: rows, has_attendance: hasAttendance, projection,
      last7: { registered: rows.reduce((a, c) => a + c.registered_last7, 0), registered_prev7: rows.reduce((a, c) => a + c.registered_prev7, 0), spend_inr: rows.reduce((a, c) => a + c.spend_last7, 0), spend_prev7_inr: rows.reduce((a, c) => a + c.spend_prev7, 0) },
      data_quality: Object.assign({ note: 'Counts use de-duplicated source IDs, external people only, latest status at or before the as-of date, and admitted+verified check-ins only.' }, data.dq),
    };
  }

  const DEFAULT_THRESHOLDS = { minRegistrations: 30, scaleCostRatio: 0.8, cutCostRatio: 1.5, conversionGapPts: 10, optOutRate: 0.05, showGapPts: 10 };

  /* Scale / Hold / Fix / Cut per campaign, from explicit thresholds. Returns reasons with the numbers used. */
  function verdicts(snap, th) {
    th = Object.assign({}, DEFAULT_THRESHOLDS, th || {});
    const post = snap.has_attendance;
    const basis = post ? 'cost per verified attendee' : 'cost per confirmed registration';
    const Basis = basis[0].toUpperCase() + basis.slice(1);
    const blendedCost = post ? snap.blended.cost_per_attributed_attendee : snap.blended.cost_per_confirmed;
    const r1 = (x) => (x == null ? 'n/a' : (x * 100).toFixed(1) + '%');
    const inr = (x) => (x == null ? 'n/a' : '₹' + Math.round(x).toLocaleString('en-IN'));
    return snap.campaigns.filter((c) => c.campaign_id).map((c) => {
      const cost = post ? c.cost_per_attendee : c.cost_per_confirmed;
      const ratio = cost != null && blendedCost ? cost / blendedCost : null;
      const stages = [
        ['Click-through (clicks / impressions)', c.ctr, snap.blended.ctr],
        ['Form start (form starts / sessions)', c.form_start_rate, snap.blended.form_start_rate],
        ['Identified → registered', c.identified_to_registered, snap.blended.identified_to_registered],
        ['Registered → confirmed', c.registered_to_confirmed, snap.blended.registered_to_confirmed],
      ];
      if (post) stages.push(['Registered → attended', c.show_rate_of_registered, snap.blended.show_rate_of_registered]);
      let bottleneck = null;
      for (const [name, v, b] of stages) {
        if (v == null || !b) continue;
        const idx = v / b;
        if (idx < 0.9 && (!bottleneck || idx < bottleneck.index)) bottleneck = { stage: name, campaign_rate: v, blended_rate: b, index: idx };
      }
      const reasons = [];
      let verdict = 'Hold';
      if (c.status && c.status !== 'active') { verdict = c.status === 'paused' ? 'Paused' : 'Closed'; reasons.push('Campaign status is ' + c.status + '.'); }
      else if (c.registered < th.minRegistrations) { verdict = 'Too early'; reasons.push('Only ' + c.registered + ' registrations (< ' + th.minRegistrations + '): not enough evidence to judge.'); }
      else {
        const convGap = c.identified_to_registered != null && snap.blended.identified_to_registered != null && (snap.blended.identified_to_registered - c.identified_to_registered) * 100 > th.conversionGapPts;
        const showGap = post && c.show_rate_of_registered != null && (snap.blended.show_rate_of_registered - c.show_rate_of_registered) * 100 > th.showGapPts;
        const optOut = c.opt_out_rate != null && c.opt_out_rate > th.optOutRate;
        if (ratio != null && ratio >= th.cutCostRatio) { verdict = 'Cut'; reasons.push(Basis + ' ' + inr(cost) + ' is ' + ratio.toFixed(2) + 'x the blended ' + inr(blendedCost) + ' (cut at ≥ ' + th.cutCostRatio + 'x).'); }
        else if (convGap || showGap || optOut) verdict = 'Fix';
        else if (ratio != null && ratio <= th.scaleCostRatio) { verdict = 'Scale'; reasons.push(Basis + ' ' + inr(cost) + ' is ' + ratio.toFixed(2) + 'x the blended ' + inr(blendedCost) + ' (scale at ≤ ' + th.scaleCostRatio + 'x).'); }
        else reasons.push(Basis + ' ' + inr(cost) + ' is ' + (ratio == null ? 'n/a' : ratio.toFixed(2) + 'x') + ' the blended ' + inr(blendedCost) + ': inside the hold band.');
        if (convGap) reasons.push('Identified → registered ' + r1(c.identified_to_registered) + ' trails blended ' + r1(snap.blended.identified_to_registered) + ' by more than ' + th.conversionGapPts + ' pts.');
        if (showGap) reasons.push('Show rate ' + r1(c.show_rate_of_registered) + ' trails blended ' + r1(snap.blended.show_rate_of_registered) + ' by more than ' + th.showGapPts + ' pts.');
        if (optOut) reasons.push('Opt-out rate ' + r1(c.opt_out_rate) + ' is above the ' + r1(th.optOutRate) + ' limit.');
      }
      return { campaign_id: c.campaign_id, campaign_name: c.campaign_name, verdict, cost_basis: basis, unit_cost: cost, blended_unit_cost: blendedCost, cost_ratio: ratio, bottleneck, reasons };
    });
  }

  /* Cumulative daily series from the first covered day to asOf, for charts. */
  function series(data, asOf) {
    const start = data.event.history_start;
    const n = Math.max(1, asOf - start + 1);
    const mk = () => new Array(n).fill(0);
    const s = { identified: mk(), registered: mk(), attended: mk(), spend_inr: mk() };
    const idx = (serial) => Math.min(n - 1, Math.max(0, Math.floor(serial) - start));
    const P = personState(data, asOf);
    for (const st of P.values()) {
      if (!st.external) continue;
      s.identified[idx(st.p.first_seen_at)]++;
      if (st.regs.length) s.registered[idx(st.registered_at)]++;
      if (st.attended) s.attended[idx(st.first_checkin)]++;
    }
    for (const a of data.daily) if (a.activity_date <= asOf) s.spend_inr[idx(a.activity_date)] += a.marketing_spend_inr;
    for (const k in s) for (let i = 1; i < n; i++) s[k][i] += s[k][i - 1];
    s.dates = Array.from({ length: n }, (_, i) => iso(start + i));
    return s;
  }

  /* Clean, de-duplicated, as-of tables for SQL (the copilot's run_sql tool and the Data tab). */
  function sqlTables(data, asOf, tasks) {
    const lim = asOf + 1;
    const cname = new Map(data.campaigns.map((c) => [c.campaign_id, c.campaign_name]));
    const eventDay = Math.floor(data.event.event_starts_at);
    const P = personState(data, asOf);
    const people = [];
    for (const s of P.values()) {
      const cid = s.regs.length ? s.reg_campaign : s.p.campaign_id;
      people.push({
        person_id: s.p.person_id, person_name: s.p.person_name, person_type: s.p.person_type,
        first_seen_date: iso(s.p.first_seen_at), first_touch_source: s.p.first_touch_source,
        campaign_id: cid, campaign_name: cid ? cname.get(cid) || cid : null, owner_name: s.p.owner_name,
        registered: s.regs.length ? 1 : 0, registration_id: s.registration_id, registered_date: iso(s.registered_at),
        reg_status: s.status, days_first_seen_to_registration: s.regs.length ? Math.floor(s.registered_at) - Math.floor(s.p.first_seen_at) : null,
        days_registered_before_event: s.regs.length ? eventDay - Math.floor(s.registered_at) : null,
        attended: s.attended ? 1 : 0, attended_day1: s.day_set.has(eventDay) ? 1 : 0, attended_day2: s.day_set.has(eventDay + 1) ? 1 : 0,
        first_checkin_at: isoDT(s.first_checkin), interactions: s.interactions,
        brochure_download: s.flags.brochure_download ? 1 : 0, question_submitted: s.flags.event_question_submitted ? 1 : 0,
        email_sent: s.flags.nurture_email_sent ? 1 : 0, email_opened: s.flags.nurture_email_opened ? 1 : 0,
        email_clicked: s.flags.nurture_email_clicked ? 1 : 0, opted_out: s.flags.opted_out ? 1 : 0,
      });
    }
    const ptype = new Map(data.people.map((p) => [p.person_id, p.person_type]));
    return {
      people,
      daily: data.daily.filter((a) => a.activity_date < lim).map((a) => ({
        activity_id: a.activity_id, activity_date: iso(a.activity_date), campaign_id: a.campaign_id, campaign_name: cname.get(a.campaign_id) || a.campaign_id,
        platform: a.platform, impressions: a.impressions, clicks: a.clicks, reported_reach: a.reported_reach,
        landing_page_sessions: a.landing_page_sessions, registration_starts: a.registration_starts, marketing_spend_inr: a.marketing_spend_inr, row_source: a.source,
      })),
      interactions: data.interactions.filter((i) => i.occurred_at < lim).map((i) => ({
        interaction_id: i.interaction_id, person_id: i.person_id, person_type: ptype.get(i.person_id) || null, campaign_id: i.campaign_id,
        campaign_name: cname.get(i.campaign_id) || i.campaign_id, occurred_date: iso(i.occurred_at), occurred_at: isoDT(i.occurred_at), event_type: i.event_type,
      })),
      checkins: data.checkins.filter((c) => c.occurred_at < lim).map((c) => ({
        event_id: c.event_id, person_id: c.person_id, person_type: ptype.get(c.person_id) || null, registration_id: c.registration_id,
        campaign_id: c.campaign_id, campaign_name: c.campaign_id ? cname.get(c.campaign_id) || c.campaign_id : null,
        occurred_date: iso(c.occurred_at), occurred_at: isoDT(c.occurred_at), checkin_result: c.result, verification: c.verification, checkin_source: c.source,
      })),
      status_history: data.history.filter((h) => h.effective_at < lim).map((h) => ({
        history_id: h.history_id, registration_id: h.registration_id, person_id: h.person_id, person_type: ptype.get(h.person_id) || null,
        campaign_id: h.campaign_id, effective_date: iso(h.effective_at), effective_at: isoDT(h.effective_at), reg_status: h.status,
      })),
      campaigns: data.campaigns.map((c) => ({
        campaign_id: c.campaign_id, campaign_name: c.campaign_name, channel: c.channel, owner_name: c.owner_name, campaign_status: c.status,
        budget_cap_inr: c.budget_cap_inr, planned_start: iso(c.planned_start_at), planned_end: iso(c.planned_end_at),
        target_audience: c.target_audience, objective: c.objective, notes: c.notes,
      })),
      targets: data.targets.map((t) => ({
        effective_date: iso(t.effective_at), target_version: t.version, identified_goal: t.identified_goal, registration_goal: t.registration_goal,
        visitors_goal: t.visitors_goal, marketing_budget_inr: t.budget_inr, in_force_as_of: t.effective_at < lim ? 1 : 0,
      })),
      tasks: (tasks || []).map((t) => ({
        task_id: t.id, title: t.title, campaign_id: t.campaign_id || null, campaign_name: t.campaign_id ? cname.get(t.campaign_id) || t.campaign_id : null,
        owner_name: t.owner || null, due_date: t.due || null, priority: t.priority || null, task_status: t.status || 'todo',
        created_by: t.source || 'manual', rationale: t.rationale || null, overdue: t.due && t.status !== 'done' && t.due < iso(asOf) ? 1 : 0,
      })),
    };
  }

  const api = { toSerial, iso, isoDT, isoToSerial, normalize, applyOverlay, snapshot, verdicts, series, sqlTables, SHEETS, DEFAULT_THRESHOLDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Engine = api;
})(typeof window !== 'undefined' ? window : globalThis);

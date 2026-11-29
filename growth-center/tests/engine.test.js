// Self-check: engine output vs numbers computed independently in Python (analysis/truth.py).
// Run from the project folder: node tests/engine.test.js
const assert = require('assert');
const E = require('../engine.js');
const raw = JSON.parse(require('fs').readFileSync(process.argv[2] || 'data/attendee.json', 'utf8'));
const sheets = {};
for (const n in raw) sheets[n] = Array.isArray(raw[n]) ? raw[n] : raw[n].rows.map((r) => Object.fromEntries(raw[n].columns.map((c, i) => [c, r[i]])));
const data = E.normalize(sheets);
const at = (d) => E.snapshot(data, E.isoToSerial(d));
const expect = {
  '2025-02-15': [1055, 587, 426, 0, 73475, 'Attendee launch plan'],
  '2025-03-15': [2393, 1562, 1279, 0, 189575, 'Attendee revised plan'],
  '2025-04-11': [3500, 2800, 2500, 0, 276500, 'Attendee revised plan'],
  '2025-04-12': [3580, 2800, 2500, 1430, 276500, 'Attendee revised plan'],
  '2025-04-13': [3625, 2800, 2500, 2050, 276500, 'Attendee revised plan'],
  '2025-04-20': [3625, 2800, 2500, 2050, 274000, 'Attendee revised plan'],
};
for (const d in expect) {
  const s = at(d), e = expect[d];
  assert.deepStrictEqual([s.people.identified, s.people.registered, s.people.confirmed, s.people.attended, s.budget.spend_inr, s.target_version], e, d);
}
const f = at('2025-04-20');
assert.deepStrictEqual([f.people.cancelled, f.people.waitlisted, f.people.interested, f.people.attended_walk_in, f.people.attended_both_days], [183, 88, 29, 125, 725]);
assert.deepStrictEqual(f.people.attended_day, { '2025-04-12': 1430, '2025-04-13': 1345 });
assert.deepStrictEqual([f.people.excluded_non_external_people, f.people.excluded_non_external_registrations, f.people.excluded_non_external_admitted], [60, 40, 40]);
assert.deepStrictEqual([f.anonymous_events.impressions, f.anonymous_events.clicks, f.anonymous_events.landing_page_sessions, f.anonymous_events.registration_starts], [1029015, 32070, 24645, 5548]);
const byName = Object.fromEntries(f.campaigns.map((c) => [c.campaign_name, c]));
const camp = { 'Campus Ambassadors': [42000, 600, 520, 480, 390], 'Paid Social': [93000, 960, 680, 580, 340], 'Creator Partners': [59000, 490, 350, 290, 175],
  'College Partnerships': [31000, 500, 450, 420, 385], 'Student Referrals': [19000, 410, 350, 320, 275], 'Organic Search': [14000, 290, 250, 225, 195], 'Community Groups': [16000, 250, 200, 185, 165] };
for (const n in camp) { const c = byName[n]; assert.deepStrictEqual([c.spend_inr, c.identified, c.registered, c.confirmed, c.attended], camp[n], n); }
assert.strictEqual(byName['Paid Social'].opt_outs, 117);
assert.deepStrictEqual([data.dq.daily_marketing.duplicate_ids_removed, data.dq.registration_history.duplicate_ids_removed, data.dq.checkins.duplicate_ids_removed], [2, 4, 20]);
const v = Object.fromEntries(E.verdicts(f).map((x) => [x.campaign_name, x.verdict]));
assert.strictEqual(v['Paid Social'], 'Cut'); assert.strictEqual(v['Student Referrals'], 'Scale');
// overlay: a manual spend row and a new target version must flow into the numbers
const d2 = E.applyOverlay(data, { dailyEdits: { 'MAN-1': { campaign_id: 'C02', activity_date: E.isoToSerial('2025-04-19'), impressions: 0, clicks: 0, reported_reach: 0, landing_page_sessions: 0, registration_starts: 0, marketing_spend_inr: 1000 } },
  targetsAdded: [{ effective_at: E.isoToSerial('2025-04-15') + 0.375, identified_goal: 4000, registration_goal: 3500, visitors_goal: 2500, budget_inr: 320000, version: 'Test plan' }] });
const s2 = E.snapshot(d2, E.isoToSerial('2025-04-20'));
assert.deepStrictEqual([s2.budget.spend_inr, s2.budget.budget_inr, s2.target_version], [275000, 320000, 'Test plan']);
assert.strictEqual(E.snapshot(d2, E.isoToSerial('2025-04-14')).target_version, 'Attendee revised plan');
const ser = E.series(data, E.isoToSerial('2025-04-20'));
assert.deepStrictEqual([ser.registered.at(-1), ser.attended.at(-1), ser.identified.at(-1), ser.spend_inr.at(-1)], [2800, 2050, 3625, 274000]);
const t = E.sqlTables(data, E.isoToSerial('2025-03-15'));
assert.strictEqual(t.people.filter((p) => p.person_type === 'external' && p.registered).length, 1562);
assert.strictEqual(t.people.some((p) => p.attended), false, 'no attendance may leak into a pre-event snapshot');
assert.strictEqual(E.iso(E.toSerial('2025-04-12T10:00:00+05:30')), '2025-04-12');
assert.ok(Math.abs(E.toSerial('2025-04-12T10:00:00+05:30') - (45759 + 10 / 24)) < 1e-6);
console.log('engine self-check passed');

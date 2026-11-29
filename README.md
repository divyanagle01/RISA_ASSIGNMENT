# CampusFest Growth Center

RISA Labs Growth APM assignment, Challenge A (Attendee Growth). Submitted by DIVYA MAHENDRA NAGLE.

**Live Product:** [risaassignment-site.vercel.app] 
(https://risaassignment-site.vercel.app)

| Deliverable | Where |
|---|---|
| Three-slide strategy PDF | `slides/CampusFest-2027-Growth-Strategy.pdf` (source: `slides/strategy.html`) |
| Working product | `site/` [risaassignment-site.vercel.app] (https://risaassignment-site.vercel.app), source in `app.html`, `app.js`, `engine.js` |
| This README | research, assumptions, calculations, sources, setup, tools, limitations |

## 1. The answer in five lines

- City: **Bengaluru**. Fest: CampusFest 2027, Sat–Sun 20–21 Feb 2027, 12-week campaign, ₹7.5 lakh marketing budget (assumption).
- Success metric: **distinct external people with an admitted and verified check-in**, the dataset's own definition.
- Target: **base 6,161** verified attendees, **stretch 8,905**, downside 5,182. CampusFest 2025 delivered 2,050.
- Core finding from the 2025 data: Paid Social and Creators took 55.5% of spend and brought 25.1% of attendees at ₹295 each with a 50% show rate. The five peer-led channels brought 1,410 attendees at ₹87 each with an 80% show rate.
- So the plan moves money to people bringing people, caps ads at 11% of budget, and adds a show-up programme. The product enforces the same scale / change / stop thresholds the slides state.

## 2. Run the product

Requirements: Python 3 (only to serve files) and a modern browser. No install step.

```bash
./build.sh
```

```bash
python3 -m http.server 4173 --directory site
```

Open http://localhost:4173.

**AI copilot.** It needs a language model. Three ways, in the order the app tries them:

1. Opened as a Claude Artifact: it uses the viewer's own Claude account, with tool calling. Nothing to set up.
2. Deployed with the bundled proxy: deploy `site/` to Vercel and set the environment variable `GEMINI_API_KEY`. `site/api/gemini.js` forwards requests so the key never reaches the browser.
3. Anywhere else: click **Setup** in the copilot panel and paste a Google AI Studio API key. It is stored in that browser only and sent only to Google. Default model `gemini-3.8-flash` (editable).

**Tests.** The engine self-check compares the JavaScript engine with numbers computed independently in Python:

```bash
node tests/engine.test.js
```

```bash
python3 analysis/truth.py data/attendee.xlsx analysis
```

```bash
python3 analysis/model.py
```

`data/attendee.json` is a cell-for-cell copy of the workbook's data sheets, made by `analysis/xlsx_to_json.py`, because some hosts will not serve .xlsx files.

## 3. What the product does

| Requirement | Where in the product |
|---|---|
| Measure: funnel, KPIs, targets vs actuals, conversion, budget, projection | **Overview**: goal tiles with pace, people funnel, platform-activity funnel, progress chart against a straight-line pace, projection with its assumption stated |
| Diagnose: what is working, bottlenecks, what changed | **Campaigns**: sortable table with every rate and unit cost, weakest stage versus blended, cost-per-outcome chart. Overview: last 7 days versus the 7 before |
| Support decisions: scale, change, stop, allocate | **Decisions**: Scale / Fix / Cut / Hold per campaign with the numbers behind each, editable thresholds, budget shift simulator |
| Manage execution | **Execution**: tasks (owner, due date, priority, status, overdue flags), campaign status/owner/budget cap/notes, daily activity log, target and budget versions, change log |
| Changes update analytics | Every edit is stored as an overlay on the source data and every number is recomputed from it. Logging ₹5,000 of spend moved total spend from ₹2,74,000 to ₹2,79,000 and Paid Social's cost per attendee from ₹274 to ₹288 in testing |
| Persistence | Edits and tasks survive reloads (browser storage; a shared store when opened as a Claude Artifact). An imported workbook is kept in the browser's IndexedDB |
| Original data kept | `data/attendee.xlsx` is untouched. **Data → Restore original dataset** returns to it at any time |
| Changed data | **Data → Import updated workbook (.xlsx)** re-runs everything on a modified copy with the same sheets and headers |
| AI copilot | Right-hand panel, see section 6 |

**As-of date.** The date control at the top is the master control. Every number, verdict, table and copilot answer is computed as of the end of that day in IST, using only records dated on or before it, so an earlier snapshot never sees a later outcome.

## 4. Metric definitions (and the traps in the dataset)

All of this lives in `engine.js`, the single source of every number in the dashboard, the SQL console and the copilot.

| Rule | Why | Effect in the 2025 data |
|---|---|---|
| De-duplicate by stable ID | Import retries repeat rows | Removed 2 daily-marketing, 4 registration-history and 20 check-in copies |
| External people only | Goals are defined on external people | Excludes 60 identities (40 internal, 10 staff, 10 test); 40 of them registered and 40 were admitted |
| Latest status at or before the as-of date | History holds full-state versions | 2,500 confirmed, 183 cancelled, 88 waitlisted, 29 interested at the end |
| Attendance = admitted **and** verified, distinct person | Denied and pending scans are not attendance; one person can scan many times | 3,290 admitted rows → 2,050 distinct external attendees (1,430 on day 1, 1,345 on day 2, 725 on both) |
| Anonymous events are not people | Impressions, clicks, sessions and form starts are event counts | Shown in a separate funnel, never mixed with people |
| Summed reach is not unique reach | Cross-day overlap is not supplied | Shown with a warning, never used as an audience size |
| Spend is net of credits, on posting date | Ledger adjustments post after the event | ₹2,76,500 on event day, ₹2,74,000 after ₹2,500 of later credits |
| Targets are versioned | The plan changed on 15 Mar 2025 | Snapshots before that date use the launch plan |
| Attribution = recorded registration source | It is a relationship, not proof of cause | Walk-ins (125) are unattributed |

Final 2025 funnel: 3,625 identified → 2,800 registered → 2,500 confirmed → 1,925 attended, plus 125 walk-ins = **2,050** (93.2% of the 2,200 goal) on ₹2,74,000 (91.3% of budget).

| Campaign | Spend | Identified | Registered | Attended | ₹ per attendee | Show rate |
|---|---:|---:|---:|---:|---:|---:|
| College Partnerships | 31,000 | 500 | 450 | 385 | 81 | 85.6% |
| Community Groups | 16,000 | 250 | 200 | 165 | 97 | 82.5% |
| Student Referrals | 19,000 | 410 | 350 | 275 | 69 | 78.6% |
| Organic Search | 14,000 | 290 | 250 | 195 | 72 | 78.0% |
| Campus Ambassadors | 42,000 | 600 | 520 | 390 | 108 | 75.0% |
| Paid Social | 93,000 | 960 | 680 | 340 | 274 | 50.0% |
| Creator Partners | 59,000 | 490 | 350 | 175 | 337 | 50.0% |

## 5. Strategy: research, assumptions and calculations

### 5.1 Why Bengaluru

| Fact | Figure | Source | Reliability |
|---|---|---|---|
| Colleges in Bengaluru Urban, most of any district | 1,106 (Jaipur 703, Hyderabad 491, Pune 475) | AISHE 2021-22 via [Free Press Journal](https://www.freepressjournal.in/education/aishe-report-uttar-pradesh-leads-nation-in-college-density-maharashtra-and-karnataka-follow), [The Federal](https://thefederal.com/category/news/up-home-to-most-colleges-in-india-maharashtra-distant-second-107681) | Press report of official statistics |
| Karnataka higher-education enrolment and colleges | 24,36,540 students, 4,430 colleges | AISHE 2021-22 via [Careers360](https://news.careers360.com/aishe-2021-22-report-11-state-ut-higher-education-enrollment-drop-rise-phd-ug-pg-uttarakhand-west-bengal-bihar-education-ministry), The Federal | Press report of official statistics |
| February weather | 7.1 mm rain, 30.9°C max, 17.6°C min | IMD 1991–2020 normals as tabulated on [Wikipedia: Bengaluru](https://en.wikipedia.org/wiki/Bengaluru) | Secondary copy of official normals |
| Exam calendar | Even-semester exams late May to June | [DSATM academic calendar 2025-26](https://dsatm.edu.in/images/pdf/Academic_COE_6th_Sem_BE_2025_2026.pdf) | One VTU-affiliated college, not the university's own calendar |
| Namma Metro | about 9.2 lakh average daily riders (Apr 2026) | [Wikipedia: Namma Metro](https://en.wikipedia.org/wiki/Namma_Metro) | Secondary |
| City fest footfall | PES Aatmatrisha 9,000+ (2026); Mount Carmel about 15,000 (2011) | [Internshala listing](https://internshala.com/competitions/aatmatrisha-2026/), [Citizen Matters](https://citizenmatters.in/3208-money-and-technology-jazz-up-college-fests-3208) | Self-reported by organisers |
| IIT fest footfall | Saarang 80,000 expected (2026); Rendezvous 1.6 lakh; Techfest 1.55 lakh | [IIT Madras](https://www.iitm.ac.in/happenings/press-releases-and-coverages/saarang-returns-iit-madras-8-12-jan-2026-new-experiences), [Wikipedia](https://en.wikipedia.org/wiki/Rendezvous_(festival)), [IIT Bombay](https://www.iitb.ac.in/breaking-news/techfest-2018) | Self-reported; total footfall, not unique verified people |
| Venue capacity | 7,000 seated, 10,000 maximum | [Manpho Convention Centre listing](https://weddingz.in/bangalore/manpho-convention-centre-nagawara/) | Venue listing; listings disagree on exact figures |
| No-show rate, free events | about 28% median | [PheedLoop Event Data Lab, 2026](https://pheedloop.com/blog/event-data-lab-report-5) | Vendor data |
| WhatsApp read rate / email open rate | 63% / 35.6% | [SendPulse 2026](https://sendpulse.com/blog/broadcast-benchmarks), [Mailchimp 2023](https://mailchimp.com/resources/email-marketing-benchmarks/) | Vendor data, not India- or student-specific |

Derived estimate (assumption): Bengaluru Urban college students ≈ 1,106 × (24,36,540 ÷ 4,430 = 550) ≈ 6.08 lakh. It applies the state average to the district and excludes university departments.

### 5.2 The model (`analysis/model.py`)

For each channel: `attendees = budget ÷ (2025 cost per attendee × cost multiplier)`, `registrations = attendees ÷ 2025 show rate`, `identified = registrations ÷ 2025 identified→registered rate`. Walk-ins are added at the 2025 ratio of 125 ÷ 1,925 = 6.5% of registered attendees.

| Channel | Budget ₹ | 2025 ₹/attendee (fact) | Base ₹/attendee (+25% for peer-led) | Base attendees |
|---|---:|---:|---:|---:|
| College Partnerships (Squad Pass) | 1,90,000 | 80.5 | 100.6 | 1,888 |
| Campus Ambassadors | 1,90,000 | 107.7 | 134.6 | 1,411 |
| Student Referrals | 1,10,000 | 69.1 | 86.4 | 1,274 |
| Community Groups | 60,000 | 97.0 | 121.2 | 495 |
| Organic Search and owned | 40,000 | 71.8 | 89.7 | 446 |
| Paid Social (retargeting) | 50,000 | 273.5 | 273.5 | 183 |
| Creator Partners (micro) | 30,000 | 337.1 | 337.1 | 89 |
| Show-up engine | 40,000 | – | – | 0 in base |
| Reserve | 40,000 | – | – | unspent in base |
| **Total** | **7,50,000** | | | **5,785 + 376 walk-ins = 6,161** |

| Case | Assumptions | Attendees | ₹ per attendee | Busiest day |
|---|---|---:|---:|---:|
| Downside | Peer-led costs +50% | 5,182 | 137 | 3,615 |
| Base | Peer-led costs +25%, no show-up credit, reserve unspent | 6,161 | 115 | 4,298 |
| Stretch | Peer-led costs at 2025 level, show-up engine +8%, reserve into referrals | 8,905 | 84 | 6,212 |

Base funnel: 22.0 lakh impressions → 65,913 landing sessions → 8,700 identified → 7,424 registrations → 5,785 registered attendees + 376 walk-ins.

Capacity: in 2025 the busiest day drew 1,430 of 2,050 unique attendees (69.8%). A venue with 7,000 seated therefore supports about 10,000 unique attendees.

**Assumptions, stated plainly.** Budget of ₹7.5 lakh. Free entry. 60 partner colleges of about 2,500 students each. 120 ambassadors. Cost multipliers of 1.25 and 1.5. The 8% show-up lift (anchored on College Partnerships' 85.6% show rate and the WhatsApp benchmark, but not observed). Peer-led channels can grow 3–5x without costs rising more than modelled; the dataset has no college field, so it cannot tell us how many colleges 2025 reached. Referrals must reach 0.28 referred registrations per other registration in the base case against 0.14 in 2025 (350 ÷ 2,450).

### 5.3 Prioritisation framework

`Score = base-case attendees per ₹1,000 × confidence`. Confidence: 0.8 proven in the 2025 data; 0.7 proven but needs twice the 2025 rate; 0.6 backed by outside benchmarks only; 0.5 the 2025 data argues against it.

| Rank | Idea | Attendees | Budget | Per ₹1,000 | Confidence | Score | Bet |
|---|---|---:|---:|---:|---:|---:|---|
| 1 | Referral loop at confirmation | 1,274 | 1,10,000 | 11.6 | 0.7 | 8.1 | Double down |
| 2 | Squad Pass through college clubs | 1,888 | 1,90,000 | 9.9 | 0.8 | 7.9 | Double down |
| 3 | Show-up engine | 493 | 40,000 | 12.3 | 0.6 | 7.4 | Run |
| 4 | Ambassador league | 1,411 | 1,90,000 | 7.4 | 0.8 | 5.9 | Run |
| 5 | Retargeting and micro-creators | 272 | 80,000 | 3.4 | 0.5 | 1.7 | Cap |

The show-up figure is 8% of the base case's registered attendees plus the matching walk-ins. It is counted only in the stretch.

### 5.4 Back-test of the decision rules

Set the as-of date to 15 Mar 2025 in the product. The rules mark Creator Partners **Cut** (₹314 per confirmed registration, 2.12x the blended ₹148) and Paid Social **Fix** (opt-out rate 9.5%), with ₹1,10,425 of budget unspent. After that date the two spent ₹25,800 and ₹16,300. At their own final costs that bought about 143 attendees; at the peer-led ₹86.5 it buys about 487. The difference of 344 would have put 2025 at 2,394 against a goal of 2,200. This assumes peer-led costs hold for a shift of that size.

## 6. The AI copilot

**Design.** The model never sees raw rows and never does the counting. Each question is sent with: the grounding rules, a compact snapshot of the current as-of state (goals, budget, funnel, per-campaign metrics, verdicts, tasks), and four tools that run in the page:

| Tool | What it does |
|---|---|
| `get_snapshot(as_of)` | Full metrics and verdicts for any date in range, for comparisons over time |
| `run_sql(sql, as_of)` | One read-only SELECT over clean, de-duplicated, as-of tables (`people`, `daily`, `interactions`, `checkins`, `status_history`, `campaigns`, `targets`, `tasks`) |
| `calc(expression)` | Arithmetic, so the model does not do sums in its head |
| `propose_actions(actions)` | Shows a confirmation card with tasks or campaign changes. Nothing is saved until the user clicks Confirm |

Because the snapshot and the SQL tables are rebuilt from current data on every question, edits, imports and threshold changes are reflected immediately. Each answer has an "Evidence" drawer showing the exact SQL and tool results used.

**One complete workflow to demo.**

1. Ask: "Which campaigns should we scale, fix or cut? Give the numbers."
2. Follow up: "Why is Paid Social's show rate so low compared with College Partnerships?"
3. Ask: "Turn your top three recommendations into tasks." Confirm the card. The tasks appear in **Execution** with owner, due date and rationale.
4. Ask: "Which college sent the most attendees?" The dataset has no college field; the copilot should say so and offer campaign-level attendance instead.
5. Change data (log spend in **Execution**, or import a modified workbook) and ask the first question again.

**Answers to check it against** (original dataset):

| Question | Expected |
|---|---|
| Verified external attendees at the end | 2,050 (1,925 registered + 125 walk-ins) |
| Verified attendees as of 12 Apr 2025 | 1,430 |
| Registered external people as of 15 Mar 2025 | 1,562 (goal 3,200 under the revised plan) |
| Total net spend at the end / on 13 Apr | ₹2,74,000 / ₹2,76,500 |
| Cheapest campaign per verified attendee | Student Referrals, ₹69 |
| Paid Social opt-outs | 117 people, 12.2% of its 960 identified |
| People who attended both days | 725 |
| Confirmed registrants who did not attend | 575 |
| Raw registrations versus external | 2,840 raw, 2,800 external |

## 7. How it was verified

- `analysis/truth.py` computes the funnel in Python straight from the workbook. `tests/engine.test.js` asserts that the JavaScript engine reproduces those numbers at six as-of dates, per campaign, and after overlay edits. It also asserts that no attendance leaks into a pre-event snapshot. All assertions pass.
- In a browser: the bundled JSON and the SheetJS import path both return the same totals; SQL queries (group-by, distinct counts, joins, as-of) return the expected values; adding activity, a target version and a task changes the analytics and survives a reload; restoring discards them.
- The chat pipeline (tool calls, evidence drawer, confirmation card, task creation, campaign pause) was exercised end to end with a scripted stand-in for the model.
- **Not verified:** a live conversation with Claude or Gemini. The Claude path could not be opened from the build environment, and no Gemini key was available. Test both before submitting.

## 8. Tools used

| Tool | Use | Reused or written |
|---|---|---|
| Claude Code (Anthropic) | Data analysis, the model, all code, slides and this README, working from my direction | Written for this assignment |
| SheetJS 0.18.5 (cdnjs) | Reading an imported .xlsx in the browser | Library, unmodified |
| AlaSQL 4.6.6 (cdnjs) | In-browser SQL for the copilot and the Data tab | Library, unmodified |
| Google Chrome headless | Rendering the slides to PDF | – |
| Gemini API, optional | Copilot model outside Claude | Standard `generateContent` function calling |
| Inter, Space Grotesk (Google Fonts) | Typography | – |

No template, UI kit or chart library was used; charts are hand-written SVG.

## 9. Known limitations

- The copilot's quality depends on the model. Its numbers come from tools, but its wording and choice of query are the model's. It has not been tested live (section 7).
- Persistence is per browser when hosted as a plain static site. Two reviewers on different machines do not see each other's edits unless the page is opened as a Claude Artifact by people with write access.
- Person-level records (registrations, check-ins) can be changed only by importing a workbook, not through forms. Forms cover daily activity, targets, campaigns and tasks.
- The import expects the original sheet names and headers.
- Pace lines are straight lines from the first day to event day. Real registration curves are back-loaded, so "behind pace" early in a campaign is expected.
- The pre-event projection uses a 14-day run-rate and an attendees-per-registrant ratio implied by the target plan. It ignores walk-ins and is labelled as an assumption.
- The budget simulator assumes each campaign keeps its cost per outcome. That is an upper bound for anything but small shifts.
- Verdicts before the event judge on cost per confirmed registration, which cannot see show rate. On 15 Mar 2025 Paid Social looked average on that measure (₹149 against ₹148 blended) and was flagged only through opt-outs; its real problem, a 50% show rate, appeared on the day. This is why the plan adds re-confirmation as an early signal.
- The same 15 Mar snapshot also marks College Partnerships and Student Referrals as Fix, because their identified → registered rate trailed mid-campaign; both finished among the best. People register about 7 days after first being identified (median), so a pre-event Fix on that rate is a prompt to look, not a verdict.
- The 2027 model scales 2025 unit costs. The dataset is synthetic and covers one event, so the cost multipliers are judgement, not estimates from data.
- Several external facts are press or vendor figures, flagged as such in section 5.1.

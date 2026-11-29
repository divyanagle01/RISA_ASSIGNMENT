"""CampusFest 2027 (Bengaluru) attendee model. Every 2025 input is a fact computed from the
dataset by analysis/truth.py; every 2027 lever is an assumption and is labelled as one.
Run: python3 analysis/model.py"""
# 2025 facts per channel: spend, identified, registered, verified attendees, landing sessions, impressions
F = {
 'College Partnerships': (31000, 500, 450, 385, 5246, 150205),
 'Campus Ambassadors':   (42000, 600, 520, 390, 3685, 136929),
 'Student Referrals':    (19000, 410, 350, 275, 2575, 72438),
 'Community Groups':     (16000, 250, 200, 165, 1898, 65682),
 'Organic Search':       (14000, 290, 250, 195, 1893, 68402),
 'Paid Social':          (93000, 960, 680, 340, 5282, 325693),
 'Creator Partners':     (59000, 490, 350, 175, 4066, 209666),
}
PEER = ['College Partnerships', 'Campus Ambassadors', 'Student Referrals', 'Community Groups', 'Organic Search']
WALKIN = 125 / 1925          # 2025 fact: walk-ins per registered attendee
PEAK_DAY = 1430 / 2050       # 2025 fact: busiest day as a share of unique attendees
BUDGET = {  # decision: Rs 7.5 lakh
 'College Partnerships': 190000, 'Campus Ambassadors': 190000, 'Student Referrals': 110000,
 'Community Groups': 60000, 'Organic Search': 40000, 'Paid Social': 50000, 'Creator Partners': 30000,
}
SHOWUP_OPS, RESERVE = 40000, 40000
assert sum(BUDGET.values()) + SHOWUP_OPS + RESERVE == 750000

def case(peer_cost_mult, show_lift, deploy_reserve):
    rows, tot = [], dict(att=0, reg=0, idn=0, ses=0, imp=0, spend=0)
    for ch, b in BUDGET.items():
        sp, idn, reg, att, ses, imp = F[ch]
        cpa25 = sp / att
        m = peer_cost_mult if ch in PEER else 1.0
        if deploy_reserve and ch == 'Student Referrals': b = b + RESERVE
        a = b / (cpa25 * m)                 # attendees before the show-up lift
        r = a / (att / reg)                 # registrations needed at the channel's 2025 show rate
        a = a * (1 + show_lift)             # show-up engine converts more of the same registrations
        i = r / (reg / idn); s = r * ses / reg; im = r * imp / reg
        rows.append((ch, b, cpa25, cpa25 * m, a, r, i))
        tot['att'] += a; tot['reg'] += r; tot['idn'] += i; tot['ses'] += s; tot['imp'] += im; tot['spend'] += b
    walk = tot['att'] * WALKIN
    return rows, tot, walk

def show(name, *args):
    rows, t, walk = case(*args)
    total = t['att'] + walk
    spend = t['spend'] + SHOWUP_OPS
    print(f'\n== {name} ==')
    for ch, b, c25, c27, a, r, i in rows:
        print(f'{ch:22s} budget {b:7,.0f}  2025 Rs/att {c25:6.1f}  plan Rs/att {c27:6.1f}  attendees {a:7.0f}  regs {r:7.0f}  x2025 {a / F[ch][3]:.1f}')
    print(f'registered attendees {t["att"]:.0f} + walk-ins {walk:.0f} = TOTAL {total:.0f}')
    print(f'funnel: impressions {t["imp"]:,.0f} -> sessions {t["ses"]:,.0f} -> identified {t["idn"]:,.0f} -> registrations {t["reg"]:,.0f} -> attendees {total:,.0f}')
    print(f'reg->att {t["att"] / t["reg"]:.3f}; spend used {spend:,.0f}; Rs/attendee {spend / total:.1f}; peak day {total * PEAK_DAY:,.0f}; x2025 {total / 2050:.2f}')
    return total, t

peer25 = sum(F[c][0] for c in PEER), sum(F[c][3] for c in PEER), sum(F[c][2] for c in PEER)
cold25 = F['Paid Social'][0] + F['Creator Partners'][0], F['Paid Social'][3] + F['Creator Partners'][3], F['Paid Social'][2] + F['Creator Partners'][2]
print('2025 peer-led: spend %d attendees %d Rs/att %.1f show %.3f' % (peer25[0], peer25[1], peer25[0] / peer25[1], peer25[1] / peer25[2]))
print('2025 paid+creator: spend %d attendees %d Rs/att %.1f show %.3f; spend share %.3f; attendee share %.3f' % (cold25[0], cold25[1], cold25[0] / cold25[1], cold25[1] / cold25[2], cold25[0] / 274000, cold25[1] / 2050))
print('2025 if all Rs 2.74L had bought attendees at the peer-led rate: %.0f' % (274000 / (peer25[0] / peer25[1])))
base, tb = show('BASE: peer costs +25%, no show-up lift, reserve unspent', 1.25, 0.0, False)
down, _ = show('DOWNSIDE: peer costs +50%', 1.5, 0.0, False)
stretch, ts = show('STRETCH: peer costs flat, show-up lift +8%, reserve into referrals', 1.0, 0.08, True)
print('\nshow-up engine alone on base registrations: +%.0f attendees for Rs 40,000 = Rs %.0f each' % (tb['att'] * 0.08 * (1 + WALKIN), 40000 / (tb['att'] * 0.08 * (1 + WALKIN))))
print('partner-campus penetration needed (base): %.1f%% of 150,000 students' % (100 * tb['reg'] / 150000))
print('TAM estimate: 1,106 colleges x (2,436,540 / 4,430 = %.0f students per college) = %.0f' % (2436540 / 4430, 1106 * 2436540 / 4430))

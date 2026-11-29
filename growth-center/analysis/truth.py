import sys, collections, json, datetime
sys.path.insert(0, sys.argv[2])
from xl import load
C=collections.Counter
d=load(sys.argv[1])
def tbl(name):
    rows=[r for r in d[name] if r and any(x is not None for x in r)]
    h=rows[0]; return [dict(zip(h,r+[None]*(len(h)-len(r)))) for r in rows[1:]]
def dedupe(rows,key):
    seen={};dups=0;conflict=0
    for r in rows:
        k=r[key]
        if k in seen:
            dups+=1
            if seen[k]!=r: conflict+=1
        else: seen[k]=r
    print(f'  dedupe {key}: {len(rows)} -> {len(seen)} (dups {dups}, non-identical {conflict})')
    return list(seen.values())
def dstr(s): return (datetime.date(1899,12,30)+datetime.timedelta(days=int(s))).isoformat()
daily=dedupe(tbl('Daily Marketing'),'activity_id')
people=dedupe(tbl('People'),'person_id')
inter=dedupe(tbl('Interest and Engagement'),'interaction_id')
regs=dedupe(tbl('Registrations'),'registration_id')
hist=dedupe(tbl('Registration History'),'history_id')
chk=dedupe(tbl('Check-ins'),'event_id')
P={p['person_id']:p for p in people}
ext={k for k,p in P.items() if p['person_type']=='external'}
print('person types',C(p['person_type'] for p in people))
print('type x first_touch',C((p['person_type'],p['first_touch_source']) for p in people))
print('reg person types',C(P[r['person_id']]['person_type'] for r in regs))
print('regs per person max',max(C(r['person_id'] for r in regs).values()))
print('reg campaign != person first campaign',sum(1 for r in regs if r['campaign_id']!=P[r['person_id']]['first_campaign_id']))
print('chk person missing from people',sum(1 for c in chk if c['person_id'] not in P))
print('chk person types',C(P[c['person_id']]['person_type'] for c in chk))
print('chk result x verif',C((c['result'],c['verification']) for c in chk))
R={r['registration_id']:r for r in regs}
print('chk campaign != reg campaign',sum(1 for c in chk if c['registration_id'] and c['campaign_id']!=R[c['registration_id']]['campaign_id']))
print('chk no reg: person types/first touch',C((P[c['person_id']]['person_type'],P[c['person_id']]['first_touch_source']) for c in chk if not c['registration_id']))
print('chk w/o reg_id but person has reg',sum(1 for c in chk if not c['registration_id'] and any(r['person_id']==c['person_id'] for r in regs)))
print('spend by platform',C()); sp=C()
for a in daily: sp[a['platform']]+=a['marketing_spend_inr']
print(dict(sp)); print('negative spend rows',[(a['activity_id'],dstr(a['activity_date']),a['campaign_name'],a['marketing_spend_inr'],a['platform']) for a in daily if a['marketing_spend_inr']<0 or a['platform']=='marketing ledger adjustment'])
print('daily date range',dstr(min(a['activity_date'] for a in daily)),dstr(max(a['activity_date'] for a in daily)))
print('rows after event end',sum(1 for a in daily if a['activity_date']>45760),'spend after',sum(a['marketing_spend_inr'] for a in daily if a['activity_date']>45760))
def snapshot(asof):  # asof = serial day; include everything < asof+1
    lim=asof+1
    out={}
    idp={k for k in ext if P[k]['first_seen_at']<lim}
    regp={r['person_id'] for r in regs if r['registered_at']<lim and r['person_id'] in ext}
    latest={}
    for h in hist:
        if h['effective_at']<lim:
            k=h['registration_id']
            if k not in latest or h['effective_at']>latest[k]['effective_at'] or (h['effective_at']==latest[k]['effective_at'] and h['history_id']>latest[k]['history_id']): latest[k]=h
    st=C(h['status'] for h in latest.values() if h['person_id'] in ext)
    att={c['person_id'] for c in chk if c['occurred_at']<lim and c['result']=='admitted' and c['verification']=='verified' and c['person_id'] in ext}
    spend=sum(a['marketing_spend_inr'] for a in daily if a['activity_date']<lim)
    tg=[t for t in tbl('Targets') if t['effective_at']<lim][-1]
    out=dict(asof=dstr(asof),identified=len(idp),registered=len(regp),status=dict(st),attended=len(att),spend=spend,target=tg['target_version'],
             impressions=sum(a['impressions'] for a in daily if a['activity_date']<lim),clicks=sum(a['clicks'] for a in daily if a['activity_date']<lim),
             sessions=sum(a['landing_page_sessions'] for a in daily if a['activity_date']<lim),starts=sum(a['registration_starts'] for a in daily if a['activity_date']<lim),reach=sum(a['reported_reach'] for a in daily if a['activity_date']<lim))
    return out,latest,att
for dd in ['2025-02-15','2025-03-15','2025-03-31','2025-04-11','2025-04-12','2025-04-13','2025-04-20']:
    s=(datetime.date.fromisoformat(dd)-datetime.date(1899,12,30)).days
    print(snapshot(s)[0])
fin,latest,att=snapshot(45767)
# tie check in history
ties=C((h['registration_id'],h['effective_at']) for h in hist); print('history ties same reg+time',sum(1 for v in ties.values() if v>1))
# per campaign
print('\nPER CAMPAIGN (final)')
camps={c['campaign_id']:c['campaign_name'] for c in tbl('Campaigns')}
latest_by_person={h['person_id']:h['status'] for h in latest.values()}
regc={r['person_id']:r['campaign_id'] for r in regs}
rows=[]
for cid,nm in list(camps.items())+[(None,'(no campaign)')]:
    dm=[a for a in daily if a['campaign_id']==cid]
    idn=sum(1 for k in ext if P[k]['first_campaign_id']==cid)
    rg=sum(1 for r in regs if r['campaign_id']==cid and r['person_id'] in ext)
    conf=sum(1 for p,s in latest_by_person.items() if s=='confirmed' and regc[p]==cid and p in ext)
    at_first=sum(1 for p in att if P[p]['first_campaign_id']==cid)
    at_reg=sum(1 for p in att if regc.get(p)==cid) if cid else sum(1 for p in att if p not in regc)
    conf_att=sum(1 for p in att if regc.get(p)==cid and latest_by_person.get(p)=='confirmed') if cid else 0
    spend=sum(a['marketing_spend_inr'] for a in dm)
    rows.append((nm,sum(a['impressions'] for a in dm),sum(a['reported_reach'] for a in dm),sum(a['clicks'] for a in dm),sum(a['landing_page_sessions'] for a in dm),sum(a['registration_starts'] for a in dm),spend,idn,rg,conf,at_first,at_reg,conf_att))
print('name,impr,reach,clicks,sessions,starts,spend,identified,registered,confirmed,att(first-touch),att(reg campaign),confirmed&attended')
for r in rows: print(r, 'CPA %.0f'%(r[6]/r[11]) if r[11] and r[6] else '', 'reg->att %.1f%%'%(100*r[11]/r[8]) if r[8] else '', 'id->reg %.1f%%'%(100*r[8]/r[7]) if r[7] else '')
print('totals',[sum(r[i] for r in rows) for i in range(1,13)])
# show rate by final status
print('\nshow rate by latest status (external registrants)')
for s in ['confirmed','interested','waitlisted','cancelled']:
    ps=[p for p,x in latest_by_person.items() if x==s and p in ext]; print(s,len(ps),sum(1 for p in ps if p in att),'%.1f%%'%(100*sum(1 for p in ps if p in att)/max(1,len(ps))))
print('attendees without registration',sum(1 for p in att if p not in regc), C(P[p]['first_touch_source'] for p in att if p not in regc))
print('external people never registered',len(ext)-len({r['person_id'] for r in regs if r['person_id'] in ext}))
# days
d1={c['person_id'] for c in chk if c['occurred_at']<45760 and c['result']=='admitted' and c['verification']=='verified' and c['person_id'] in ext}
d2={c['person_id'] for c in chk if c['occurred_at']>=45760 and c['result']=='admitted' and c['verification']=='verified' and c['person_id'] in ext}
print('day1',len(d1),'day2',len(d2),'both',len(d1&d2),'union',len(d1|d2))
print('admitted verified rows',sum(1 for c in chk if c['result']=='admitted' and c['verification']=='verified'),'non-external admitted persons',len({c['person_id'] for c in chk if c['result']=='admitted' and c['verification']=='verified' and c['person_id'] not in ext}))
print('persons only denied/pending/unverified',len({c['person_id'] for c in chk if c['person_id'] in ext}-att))
print('source',C(c['source'] for c in chk))
# lead time vs show
buck=C();bs=C()
for r in regs:
    if r['person_id'] not in ext: continue
    lt=45759-int(r['registered_at']); b='0-7d' if lt<=7 else '8-21d' if lt<=21 else '22-45d' if lt<=45 else '46d+'
    buck[b]+=1; bs[b]+= r['person_id'] in att
print('lead time buckets reg->show',{b:(buck[b],bs[b],round(100*bs[b]/buck[b],1)) for b in buck})
# engagement vs show
ev=collections.defaultdict(set)
for i in inter: ev[i['event_type']].add(i['person_id'])
print('interaction person coverage',{k:len(v) for k,v in ev.items()})
for k,v in ev.items():
    rp=[p for p in v if p in regc and p in ext]; print(' ',k,'people',len(v),'registered',len(rp),'%.1f%%'%(100*len(rp)/len(v)),'attended',sum(1 for p in v if p in att),'show among registered %.1f%%'%(100*sum(1 for p in rp if p in att)/max(1,len(rp))))
print('interaction after opt-out (email sent after opted_out)?')
oo={}
for i in inter:
    if i['event_type']=='opted_out': oo[i['person_id']]=min(oo.get(i['person_id'],9e9),i['occurred_at'])
print('  emails sent after optout',sum(1 for i in inter if i['event_type']=='nurture_email_sent' and i['person_id'] in oo and i['occurred_at']>oo[i['person_id']]), C(i['campaign_name'] for i in inter if i['event_type']=='opted_out'))
# weekly regs
wk=C()
for r in regs: wk[(int(r['registered_at'])-45672)//7]+=1
print('weekly regs',[wk[i] for i in range(13)])
ws=C()
for a in daily: ws[(int(a['activity_date'])-45672)//7]+=a['marketing_spend_inr']
print('weekly spend',[ws[i] for i in range(14)])
print('first_seen == reg date share', sum(1 for r in regs if int(P[r['person_id']]['first_seen_at'])==int(r['registered_at']))/len(regs))
import statistics
print('median days first_seen->reg',statistics.median(r['registered_at']-P[r['person_id']]['first_seen_at'] for r in regs))
print('owners',C((p['owner_id'],p['owner_name']) for p in people))
print('camp owner', [(c['campaign_id'],c['owner_id'],dstr(c['planned_start_at'])) for c in tbl('Campaigns')])

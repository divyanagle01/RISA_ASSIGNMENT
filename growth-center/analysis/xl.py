import zipfile, re, sys, json
import xml.etree.ElementTree as ET
NS={'m':'http://schemas.openxmlformats.org/spreadsheetml/2006/main','r':'http://schemas.openxmlformats.org/officeDocument/2006/relationships'}
def col(ref):
    s=re.match(r'[A-Z]+',ref).group(0); n=0
    for c in s: n=n*26+ord(c)-64
    return n-1
def load(p):
    z=zipfile.ZipFile(p)
    ss=[]
    if 'xl/sharedStrings.xml' in z.namelist():
        for si in ET.fromstring(z.read('xl/sharedStrings.xml')).findall('m:si',NS):
            ss.append(''.join(t.text or '' for t in si.iter('{%s}t'%NS['m'])))
    wb=ET.fromstring(z.read('xl/workbook.xml'))
    rels={r.get('Id'):r.get('Target') for r in ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))}
    out={}
    for s in wb.find('m:sheets',NS):
        t=rels[s.get('{%s}id'%NS['r'])]
        t=t.lstrip('/'); t=t if t.startswith('xl/') else 'xl/'+t
        rows=[]
        for r in ET.fromstring(z.read(t)).iter('{%s}row'%NS['m']):
            row=[]
            for c in r.findall('m:c',NS):
                i=col(c.get('r')); 
                while len(row)<=i: row.append(None)
                v=c.find('m:v',NS); ty=c.get('t')
                if ty=='inlineStr': val=''.join(x.text or '' for x in c.iter('{%s}t'%NS['m']))
                elif v is None: val=None
                elif ty=='s': val=ss[int(v.text)]
                elif ty in('str','b','e'): val=v.text
                else:
                    f=float(v.text); val=int(f) if f==int(f) else f
                row[i]=val
            rows.append(row)
        out[s.get('name')]=rows
    return out
if __name__=='__main__':
    for p in sys.argv[1:]:
        d=load(p); print('=====',p)
        for k,rows in d.items():
            print('--- sheet',k,len(rows))
            for r in rows[:int(__import__('os').environ.get('N','15'))]: print(r)

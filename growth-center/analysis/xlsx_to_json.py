"""Lossless cell-value copy of the data sheets in the attendee workbook, as JSON the app can fetch.
Usage: python3 analysis/xlsx_to_json.py data/attendee.xlsx data/attendee.json"""
import sys, json, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from xl import load
SKIP = {'Read me', 'Field guide'}
out = {}
for name, rows in load(sys.argv[1]).items():
    if name in SKIP: continue
    rows = [r for r in rows if r and any(x is not None for x in r)]
    cols = rows[0]
    out[name] = {'columns': cols, 'rows': [r + [None] * (len(cols) - len(r)) for r in rows[1:]]}
json.dump(out, open(sys.argv[2], 'w'), separators=(',', ':'), ensure_ascii=False)
print({k: len(v['rows']) for k, v in out.items()})

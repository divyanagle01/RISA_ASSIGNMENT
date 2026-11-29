#!/bin/sh
# Wraps app.html (written as a page body) into a standalone site/ folder that any static host can serve.
set -e
cd "$(dirname "$0")"
rm -rf site && mkdir -p site/data site/api
{ printf '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>body{margin:0}[hidden]{display:none!important}img{max-width:100%%}</style></head><body>\n'; cat app.html; printf '</body></html>\n'; } > site/index.html
cp engine.js app.js site/ && cp data/attendee.json data/attendee.xlsx site/data/ && cp api/gemini.js site/api/
echo "built site/"

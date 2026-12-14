# Datasets

`/datasets` searches every source at once (`lib/datasets`): World Bank Data360, the IMF, Ghana Open Data, Kaggle,
Hugging Face, Zenodo, Harvard Dataverse, Figshare, DataCite and Data.gov. Ids look like `source:key`.

## Economic and social indicators

- **World Bank Data360** (`worldbank:WB_WDI/…`) and the **IMF World Economic Outlook** (`imf:WEO/NGDP_RPCH`) are
  indicators with yearly values for every country. Their pages chart them (`/api/datasets/series`), starting with
  the student's own country (from their school; `/api/auth/me` returns `country`).
- **IMF** (`lib/datasets/imf.js`) uses the IMF's public SDMX 3.0 API at `api.imf.org` (no key). Search covers the
  ~145 WEO indicators and the IMF's ~110 current datasets (CPI, balance of payments, government finance…; dated
  "vintage" snapshots are left out), with everyday words mapped to the IMF's names ("inflation" → CPI percent
  change, "economic growth" → real GDP percent change). WEO projections beyond the current year are left out.
- The WTO's API needs a subscription key, and the IMF already covers trade (exports, imports, current account),
  so the WTO isn't connected. Ghana Statistical Service's StatsBank didn't respond and the Bank of Ghana has no API.

## Ghana Open Data

The Ghana Open Data Initiative (`data.gov.gh`) is slow (its catalogue takes about a minute to download) and last
changed in 2020, so `scripts/ghana-catalog.mjs` saves it:

- `lib/datasets/ghana-catalog.js`: the catalogue, searched in memory (`lib/datasets/ghana.js`, `match.js`).
- Every file link is checked; files the portal no longer has (it redirects them to its search page) are dropped,
  and datasets left with no files are left out (161 of 233 remain).
- Every CSV is downloaded and cleaned into a table (`lib/datasets/table.js`): title and note rows, headers over
  several rows, years written as a data row, blank rows and empty columns, numbers like `" 21,293.74 "`, `30.25%`
  or `(1,200)`, Windows-1252 text, row-number and year columns, repeated labels. Tables are saved as static files,
  `src/data/ghana/<dataset>.json` (398 tables across 114 datasets).

Dataset pages chart these straight away, choosing the chart from the table's shape: years across the top (a line
per row), years down the side (a line per column) or categories (bars, largest first, totals left out), with the
full table below. Search results show a first look (a trend line or the four largest items). Run
`node scripts/ghana-catalog.mjs` to refresh everything.

## In Ideas

The research agent's planner knows about the indicator sources and Ghana's open data, and asks for an indicator
query when the topic touches the economy, health, education, energy, agriculture or trade. Indicators reach the
idea writer marked `[yearly figures by country]`, so it can ground a problem in real numbers. On the idea, an
indicator dataset shows the student's country's latest figure, its 10-year change and a trend line; a Ghana Open
Data dataset shows its first look.


## Opening files in the spreadsheet editor

CSV and Excel (.xlsx) files listed on a dataset page open in Kowari's spreadsheet editor with every row, and a Source sheet for citing them. `GET /api/datasets/file?id=…&url=…` fetches the file, but only if it's one of that dataset's own files (`sheetFiles()` in `functions/api/datasets/file.js`), up to 30 MB and 60 files an hour per person. See [sheets.md](sheets.md).

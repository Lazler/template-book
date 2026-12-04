# Template Book

[![CI](https://github.com/Lazler/template-book/actions/workflows/ci.yml/badge.svg)](https://github.com/Lazler/template-book/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Live: <https://lazler.github.io/template-book/>** · [Deutsche Version](README.md)

All EBA reporting templates as one usable book. Browse every reporting framework (FINREP, COREP, AE, Pillar 3, DORA, …),
open any cell to see its data point (metric, dimensions, where each coordinate comes from) and its validation rules in plain
language, in English or German.

The public EBA DPM 2.0 database (MS Access) is exported to Parquet, processed with DuckDB and published as a static site
(GitHub Pages). See the German [README](README.md) for the full feature list and the module overview.

![F 01.01 with cell panel](docs/screenshot-f0101.png)

## Run locally

```bash
sudo apt-get install mdbtools
pip install -r requirements.txt
python pipeline/ci_build.py          # downloads the DPM database, writes web/public/data
cd web && npm install && npm run dev
```

Tests: `python -m unittest discover -s tests`

## Documentation
* Architecture and schema notes: [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md) (German)
* Parquet exports on the [Releases](https://github.com/Lazler/template-book/releases) page: [docs/PARQUET.md](docs/PARQUET.md)
* Which releases and templates are built: [config/dpm.json](config/dpm.json)

## Contributing
See [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) and [SECURITY.md](SECURITY.md).

## Data, licence and disclaimer
The **code** is MIT-licensed. The **data and texts** from the EBA are not covered by that licence and remain subject to the
EBA's terms. This is an independent project, **not an official EBA product**; content (including the plain-language rule
texts) is machine-generated, provided without warranty and is no legal or reporting advice. See [NOTICE.md](NOTICE.md).

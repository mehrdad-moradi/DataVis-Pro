# StatForge Studio — Python Desktop GUI (JMP-Style Statistical Workbench)

A modular PySide6 + Matplotlib + SciPy desktop application for interactive, JMP-style statistical discovery over **Azure Database for PostgreSQL** and **Azure Blob Storage** (CSV, Parquet, JSON, and PostgreSQL `.sql` dumps).

## Features

- **Dual Cloud Connectors (`db_connectors.py`)**
  - **Azure Database for PostgreSQL**: SSL-enabled connection via `psycopg3`, schema/table discovery, safe SQL identifier quoting (`psycopg.sql.Identifier`), and read-only transaction queries.
  - **Azure Blob Storage**: Connects via Container SAS URL or Storage Connection String (`azure-storage-blob`) to browse and load `.csv`, `.parquet`, `.json`, `.ndjson`, and PostgreSQL `pg_dump` `.sql` files directly into Pandas DataFrames.
- **JMP-Style Linked Brushing & Interactive Graph Builder (`graph_builder.py`)**
  - Drag a rectangle (`RectangleSelector`) across any scatter plot to highlight the exact same rows across Distributions, Correlation Matrix, and the Data Table.
  - Supports Scatter + OLS Linear / Quadratic Fit with 95% Confidence Band, Grouped Box Plots, 2D Density Heatmaps, and I-MR Process Control Charts (3-sigma UCL/LCL).
- **Multi-Column Distribution Deck (`distribution_panel.py`)**
  - Click any histogram bar to select matching observations across all linked panels.
  - Displays Quantiles (Min, 10%, Q1, Median, Q3, 90%, Max) and Summary Statistics (Mean, Std Dev, Std Err, 95% CI, Skewness, Kurtosis).
- **Local Data Filter (`data_filter.py`)**
  - Dynamic numeric range filters and categorical checklists that filter every view live.

## Quick Start

```bash
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python main.py
```

## Optional Environment Variables

Copy `.env.example` or set these variables so connection dialogs pre-populate host defaults without hardcoding secrets:

```env
PGHOST=your-server.postgres.database.azure.com
PGPORT=5432
PGDATABASE=telemetry
PGUSER=analyst
PGPASSWORD=
AZURE_STORAGE_CONNECTION_STRING=
AZURE_BLOB_CONTAINER_SAS_URL=
```

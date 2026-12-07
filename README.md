# StatForge Studio

**StatForge Studio** is an interactive, JMP-style statistical discovery workbench with live **Azure Database for PostgreSQL** and **Azure Blob Storage** connectivity. It ships as both a full-stack interactive **Web Workbench** (React + TypeScript + Express) and a standalone **Python Desktop GUI** (`PySide6` + `Matplotlib` + `SciPy` + `psycopg3` + `azure-storage-blob`).

---

## Key Features

- **JMP-Style Linked Brushing & Interactive Graph Builder**
  - Drag a rectangular brush across scatter plots, click histogram bars, or select table rows to highlight the exact same observations across every view simultaneously.
  - Plot modes: **Scatter + Regression Fit** (OLS Linear with 95% confidence band & Quadratic fits + live ANOVA diagnostics), **Grouped Box Plot**, **2D Density Heatmap**, **Individual Control Chart (I-MR with 3σ UCL/LCL)**, and **Parallel Coordinates**.
- **Multi-Column Distribution Deck**
  - Interactive clickable histograms paired with aligned outlier box plots, quantiles (`Min`, `10%`, `Q1`, `Median`, `Q3`, `90%`, `Max`), and summary statistics (`Mean`, `Std Dev`, `Std Err`, `95% CI`, `Skewness`, `Kurtosis`).
- **Multivariate Correlation Discovery**
  - Interactive **Pearson $r$** and **Spearman $\rho$** correlation heatmap with pairwise scatter inspection, ranked driver pairs, and one-click jump into Graph Builder.
- **Local Data Filter**
  - Dynamic numeric min/max range sliders and categorical checklists that filter every visualization and summary table in real time.
- **Data Sources**
  - **Azure Database for PostgreSQL**: Direct SSL-enabled server connection, schema/table browser, and safe read-only table loading.
  - **Azure Blob Storage**: Browse and load `.csv`, `.json`, `.ndjson`, `.parquet` (Python desktop app), and PostgreSQL `pg_dump` `.sql` files (`COPY ... FROM stdin` and `INSERT INTO`) via Container SAS URL or Storage Connection String.
  - **Local File Upload & Built-In Sample Datasets**: Immediate exploration with Semiconductor Wafer Fabrication, Bioreactor Fermentation Kinetics, and Gas Turbine Sensor Telemetry datasets.
- **Built-In Python Source Explorer & Exporter**
  - Inspect every module of the Python desktop GUI inside the **Python Source** tab and download the full project as a `.zip` archive.

---

## Project Structure

```text
.
├── server.ts                       # Express API server (PostgreSQL, Azure Blob, Python source) + Vite middleware
├── src/
│   ├── App.tsx                     # Linked workspace state orchestrator
│   ├── types/dataset.ts            # Dataset, column modeling, filter, and chart types
│   ├── utils/
│   │   ├── statistics.ts           # Pure statistical engine (OLS, quadratic, ANOVA, correlations, I-MR)
│   │   ├── statistics.test.ts      # Node built-in unit tests (node:test)
│   │   ├── parsers.ts              # CSV, JSON/NDJSON, and PostgreSQL .sql dump parsers
│   │   ├── filtering.ts            # Local Data Filter row masking and role defaults
│   │   └── sampleDatasets.ts       # Deterministic scientific & industrial demo datasets
│   └── components/
│       ├── TopBar.tsx              # Primary workspace navigation & Connect Data trigger
│       ├── LocalDataFilterSidebar.tsx
│       ├── GraphBuilderView.tsx
│       ├── DistributionsView.tsx
│       ├── MultivariateView.tsx
│       ├── DataTableView.tsx
│       ├── PythonSourceView.tsx
│       └── ConnectDataModal.tsx
├── python_app/                     # Standalone Python Desktop GUI (PySide6)
│   ├── main.py                     # Desktop application shell & connection dialog
│   ├── db_connectors.py            # Azure PostgreSQL (psycopg3) & Azure Blob Storage connectors
│   ├── stats_engine.py             # SciPy / NumPy statistical & control limit calculations
│   ├── graph_builder.py            # Matplotlib Graph Builder with RectangleSelector brushing
│   ├── distribution_panel.py       # Interactive multi-column histogram & summary deck
│   ├── data_filter.py              # Local Data Filter PySide6 panel
│   ├── requirements.txt            # Python dependencies
│   └── README.md                   # Python desktop setup guide
├── .env.example                    # Optional server-side environment variable template
└── package.json
```

---

## Quick Start

### 1. Run the Web Workbench

**Prerequisites:** Node.js 20+

```bash
# Install dependencies
npm install

# Start development server on http://localhost:3000
npm run dev
```

**Production build & verification:**

```bash
# Type-check
npm run lint

# Run statistical engine & parser unit tests
npx tsx --test src/utils/statistics.test.ts

# Build production bundle
npm run build
```

### 2. Run the Python Desktop GUI

**Prerequisites:** Python 3.10+

```bash
cd python_app
python -m venv .venv
source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python main.py
```

---

## Configuration

Copy `.env.example` to `.env` if you want to pre-configure optional server-side defaults (never commit `.env` with real credentials):

```env
PGHOST=your-server.postgres.database.azure.com
PGPORT=5432
PGDATABASE=your_database
PGUSER=your_username
PGPASSWORD=

AZURE_BLOB_CONTAINER_SAS_URL=
```

---

## Security Practices

- **Read-Only Parameterized SQL**: Both the Express backend (`server.ts`) and Python connector (`python_app/db_connectors.py`) verify requested tables against `information_schema.tables` using parameterized queries, safely quote identifiers, and execute table reads inside read-only transactions with statement timeouts and row limits.
- **Strict Azure Endpoint Validation**: Server-side Azure Blob Storage calls require HTTPS and validate hostnames against official Azure Blob Storage domains (`*.blob.core.windows.net`, `*.blob.core.usgovcloudapi.net`, `*.blob.core.chinacloudapi.cn`) while blocking private, loopback, and metadata addresses.
- **No Hardcoded Secrets**: Database passwords and SAS tokens are supplied at runtime or via server-side environment variables and are never written to disk or logged.

---

## License

Apache-2.0

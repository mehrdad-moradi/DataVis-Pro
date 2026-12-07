import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Client as PgClient } from 'pg';
import { createServer as createViteServer } from 'vite';
import { buildDatasetFromText, inferColumns } from './src/utils/parsers.ts';
import type { DataRow } from './src/types/dataset.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const PYTHON_APP_DIR = path.resolve(__dirname, 'python_app');

const ALLOWED_AZURE_SUFFIXES = [
  '.blob.core.windows.net',
  '.blob.core.usgovcloudapi.net',
  '.blob.core.chinacloudapi.cn',
];

function isPrivateOrMetadataHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower === '::' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  // IPv4 private / loopback / link-local ranges
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  // IPv6 link-local / unique local
  if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
    return true;
  }
  return false;
}

function validatePostgresConfig(body: Record<string, unknown>) {
  const host = String(body.host ?? process.env.PGHOST ?? '').trim();
  const port = Number(body.port ?? process.env.PGPORT ?? 5432);
  const database = String(body.database ?? process.env.PGDATABASE ?? '').trim();
  const user = String(body.user ?? process.env.PGUSER ?? '').trim();
  const password = String(body.password ?? process.env.PGPASSWORD ?? '');
  const ssl = body.ssl !== false;

  if (!host) throw new Error('PostgreSQL host is required.');
  if (!database) throw new Error('Database name is required.');
  if (!user) throw new Error('Database username is required.');
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Port must be an integer between 1 and 65535.');
  }
  if (isPrivateOrMetadataHost(host)) {
    throw new Error(
      'Direct connections to loopback or internal metadata addresses are blocked. Provide a public Azure PostgreSQL hostname (e.g., server.postgres.database.azure.com).'
    );
  }

  return { host, port, database, user, password, ssl };
}

function validateAzureContainerUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid Azure Blob Storage URL format.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Azure Blob Storage URL must use HTTPS.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (isPrivateOrMetadataHost(hostname)) {
    throw new Error('Private or loopback hostnames are not permitted.');
  }

  const isAzureHost = ALLOWED_AZURE_SUFFIXES.some((suffix) => hostname.endsWith(suffix));
  if (!isAzureHost) {
    throw new Error(
      'Host must be a valid Azure Blob Storage endpoint (*.blob.core.windows.net).'
    );
  }

  return parsed;
}

function quotePgIdentifier(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`;
}

function parseAzureListXml(xml: string) {
  const blobs: Array<{
    name: string;
    sizeBytes: number;
    lastModified: string;
    contentType: string;
  }> = [];

  const blobRegex = /<Blob>([\s\S]*?)<\/Blob>/gi;
  let match: RegExpExecArray | null;
  while ((match = blobRegex.exec(xml)) !== null) {
    const block = match[1];
    const nameMatch = /<Name>([\s\S]*?)<\/Name>/i.exec(block);
    const sizeMatch = /<Content-Length>(\d+)<\/Content-Length>/i.exec(block);
    const modMatch = /<Last-Modified>([\s\S]*?)<\/Last-Modified>/i.exec(block);
    const typeMatch = /<Content-Type>([\s\S]*?)<\/Content-Type>/i.exec(block);
    if (nameMatch) {
      blobs.push({
        name: decodeXmlEntities(nameMatch[1].trim()),
        sizeBytes: sizeMatch ? Number(sizeMatch[1]) : 0,
        lastModified: modMatch ? modMatch[1].trim() : '',
        contentType: typeMatch ? typeMatch[1].trim() : 'application/octet-stream',
      });
    }
  }
  return blobs;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

const PYTHON_FILE_METADATA: Record<string, { language: string; summary: string }> = {
  'main.py': {
    language: 'python',
    summary: 'PySide6 desktop GUI application shell with JMP-style linked views, menu bar, and connection dialog.',
  },
  'db_connectors.py': {
    language: 'python',
    summary: 'Azure Database for PostgreSQL (psycopg3) & Azure Blob Storage (azure-storage-blob) connectors supporting tables, CSV, Parquet, JSON, and SQL dumps.',
  },
  'stats_engine.py': {
    language: 'python',
    summary: 'SciPy / Statsmodels statistical engine for summary stats, OLS & polynomial fits, ANOVA, correlations, and I-MR control limits.',
  },
  'graph_builder.py': {
    language: 'python',
    summary: 'Interactive JMP-style Graph Builder canvas with Matplotlib RectangleSelector brushing, hover probes, box plots, and regression CI bands.',
  },
  'distribution_panel.py': {
    language: 'python',
    summary: 'Multi-column Distribution deck with interactive clickable histograms, outlier box plots, and quantile tables.',
  },
  'data_filter.py': {
    language: 'python',
    summary: 'JMP-style Local Data Filter sidebar with dual range sliders and category checklists wired to linked selection state.',
  },
  'requirements.txt': {
    language: 'text',
    summary: 'Pinned Python package dependencies for PySide6, PostgreSQL, Azure Blob Storage, Pandas, SciPy, and Matplotlib.',
  },
  'README.md': {
    language: 'markdown',
    summary: 'Setup, environment configuration, and launch instructions for running the Python desktop application locally.',
  },
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // 1. PostgreSQL: Test connection & list tables
  app.post('/api/postgres/tables', async (req, res) => {
    let client: PgClient | null = null;
    try {
      const cfg = validatePostgresConfig(req.body ?? {});
      client = new PgClient({
        host: cfg.host,
        port: cfg.port,
        database: cfg.database,
        user: cfg.user,
        password: cfg.password,
        ssl: cfg.ssl ? { rejectUnauthorized: false } : false,
        connectionTimeoutMillis: 8000,
        query_timeout: 10000,
      });

      await client.connect();
      const result = await client.query<{
        table_schema: string;
        table_name: string;
        estimated_rows: string;
      }>(
        `
        SELECT
          t.table_schema,
          t.table_name,
          COALESCE(c.reltuples::bigint, 0)::text AS estimated_rows
        FROM information_schema.tables t
        LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = t.table_schema
        LEFT JOIN pg_catalog.pg_class c ON c.relname = t.table_name AND c.relnamespace = n.oid
        WHERE t.table_type IN ('BASE TABLE', 'VIEW')
          AND t.table_schema NOT IN ('pg_catalog', 'information_schema')
        ORDER BY t.table_schema, t.table_name
        LIMIT 200
        `
      );

      res.json({
        ok: true,
        tables: result.rows.map((r) => ({
          schema: r.table_schema,
          name: r.table_name,
          estimatedRows: Math.max(0, Number(r.estimated_rows) || 0),
        })),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to connect to PostgreSQL.';
      res.status(400).json({ ok: false, error: message });
    } finally {
      if (client) {
        await client.end().catch(() => {});
      }
    }
  });

  // 2. PostgreSQL: Load table rows safely in a read-only transaction
  app.post('/api/postgres/load', async (req, res) => {
    let client: PgClient | null = null;
    try {
      const body = req.body ?? {};
      const cfg = validatePostgresConfig(body);
      const schema = String(body.schema ?? 'public').trim();
      const table = String(body.table ?? '').trim();
      const limit = Math.max(10, Math.min(5000, Number(body.limit) || 1000));

      if (!table) {
        res.status(400).json({ ok: false, error: 'Table name is required.' });
        return;
      }

      client = new PgClient({
        host: cfg.host,
        port: cfg.port,
        database: cfg.database,
        user: cfg.user,
        password: cfg.password,
        ssl: cfg.ssl ? { rejectUnauthorized: false } : false,
        connectionTimeoutMillis: 8000,
        query_timeout: 12000,
      });

      await client.connect();

      // Verify schema + table exist via parameterized lookup (prevents SQL injection on identifiers)
      const exists = await client.query(
        `
        SELECT table_schema, table_name
        FROM information_schema.tables
        WHERE table_schema = $1
          AND table_name = $2
          AND table_type IN ('BASE TABLE', 'VIEW')
          AND table_schema NOT IN ('pg_catalog', 'information_schema')
        LIMIT 1
        `,
        [schema, table]
      );

      if (exists.rows.length === 0) {
        res.status(404).json({ ok: false, error: `Table "${schema}.${table}" not found.` });
        return;
      }

      const verifiedSchema = exists.rows[0].table_schema as string;
      const verifiedTable = exists.rows[0].table_name as string;

      await client.query('BEGIN TRANSACTION READ ONLY');
      await client.query("SET LOCAL statement_timeout = '10000'");
      const queryText = `SELECT * FROM ${quotePgIdentifier(verifiedSchema)}.${quotePgIdentifier(verifiedTable)} LIMIT $1`;
      const dataResult = await client.query(queryText, [limit]);
      await client.query('COMMIT');

      const rows: DataRow[] = dataResult.rows.map((r) => {
        const clean: DataRow = {};
        for (const [k, v] of Object.entries(r)) {
          if (v === null || v === undefined) {
            clean[k] = null;
          } else if (typeof v === 'number' || typeof v === 'string') {
            clean[k] = v;
          } else if (v instanceof Date) {
            clean[k] = v.toISOString();
          } else if (typeof v === 'boolean') {
            clean[k] = v ? 'true' : 'false';
          } else {
            clean[k] = JSON.stringify(v);
          }
        }
        return clean;
      });

      const columnNames = dataResult.fields.map((f) => f.name);
      const columns = inferColumns(rows, columnNames);

      res.json({
        ok: true,
        dataset: {
          id: `pg_${verifiedSchema}_${verifiedTable}_${Date.now()}`,
          name: `${verifiedSchema}.${verifiedTable}`,
          sourceLabel: `PostgreSQL · ${cfg.host}/${cfg.database}`,
          sourceType: 'postgres',
          description: `Loaded ${rows.length} rows from PostgreSQL table ${verifiedSchema}.${verifiedTable}.`,
          columns,
          rows,
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load PostgreSQL table.';
      res.status(400).json({ ok: false, error: message });
    } finally {
      if (client) {
        await client.end().catch(() => {});
      }
    }
  });

  // 3. Azure Blob Storage: List blobs in a container via SAS URL
  app.post('/api/azure/list', async (req, res) => {
    try {
      const rawUrl = String(req.body?.containerSasUrl ?? process.env.AZURE_BLOB_CONTAINER_SAS_URL ?? '').trim();
      if (!rawUrl) {
        res.status(400).json({ ok: false, error: 'Azure Blob Container SAS URL is required.' });
        return;
      }

      const parsed = validateAzureContainerUrl(rawUrl);
      const listUrl = new URL(parsed.toString());
      listUrl.searchParams.set('restype', 'container');
      listUrl.searchParams.set('comp', 'list');
      if (typeof req.body?.prefix === 'string' && req.body.prefix.trim()) {
        listUrl.searchParams.set('prefix', req.body.prefix.trim());
      }

      const response = await fetch(listUrl.toString(), {
        method: 'GET',
        headers: { 'x-ms-version': '2021-08-06' },
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        res.status(400).json({
          ok: false,
          error: `Azure Blob Storage returned HTTP ${response.status}. Verify container permissions (List + Read) and SAS expiry.`,
        });
        return;
      }

      const xml = await response.text();
      const blobs = parseAzureListXml(xml);
      res.json({ ok: true, blobs });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to list Azure Blob container.';
      res.status(400).json({ ok: false, error: message });
    }
  });

  // 4. Azure Blob Storage: Download and parse a CSV, JSON, or PostgreSQL .sql dump blob
  app.post('/api/azure/load', async (req, res) => {
    try {
      const rawUrl = String(req.body?.containerSasUrl ?? process.env.AZURE_BLOB_CONTAINER_SAS_URL ?? '').trim();
      const blobName = String(req.body?.blobName ?? '').trim();

      if (!rawUrl || !blobName) {
        res.status(400).json({ ok: false, error: 'Both container SAS URL and blob name are required.' });
        return;
      }
      if (blobName.includes('..') || blobName.startsWith('/') || blobName.includes('\\')) {
        res.status(400).json({ ok: false, error: 'Invalid blob name.' });
        return;
      }

      const parsed = validateAzureContainerUrl(rawUrl);
      const basePath = parsed.pathname.replace(/\/$/, '');
      const encodedBlob = blobName
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/');
      const blobUrl = new URL(parsed.origin);
      blobUrl.pathname = `${basePath}/${encodedBlob}`;
      blobUrl.search = parsed.search;

      const response = await fetch(blobUrl.toString(), {
        method: 'GET',
        headers: { 'x-ms-version': '2021-08-06' },
        signal: AbortSignal.timeout(15000),
      });

      if (!response.ok) {
        res.status(400).json({
          ok: false,
          error: `Failed to read blob "${blobName}" (HTTP ${response.status}).`,
        });
        return;
      }

      const contentLength = Number(response.headers.get('content-length') || 0);
      if (contentLength > 15 * 1024 * 1024) {
        res.status(413).json({
          ok: false,
          error: 'Blob exceeds the 15 MB interactive preview limit. Use the Python desktop app for larger datasets.',
        });
        return;
      }

      const text = await response.text();
      if (text.length > 15 * 1024 * 1024) {
        res.status(413).json({
          ok: false,
          error: 'Blob exceeds the 15 MB interactive preview limit.',
        });
        return;
      }

      const dataset = buildDatasetFromText(
        blobName,
        text,
        'azure_blob',
        `Azure Blob · ${parsed.hostname}${basePath}`
      );
      res.json({ ok: true, dataset });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load blob dataset.';
      res.status(400).json({ ok: false, error: message });
    }
  });

  // 5. Python GUI Desktop Source Code API
  app.get('/api/python-source', (_req, res) => {
    try {
      const orderedFiles = Object.keys(PYTHON_FILE_METADATA);
      const files = orderedFiles
        .map((filename) => {
          const resolvedPath = path.resolve(PYTHON_APP_DIR, filename);
          if (!resolvedPath.startsWith(PYTHON_APP_DIR + path.sep)) return null;
          if (!fs.existsSync(resolvedPath)) return null;
          const content = fs.readFileSync(resolvedPath, 'utf-8');
          const meta = PYTHON_FILE_METADATA[filename];
          return {
            filename,
            path: `python_app/${filename}`,
            language: meta.language,
            summary: meta.summary,
            content,
            lines: content.split('\n').length,
          };
        })
        .filter((f): f is NonNullable<typeof f> => f !== null);

      res.json({ ok: true, files });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to read Python source files.';
      res.status(500).json({ ok: false, error: message });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StatForge Studio server listening on http://localhost:${PORT}`);
  });
}

startServer();

import type { ColumnSpec, DataRow, Dataset, ModelingType } from '../types/dataset';

export function inferColumns(rows: DataRow[], explicitOrder?: string[]): ColumnSpec[] {
  if (rows.length === 0) return [];
  const keys = explicitOrder && explicitOrder.length > 0 ? explicitOrder : Object.keys(rows[0]);

  return keys.map((name) => {
    let nullCount = 0;
    let numericCount = 0;
    let nonNullCount = 0;
    const uniqueValues = new Set<string>();

    for (const row of rows) {
      const val = row[name];
      if (val === null || val === undefined || val === '') {
        nullCount++;
        continue;
      }
      nonNullCount++;
      uniqueValues.add(String(val));
      if (typeof val === 'number' && Number.isFinite(val)) {
        numericCount++;
      } else if (typeof val === 'string' && val.trim() !== '' && Number.isFinite(Number(val))) {
        numericCount++;
      }
    }

    let modelingType: ModelingType = 'nominal';
    if (nonNullCount > 0 && numericCount / nonNullCount >= 0.9) {
      // Treat ID-like low-cardinality or string-like numbers carefully
      const lower = name.toLowerCase();
      if (lower.endsWith('_id') || lower === 'id') {
        modelingType = 'nominal';
      } else if (uniqueValues.size <= 5 && nonNullCount > 20) {
        modelingType = 'ordinal';
      } else {
        modelingType = 'continuous';
      }
    }

    // Coerce numeric strings to numbers for continuous columns
    if (modelingType === 'continuous') {
      for (const row of rows) {
        const val = row[name];
        if (typeof val === 'string' && val.trim() !== '' && Number.isFinite(Number(val))) {
          row[name] = Number(val);
        }
      }
    }

    return {
      name,
      modelingType,
      nullCount,
      uniqueCount: uniqueValues.size,
    };
  });
}

export function parseCsvText(csvText: string): { columns: ColumnSpec[]; rows: DataRow[] } {
  const lines = parseCsvLines(csvText.replace(/^\uFEFF/, ''));
  if (lines.length < 2) {
    throw new Error('CSV file must contain a header row and at least one data row.');
  }

  const headers = lines[0].map((h, idx) => h.trim() || `Column_${idx + 1}`);
  const rows: DataRow[] = [];

  for (let r = 1; r < lines.length; r++) {
    const cells = lines[r];
    if (cells.length === 1 && cells[0].trim() === '') continue;
    const row: DataRow = {};
    for (let c = 0; c < headers.length; c++) {
      const raw = (cells[c] ?? '').trim();
      if (raw === '' || raw.toUpperCase() === 'NULL' || raw.toUpperCase() === 'NA') {
        row[headers[c]] = null;
      } else {
        const num = Number(raw);
        row[headers[c]] = Number.isFinite(num) && !/^0\d+/.test(raw) ? num : raw;
      }
    }
    rows.push(row);
  }

  const columns = inferColumns(rows, headers);
  return { columns, rows };
}

function parseCsvLines(text: string): string[][] {
  const result: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      result.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      result.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    result.push(row);
  }
  return result;
}

export function parseJsonOrNdjson(text: string): { columns: ColumnSpec[]; rows: DataRow[] } {
  const trimmed = text.trim();
  let parsed: unknown;
  if (trimmed.startsWith('[')) {
    parsed = JSON.parse(trimmed);
  } else {
    // Try NDJSON
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length > 1) {
      parsed = lines.map((l) => JSON.parse(l));
    } else {
      const obj = JSON.parse(trimmed);
      parsed = Array.isArray(obj) ? obj : Array.isArray(obj.rows) ? obj.rows : [obj];
    }
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('JSON dataset must contain a non-empty array of row objects.');
  }

  const rows: DataRow[] = parsed
    .filter((item): item is Record<string, unknown> => item !== null && typeof item === 'object')
    .map((item) => {
      const clean: DataRow = {};
      for (const [k, v] of Object.entries(item)) {
        if (v === null || v === undefined) {
          clean[k] = null;
        } else if (typeof v === 'number' || typeof v === 'string') {
          clean[k] = v;
        } else if (typeof v === 'boolean') {
          clean[k] = v ? 'true' : 'false';
        } else {
          clean[k] = JSON.stringify(v);
        }
      }
      return clean;
    });

  const columns = inferColumns(rows);
  return { columns, rows };
}

/**
 * Parses PostgreSQL pg_dump SQL files containing COPY ... FROM stdin; or INSERT INTO ... VALUES (...);
 */
export function parsePostgresSqlDump(sqlText: string): {
  tableName: string;
  columns: ColumnSpec[];
  rows: DataRow[];
} {
  // 1. Check for COPY schema.table (col1, col2) FROM stdin;
  const copyRegex =
    /COPY\s+([^\s(]+)\s*\(([^)]+)\)\s+FROM\s+stdin;\s*\r?\n([\s\S]*?)\r?\n\\\./i;
  const copyMatch = sqlText.match(copyRegex);
  if (copyMatch) {
    const tableName = copyMatch[1].replace(/"/g, '');
    const headers = copyMatch[2].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
    const bodyLines = copyMatch[3].split(/\r?\n/).filter((l) => l.length > 0);
    const rows: DataRow[] = bodyLines.map((line) => {
      const vals = line.split('\t');
      const row: DataRow = {};
      headers.forEach((h, idx) => {
        const raw = vals[idx];
        if (raw === undefined || raw === '\\N') {
          row[h] = null;
        } else {
          const num = Number(raw);
          row[h] = Number.isFinite(num) && raw.trim() !== '' && !/^0\d+/.test(raw) ? num : raw;
        }
      });
      return row;
    });
    return { tableName, columns: inferColumns(rows, headers), rows };
  }

  // 2. Check for INSERT INTO table (col1, col2) VALUES (...), (...);
  const insertRegex =
    /INSERT\s+INTO\s+([^\s(]+)\s*\(([^)]+)\)\s+VALUES\s*([\s\S]*?);/gi;
  let tableName = 'postgres_dump';
  let headers: string[] = [];
  const rows: DataRow[] = [];

  let match: RegExpExecArray | null;
  while ((match = insertRegex.exec(sqlText)) !== null) {
    tableName = match[1].replace(/"/g, '');
    const currentHeaders = match[2].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
    if (headers.length === 0) headers = currentHeaders;
    const tuples = extractSqlTuples(match[3]);
    for (const tuple of tuples) {
      const row: DataRow = {};
      currentHeaders.forEach((h, idx) => {
        const val = tuple[idx];
        row[h] = val === undefined ? null : val;
      });
      rows.push(row);
    }
  }

  if (rows.length === 0) {
    throw new Error(
      'No tabular COPY or INSERT INTO statements were found in this SQL dump file.'
    );
  }

  return { tableName, columns: inferColumns(rows, headers), rows };
}

function extractSqlTuples(valuesBlock: string): Array<Array<string | number | null>> {
  const tuples: Array<Array<string | number | null>> = [];
  let inTuple = false;
  let inString = false;
  let currentVal = '';
  let currentTuple: Array<string | number | null> = [];
  let wasQuoted = false;

  const pushVal = () => {
    const trimmed = currentVal.trim();
    if (!wasQuoted && (trimmed.toUpperCase() === 'NULL' || trimmed === '')) {
      currentTuple.push(null);
    } else if (!wasQuoted && Number.isFinite(Number(trimmed))) {
      currentTuple.push(Number(trimmed));
    } else {
      currentTuple.push(wasQuoted ? currentVal : trimmed);
    }
    currentVal = '';
    wasQuoted = false;
  };

  for (let i = 0; i < valuesBlock.length; i++) {
    const ch = valuesBlock[i];
    if (!inTuple) {
      if (ch === '(') {
        inTuple = true;
        currentTuple = [];
        currentVal = '';
        wasQuoted = false;
      }
      continue;
    }

    if (inString) {
      if (ch === "'") {
        if (valuesBlock[i + 1] === "'") {
          currentVal += "'";
          i++;
        } else {
          inString = false;
        }
      } else {
        currentVal += ch;
      }
    } else if (ch === "'") {
      inString = true;
      wasQuoted = true;
    } else if (ch === ',') {
      pushVal();
    } else if (ch === ')') {
      pushVal();
      tuples.push(currentTuple);
      inTuple = false;
    } else {
      currentVal += ch;
    }
  }
  return tuples;
}

export function buildDatasetFromText(
  filename: string,
  text: string,
  sourceType: Dataset['sourceType'],
  sourceLabel: string
): Dataset {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.sql')) {
    const parsed = parsePostgresSqlDump(text);
    return {
      id: `sql_${Date.now()}`,
      name: parsed.tableName || filename,
      sourceLabel,
      sourceType,
      description: `Loaded ${parsed.rows.length} rows from PostgreSQL SQL dump (${filename}).`,
      columns: parsed.columns,
      rows: parsed.rows,
    };
  }
  if (lower.endsWith('.json') || lower.endsWith('.ndjson') || lower.endsWith('.jsonl')) {
    const parsed = parseJsonOrNdjson(text);
    return {
      id: `json_${Date.now()}`,
      name: filename.replace(/\.(nd)?jsonl?$/i, ''),
      sourceLabel,
      sourceType,
      description: `Loaded ${parsed.rows.length} rows from JSON blob (${filename}).`,
      columns: parsed.columns,
      rows: parsed.rows,
    };
  }
  const parsed = parseCsvText(text);
  return {
    id: `csv_${Date.now()}`,
    name: filename.replace(/\.csv$/i, ''),
    sourceLabel,
    sourceType,
    description: `Loaded ${parsed.rows.length} rows from CSV table (${filename}).`,
    columns: parsed.columns,
    rows: parsed.rows,
  };
}

export function datasetToCsv(dataset: Dataset, rowIndices?: number[]): string {
  const headers = dataset.columns.map((c) => c.name);
  const indices = rowIndices ?? dataset.rows.map((_, i) => i);
  const escapeCell = (val: string | number | null | undefined): string => {
    if (val === null || val === undefined) return '';
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [headers.map(escapeCell).join(',')];
  for (const idx of indices) {
    const row = dataset.rows[idx];
    if (!row) continue;
    lines.push(headers.map((h) => escapeCell(row[h])).join(','));
  }
  return lines.join('\n');
}

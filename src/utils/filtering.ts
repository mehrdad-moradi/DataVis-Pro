import type { ColumnSpec, DataRow, FilterMap } from '../types/dataset';

export const SERIES_PALETTE = [
  '#1D4ED8', // Calibrated Cobalt
  '#0D9488', // Lab Teal
  '#D97706', // Telemetry Amber
  '#DC2626', // Crimson
  '#6366F1', // Indigo
  '#059669', // Emerald
  '#9333EA', // Violet
  '#475569', // Slate
];

export function filterRowIndices(rows: DataRow[], filters: FilterMap): number[] {
  const activeEntries = Object.entries(filters);
  if (activeEntries.length === 0) {
    return rows.map((_, i) => i);
  }

  const matched: number[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    let ok = true;
    for (const [col, filter] of activeEntries) {
      const val = row[col];
      if (filter.type === 'numeric') {
        if (typeof val !== 'number' || !Number.isFinite(val)) {
          ok = false;
          break;
        }
        if (val < filter.min || val > filter.max) {
          ok = false;
          break;
        }
      } else {
        const strVal = val === null || val === undefined ? '(Missing)' : String(val);
        if (!filter.selected.includes(strVal)) {
          ok = false;
          break;
        }
      }
    }
    if (ok) matched.push(i);
  }
  return matched;
}

export function getNumericBounds(
  rows: DataRow[],
  columnName: string
): { min: number; max: number } | null {
  let min = Infinity;
  let max = -Infinity;
  for (const row of rows) {
    const val = row[columnName];
    if (typeof val === 'number' && Number.isFinite(val)) {
      if (val < min) min = val;
      if (val > max) max = val;
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  return { min, max };
}

export function getDistinctCategories(rows: DataRow[], columnName: string): string[] {
  const seen = new Set<string>();
  for (const row of rows) {
    const val = row[columnName];
    seen.add(val === null || val === undefined ? '(Missing)' : String(val));
  }
  return Array.from(seen).sort((a, b) => a.localeCompare(b));
}

export function getDefaultGraphRoles(columns: ColumnSpec[]) {
  const continuous = columns.filter((c) => c.modelingType === 'continuous');
  const categorical = columns.filter(
    (c) => c.modelingType === 'nominal' || c.modelingType === 'ordinal'
  );
  // Prefer non-ID categorical column for Color grouping
  const bestColor =
    categorical.find((c) => !c.name.toLowerCase().endsWith('_id') && c.uniqueCount <= 12) ??
    categorical[0];

  const xColumn =
    continuous.length >= 2
      ? continuous[Math.max(0, continuous.length - 2)].name
      : continuous[0]?.name ?? columns[0]?.name ?? '';
  const yColumn =
    continuous.length >= 1
      ? continuous[continuous.length - 1].name
      : columns[1]?.name ?? columns[0]?.name ?? '';

  return {
    xColumn,
    yColumn,
    colorColumn: bestColor?.name ?? '',
    sizeColumn: '',
  };
}

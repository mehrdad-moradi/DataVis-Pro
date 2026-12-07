import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBoxPlotStats,
  computeControlLimits,
  computeCorrelationPair,
  computeHistogram,
  computeLinearRegression,
  computeQuadraticRegression,
  computeSummaryStats,
} from './statistics';
import {
  datasetToCsv,
  parseCsvText,
  parseJsonOrNdjson,
  parsePostgresSqlDump,
} from './parsers';
import { filterRowIndices, getDefaultGraphRoles } from './filtering';
import { SAMPLE_DATASETS } from './sampleDatasets';

test('computeSummaryStats calculates mean, median, stdDev, and quantiles accurately', () => {
  const stats = computeSummaryStats([10, 20, 30, 40, 50]);
  assert.ok(stats);
  assert.equal(stats.n, 5);
  assert.equal(stats.mean, 30);
  assert.equal(stats.median, 30);
  assert.equal(stats.q1, 20);
  assert.equal(stats.q3, 40);
  assert.equal(stats.iqr, 20);
  assert.ok(Math.abs(stats.stdDev - Math.sqrt(250)) < 1e-9);
  assert.ok(stats.ci95Low < stats.mean && stats.ci95High > stats.mean);
});

test('computeLinearRegression recovers exact slope, intercept, and R^2 on linear data', () => {
  const xs = [1, 2, 3, 4, 5, 6];
  const ys = xs.map((x) => 5 + 2.5 * x);
  const reg = computeLinearRegression(xs, ys);
  assert.ok(reg);
  assert.ok(Math.abs(reg.slope - 2.5) < 1e-9);
  assert.ok(Math.abs(reg.intercept - 5) < 1e-9);
  assert.ok(Math.abs(reg.rSquared - 1) < 1e-9);
  assert.ok(reg.rmse < 1e-9);
  assert.equal(reg.curvePoints.length, 33);
});

test('computeQuadraticRegression fits parabola with R^2 = 1', () => {
  const xs = [-4, -2, 0, 2, 4, 6];
  const ys = xs.map((x) => 1.5 * x * x - 3 * x + 7);
  const quad = computeQuadraticRegression(xs, ys);
  assert.ok(quad);
  assert.ok(Math.abs(quad.a - 1.5) < 1e-8);
  assert.ok(Math.abs(quad.b + 3) < 1e-8);
  assert.ok(Math.abs(quad.c - 7) < 1e-8);
  assert.ok(Math.abs(quad.rSquared - 1) < 1e-9);
});

test('computeCorrelationPair supports both Pearson and Spearman rank correlation', () => {
  const xs = [1, 2, 3, 4, 5, 6];
  const ys = [1, 8, 27, 64, 125, 216]; // strictly monotonic cubic
  const spearman = computeCorrelationPair(xs, ys, 'spearman');
  const pearson = computeCorrelationPair(xs, ys, 'pearson');
  assert.ok(Math.abs(spearman.r - 1) < 1e-9);
  assert.ok(pearson.r > 0.9 && pearson.r < 0.99);
});

test('computeBoxPlotStats identifies extreme outliers beyond 1.5*IQR', () => {
  const box = computeBoxPlotStats([10, 11, 12, 12, 13, 14, 14, 15, 42]);
  assert.ok(box);
  assert.deepEqual(box.outliers, [42]);
  assert.equal(box.whiskerHigh, 15);
});

test('computeControlLimits flags out-of-control excursions beyond 3 sigma', () => {
  const vals = [100, 101, 99, 100.5, 99.5, 100.2, 99.8, 125, 100.1, 99.9];
  const ctrl = computeControlLimits(vals);
  assert.ok(ctrl);
  assert.ok(ctrl.outOfControlIndices.includes(7));
});

test('computeHistogram preserves total count across all bins', () => {
  const data = Array.from({ length: 50 }, (_, i) => ({ value: i * 1.5, rowIndex: i }));
  const bins = computeHistogram(data, 10);
  const total = bins.reduce((s, b) => s + b.count, 0);
  assert.equal(total, 50);
});

test('parseCsvText handles quoted fields and infers continuous vs nominal types', () => {
  const csv = 'Lot_ID,Reactor,Temp_C,Yield\n"L-1","R-A",350.5,94.2\n"L-2","R-B",355.0,91.8\n';
  const parsed = parseCsvText(csv);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.columns.find((c) => c.name === 'Temp_C')?.modelingType, 'continuous');
  assert.equal(parsed.columns.find((c) => c.name === 'Reactor')?.modelingType, 'nominal');
});

test('parsePostgresSqlDump parses both COPY stdin and INSERT INTO SQL dumps', () => {
  const copyDump = `
COPY public.wafer_metrics (wafer_id, chamber, yield_pct) FROM stdin;
W-01\tA\t96.4
W-02\tB\t92.1
\\.
`;
  const copyRes = parsePostgresSqlDump(copyDump);
  assert.equal(copyRes.tableName, 'public.wafer_metrics');
  assert.equal(copyRes.rows.length, 2);
  assert.equal(copyRes.rows[0].yield_pct, 96.4);

  const insertDump = `
INSERT INTO "public"."sensors" ("unit", "temp", "eff") VALUES ('GT-1', 512.5, 41.2), ('GT-2', 520.0, 39.8);
`;
  const insertRes = parsePostgresSqlDump(insertDump);
  assert.equal(insertRes.rows.length, 2);
  assert.equal(insertRes.rows[1].unit, 'GT-2');
});

test('parseJsonOrNdjson parses NDJSON streams cleanly', () => {
  const ndjson = '{"batch":"B1","titer":410}\n{"batch":"B2","titer":485}\n';
  const res = parseJsonOrNdjson(ndjson);
  assert.equal(res.rows.length, 2);
  assert.equal(res.rows[1].titer, 485);
});

test('filterRowIndices and sample datasets integrate cleanly', () => {
  const wafer = SAMPLE_DATASETS[0];
  assert.equal(wafer.rows.length, 240);
  const roles = getDefaultGraphRoles(wafer.columns);
  assert.ok(roles.xColumn && roles.yColumn && roles.colorColumn);

  const filtered = filterRowIndices(wafer.rows, {
    Chamber: { type: 'categorical', selected: ['Chamber-A'] },
    Yield_Pct: { type: 'numeric', min: 90, max: 100 },
  });
  assert.ok(filtered.length > 0 && filtered.length < wafer.rows.length);
  for (const idx of filtered) {
    assert.equal(wafer.rows[idx].Chamber, 'Chamber-A');
    assert.ok(Number(wafer.rows[idx].Yield_Pct) >= 90);
  }

  const csvOut = datasetToCsv(wafer, filtered.slice(0, 5));
  assert.equal(csvOut.split('\n').length, 6);
});

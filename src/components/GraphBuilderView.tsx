import React, { useMemo, useRef, useState } from 'react';
import type { ChartKind, Dataset, FitMode, GraphConfig } from '../types/dataset';
import { SERIES_PALETTE } from '../utils/filtering';
import {
  computeBoxPlotStats,
  computeControlLimits,
  computeLinearRegression,
  computeQuadraticRegression,
  computeSummaryStats,
  formatPValue,
  formatStat,
} from '../utils/statistics';

interface GraphBuilderViewProps {
  dataset: Dataset;
  filteredIndices: number[];
  selectedIndices: Set<number>;
  config: GraphConfig;
  onChangeConfig: (next: GraphConfig) => void;
  onSelectIndices: (next: Set<number>) => void;
}

const CHART_TABS: Array<{ id: ChartKind; label: string }> = [
  { id: 'scatter', label: 'Scatter + Fit' },
  { id: 'boxplot', label: 'Box Plot' },
  { id: 'heatmap', label: 'Density Heatmap' },
  { id: 'control', label: 'Control Chart' },
  { id: 'parallel', label: 'Parallel Coords' },
];

const SVG_W = 780;
const SVG_H = 470;
const PAD = { top: 26, right: 28, bottom: 54, left: 66 };
const PLOT_W = SVG_W - PAD.left - PAD.right;
const PLOT_H = SVG_H - PAD.top - PAD.bottom;

function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (min === max) return [min - 1, min, min + 1];
  const rawStep = (max - min) / count;
  const pow10 = 10 ** Math.floor(Math.log10(rawStep));
  const norm = rawStep / pow10;
  const step = (norm <= 1.5 ? 1 : norm <= 3 ? 2 : norm <= 7 ? 5 : 10) * pow10;
  const start = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 1e-6; v += step) {
    ticks.push(Number(v.toPrecision(10)));
  }
  return ticks.length >= 2 ? ticks : [min, (min + max) / 2, max];
}

export const GraphBuilderView: React.FC<GraphBuilderViewProps> = ({
  dataset,
  filteredIndices,
  selectedIndices,
  config,
  onChangeConfig,
  onSelectIndices,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const [brushRect, setBrushRect] = useState<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  } | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    svgX: number;
    svgY: number;
    rowIndex: number;
    title: string;
    detail: string;
  } | null>(null);

  const continuousCols = useMemo(
    () => dataset.columns.filter((c) => c.modelingType === 'continuous'),
    [dataset.columns]
  );

  // Extract active scatter points
  const scatterData = useMemo(() => {
    const colorMap = new Map<string, string>();
    let colorIdx = 0;

    const points: Array<{
      rowIndex: number;
      x: number;
      y: number;
      group: string;
      color: string;
      sizeVal: number | null;
      idLabel: string;
    }> = [];

    const firstCol = dataset.columns[0]?.name;

    for (const idx of filteredIndices) {
      const row = dataset.rows[idx];
      const xv = Number(row[config.xColumn]);
      const yv = Number(row[config.yColumn]);
      if (!Number.isFinite(xv) || !Number.isFinite(yv)) continue;

      const group = config.colorColumn
        ? String(row[config.colorColumn] ?? '(Missing)')
        : 'All Observations';
      if (!colorMap.has(group)) {
        colorMap.set(group, SERIES_PALETTE[colorIdx % SERIES_PALETTE.length]);
        colorIdx++;
      }

      const sv = config.sizeColumn ? Number(row[config.sizeColumn]) : null;
      points.push({
        rowIndex: idx,
        x: xv,
        y: yv,
        group,
        color: colorMap.get(group)!,
        sizeVal: sv !== null && Number.isFinite(sv) ? sv : null,
        idLabel: firstCol ? String(row[firstCol] ?? `Row ${idx + 1}`) : `Row ${idx + 1}`,
      });
    }

    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const minX = xs.length ? Math.min(...xs) : 0;
    const maxX = xs.length ? Math.max(...xs) : 1;
    const minY = ys.length ? Math.min(...ys) : 0;
    const maxY = ys.length ? Math.max(...ys) : 1;

    const padX = (maxX - minX) * 0.06 || 1;
    const padY = (maxY - minY) * 0.08 || 1;

    const sizeVals = points
      .map((p) => p.sizeVal)
      .filter((v): v is number => v !== null);
    const minSize = sizeVals.length ? Math.min(...sizeVals) : 0;
    const maxSize = sizeVals.length ? Math.max(...sizeVals) : 1;

    return {
      points,
      legend: Array.from(colorMap.entries()),
      xDomain: [minX - padX, maxX + padX] as [number, number],
      yDomain: [minY - padY, maxY + padY] as [number, number],
      sizeDomain: [minSize, maxSize] as [number, number],
    };
  }, [dataset, filteredIndices, config.xColumn, config.yColumn, config.colorColumn, config.sizeColumn]);

  const linearFit = useMemo(() => {
    const xs = scatterData.points.map((p) => p.x);
    const ys = scatterData.points.map((p) => p.y);
    return computeLinearRegression(xs, ys);
  }, [scatterData.points]);

  const quadraticFit = useMemo(() => {
    const xs = scatterData.points.map((p) => p.x);
    const ys = scatterData.points.map((p) => p.y);
    return computeQuadraticRegression(xs, ys);
  }, [scatterData.points]);

  // Selected vs All comparison stats
  const yStatsAll = useMemo(
    () =>
      computeSummaryStats(
        filteredIndices
          .map((i) => Number(dataset.rows[i][config.yColumn]))
          .filter(Number.isFinite)
      ),
    [dataset, filteredIndices, config.yColumn]
  );

  const yStatsSelected = useMemo(() => {
    if (selectedIndices.size === 0) return null;
    const vals = filteredIndices
      .filter((i) => selectedIndices.has(i))
      .map((i) => Number(dataset.rows[i][config.yColumn]))
      .filter(Number.isFinite);
    return computeSummaryStats(vals);
  }, [dataset, filteredIndices, selectedIndices, config.yColumn]);

  // Scale helpers for scatter/heatmap
  const scaleX = (x: number) => {
    const [d0, d1] = scatterData.xDomain;
    return PAD.left + ((x - d0) / (d1 - d0 || 1)) * PLOT_W;
  };
  const scaleY = (y: number) => {
    const [d0, d1] = scatterData.yDomain;
    return PAD.top + PLOT_H - ((y - d0) / (d1 - d0 || 1)) * PLOT_H;
  };

  const toSvgCoords = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * SVG_W,
      y: ((e.clientY - rect.top) / rect.height) * SVG_H,
    };
  };

  const handleMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (config.chartKind !== 'scatter') return;
    const pt = toSvgCoords(e);
    if (
      pt.x < PAD.left ||
      pt.x > PAD.left + PLOT_W ||
      pt.y < PAD.top ||
      pt.y > PAD.top + PLOT_H
    ) {
      return;
    }
    setBrushRect({ x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y });
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!brushRect) return;
    const pt = toSvgCoords(e);
    const clampedX = Math.max(PAD.left, Math.min(PAD.left + PLOT_W, pt.x));
    const clampedY = Math.max(PAD.top, Math.min(PAD.top + PLOT_H, pt.y));
    setBrushRect((prev) => (prev ? { ...prev, x1: clampedX, y1: clampedY } : null));
  };

  const handleMouseUp = () => {
    if (!brushRect) return;
    const minPxX = Math.min(brushRect.x0, brushRect.x1);
    const maxPxX = Math.max(brushRect.x0, brushRect.x1);
    const minPxY = Math.min(brushRect.y0, brushRect.y1);
    const maxPxY = Math.max(brushRect.y0, brushRect.y1);

    if (maxPxX - minPxX > 6 && maxPxY - minPxY > 6) {
      const picked = new Set<number>();
      for (const p of scatterData.points) {
        const px = scaleX(p.x);
        const py = scaleY(p.y);
        if (px >= minPxX && px <= maxPxX && py >= minPxY && py <= maxPxY) {
          picked.add(p.rowIndex);
        }
      }
      onSelectIndices(picked);
    }
    setBrushRect(null);
  };

  // Box Plot grouped data
  const boxPlotGroups = useMemo(() => {
    if (config.chartKind !== 'boxplot') return [];
    const groupCol =
      dataset.columns.find((c) => c.name === config.colorColumn)?.name ||
      dataset.columns.find((c) => c.name === config.xColumn && c.modelingType !== 'continuous')
        ?.name ||
      dataset.columns.find(
        (c) =>
          (c.modelingType === 'nominal' || c.modelingType === 'ordinal') &&
          !c.name.toLowerCase().endsWith('_id')
      )?.name ||
      config.xColumn;

    const map = new Map<string, Array<{ val: number; rowIndex: number }>>();
    for (const idx of filteredIndices) {
      const row = dataset.rows[idx];
      const val = Number(row[config.yColumn]);
      if (!Number.isFinite(val)) continue;
      const key = String(row[groupCol] ?? '(Missing)');
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push({ val, rowIndex: idx });
    }

    return Array.from(map.entries())
      .slice(0, 10)
      .map(([name, items], idx) => {
        const stats = computeBoxPlotStats(items.map((i) => i.val));
        return {
          name,
          items,
          stats,
          color: SERIES_PALETTE[idx % SERIES_PALETTE.length],
        };
      })
      .filter((g) => g.stats !== null);
  }, [config.chartKind, config.colorColumn, config.xColumn, config.yColumn, dataset, filteredIndices]);

  // 2D Density Heatmap bins
  const heatmapGrid = useMemo(() => {
    if (config.chartKind !== 'heatmap' || scatterData.points.length === 0) return null;
    const cols = 14;
    const rows = 10;
    const [x0, x1] = scatterData.xDomain;
    const [y0, y1] = scatterData.yDomain;
    const cells: Array<{
      gx: number;
      gy: number;
      count: number;
      rowIndices: number[];
    }> = [];
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        cells.push({ gx, gy, count: 0, rowIndices: [] });
      }
    }
    let maxCount = 1;
    for (const p of scatterData.points) {
      const gx = Math.min(cols - 1, Math.max(0, Math.floor(((p.x - x0) / (x1 - x0 || 1)) * cols)));
      const gy = Math.min(rows - 1, Math.max(0, Math.floor(((p.y - y0) / (y1 - y0 || 1)) * rows)));
      const cell = cells[gy * cols + gx];
      cell.count++;
      cell.rowIndices.push(p.rowIndex);
      if (cell.count > maxCount) maxCount = cell.count;
    }
    return { cols, rows, cells, maxCount };
  }, [config.chartKind, scatterData]);

  // Control chart data
  const controlData = useMemo(() => {
    if (config.chartKind !== 'control') return null;
    const series = filteredIndices
      .map((rowIndex) => ({
        rowIndex,
        val: Number(dataset.rows[rowIndex][config.yColumn]),
      }))
      .filter((item) => Number.isFinite(item.val));
    const limits = computeControlLimits(series.map((s) => s.val));
    return { series, limits };
  }, [config.chartKind, dataset, filteredIndices, config.yColumn]);

  // Parallel Coordinates data
  const parallelData = useMemo(() => {
    if (config.chartKind !== 'parallel') return null;
    const axes = continuousCols.slice(0, 6).map((col) => {
      const vals = filteredIndices
        .map((i) => Number(dataset.rows[i][col.name]))
        .filter(Number.isFinite);
      const min = vals.length ? Math.min(...vals) : 0;
      const max = vals.length ? Math.max(...vals) : 1;
      return { name: col.name, min, max };
    });
    return { axes };
  }, [config.chartKind, continuousCols, dataset, filteredIndices]);

  const xTicks = niceTicks(scatterData.xDomain[0], scatterData.xDomain[1], 6);
  const yTicks = niceTicks(scatterData.yDomain[0], scatterData.yDomain[1], 5);

  const hasSelection = selectedIndices.size > 0;

  return (
    <div className="flex flex-col h-full">
      {/* Role & Chart Configuration Toolbar */}
      <div className="px-4 sm:px-6 py-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        {/* Plot Type Segmented Controls */}
        <div
          role="tablist"
          aria-label="Chart visualization type"
          className="inline-flex items-center p-0.5 bg-slate-100 rounded-md overflow-x-auto max-w-full"
        >
          {CHART_TABS.map((t) => {
            const active = config.chartKind === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setHoverInfo(null);
                  onChangeConfig({ ...config, chartKind: t.id });
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Variable Role Pickers */}
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {config.chartKind !== 'control' && config.chartKind !== 'parallel' && (
            <label className="inline-flex items-center gap-1.5 text-slate-600">
              <span className="font-medium">X</span>
              <select
                aria-label="X axis variable"
                value={config.xColumn}
                onChange={(e) => onChangeConfig({ ...config, xColumn: e.target.value })}
                className="h-8 px-2 bg-white border border-slate-300 rounded text-slate-900"
              >
                {dataset.columns.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {config.chartKind !== 'parallel' && (
            <label className="inline-flex items-center gap-1.5 text-slate-600">
              <span className="font-medium">Y</span>
              <select
                aria-label="Y axis variable"
                value={config.yColumn}
                onChange={(e) => onChangeConfig({ ...config, yColumn: e.target.value })}
                className="h-8 px-2 bg-white border border-slate-300 rounded text-slate-900"
              >
                {(continuousCols.length > 0 ? continuousCols : dataset.columns).map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {(config.chartKind === 'scatter' || config.chartKind === 'boxplot') && (
            <label className="inline-flex items-center gap-1.5 text-slate-600">
              <span className="font-medium">Group / Color</span>
              <select
                aria-label="Color grouping variable"
                value={config.colorColumn}
                onChange={(e) => onChangeConfig({ ...config, colorColumn: e.target.value })}
                className="h-8 px-2 bg-white border border-slate-300 rounded text-slate-900"
              >
                <option value="">None</option>
                {dataset.columns.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {config.chartKind === 'scatter' && (
            <>
              <label className="inline-flex items-center gap-1.5 text-slate-600">
                <span className="font-medium">Fit</span>
                <select
                  aria-label="Regression fit model"
                  value={config.fitMode}
                  onChange={(e) =>
                    onChangeConfig({ ...config, fitMode: e.target.value as FitMode })
                  }
                  className="h-8 px-2 bg-white border border-slate-300 rounded text-slate-900"
                >
                  <option value="linear">Linear OLS</option>
                  <option value="quadratic">Quadratic</option>
                  <option value="none">None</option>
                </select>
              </label>

              {config.fitMode === 'linear' && (
                <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer whitespace-nowrap shrink-0">
                  <input
                    type="checkbox"
                    checked={config.showConfidenceBand}
                    onChange={(e) =>
                      onChangeConfig({ ...config, showConfidenceBand: e.target.checked })
                    }
                    className="rounded border-slate-300 text-blue-700"
                  />
                  <span>95% CI</span>
                </label>
              )}
            </>
          )}
        </div>
      </div>

      {/* Main Split Stage: Interactive Canvas + Statistical Diagnostics Sidebar */}
      <div className="flex-1 flex flex-col xl:flex-row min-h-0 overflow-y-auto">
        {/* Interactive Visualization Stage */}
        <div className="flex-1 p-4 sm:p-6 bg-white flex flex-col min-w-0">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
            <div>
              <h1 className="text-base sm:text-lg font-semibold text-slate-900">
                {config.chartKind === 'scatter' && `${config.yColumn} by ${config.xColumn}`}
                {config.chartKind === 'boxplot' &&
                  `${config.yColumn} Distribution by ${config.colorColumn || config.xColumn}`}
                {config.chartKind === 'heatmap' &&
                  `2D Density: ${config.yColumn} vs ${config.xColumn}`}
                {config.chartKind === 'control' &&
                  `Individual Control Chart (I-MR): ${config.yColumn}`}
                {config.chartKind === 'parallel' &&
                  `Parallel Coordinates Across ${Math.min(6, continuousCols.length)} Continuous Metrics`}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {config.chartKind === 'scatter' &&
                  'Drag a rectangle across points to brush and link observations across all views.'}
                {config.chartKind === 'boxplot' &&
                  'Click any group box to select its observations across Distributions, Multivariate, and Data Table.'}
                {config.chartKind === 'heatmap' &&
                  'Click any density cell to highlight the observations inside that region.'}
                {config.chartKind === 'control' &&
                  'Dashed red lines show 3σ Upper/Lower Control Limits derived from Moving Range (d₂ = 1.128).'}
                {config.chartKind === 'parallel' &&
                  'Each line traces one observation normalized from min to max across dimensions.'}
              </p>
            </div>

            {hasSelection && (
              <button
                type="button"
                onClick={() => onSelectIndices(new Set())}
                className="px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer whitespace-nowrap shrink-0"
              >
                Clear Brush ({selectedIndices.size})
              </button>
            )}
          </div>

          {/* Series Color Legend */}
          {config.chartKind === 'scatter' && scatterData.legend.length > 1 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mb-3 text-xs text-slate-700">
              {scatterData.legend.slice(0, 8).map(([group, color]) => (
                <button
                  key={group}
                  type="button"
                  onClick={() => {
                    const matched = new Set<number>(
                      scatterData.points
                        .filter((p) => p.group === group)
                        .map((p) => p.rowIndex)
                    );
                    onSelectIndices(matched);
                  }}
                  className="inline-flex items-center gap-1.5 hover:text-blue-700 cursor-pointer"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: color }}
                    aria-hidden="true"
                  />
                  <span>{group}</span>
                </button>
              ))}
            </div>
          )}

          {/* Precision SVG Canvas */}
          <div
            data-testid="graph-builder-canvas"
            className="relative border border-slate-200 rounded-md bg-white overflow-hidden"
          >
            <svg
              ref={svgRef}
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              className={`w-full h-auto block select-none ${
                config.chartKind === 'scatter' ? 'cursor-crosshair' : 'cursor-default'
              }`}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={() => {
                setBrushRect(null);
                setHoverInfo(null);
              }}
            >
              {/* SCATTER + REGRESSION FIT */}
              {config.chartKind === 'scatter' && (
                <>
                  {/* Gridlines */}
                  {xTicks.map((t) => {
                    const px = scaleX(t);
                    return (
                      <g key={`xt-${t}`}>
                        <line
                          x1={px}
                          x2={px}
                          y1={PAD.top}
                          y2={PAD.top + PLOT_H}
                          stroke="#E2E8F0"
                          strokeDasharray="3 3"
                        />
                        <text
                          x={px}
                          y={PAD.top + PLOT_H + 18}
                          textAnchor="middle"
                          className="fill-slate-500 text-[11px] font-mono tabular-nums"
                        >
                          {formatStat(t, Math.abs(t) >= 100 ? 0 : 1)}
                        </text>
                      </g>
                    );
                  })}
                  {yTicks.map((t) => {
                    const py = scaleY(t);
                    return (
                      <g key={`yt-${t}`}>
                        <line
                          x1={PAD.left}
                          x2={PAD.left + PLOT_W}
                          y1={py}
                          y2={py}
                          stroke="#E2E8F0"
                          strokeDasharray="3 3"
                        />
                        <text
                          x={PAD.left - 10}
                          y={py + 4}
                          textAnchor="end"
                          className="fill-slate-500 text-[11px] font-mono tabular-nums"
                        >
                          {formatStat(t, Math.abs(t) >= 100 ? 0 : 1)}
                        </text>
                      </g>
                    );
                  })}

                  {/* Axes */}
                  <line
                    x1={PAD.left}
                    x2={PAD.left + PLOT_W}
                    y1={PAD.top + PLOT_H}
                    y2={PAD.top + PLOT_H}
                    stroke="#94A3B8"
                  />
                  <line
                    x1={PAD.left}
                    x2={PAD.left}
                    y1={PAD.top}
                    y2={PAD.top + PLOT_H}
                    stroke="#94A3B8"
                  />

                  {/* Axis Titles */}
                  <text
                    x={PAD.left + PLOT_W / 2}
                    y={SVG_H - 12}
                    textAnchor="middle"
                    className="fill-slate-700 text-xs font-medium"
                  >
                    {config.xColumn}
                  </text>
                  <text
                    x={18}
                    y={PAD.top + PLOT_H / 2}
                    textAnchor="middle"
                    transform={`rotate(-90 18 ${PAD.top + PLOT_H / 2})`}
                    className="fill-slate-700 text-xs font-medium"
                  >
                    {config.yColumn}
                  </text>

                  {/* 95% Confidence Band */}
                  {config.fitMode === 'linear' &&
                    config.showConfidenceBand &&
                    linearFit &&
                    linearFit.curvePoints.length > 1 && (
                      <polygon
                        fill="#DC2626"
                        fillOpacity={0.11}
                        points={[
                          ...linearFit.curvePoints.map(
                            (pt) => `${scaleX(pt.x).toFixed(1)},${scaleY(pt.ciHigh).toFixed(1)}`
                          ),
                          ...[...linearFit.curvePoints]
                            .reverse()
                            .map(
                              (pt) => `${scaleX(pt.x).toFixed(1)},${scaleY(pt.ciLow).toFixed(1)}`
                            ),
                        ].join(' ')}
                      />
                    )}

                  {/* Data Points */}
                  {scatterData.points.map((p) => {
                    const px = scaleX(p.x);
                    const py = scaleY(p.y);
                    const isSel = selectedIndices.has(p.rowIndex);
                    const dimmed = hasSelection && !isSel;
                    const [sMin, sMax] = scatterData.sizeDomain;
                    const r =
                      p.sizeVal !== null && sMax > sMin
                        ? 3.5 + ((p.sizeVal - sMin) / (sMax - sMin)) * 5.5
                        : isSel
                        ? 5.2
                        : 4.2;

                    return (
                      <circle
                        key={p.rowIndex}
                        cx={px}
                        cy={py}
                        r={r}
                        fill={p.color}
                        fillOpacity={dimmed ? 0.16 : 0.86}
                        stroke={isSel ? '#0F172A' : '#FFFFFF'}
                        strokeWidth={isSel ? 1.4 : 0.6}
                        onMouseEnter={() =>
                          setHoverInfo({
                            svgX: px,
                            svgY: py,
                            rowIndex: p.rowIndex,
                            title: `${p.idLabel} · ${p.group}`,
                            detail: `${config.xColumn}: ${formatStat(p.x, 2)}  |  ${config.yColumn}: ${formatStat(p.y, 2)}`,
                          })
                        }
                        onMouseLeave={() => setHoverInfo(null)}
                        onClick={(e) => {
                          e.stopPropagation();
                          const next = new Set(selectedIndices);
                          if (next.has(p.rowIndex)) next.delete(p.rowIndex);
                          else next.add(p.rowIndex);
                          onSelectIndices(next);
                        }}
                      />
                    );
                  })}

                  {/* Linear Fit Line */}
                  {config.fitMode === 'linear' && linearFit && (
                    <polyline
                      fill="none"
                      stroke="#DC2626"
                      strokeWidth={2}
                      points={linearFit.curvePoints
                        .map((pt) => `${scaleX(pt.x).toFixed(1)},${scaleY(pt.y).toFixed(1)}`)
                        .join(' ')}
                    />
                  )}

                  {/* Quadratic Fit Curve */}
                  {config.fitMode === 'quadratic' && quadraticFit && (
                    <polyline
                      fill="none"
                      stroke="#0D9488"
                      strokeWidth={2.2}
                      points={quadraticFit.curvePoints
                        .map((pt) => `${scaleX(pt.x).toFixed(1)},${scaleY(pt.y).toFixed(1)}`)
                        .join(' ')}
                    />
                  )}

                  {/* Brush Marquee */}
                  {brushRect && (
                    <rect
                      x={Math.min(brushRect.x0, brushRect.x1)}
                      y={Math.min(brushRect.y0, brushRect.y1)}
                      width={Math.abs(brushRect.x1 - brushRect.x0)}
                      height={Math.abs(brushRect.y1 - brushRect.y0)}
                      fill="#1D4ED8"
                      fillOpacity={0.12}
                      stroke="#1D4ED8"
                      strokeWidth={1.2}
                      strokeDasharray="4 2"
                    />
                  )}
                </>
              )}

              {/* GROUPED BOX PLOT */}
              {config.chartKind === 'boxplot' && boxPlotGroups.length > 0 && (() => {
                const allVals = boxPlotGroups.flatMap((g) => g.items.map((i) => i.val));
                const minV = Math.min(...allVals);
                const maxV = Math.max(...allVals);
                const padV = (maxV - minV) * 0.08 || 1;
                const bScaleY = (v: number) =>
                  PAD.top + PLOT_H - ((v - (minV - padV)) / (maxV - minV + 2 * padV)) * PLOT_H;
                const ticks = niceTicks(minV - padV, maxV + padV, 5);
                const slotW = PLOT_W / boxPlotGroups.length;
                const boxW = Math.min(54, slotW * 0.44);

                return (
                  <>
                    {ticks.map((t) => {
                      const py = bScaleY(t);
                      return (
                        <g key={`by-${t}`}>
                          <line
                            x1={PAD.left}
                            x2={PAD.left + PLOT_W}
                            y1={py}
                            y2={py}
                            stroke="#E2E8F0"
                            strokeDasharray="3 3"
                          />
                          <text
                            x={PAD.left - 10}
                            y={py + 4}
                            textAnchor="end"
                            className="fill-slate-500 text-[11px] font-mono tabular-nums"
                          >
                            {formatStat(t, 1)}
                          </text>
                        </g>
                      );
                    })}
                    <line
                      x1={PAD.left}
                      x2={PAD.left + PLOT_W}
                      y1={PAD.top + PLOT_H}
                      y2={PAD.top + PLOT_H}
                      stroke="#94A3B8"
                    />
                    <line
                      x1={PAD.left}
                      x2={PAD.left}
                      y1={PAD.top}
                      y2={PAD.top + PLOT_H}
                      stroke="#94A3B8"
                    />
                    <text
                      x={18}
                      y={PAD.top + PLOT_H / 2}
                      textAnchor="middle"
                      transform={`rotate(-90 18 ${PAD.top + PLOT_H / 2})`}
                      className="fill-slate-700 text-xs font-medium"
                    >
                      {config.yColumn}
                    </text>

                    {boxPlotGroups.map((g, idx) => {
                      const st = g.stats!;
                      const cx = PAD.left + slotW * (idx + 0.5);
                      const yQ1 = bScaleY(st.q1);
                      const yQ3 = bScaleY(st.q3);
                      const yMed = bScaleY(st.median);
                      const yMean = bScaleY(st.mean);
                      const yWLow = bScaleY(st.whiskerLow);
                      const yWHigh = bScaleY(st.whiskerHigh);
                      const anySelected = g.items.some((it) => selectedIndices.has(it.rowIndex));

                      return (
                        <g
                          key={g.name}
                          className="cursor-pointer"
                          onClick={() =>
                            onSelectIndices(new Set(g.items.map((it) => it.rowIndex)))
                          }
                        >
                          {/* Whisker stem */}
                          <line
                            x1={cx}
                            x2={cx}
                            y1={yWHigh}
                            y2={yWLow}
                            stroke="#475569"
                            strokeWidth={1.3}
                          />
                          <line
                            x1={cx - boxW * 0.35}
                            x2={cx + boxW * 0.35}
                            y1={yWHigh}
                            y2={yWHigh}
                            stroke="#475569"
                            strokeWidth={1.3}
                          />
                          <line
                            x1={cx - boxW * 0.35}
                            x2={cx + boxW * 0.35}
                            y1={yWLow}
                            y2={yWLow}
                            stroke="#475569"
                            strokeWidth={1.3}
                          />
                          {/* IQR Box */}
                          <rect
                            x={cx - boxW / 2}
                            y={yQ3}
                            width={boxW}
                            height={Math.max(2, yQ1 - yQ3)}
                            fill={g.color}
                            fillOpacity={hasSelection && !anySelected ? 0.14 : 0.24}
                            stroke={g.color}
                            strokeWidth={anySelected ? 2.2 : 1.5}
                          />
                          {/* Median bar */}
                          <line
                            x1={cx - boxW / 2}
                            x2={cx + boxW / 2}
                            y1={yMed}
                            y2={yMed}
                            stroke="#0F172A"
                            strokeWidth={2}
                          />
                          {/* Mean diamond */}
                          <polygon
                            points={`${cx},${yMean - 5} ${cx + 5},${yMean} ${cx},${yMean + 5} ${cx - 5},${yMean}`}
                            fill="#0F172A"
                          />
                          {/* Outliers */}
                          {st.outliers.map((ov, oi) => (
                            <circle
                              key={oi}
                              cx={cx}
                              cy={bScaleY(ov)}
                              r={3.2}
                              fill="none"
                              stroke="#DC2626"
                              strokeWidth={1.4}
                            />
                          ))}
                          {/* Category label */}
                          <text
                            x={cx}
                            y={PAD.top + PLOT_H + 18}
                            textAnchor="middle"
                            className="fill-slate-700 text-[11px] font-medium"
                          >
                            {g.name.length > 14 ? `${g.name.slice(0, 13)}…` : g.name}
                          </text>
                          <text
                            x={cx}
                            y={PAD.top + PLOT_H + 33}
                            textAnchor="middle"
                            className="fill-slate-400 text-[10px] font-mono tabular-nums"
                          >
                            n={st.n}
                          </text>
                        </g>
                      );
                    })}
                  </>
                );
              })()}

              {/* 2D DENSITY HEATMAP */}
              {config.chartKind === 'heatmap' && heatmapGrid && (
                <>
                  {heatmapGrid.cells.map((cell) => {
                    const cellW = PLOT_W / heatmapGrid.cols;
                    const cellH = PLOT_H / heatmapGrid.rows;
                    const px = PAD.left + cell.gx * cellW;
                    const py = PAD.top + PLOT_H - (cell.gy + 1) * cellH;
                    const intensity = cell.count / heatmapGrid.maxCount;
                    return (
                      <rect
                        key={`${cell.gx}-${cell.gy}`}
                        x={px + 0.5}
                        y={py + 0.5}
                        width={Math.max(1, cellW - 1)}
                        height={Math.max(1, cellH - 1)}
                        fill={cell.count === 0 ? '#F8FAFC' : '#1D4ED8'}
                        fillOpacity={cell.count === 0 ? 1 : 0.12 + intensity * 0.82}
                        className="cursor-pointer"
                        onClick={() => {
                          if (cell.rowIndices.length > 0) {
                            onSelectIndices(new Set(cell.rowIndices));
                          }
                        }}
                      >
                        <title>{`${cell.count} observations`}</title>
                      </rect>
                    );
                  })}
                  {xTicks.map((t) => (
                    <text
                      key={`hxt-${t}`}
                      x={scaleX(t)}
                      y={PAD.top + PLOT_H + 18}
                      textAnchor="middle"
                      className="fill-slate-500 text-[11px] font-mono tabular-nums"
                    >
                      {formatStat(t, 1)}
                    </text>
                  ))}
                  {yTicks.map((t) => (
                    <text
                      key={`hyt-${t}`}
                      x={PAD.left - 10}
                      y={scaleY(t) + 4}
                      textAnchor="end"
                      className="fill-slate-500 text-[11px] font-mono tabular-nums"
                    >
                      {formatStat(t, 1)}
                    </text>
                  ))}
                  <text
                    x={PAD.left + PLOT_W / 2}
                    y={SVG_H - 12}
                    textAnchor="middle"
                    className="fill-slate-700 text-xs font-medium"
                  >
                    {config.xColumn}
                  </text>
                  <text
                    x={18}
                    y={PAD.top + PLOT_H / 2}
                    textAnchor="middle"
                    transform={`rotate(-90 18 ${PAD.top + PLOT_H / 2})`}
                    className="fill-slate-700 text-xs font-medium"
                  >
                    {config.yColumn}
                  </text>
                </>
              )}

              {/* I-MR CONTROL CHART */}
              {config.chartKind === 'control' &&
                controlData &&
                controlData.limits &&
                controlData.series.length > 1 && (() => {
                  const { series, limits } = controlData;
                  const vals = series.map((s) => s.val);
                  const lo = Math.min(...vals, limits.lcl);
                  const hi = Math.max(...vals, limits.ucl);
                  const pad = (hi - lo) * 0.12 || 1;
                  const cScaleX = (idx: number) =>
                    PAD.left + (idx / Math.max(1, series.length - 1)) * PLOT_W;
                  const cScaleY = (v: number) =>
                    PAD.top + PLOT_H - ((v - (lo - pad)) / (hi - lo + 2 * pad)) * PLOT_H;
                  const ticks = niceTicks(lo - pad, hi + pad, 5);
                  const oocSet = new Set(limits.outOfControlIndices);

                  return (
                    <>
                      {ticks.map((t) => (
                        <g key={`cy-${t}`}>
                          <line
                            x1={PAD.left}
                            x2={PAD.left + PLOT_W}
                            y1={cScaleY(t)}
                            y2={cScaleY(t)}
                            stroke="#E2E8F0"
                            strokeDasharray="3 3"
                          />
                          <text
                            x={PAD.left - 10}
                            y={cScaleY(t) + 4}
                            textAnchor="end"
                            className="fill-slate-500 text-[11px] font-mono tabular-nums"
                          >
                            {formatStat(t, 1)}
                          </text>
                        </g>
                      ))}

                      {/* UCL / Mean / LCL Lines */}
                      <line
                        x1={PAD.left}
                        x2={PAD.left + PLOT_W}
                        y1={cScaleY(limits.ucl)}
                        y2={cScaleY(limits.ucl)}
                        stroke="#DC2626"
                        strokeDasharray="6 4"
                        strokeWidth={1.4}
                      />
                      <text
                        x={PAD.left + PLOT_W - 4}
                        y={cScaleY(limits.ucl) - 5}
                        textAnchor="end"
                        className="fill-rose-700 text-[10px] font-mono font-semibold"
                      >
                        UCL = {formatStat(limits.ucl, 2)}
                      </text>

                      <line
                        x1={PAD.left}
                        x2={PAD.left + PLOT_W}
                        y1={cScaleY(limits.mean)}
                        y2={cScaleY(limits.mean)}
                        stroke="#0D9488"
                        strokeWidth={1.6}
                      />
                      <text
                        x={PAD.left + PLOT_W - 4}
                        y={cScaleY(limits.mean) - 5}
                        textAnchor="end"
                        className="fill-teal-700 text-[10px] font-mono font-semibold"
                      >
                        CL = {formatStat(limits.mean, 2)}
                      </text>

                      <line
                        x1={PAD.left}
                        x2={PAD.left + PLOT_W}
                        y1={cScaleY(limits.lcl)}
                        y2={cScaleY(limits.lcl)}
                        stroke="#DC2626"
                        strokeDasharray="6 4"
                        strokeWidth={1.4}
                      />
                      <text
                        x={PAD.left + PLOT_W - 4}
                        y={cScaleY(limits.lcl) + 12}
                        textAnchor="end"
                        className="fill-rose-700 text-[10px] font-mono font-semibold"
                      >
                        LCL = {formatStat(limits.lcl, 2)}
                      </text>

                      {/* Series Line */}
                      <polyline
                        fill="none"
                        stroke="#1D4ED8"
                        strokeWidth={1.3}
                        strokeOpacity={0.7}
                        points={series
                          .map((s, idx) => `${cScaleX(idx).toFixed(1)},${cScaleY(s.val).toFixed(1)}`)
                          .join(' ')}
                      />

                      {/* Points */}
                      {series.map((s, idx) => {
                        const isOoc = oocSet.has(idx);
                        const isSel = selectedIndices.has(s.rowIndex);
                        return (
                          <circle
                            key={s.rowIndex}
                            cx={cScaleX(idx)}
                            cy={cScaleY(s.val)}
                            r={isOoc ? 5.2 : isSel ? 4.8 : 2.8}
                            fill={isOoc ? '#DC2626' : '#1D4ED8'}
                            stroke={isSel ? '#0F172A' : '#FFFFFF'}
                            strokeWidth={isSel ? 1.5 : 0.5}
                            className="cursor-pointer"
                            onClick={() => onSelectIndices(new Set([s.rowIndex]))}
                          >
                            <title>{`Obs #${idx + 1}: ${formatStat(s.val, 2)}${isOoc ? ' (Out of Control)' : ''}`}</title>
                          </circle>
                        );
                      })}

                      <text
                        x={PAD.left + PLOT_W / 2}
                        y={SVG_H - 12}
                        textAnchor="middle"
                        className="fill-slate-700 text-xs font-medium"
                      >
                        Observation Sequence (n = {series.length})
                      </text>
                    </>
                  );
                })()}

              {/* PARALLEL COORDINATES */}
              {config.chartKind === 'parallel' && parallelData && parallelData.axes.length >= 2 && (
                <>
                  {filteredIndices.slice(0, 180).map((rowIndex) => {
                    const row = dataset.rows[rowIndex];
                    const isSel = selectedIndices.has(rowIndex);
                    const pts: string[] = [];
                    parallelData.axes.forEach((ax, i) => {
                      const val = Number(row[ax.name]);
                      if (!Number.isFinite(val)) return;
                      const x = PAD.left + (i / (parallelData.axes.length - 1)) * PLOT_W;
                      const norm = (val - ax.min) / (ax.max - ax.min || 1);
                      const y = PAD.top + PLOT_H - norm * PLOT_H;
                      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
                    });
                    if (pts.length < 2) return null;
                    return (
                      <polyline
                        key={rowIndex}
                        fill="none"
                        stroke={isSel ? '#1D4ED8' : '#64748B'}
                        strokeWidth={isSel ? 1.8 : 1}
                        strokeOpacity={hasSelection ? (isSel ? 0.9 : 0.1) : 0.25}
                        points={pts.join(' ')}
                        className="cursor-pointer"
                        onClick={() => onSelectIndices(new Set([rowIndex]))}
                      />
                    );
                  })}

                  {parallelData.axes.map((ax, i) => {
                    const x = PAD.left + (i / (parallelData.axes.length - 1)) * PLOT_W;
                    return (
                      <g key={ax.name}>
                        <line
                          x1={x}
                          x2={x}
                          y1={PAD.top}
                          y2={PAD.top + PLOT_H}
                          stroke="#334155"
                          strokeWidth={1.4}
                        />
                        <text
                          x={x}
                          y={PAD.top - 8}
                          textAnchor="middle"
                          className="fill-slate-500 text-[10px] font-mono tabular-nums"
                        >
                          {formatStat(ax.max, 1)}
                        </text>
                        <text
                          x={x}
                          y={PAD.top + PLOT_H + 15}
                          textAnchor="middle"
                          className="fill-slate-500 text-[10px] font-mono tabular-nums"
                        >
                          {formatStat(ax.min, 1)}
                        </text>
                        <text
                          x={x}
                          y={PAD.top + PLOT_H + 34}
                          textAnchor="middle"
                          className="fill-slate-800 text-[11px] font-medium"
                        >
                          {ax.name.length > 13 ? `${ax.name.slice(0, 12)}…` : ax.name}
                        </text>
                      </g>
                    );
                  })}
                </>
              )}
            </svg>

            {/* Compact Crosshair Hover Readout */}
            {hoverInfo && (
              <div className="pointer-events-none absolute top-3 right-3 px-3 py-2 bg-slate-900/95 text-white rounded text-xs shadow-md">
                <div className="font-medium">{hoverInfo.title}</div>
                <div className="font-mono text-[11px] text-slate-200 mt-0.5 tabular-nums">
                  {hoverInfo.detail}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Statistical Diagnostics & Fit Inspector */}
        <aside className="w-full xl:w-[300px] shrink-0 border-t xl:border-t-0 xl:border-l border-slate-200 bg-slate-50 p-4 sm:p-5 space-y-5">
          {/* Model Fit Summary */}
          <section>
            <h2 className="text-xs font-semibold text-slate-900 mb-2.5">
              {config.fitMode === 'quadratic' ? 'Quadratic Fit Summary' : 'Linear Fit Diagnostics'}
            </h2>
            {config.fitMode === 'quadratic' && quadraticFit ? (
              <dl className="space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <dt className="text-slate-500">R²</dt>
                  <dd className="font-mono tabular-nums font-semibold text-slate-900">
                    {formatStat(quadraticFit.rSquared, 4)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">RMSE</dt>
                  <dd className="font-mono tabular-nums text-slate-800">
                    {formatStat(quadraticFit.rmse, 3)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Observations</dt>
                  <dd className="font-mono tabular-nums text-slate-800">{quadraticFit.n}</dd>
                </div>
                <div className="pt-2 border-t border-slate-200 font-mono text-[11px] text-slate-700 break-words">
                  y = {formatStat(quadraticFit.a, 4)}x² + {formatStat(quadraticFit.b, 3)}x +{' '}
                  {formatStat(quadraticFit.c, 2)}
                </div>
              </dl>
            ) : linearFit ? (
              <div className="space-y-3">
                <dl className="space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-slate-500">R²</dt>
                    <dd
                      data-testid="fit-rsquared"
                      className="font-mono tabular-nums font-semibold text-slate-900"
                    >
                      {formatStat(linearFit.rSquared, 4)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Adjusted R²</dt>
                    <dd className="font-mono tabular-nums text-slate-800">
                      {formatStat(linearFit.adjRSquared, 4)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Pearson r</dt>
                    <dd className="font-mono tabular-nums text-slate-800">
                      {formatStat(linearFit.r, 4)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">RMSE</dt>
                    <dd className="font-mono tabular-nums text-slate-800">
                      {formatStat(linearFit.rmse, 3)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">F Ratio</dt>
                    <dd className="font-mono tabular-nums text-slate-800">
                      {formatStat(linearFit.fStat, 2)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Prob &gt; F</dt>
                    <dd
                      className={`font-mono tabular-nums font-medium ${
                        linearFit.pValue < 0.05 ? 'text-blue-700' : 'text-slate-700'
                      }`}
                    >
                      {formatPValue(linearFit.pValue)}
                    </dd>
                  </div>
                </dl>

                <div className="pt-2 border-t border-slate-200 font-mono text-[11px] text-slate-700">
                  {config.yColumn} = {formatStat(linearFit.intercept, 3)}{' '}
                  {linearFit.slope >= 0 ? '+' : '−'} {formatStat(Math.abs(linearFit.slope), 4)} ·{' '}
                  {config.xColumn}
                </div>

                {/* Compact ANOVA Table */}
                <div className="pt-2 border-t border-slate-200">
                  <h3 className="text-[11px] font-semibold text-slate-700 mb-1.5">
                    Analysis of Variance
                  </h3>
                  <table className="w-full text-[11px] font-mono tabular-nums">
                    <thead>
                      <tr className="text-slate-500 border-b border-slate-200">
                        <th className="text-left font-medium py-1">Source</th>
                        <th className="text-right font-medium py-1">DF</th>
                        <th className="text-right font-medium py-1">Sum Sq</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 text-slate-700">
                      <tr>
                        <td className="py-1 font-sans">Model</td>
                        <td className="text-right py-1">{linearFit.dfRegression}</td>
                        <td className="text-right py-1">{formatStat(linearFit.ssRegression, 1)}</td>
                      </tr>
                      <tr>
                        <td className="py-1 font-sans">Error</td>
                        <td className="text-right py-1">{linearFit.dfResidual}</td>
                        <td className="text-right py-1">{formatStat(linearFit.ssResidual, 1)}</td>
                      </tr>
                      <tr className="font-semibold text-slate-900">
                        <td className="py-1 font-sans">C. Total</td>
                        <td className="text-right py-1">{linearFit.n - 1}</td>
                        <td className="text-right py-1">{formatStat(linearFit.ssTotal, 1)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Select two continuous variables with at least 3 valid pairs to compute regression diagnostics.
              </p>
            )}
          </section>

          {/* Response Summary: Active vs Selected */}
          {yStatsAll && (
            <section className="pt-4 border-t border-slate-200">
              <h2 className="text-xs font-semibold text-slate-900 mb-2">
                {config.yColumn} Summary
              </h2>
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-[11px] text-slate-500 border-b border-slate-200">
                    <th className="text-left font-medium py-1">Metric</th>
                    <th className="text-right font-medium py-1">Active</th>
                    {yStatsSelected && (
                      <th className="text-right font-medium py-1 text-blue-700">Selected</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 font-mono tabular-nums text-slate-800">
                  <tr>
                    <td className="py-1 font-sans text-slate-600">N</td>
                    <td className="text-right py-1">{yStatsAll.n}</td>
                    {yStatsSelected && (
                      <td className="text-right py-1 text-blue-700 font-semibold">
                        {yStatsSelected.n}
                      </td>
                    )}
                  </tr>
                  <tr>
                    <td className="py-1 font-sans text-slate-600">Mean</td>
                    <td className="text-right py-1">{formatStat(yStatsAll.mean, 3)}</td>
                    {yStatsSelected && (
                      <td className="text-right py-1 text-blue-700 font-semibold">
                        {formatStat(yStatsSelected.mean, 3)}
                      </td>
                    )}
                  </tr>
                  <tr>
                    <td className="py-1 font-sans text-slate-600">Std Dev</td>
                    <td className="text-right py-1">{formatStat(yStatsAll.stdDev, 3)}</td>
                    {yStatsSelected && (
                      <td className="text-right py-1 text-blue-700">
                        {formatStat(yStatsSelected.stdDev, 3)}
                      </td>
                    )}
                  </tr>
                  <tr>
                    <td className="py-1 font-sans text-slate-600">Median</td>
                    <td className="text-right py-1">{formatStat(yStatsAll.median, 3)}</td>
                    {yStatsSelected && (
                      <td className="text-right py-1 text-blue-700">
                        {formatStat(yStatsSelected.median, 3)}
                      </td>
                    )}
                  </tr>
                  <tr>
                    <td className="py-1 font-sans text-slate-600">IQR</td>
                    <td className="text-right py-1">{formatStat(yStatsAll.iqr, 3)}</td>
                    {yStatsSelected && (
                      <td className="text-right py-1 text-blue-700">
                        {formatStat(yStatsSelected.iqr, 3)}
                      </td>
                    )}
                  </tr>
                </tbody>
              </table>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
};

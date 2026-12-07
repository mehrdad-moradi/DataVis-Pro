import React, { useMemo, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { Dataset } from '../types/dataset';
import {
  computeCorrelationPair,
  computeLinearRegression,
  formatPValue,
  formatStat,
} from '../utils/statistics';

interface MultivariateViewProps {
  dataset: Dataset;
  filteredIndices: number[];
  selectedIndices: Set<number>;
  onInspectPairInGraphBuilder: (xCol: string, yCol: string) => void;
}

function correlationBg(r: number): string {
  if (!Number.isFinite(r)) return '#F8FAFC';
  const mag = Math.min(1, Math.abs(r));
  if (r >= 0) {
    return `rgba(29, 78, 216, ${(0.08 + mag * 0.72).toFixed(2)})`;
  }
  return `rgba(220, 38, 38, ${(0.08 + mag * 0.72).toFixed(2)})`;
}

export const MultivariateView: React.FC<MultivariateViewProps> = ({
  dataset,
  filteredIndices,
  selectedIndices,
  onInspectPairInGraphBuilder,
}) => {
  const [method, setMethod] = useState<'pearson' | 'spearman'>('pearson');
  const numericCols = useMemo(
    () => dataset.columns.filter((c) => c.modelingType === 'continuous').map((c) => c.name),
    [dataset.columns]
  );

  const [focusedPair, setFocusedPair] = useState<[string, string]>(() => [
    numericCols[Math.max(0, numericCols.length - 2)] ?? '',
    numericCols[numericCols.length - 1] ?? '',
  ]);

  const activeX = numericCols.includes(focusedPair[0])
    ? focusedPair[0]
    : numericCols[0] ?? '';
  const activeY = numericCols.includes(focusedPair[1])
    ? focusedPair[1]
    : numericCols[1] ?? numericCols[0] ?? '';

  const matrix = useMemo(() => {
    const colArrays = new Map<string, number[]>();
    for (const col of numericCols) {
      colArrays.set(
        col,
        filteredIndices.map((i) => Number(dataset.rows[i][col]))
      );
    }

    const grid: Record<string, Record<string, { r: number; n: number; pValue: number }>> = {};
    const pairs: Array<{ x: string; y: string; r: number; pValue: number; n: number }> = [];

    for (let i = 0; i < numericCols.length; i++) {
      const rCol = numericCols[i];
      grid[rCol] = {};
      for (let j = 0; j < numericCols.length; j++) {
        const cCol = numericCols[j];
        if (i === j) {
          grid[rCol][cCol] = { r: 1, n: filteredIndices.length, pValue: 0 };
        } else {
          const res = computeCorrelationPair(
            colArrays.get(rCol)!,
            colArrays.get(cCol)!,
            method
          );
          grid[rCol][cCol] = res;
          if (j > i && Number.isFinite(res.r)) {
            pairs.push({ x: rCol, y: cCol, r: res.r, pValue: res.pValue, n: res.n });
          }
        }
      }
    }

    pairs.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
    return { grid, pairs };
  }, [dataset, filteredIndices, numericCols, method]);

  // Pairwise preview scatter data
  const preview = useMemo(() => {
    if (!activeX || !activeY) return null;
    const pts: Array<{ rowIndex: number; x: number; y: number }> = [];
    for (const idx of filteredIndices) {
      const x = Number(dataset.rows[idx][activeX]);
      const y = Number(dataset.rows[idx][activeY]);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        pts.push({ rowIndex: idx, x, y });
      }
    }
    if (pts.length === 0) return null;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const reg = computeLinearRegression(xs, ys);
    return { pts, minX, maxX, minY, maxY, reg };
  }, [dataset, filteredIndices, activeX, activeY]);

  if (numericCols.length < 2) {
    return (
      <div className="p-8 text-sm text-slate-500">
        At least two continuous columns are required for Multivariate Correlation analysis.
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 overflow-y-auto h-full bg-white space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <div>
          <h1 className="text-base sm:text-lg font-semibold text-slate-900">
            Multivariate Correlation Matrix
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Click any cell in the correlation matrix to inspect the bivariate scatter fit and jump straight into Graph Builder.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Correlation coefficient method"
          className="inline-flex items-center p-0.5 bg-slate-100 rounded-md"
        >
          <button
            type="button"
            role="tab"
            aria-selected={method === 'pearson'}
            onClick={() => setMethod('pearson')}
            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
              method === 'pearson'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Pearson r
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={method === 'spearman'}
            onClick={() => setMethod('spearman')}
            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
              method === 'spearman'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Spearman ρ
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Heatmap Table */}
        <div className="xl:col-span-8 overflow-x-auto border border-slate-200 rounded-md">
          <table className="w-full table-fixed border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className="w-[140px] px-2.5 py-2 text-left font-semibold text-slate-700">
                  Variable
                </th>
                {numericCols.map((col) => (
                  <th
                    key={col}
                    title={col}
                    className="px-1 py-2 text-center font-medium text-slate-700 text-[11px] truncate"
                  >
                    {col.length > 9 ? `${col.slice(0, 8)}…` : col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {numericCols.map((rCol) => (
                <tr key={rCol} className="border-t border-slate-200">
                  <th
                    title={rCol}
                    className="px-2.5 py-2 text-left font-medium text-slate-800 bg-slate-50 text-[11px] truncate"
                  >
                    {rCol}
                  </th>
                  {numericCols.map((cCol) => {
                    const cell = matrix.grid[rCol]?.[cCol];
                    const r = cell?.r ?? NaN;
                    const isDiag = rCol === cCol;
                    const isFocused =
                      (activeX === cCol && activeY === rCol) ||
                      (activeX === rCol && activeY === cCol);
                    const darkText = !Number.isFinite(r) || Math.abs(r) < 0.55;

                    return (
                      <td key={cCol} className="p-0.5 text-center">
                        <button
                          type="button"
                          disabled={isDiag}
                          onClick={() => setFocusedPair([cCol, rCol])}
                          style={{
                            backgroundColor: isDiag ? '#F1F5F9' : correlationBg(r),
                          }}
                          className={`w-full h-9 px-0.5 font-mono tabular-nums text-[11px] rounded-xs transition-transform ${
                            isDiag
                              ? 'text-slate-400 cursor-default'
                              : `${darkText ? 'text-slate-900' : 'text-white'} cursor-pointer hover:ring-2 hover:ring-slate-900`
                          } ${isFocused && !isDiag ? 'ring-2 ring-slate-900 font-semibold' : ''}`}
                        >
                          {isDiag ? '1.00' : formatStat(r, 2)}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Pairwise Inspector */}
        <div className="xl:col-span-4 border border-slate-200 rounded-md p-4 bg-slate-50 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 leading-snug break-words">
                {activeY} vs. {activeX}
              </h2>
              <p className="text-xs font-mono tabular-nums text-slate-600 mt-1">
                {method === 'pearson' ? 'r' : 'ρ'} ={' '}
                {formatStat(matrix.grid[activeY]?.[activeX]?.r, 4)} · p ={' '}
                {formatPValue(matrix.grid[activeY]?.[activeX]?.pValue ?? NaN)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onInspectPairInGraphBuilder(activeX, activeY)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Graph</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {preview && (
            <div className="bg-white border border-slate-200 rounded p-2">
              <svg viewBox="0 0 320 210" className="w-full h-auto block">
                {preview.pts.map((p) => {
                  const sx =
                    28 +
                    ((p.x - preview.minX) / (preview.maxX - preview.minX || 1)) * 272;
                  const sy =
                    186 -
                    ((p.y - preview.minY) / (preview.maxY - preview.minY || 1)) * 164;
                  const isSel = selectedIndices.has(p.rowIndex);
                  return (
                    <circle
                      key={p.rowIndex}
                      cx={sx}
                      cy={sy}
                      r={isSel ? 4 : 3}
                      fill={isSel ? '#DC2626' : '#1D4ED8'}
                      fillOpacity={selectedIndices.size > 0 && !isSel ? 0.2 : 0.75}
                    />
                  );
                })}
                {preview.reg && (
                  <polyline
                    fill="none"
                    stroke="#DC2626"
                    strokeWidth={1.8}
                    points={preview.reg.curvePoints
                      .map((pt) => {
                        const sx =
                          28 +
                          ((pt.x - preview.minX) / (preview.maxX - preview.minX || 1)) * 272;
                        const sy =
                          186 -
                          ((pt.y - preview.minY) / (preview.maxY - preview.minY || 1)) * 164;
                        return `${sx.toFixed(1)},${sy.toFixed(1)}`;
                      })
                      .join(' ')}
                  />
                )}
                <line x1={28} x2={300} y1={186} y2={186} stroke="#94A3B8" />
                <line x1={28} x2={28} y1={20} y2={186} stroke="#94A3B8" />
              </svg>
            </div>
          )}

          {/* Strongest Ranked Correlations */}
          <div>
            <h3 className="text-xs font-semibold text-slate-800 mb-2">
              Strongest Variable Pairs
            </h3>
            <ul className="divide-y divide-slate-200 text-xs">
              {matrix.pairs.slice(0, 6).map((pair) => (
                <li key={`${pair.x}-${pair.y}`}>
                  <button
                    type="button"
                    onClick={() => setFocusedPair([pair.x, pair.y])}
                    className="w-full py-2 flex items-center justify-between gap-2 text-left hover:text-blue-700 cursor-pointer"
                  >
                    <span className="truncate text-slate-700">
                      {pair.x} × {pair.y}
                    </span>
                    <span
                      className={`font-mono tabular-nums font-medium shrink-0 ${
                        pair.r >= 0 ? 'text-blue-700' : 'text-rose-700'
                      }`}
                    >
                      {pair.r >= 0 ? '+' : ''}
                      {formatStat(pair.r, 3)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};

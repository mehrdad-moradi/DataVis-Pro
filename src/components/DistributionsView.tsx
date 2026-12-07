import React from 'react';
import type { Dataset } from '../types/dataset';
import {
  computeBoxPlotStats,
  computeHistogram,
  computeSummaryStats,
  formatStat,
} from '../utils/statistics';
import { ModelingGlyph } from './LocalDataFilterSidebar';

interface DistributionsViewProps {
  dataset: Dataset;
  filteredIndices: number[];
  selectedIndices: Set<number>;
  onSelectIndices: (next: Set<number>) => void;
}

export const DistributionsView: React.FC<DistributionsViewProps> = ({
  dataset,
  filteredIndices,
  selectedIndices,
  onSelectIndices,
}) => {
  const hasSelection = selectedIndices.size > 0;

  return (
    <div className="p-4 sm:p-6 overflow-y-auto h-full bg-white">
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-5 pb-3 border-b border-slate-200">
        <div>
          <h1 className="text-base sm:text-lg font-semibold text-slate-900">
            Distributions & Summary Statistics
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Click any histogram bar or category frequency bar to brush linked observations across the entire workbench.
          </p>
        </div>
        {hasSelection && (
          <button
            type="button"
            onClick={() => onSelectIndices(new Set())}
            className="px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            Clear Selection ({selectedIndices.size})
          </button>
        )}
      </div>

      {filteredIndices.length === 0 ? (
        <div className="p-12 text-center text-sm text-slate-500 border border-slate-200 rounded-md">
          No active rows match the current Local Data Filter. Adjust or reset filters in the left sidebar.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {dataset.columns.map((col) => {
            if (col.modelingType === 'continuous') {
              const indexed = filteredIndices
                .map((rowIndex) => ({
                  rowIndex,
                  value: Number(dataset.rows[rowIndex][col.name]),
                }))
                .filter((item) => Number.isFinite(item.value));

              const vals = indexed.map((i) => i.value);
              const stats = computeSummaryStats(vals);
              const box = computeBoxPlotStats(vals);
              const bins = computeHistogram(indexed, 12);
              const maxBinCount = Math.max(1, ...bins.map((b) => b.count));

              if (!stats || !box) return null;
              const minVal = bins[0]?.x0 ?? stats.min;
              const maxVal = bins[bins.length - 1]?.x1 ?? stats.max;
              const span = maxVal - minVal || 1;
              const toPct = (v: number) => ((v - minVal) / span) * 100;

              return (
                <section
                  key={col.name}
                  className="border border-slate-200 rounded-md bg-white p-4 flex flex-col"
                >
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <ModelingGlyph type={col.modelingType} />
                      <h2 className="text-sm font-semibold text-slate-900 truncate">
                        {col.name}
                      </h2>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                      n = {stats.n}
                    </span>
                  </div>

                  {/* Outlier Box Plot Strip */}
                  <div className="mb-1.5">
                    <svg viewBox="0 0 260 28" className="w-full h-7 block">
                      <line
                        x1={(toPct(box.whiskerLow) / 100) * 260}
                        x2={(toPct(box.whiskerHigh) / 100) * 260}
                        y1={14}
                        y2={14}
                        stroke="#64748B"
                        strokeWidth={1.2}
                      />
                      <line
                        x1={(toPct(box.whiskerLow) / 100) * 260}
                        x2={(toPct(box.whiskerLow) / 100) * 260}
                        y1={8}
                        y2={20}
                        stroke="#64748B"
                        strokeWidth={1.2}
                      />
                      <line
                        x1={(toPct(box.whiskerHigh) / 100) * 260}
                        x2={(toPct(box.whiskerHigh) / 100) * 260}
                        y1={8}
                        y2={20}
                        stroke="#64748B"
                        strokeWidth={1.2}
                      />
                      <rect
                        x={(toPct(box.q1) / 100) * 260}
                        y={5}
                        width={Math.max(2, ((toPct(box.q3) - toPct(box.q1)) / 100) * 260)}
                        height={18}
                        fill="#DBEAFE"
                        stroke="#1D4ED8"
                        strokeWidth={1.3}
                      />
                      <line
                        x1={(toPct(box.median) / 100) * 260}
                        x2={(toPct(box.median) / 100) * 260}
                        y1={5}
                        y2={23}
                        stroke="#0F172A"
                        strokeWidth={2}
                      />
                      {box.outliers.map((ov, idx) => (
                        <circle
                          key={idx}
                          cx={(toPct(ov) / 100) * 260}
                          cy={14}
                          r={2.5}
                          fill="none"
                          stroke="#DC2626"
                          strokeWidth={1.2}
                        />
                      ))}
                    </svg>
                  </div>

                  {/* Interactive Linked Histogram */}
                  <div className="mb-3">
                    <svg viewBox="0 0 260 116" className="w-full h-28 block">
                      {bins.map((bin, idx) => {
                        const barW = 260 / bins.length;
                        const x = idx * barW;
                        const h = (bin.count / maxBinCount) * 94;
                        const selCount = hasSelection
                          ? bin.rowIndices.filter((ri) => selectedIndices.has(ri)).length
                          : 0;
                        const selH = (selCount / maxBinCount) * 94;

                        return (
                          <g
                            key={idx}
                            className="cursor-pointer"
                            onClick={() => onSelectIndices(new Set(bin.rowIndices))}
                          >
                            <rect
                              x={x + 1}
                              y={98 - h}
                              width={Math.max(2, barW - 2)}
                              height={h}
                              fill={hasSelection ? '#CBD5E1' : '#94A3B8'}
                            >
                              <title>{`[${formatStat(bin.x0, 2)}, ${formatStat(bin.x1, 2)}]: ${bin.count} rows`}</title>
                            </rect>
                            {selCount > 0 && (
                              <rect
                                x={x + 1}
                                y={98 - selH}
                                width={Math.max(2, barW - 2)}
                                height={selH}
                                fill="#1D4ED8"
                              />
                            )}
                          </g>
                        );
                      })}
                      <line x1={0} x2={260} y1={98} y2={98} stroke="#94A3B8" />
                      <text
                        x={2}
                        y={112}
                        className="fill-slate-500 text-[10px] font-mono tabular-nums"
                      >
                        {formatStat(minVal, 1)}
                      </text>
                      <text
                        x={258}
                        y={112}
                        textAnchor="end"
                        className="fill-slate-500 text-[10px] font-mono tabular-nums"
                      >
                        {formatStat(maxVal, 1)}
                      </text>
                    </svg>
                  </div>

                  {/* Quantiles & Summary Stats Side-by-Side */}
                  <div className="grid grid-cols-2 gap-4 pt-3 border-t border-slate-100 text-[11px]">
                    <dl className="space-y-1">
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Max</dt>
                        <dd className="font-mono tabular-nums text-slate-800">
                          {formatStat(stats.max, 2)}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">75% Q3</dt>
                        <dd className="font-mono tabular-nums text-slate-800">
                          {formatStat(stats.q3, 2)}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Median</dt>
                        <dd className="font-mono tabular-nums font-semibold text-slate-900">
                          {formatStat(stats.median, 2)}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">25% Q1</dt>
                        <dd className="font-mono tabular-nums text-slate-800">
                          {formatStat(stats.q1, 2)}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Min</dt>
                        <dd className="font-mono tabular-nums text-slate-800">
                          {formatStat(stats.min, 2)}
                        </dd>
                      </div>
                    </dl>

                    <dl className="space-y-1">
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Mean</dt>
                        <dd className="font-mono tabular-nums font-semibold text-slate-900">
                          {formatStat(stats.mean, 2)}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Std Dev</dt>
                        <dd className="font-mono tabular-nums text-slate-800">
                          {formatStat(stats.stdDev, 2)}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Std Err</dt>
                        <dd className="font-mono tabular-nums text-slate-800">
                          {formatStat(stats.stdErr, 3)}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">95% High</dt>
                        <dd className="font-mono tabular-nums text-slate-800">
                          {formatStat(stats.ci95High, 2)}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">95% Low</dt>
                        <dd className="font-mono tabular-nums text-slate-800">
                          {formatStat(stats.ci95Low, 2)}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </section>
              );
            }

            // Categorical Frequency Panel (skip high-cardinality ID columns)
            if (col.uniqueCount > 20) return null;
            const freqMap = new Map<string, number[]>();
            for (const idx of filteredIndices) {
              const label = String(dataset.rows[idx][col.name] ?? '(Missing)');
              if (!freqMap.has(label)) freqMap.set(label, []);
              freqMap.get(label)!.push(idx);
            }
            const entries = Array.from(freqMap.entries()).sort((a, b) => b[1].length - a[1].length);
            const maxFreq = Math.max(1, ...entries.map((e) => e[1].length));

            return (
              <section
                key={col.name}
                className="border border-slate-200 rounded-md bg-white p-4 flex flex-col"
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <ModelingGlyph type={col.modelingType} />
                    <h2 className="text-sm font-semibold text-slate-900 truncate">{col.name}</h2>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                    {entries.length} levels
                  </span>
                </div>

                <div className="space-y-2.5 flex-1">
                  {entries.map(([level, rowIndices]) => {
                    const pct = (rowIndices.length / filteredIndices.length) * 100;
                    const selInLevel = hasSelection
                      ? rowIndices.filter((i) => selectedIndices.has(i)).length
                      : 0;
                    return (
                      <button
                        key={level}
                        type="button"
                        onClick={() => onSelectIndices(new Set(rowIndices))}
                        className="w-full text-left group cursor-pointer"
                      >
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="text-slate-800 font-medium group-hover:text-blue-700 truncate">
                            {level}
                          </span>
                          <span className="font-mono tabular-nums text-slate-500 ml-2 shrink-0">
                            {rowIndices.length} ({pct.toFixed(1)}%)
                          </span>
                        </div>
                        <div className="h-3 bg-slate-100 rounded-xs overflow-hidden relative">
                          <div
                            className="h-full bg-slate-300"
                            style={{ width: `${(rowIndices.length / maxFreq) * 100}%` }}
                          />
                          {selInLevel > 0 && (
                            <div
                              className="h-full bg-blue-700 absolute top-0 left-0"
                              style={{ width: `${(selInLevel / maxFreq) * 100}%` }}
                            />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};

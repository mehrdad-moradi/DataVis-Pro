import React, { useState } from 'react';
import { Filter, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import type { ColumnSpec, Dataset, FilterMap } from '../types/dataset';
import { getDistinctCategories, getNumericBounds } from '../utils/filtering';

interface LocalDataFilterSidebarProps {
  dataset: Dataset;
  filters: FilterMap;
  filteredIndices: number[];
  selectedIndices: Set<number>;
  onChangeFilters: (next: FilterMap) => void;
  onClearSelection: () => void;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
}

export function ModelingGlyph({ type }: { type: ColumnSpec['modelingType'] }) {
  if (type === 'continuous') {
    return (
      <span
        title="Continuous numeric"
        aria-label="Continuous"
        className="inline-block w-3.5 text-center font-mono text-[11px] font-semibold text-blue-700 shrink-0"
      >
        ▲
      </span>
    );
  }
  if (type === 'ordinal') {
    return (
      <span
        title="Ordinal"
        aria-label="Ordinal"
        className="inline-block w-3.5 text-center font-mono text-[11px] font-semibold text-emerald-700 shrink-0"
      >
        ▮
      </span>
    );
  }
  return (
    <span
      title="Nominal categorical"
      aria-label="Nominal"
      className="inline-block w-3.5 text-center font-mono text-[11px] font-semibold text-rose-700 shrink-0"
    >
      ▮
    </span>
  );
}

export const LocalDataFilterSidebar: React.FC<LocalDataFilterSidebarProps> = ({
  dataset,
  filters,
  filteredIndices,
  selectedIndices,
  onChangeFilters,
  onClearSelection,
  isOpenMobile,
  onCloseMobile,
}) => {
  const [columnToAdd, setColumnToAdd] = useState<string>('');

  const availableToAdd = dataset.columns.filter((c) => !(c.name in filters));
  const selectedColName =
    columnToAdd && availableToAdd.some((c) => c.name === columnToAdd)
      ? columnToAdd
      : availableToAdd[0]?.name ?? '';

  const handleAddFilter = (targetColName?: string) => {
    const colName = targetColName ?? selectedColName;
    if (!colName || colName in filters) return;
    const col = dataset.columns.find((c) => c.name === colName);
    if (!col) return;

    if (col.modelingType === 'continuous') {
      const bounds = getNumericBounds(dataset.rows, col.name);
      if (!bounds) return;
      onChangeFilters({
        ...filters,
        [col.name]: { type: 'numeric', min: bounds.min, max: bounds.max },
      });
    } else {
      const categories = getDistinctCategories(dataset.rows, col.name);
      onChangeFilters({
        ...filters,
        [col.name]: { type: 'categorical', selected: categories },
      });
    }
  };

  const handleRemoveFilter = (colName: string) => {
    const next = { ...filters };
    delete next[colName];
    onChangeFilters(next);
  };

  const activeFilterEntries = Object.entries(filters);

  const sidebarContent = (
    <div className="flex flex-col h-full bg-slate-50 border-r border-slate-200 text-slate-900">
      {/* Dataset overview section */}
      <div className="p-4 border-b border-slate-200 bg-white">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 truncate">
              {dataset.name}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {dataset.sourceLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close filter panel"
            className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-3 flex items-center gap-2 text-xs text-slate-600 font-mono tabular-nums">
          <span data-testid="active-row-count">
            {filteredIndices.length} / {dataset.rows.length} rows
          </span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span>{dataset.columns.length} cols</span>
        </div>

        {selectedIndices.size > 0 && (
          <div className="mt-2 flex items-center justify-between gap-2 text-xs">
            <span
              className="font-mono tabular-nums text-blue-700 font-medium"
              data-testid="selected-row-count"
            >
              {selectedIndices.size} selected
            </span>
            <button
              type="button"
              onClick={onClearSelection}
              className="font-medium text-blue-700 hover:text-blue-800 underline underline-offset-2 cursor-pointer"
            >
              Clear selection
            </button>
          </div>
        )}
      </div>

      {/* Local Data Filter Controls */}
      <div className="p-4 border-b border-slate-200">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
            <Filter className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <span>Local Data Filter</span>
          </div>
          {activeFilterEntries.length > 0 && (
            <button
              type="button"
              onClick={() => onChangeFilters({})}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <label htmlFor="add-filter-select" className="sr-only">
            Column to filter
          </label>
          <select
            id="add-filter-select"
            value={selectedColName}
            onChange={(e) => setColumnToAdd(e.target.value)}
            disabled={availableToAdd.length === 0}
            className="flex-1 min-w-0 h-8 px-2 text-xs bg-white border border-slate-300 rounded text-slate-800 focus:border-blue-600"
          >
            {availableToAdd.length === 0 ? (
              <option value="">All columns filtered</option>
            ) : (
              availableToAdd.map((col) => (
                <option key={col.name} value={col.name}>
                  {col.name}
                </option>
              ))
            )}
          </select>
          <button
            type="button"
            onClick={() => handleAddFilter()}
            disabled={!selectedColName}
            aria-label="Add column filter"
            className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium bg-white border border-slate-300 text-slate-800 hover:bg-slate-100 disabled:opacity-40 rounded cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add</span>
          </button>
        </div>
      </div>

      {/* Scrollable Active Filters + Column Inventory */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-200">
        {activeFilterEntries.length > 0 ? (
          <div className="p-4 space-y-4">
            {activeFilterEntries.map(([colName, filter]) => {
              if (filter.type === 'numeric') {
                const bounds = getNumericBounds(dataset.rows, colName) ?? {
                  min: filter.min,
                  max: filter.max,
                };
                const step =
                  bounds.max - bounds.min > 0
                    ? Number(((bounds.max - bounds.min) / 100).toPrecision(2))
                    : 0.1;

                return (
                  <div
                    key={colName}
                    className="pb-3 border-b border-slate-200 last:border-b-0 last:pb-0"
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-xs font-semibold text-slate-800 truncate">
                        {colName}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveFilter(colName)}
                        aria-label={`Remove filter for ${colName}`}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label
                          htmlFor={`filter-min-${colName}`}
                          className="block text-[11px] text-slate-500 mb-0.5"
                        >
                          Min
                        </label>
                        <input
                          id={`filter-min-${colName}`}
                          type="number"
                          step={step}
                          value={filter.min}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (Number.isFinite(val)) {
                              onChangeFilters({
                                ...filters,
                                [colName]: { ...filter, min: val },
                              });
                            }
                          }}
                          className="w-full h-7 px-2 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`filter-max-${colName}`}
                          className="block text-[11px] text-slate-500 mb-0.5"
                        >
                          Max
                        </label>
                        <input
                          id={`filter-max-${colName}`}
                          type="number"
                          step={step}
                          value={filter.max}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (Number.isFinite(val)) {
                              onChangeFilters({
                                ...filters,
                                [colName]: { ...filter, max: val },
                              });
                            }
                          }}
                          className="w-full h-7 px-2 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded"
                        />
                      </div>
                    </div>
                    <div className="mt-2 space-y-1">
                      <input
                        type="range"
                        aria-label={`${colName} minimum bound`}
                        min={bounds.min}
                        max={bounds.max}
                        step={step}
                        value={Math.max(bounds.min, Math.min(bounds.max, filter.min))}
                        onChange={(e) => {
                          const nextMin = Number(e.target.value);
                          onChangeFilters({
                            ...filters,
                            [colName]: {
                              ...filter,
                              min: Math.min(nextMin, filter.max),
                            },
                          });
                        }}
                        className="w-full accent-blue-700 h-1.5 cursor-pointer"
                      />
                      <input
                        type="range"
                        aria-label={`${colName} maximum bound`}
                        min={bounds.min}
                        max={bounds.max}
                        step={step}
                        value={Math.max(bounds.min, Math.min(bounds.max, filter.max))}
                        onChange={(e) => {
                          const nextMax = Number(e.target.value);
                          onChangeFilters({
                            ...filters,
                            [colName]: {
                              ...filter,
                              max: Math.max(nextMax, filter.min),
                            },
                          });
                        }}
                        className="w-full accent-blue-700 h-1.5 cursor-pointer"
                      />
                    </div>
                  </div>
                );
              }

              const categories = getDistinctCategories(dataset.rows, colName);
              return (
                <div
                  key={colName}
                  className="pb-3 border-b border-slate-200 last:border-b-0 last:pb-0"
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-xs font-semibold text-slate-800 truncate">
                      {colName}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveFilter(colName)}
                      aria-label={`Remove filter for ${colName}`}
                      className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {categories.slice(0, 24).map((cat) => {
                      const checked = filter.selected.includes(cat);
                      return (
                        <label
                          key={cat}
                          className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              const nextSelected = checked
                                ? filter.selected.filter((v) => v !== cat)
                                : [...filter.selected, cat];
                              onChangeFilters({
                                ...filters,
                                [colName]: { type: 'categorical', selected: nextSelected },
                              });
                            }}
                            className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                          />
                          <span className="truncate">{cat}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="px-4 py-3 text-xs text-slate-500">
            No active filters. Pick any column above or below to slice all linked plots.
          </div>
        )}

        {/* Column Modeling Inventory */}
        <div className="p-4">
          <h3 className="text-xs font-semibold text-slate-700 mb-2">
            Columns ({dataset.columns.length})
          </h3>
          <ul className="space-y-1">
            {dataset.columns.map((col) => {
              const isFiltered = col.name in filters;
              return (
                <li key={col.name} className="flex items-center justify-between gap-2 py-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <ModelingGlyph type={col.modelingType} />
                    <span className="text-xs text-slate-800 truncate">{col.name}</span>
                  </div>
                  {!isFiltered ? (
                    <button
                      type="button"
                      onClick={() => handleAddFilter(col.name)}
                      aria-label={`Filter by ${col.name}`}
                      className="text-[11px] text-slate-500 hover:text-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Filter
                    </button>
                  ) : (
                    <span className="text-[11px] font-medium text-blue-700 whitespace-nowrap shrink-0">
                      Active
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-[272px] shrink-0 h-[calc(100vh-3.5rem)] sticky top-14">
        {sidebarContent}
      </aside>
      {isOpenMobile && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="w-72 max-w-[85vw] h-full shadow-lg">{sidebarContent}</div>
          <button
            type="button"
            aria-label="Close backdrop"
            onClick={onCloseMobile}
            className="flex-1 bg-slate-900/40"
          />
        </div>
      )}
    </>
  );
};

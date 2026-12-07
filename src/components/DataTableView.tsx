import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Download, Search } from 'lucide-react';
import type { Dataset } from '../types/dataset';
import { datasetToCsv } from '../utils/parsers';
import { ModelingGlyph } from './LocalDataFilterSidebar';

interface DataTableViewProps {
  dataset: Dataset;
  filteredIndices: number[];
  selectedIndices: Set<number>;
  onToggleRowSelection: (rowIndex: number) => void;
  onSelectIndices: (indices: Set<number>) => void;
}

export const DataTableView: React.FC<DataTableViewProps> = ({
  dataset,
  filteredIndices,
  selectedIndices,
  onToggleRowSelection,
  onSelectIndices,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const visibleIndices = useMemo(() => {
    let list = filteredIndices;
    if (selectedOnly && selectedIndices.size > 0) {
      list = list.filter((i) => selectedIndices.has(i));
    }
    const q = searchTerm.trim().toLowerCase();
    if (q) {
      list = list.filter((idx) => {
        const row = dataset.rows[idx];
        return dataset.columns.some((c) => {
          const val = row[c.name];
          return val !== null && val !== undefined && String(val).toLowerCase().includes(q);
        });
      });
    }
    if (sortCol) {
      list = [...list].sort((a, b) => {
        const va = dataset.rows[a][sortCol];
        const vb = dataset.rows[b][sortCol];
        if (va === vb) return 0;
        if (va === null || va === undefined) return 1;
        if (vb === null || vb === undefined) return -1;
        let cmp = 0;
        if (typeof va === 'number' && typeof vb === 'number') {
          cmp = va - vb;
        } else {
          cmp = String(va).localeCompare(String(vb));
        }
        return sortDir === 'asc' ? cmp : -cmp;
      });
    }
    return list;
  }, [dataset, filteredIndices, selectedIndices, selectedOnly, searchTerm, sortCol, sortDir]);

  const handleSort = (colName: string) => {
    if (sortCol === colName) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(colName);
      setSortDir('asc');
    }
  };

  const handleExportCsv = () => {
    const csv = datasetToCsv(dataset, visibleIndices);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${dataset.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_export.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col h-full">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 border-b border-slate-200 bg-white">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search rows..."
              aria-label="Search table rows"
              className="h-8 pl-8 pr-3 text-xs bg-white border border-slate-300 rounded-md w-56 focus:border-blue-600"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={selectedOnly}
              onChange={(e) => setSelectedOnly(e.target.checked)}
              disabled={selectedIndices.size === 0}
              className="rounded border-slate-300 text-blue-700"
            />
            <span>Selected rows only ({selectedIndices.size})</span>
          </label>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs font-mono tabular-nums text-slate-500">
            Showing {Math.min(visibleIndices.length, 300)} of {visibleIndices.length} rows
          </span>
          {selectedIndices.size > 0 && (
            <button
              type="button"
              onClick={() => onSelectIndices(new Set())}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              Clear Selection
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Download CSV</span>
          </button>
        </div>
      </div>

      {/* High-density grid */}
      <div className="flex-1 overflow-auto bg-white">
        {visibleIndices.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            No rows match the current filter or search query.
          </div>
        ) : (
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="w-10 px-3 py-2.5 text-left font-medium text-slate-500">
                  <span className="sr-only">Select row</span>#
                </th>
                {dataset.columns.map((col) => {
                  const isSorted = sortCol === col.name;
                  const isNum = col.modelingType === 'continuous';
                  return (
                    <th
                      key={col.name}
                      className={`px-3 py-2.5 font-semibold text-slate-700 whitespace-nowrap border-l border-slate-200/70 ${
                        isNum ? 'text-right' : 'text-left'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSort(col.name)}
                        className={`inline-flex items-center gap-1.5 hover:text-blue-700 cursor-pointer ${
                          isNum ? 'flex-row-reverse' : ''
                        }`}
                      >
                        <ModelingGlyph type={col.modelingType} />
                        <span>{col.name}</span>
                        {isSorted &&
                          (sortDir === 'asc' ? (
                            <ArrowUp className="w-3 h-3 text-blue-700" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-blue-700" />
                          ))}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleIndices.slice(0, 300).map((rowIndex) => {
                const row = dataset.rows[rowIndex];
                const isSelected = selectedIndices.has(rowIndex);
                return (
                  <tr
                    key={rowIndex}
                    onClick={() => onToggleRowSelection(rowIndex)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-blue-50/90 hover:bg-blue-100/80'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-3 py-2 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleRowSelection(rowIndex)}
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`Select row ${rowIndex + 1}`}
                        className="mr-2 rounded border-slate-300 text-blue-700 align-middle"
                      />
                      {rowIndex + 1}
                    </td>
                    {dataset.columns.map((col) => {
                      const val = row[col.name];
                      const isNum = col.modelingType === 'continuous';
                      return (
                        <td
                          key={col.name}
                          className={`px-3 py-2 whitespace-nowrap border-l border-slate-100 ${
                            isNum
                              ? 'text-right font-mono tabular-nums text-slate-800'
                              : 'text-left text-slate-700'
                          }`}
                        >
                          {val === null || val === undefined ? (
                            <span className="text-slate-300">—</span>
                          ) : (
                            String(val)
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

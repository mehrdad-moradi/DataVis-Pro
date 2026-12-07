import { useMemo, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import type { Dataset, FilterMap, GraphConfig } from './types/dataset';
import { filterRowIndices, getDefaultGraphRoles } from './utils/filtering';
import { SAMPLE_DATASETS } from './utils/sampleDatasets';
import { TopBar, type WorkspaceTab } from './components/TopBar';
import { LocalDataFilterSidebar } from './components/LocalDataFilterSidebar';
import { GraphBuilderView } from './components/GraphBuilderView';
import { DistributionsView } from './components/DistributionsView';
import { MultivariateView } from './components/MultivariateView';
import { DataTableView } from './components/DataTableView';
import { PythonSourceView } from './components/PythonSourceView';
import { ConnectDataModal } from './components/ConnectDataModal';

function createInitialGraphConfig(dataset: Dataset): GraphConfig {
  const roles = getDefaultGraphRoles(dataset.columns);
  return {
    chartKind: 'scatter',
    xColumn: roles.xColumn,
    yColumn: roles.yColumn,
    colorColumn: roles.colorColumn,
    sizeColumn: roles.sizeColumn,
    fitMode: 'linear',
    showConfidenceBand: true,
    showOutliers: true,
  };
}

export default function App() {
  const [dataset, setDataset] = useState<Dataset>(SAMPLE_DATASETS[0]);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('graph');
  const [filters, setFilters] = useState<FilterMap>({});
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [graphConfig, setGraphConfig] = useState<GraphConfig>(() =>
    createInitialGraphConfig(SAMPLE_DATASETS[0])
  );
  const [connectOpen, setConnectOpen] = useState(false);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  const filteredIndices = useMemo(
    () => filterRowIndices(dataset.rows, filters),
    [dataset.rows, filters]
  );

  const handleDatasetLoaded = (nextDataset: Dataset) => {
    setDataset(nextDataset);
    setFilters({});
    setSelectedIndices(new Set());
    setGraphConfig(createInitialGraphConfig(nextDataset));
    if (activeTab === 'python') {
      setActiveTab('graph');
    }
  };

  const handleToggleRowSelection = (rowIndex: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(rowIndex)) next.delete(rowIndex);
      else next.add(rowIndex);
      return next;
    });
  };

  const handleInspectPairInGraphBuilder = (xCol: string, yCol: string) => {
    setGraphConfig((prev) => ({
      ...prev,
      chartKind: 'scatter',
      xColumn: xCol,
      yColumn: yCol,
    }));
    setActiveTab('graph');
  };

  const showSidebar = activeTab !== 'python';

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenConnect={() => setConnectOpen(true)}
      />

      {/* Mobile Local Data Filter trigger bar */}
      {showSidebar && (
        <div className="lg:hidden flex items-center justify-between px-4 py-2 bg-slate-50 border-b border-slate-200 text-xs">
          <span className="font-medium text-slate-700 truncate">{dataset.name}</span>
          <button
            type="button"
            onClick={() => setMobileFilterOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-slate-300 rounded text-slate-800 whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Filters ({Object.keys(filters).length})</span>
          </button>
        </div>
      )}

      <div className="flex-1 flex min-h-0">
        {showSidebar && (
          <LocalDataFilterSidebar
            dataset={dataset}
            filters={filters}
            filteredIndices={filteredIndices}
            selectedIndices={selectedIndices}
            onChangeFilters={setFilters}
            onClearSelection={() => setSelectedIndices(new Set())}
            isOpenMobile={mobileFilterOpen}
            onCloseMobile={() => setMobileFilterOpen(false)}
          />
        )}

        <main className="flex-1 min-w-0 min-h-[calc(100vh-3.5rem)] flex flex-col">
          {activeTab === 'graph' && (
            <GraphBuilderView
              dataset={dataset}
              filteredIndices={filteredIndices}
              selectedIndices={selectedIndices}
              config={graphConfig}
              onChangeConfig={setGraphConfig}
              onSelectIndices={setSelectedIndices}
            />
          )}
          {activeTab === 'distributions' && (
            <DistributionsView
              dataset={dataset}
              filteredIndices={filteredIndices}
              selectedIndices={selectedIndices}
              onSelectIndices={setSelectedIndices}
            />
          )}
          {activeTab === 'multivariate' && (
            <MultivariateView
              dataset={dataset}
              filteredIndices={filteredIndices}
              selectedIndices={selectedIndices}
              onInspectPairInGraphBuilder={handleInspectPairInGraphBuilder}
            />
          )}
          {activeTab === 'table' && (
            <DataTableView
              dataset={dataset}
              filteredIndices={filteredIndices}
              selectedIndices={selectedIndices}
              onToggleRowSelection={handleToggleRowSelection}
              onSelectIndices={setSelectedIndices}
            />
          )}
          {activeTab === 'python' && <PythonSourceView />}
        </main>
      </div>

      <ConnectDataModal
        isOpen={connectOpen}
        activeDatasetId={dataset.id}
        onClose={() => setConnectOpen(false)}
        onDatasetLoaded={handleDatasetLoaded}
      />
    </div>
  );
}

import React, { useRef, useState } from 'react';
import { Cloud, Database, FileSpreadsheet, Layers, Loader2, Upload, X } from 'lucide-react';
import type { AzureBlobInfo, Dataset, PostgresTableInfo } from '../types/dataset';
import { buildDatasetFromText } from '../utils/parsers';
import { SAMPLE_DATASETS } from '../utils/sampleDatasets';

interface ConnectDataModalProps {
  isOpen: boolean;
  activeDatasetId: string;
  onClose: () => void;
  onDatasetLoaded: (dataset: Dataset) => void;
}

type SourceTab = 'postgres' | 'azure' | 'upload' | 'samples';

export const ConnectDataModal: React.FC<ConnectDataModalProps> = ({
  isOpen,
  activeDatasetId,
  onClose,
  onDatasetLoaded,
}) => {
  const [tab, setTab] = useState<SourceTab>('postgres');

  // PostgreSQL state
  const [pgHost, setPgHost] = useState('');
  const [pgPort, setPgPort] = useState('5432');
  const [pgDatabase, setPgDatabase] = useState('');
  const [pgUser, setPgUser] = useState('');
  const [pgPassword, setPgPassword] = useState('');
  const [pgSsl, setPgSsl] = useState(true);
  const [pgLimit, setPgLimit] = useState('2000');
  const [pgTables, setPgTables] = useState<PostgresTableInfo[]>([]);
  const [selectedTableKey, setSelectedTableKey] = useState('');

  // Azure Blob state
  const [sasUrl, setSasUrl] = useState('');
  const [blobPrefix, setBlobPrefix] = useState('');
  const [blobs, setBlobs] = useState<AzureBlobInfo[]>([]);
  const [selectedBlobName, setSelectedBlobName] = useState('');

  // Shared UI state
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleTabChange = (next: SourceTab) => {
    setTab(next);
    setErrorMessage(null);
    setStatusMessage(null);
  };

  const handleListPostgresTables = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    if (!pgHost.trim() || !pgDatabase.trim() || !pgUser.trim()) {
      setErrorMessage('Please enter PostgreSQL Host, Database, and Username before connecting.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/postgres/tables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: pgHost.trim(),
          port: Number(pgPort) || 5432,
          database: pgDatabase.trim(),
          user: pgUser.trim(),
          password: pgPassword,
          ssl: pgSsl,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Could not connect to PostgreSQL server.');
      }
      setPgTables(json.tables ?? []);
      if (json.tables?.length > 0) {
        setSelectedTableKey(`${json.tables[0].schema}.${json.tables[0].name}`);
        setStatusMessage(`Connected. Found ${json.tables.length} tables and views.`);
      } else {
        setStatusMessage('Connected, but no user tables were found in this database.');
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'PostgreSQL connection failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoadPostgresTable = async () => {
    if (!selectedTableKey) {
      setErrorMessage('Select a table to load.');
      return;
    }
    const dotIdx = selectedTableKey.indexOf('.');
    const schema = selectedTableKey.slice(0, dotIdx);
    const table = selectedTableKey.slice(dotIdx + 1);

    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/postgres/load', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: pgHost.trim(),
          port: Number(pgPort) || 5432,
          database: pgDatabase.trim(),
          user: pgUser.trim(),
          password: pgPassword,
          ssl: pgSsl,
          schema,
          table,
          limit: Number(pgLimit) || 2000,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Failed to load table.');
      }
      onDatasetLoaded(json.dataset);
      onClose();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to load table.');
    } finally {
      setLoading(false);
    }
  };

  const handleListAzureBlobs = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    if (!sasUrl.trim()) {
      setErrorMessage('Please enter an Azure Blob Container SAS URL.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/azure/list', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          containerSasUrl: sasUrl.trim(),
          prefix: blobPrefix.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Failed to list Azure Blob container.');
      }
      setBlobs(json.blobs ?? []);
      if (json.blobs?.length > 0) {
        setSelectedBlobName(json.blobs[0].name);
        setStatusMessage(`Listed ${json.blobs.length} blobs in container.`);
      } else {
        setStatusMessage('Connected to container, but no blobs matched the prefix.');
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Azure Blob listing failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoadAzureBlob = async () => {
    if (!selectedBlobName) {
      setErrorMessage('Select a blob file to load.');
      return;
    }
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/azure/load', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          containerSasUrl: sasUrl.trim(),
          blobName: selectedBlobName,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Failed to read blob.');
      }
      onDatasetLoaded(json.dataset);
      onClose();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to load Azure blob.');
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    setErrorMessage(null);
    setLoading(true);
    try {
      const text = await file.text();
      const dataset = buildDatasetFromText(
        file.name,
        text,
        'upload',
        `Local Upload · ${file.name}`
      );
      onDatasetLoaded(dataset);
      onClose();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to parse uploaded file.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 id="connect-modal-title" className="text-base font-semibold text-slate-900">
              Connect Data Source
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Query Azure PostgreSQL directly, stream CSV/JSON/SQL dumps from Azure Blob Storage, or load local tables.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close connection dialog"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Source Tabs */}
        <div
          role="tablist"
          aria-label="Data source type"
          className="flex items-center gap-1 px-6 pt-3 border-b border-slate-200 bg-slate-50 overflow-x-auto"
        >
          {[
            { id: 'postgres' as const, label: 'Azure PostgreSQL', icon: Database },
            { id: 'azure' as const, label: 'Azure Blob Storage', icon: Cloud },
            { id: 'upload' as const, label: 'Upload CSV / SQL', icon: Upload },
            { id: 'samples' as const, label: 'Sample Datasets', icon: Layers },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleTabChange(item.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-blue-700 text-blue-700 bg-white'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-4">
          {errorMessage && (
            <div
              role="alert"
              className="p-3 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-md"
            >
              {errorMessage}
            </div>
          )}

          {statusMessage && (
            <div className="p-3 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md">
              {statusMessage}
            </div>
          )}

          {tab === 'postgres' && (
            <form onSubmit={handleListPostgresTables} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label htmlFor="pg-host" className="block text-xs font-medium text-slate-700 mb-1">
                    PostgreSQL Host
                  </label>
                  <input
                    id="pg-host"
                    type="text"
                    value={pgHost}
                    onChange={(e) => setPgHost(e.target.value)}
                    placeholder="myserver.postgres.database.azure.com"
                    className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-md focus:border-blue-600"
                  />
                </div>
                <div>
                  <label htmlFor="pg-port" className="block text-xs font-medium text-slate-700 mb-1">
                    Port
                  </label>
                  <input
                    id="pg-port"
                    type="number"
                    value={pgPort}
                    onChange={(e) => setPgPort(e.target.value)}
                    className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:border-blue-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="pg-db" className="block text-xs font-medium text-slate-700 mb-1">
                    Database
                  </label>
                  <input
                    id="pg-db"
                    type="text"
                    value={pgDatabase}
                    onChange={(e) => setPgDatabase(e.target.value)}
                    placeholder="production_lab"
                    className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-md focus:border-blue-600"
                  />
                </div>
                <div>
                  <label htmlFor="pg-user" className="block text-xs font-medium text-slate-700 mb-1">
                    Username
                  </label>
                  <input
                    id="pg-user"
                    type="text"
                    value={pgUser}
                    onChange={(e) => setPgUser(e.target.value)}
                    placeholder="analyst@myserver"
                    className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-md focus:border-blue-600"
                  />
                </div>
                <div>
                  <label htmlFor="pg-pass" className="block text-xs font-medium text-slate-700 mb-1">
                    Password
                  </label>
                  <input
                    id="pg-pass"
                    type="password"
                    value={pgPassword}
                    onChange={(e) => setPgPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-md focus:border-blue-600"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pgSsl}
                    onChange={(e) => setPgSsl(e.target.checked)}
                    className="rounded border-slate-300 text-blue-700"
                  />
                  <span>Require SSL/TLS (Azure PostgreSQL standard)</span>
                </label>

                <div className="flex items-center gap-2">
                  <label htmlFor="pg-limit" className="text-xs text-slate-600">
                    Row limit
                  </label>
                  <input
                    id="pg-limit"
                    type="number"
                    min={10}
                    max={5000}
                    value={pgLimit}
                    onChange={(e) => setPgLimit(e.target.value)}
                    className="w-24 h-8 px-2 text-xs font-mono tabular-nums border border-slate-300 rounded"
                  />
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md cursor-pointer"
                >
                  {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Test Connection & List Tables</span>
                </button>
              </div>

              {pgTables.length > 0 && (
                <div className="pt-3 border-t border-slate-200 space-y-3">
                  <label htmlFor="pg-table-select" className="block text-xs font-semibold text-slate-800">
                    Select Table or View ({pgTables.length})
                  </label>
                  <select
                    id="pg-table-select"
                    value={selectedTableKey}
                    onChange={(e) => setSelectedTableKey(e.target.value)}
                    className="w-full h-9 px-3 text-sm font-mono bg-white border border-slate-300 rounded-md"
                  >
                    {pgTables.map((t) => (
                      <option key={`${t.schema}.${t.name}`} value={`${t.schema}.${t.name}`}>
                        {t.schema}.{t.name} (~{t.estimatedRows.toLocaleString()} rows)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleLoadPostgresTable}
                    className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
                  >
                    Load Selected Table into Workbench
                  </button>
                </div>
              )}
            </form>
          )}

          {tab === 'azure' && (
            <form onSubmit={handleListAzureBlobs} className="space-y-4">
              <div>
                <label htmlFor="azure-sas" className="block text-xs font-medium text-slate-700 mb-1">
                  Azure Blob Container SAS URL
                </label>
                <input
                  id="azure-sas"
                  type="url"
                  value={sasUrl}
                  onChange={(e) => setSasUrl(e.target.value)}
                  placeholder="https://<account>.blob.core.windows.net/<container>?sv=2022-11-02&ss=b..."
                  className="w-full h-9 px-3 text-sm font-mono bg-white border border-slate-300 rounded-md focus:border-blue-600"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Supports CSV, JSON/NDJSON, and PostgreSQL pg_dump (.sql) files stored in Azure Blob Storage.
                </p>
              </div>

              <div>
                <label htmlFor="azure-prefix" className="block text-xs font-medium text-slate-700 mb-1">
                  Folder Prefix (Optional)
                </label>
                <input
                  id="azure-prefix"
                  type="text"
                  value={blobPrefix}
                  onChange={(e) => setBlobPrefix(e.target.value)}
                  placeholder="exports/postgres/"
                  className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-md focus:border-blue-600"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md cursor-pointer"
              >
                {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Browse Azure Blobs</span>
              </button>

              {blobs.length > 0 && (
                <div className="pt-3 border-t border-slate-200 space-y-3">
                  <label htmlFor="azure-blob-select" className="block text-xs font-semibold text-slate-800">
                    Select Blob Dataset ({blobs.length})
                  </label>
                  <select
                    id="azure-blob-select"
                    value={selectedBlobName}
                    onChange={(e) => setSelectedBlobName(e.target.value)}
                    className="w-full h-9 px-3 text-sm font-mono bg-white border border-slate-300 rounded-md"
                  >
                    {blobs.map((b) => (
                      <option key={b.name} value={b.name}>
                        {b.name} ({(b.sizeBytes / 1024).toFixed(1)} KB)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleLoadAzureBlob}
                    className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
                  >
                    Load Selected Blob into Workbench
                  </button>
                </div>
              )}
            </form>
          )}

          {tab === 'upload' && (
            <div className="space-y-4">
              <div className="p-8 border border-dashed border-slate-300 rounded-lg bg-slate-50 text-center">
                <FileSpreadsheet className="w-8 h-8 text-slate-400 mx-auto mb-3" aria-hidden="true" />
                <p className="text-sm font-medium text-slate-800">
                  Load a local CSV, JSON/NDJSON, or PostgreSQL .sql dump
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Files are parsed locally in your browser with automatic JMP modeling type detection.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.json,.ndjson,.jsonl,.sql,.txt"
                  onChange={(e) => handleFileUpload(e.target.files?.[0])}
                  className="sr-only"
                  aria-label="Choose dataset file"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-4 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
                >
                  Choose File
                </button>
              </div>
            </div>
          )}

          {tab === 'samples' && (
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
              {SAMPLE_DATASETS.map((sample) => {
                const isCurrent = sample.id === activeDatasetId;
                return (
                  <div
                    key={sample.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white"
                  >
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-slate-900">{sample.name}</h3>
                      <p className="text-xs text-slate-600 mt-1">{sample.description}</p>
                      <div className="mt-1.5 flex items-center gap-2 text-xs font-mono text-slate-500 tabular-nums">
                        <span>{sample.rows.length} rows</span>
                        <span aria-hidden="true">·</span>
                        <span>{sample.columns.length} columns</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onDatasetLoaded(sample);
                        onClose();
                      }}
                      className={`px-4 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                        isCurrent
                          ? 'bg-slate-100 text-slate-700 border border-slate-300'
                          : 'bg-blue-700 text-white hover:bg-blue-800'
                      }`}
                    >
                      {isCurrent ? 'Loaded' : 'Load Dataset'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

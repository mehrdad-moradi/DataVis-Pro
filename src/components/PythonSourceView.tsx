import React, { useEffect, useState } from 'react';
import JSZip from 'jszip';
import { Check, Copy, Download, FileCode2, FolderArchive, Terminal } from 'lucide-react';
import type { PythonSourceFile } from '../types/dataset';

const PYTHON_KEYWORDS = new Set([
  'from',
  'import',
  'def',
  'class',
  'return',
  'if',
  'elif',
  'else',
  'for',
  'in',
  'while',
  'with',
  'as',
  'try',
  'except',
  'finally',
  'raise',
  'None',
  'True',
  'False',
  'and',
  'or',
  'not',
  'pass',
  'lambda',
  'yield',
]);

function computeHighlightedLines(content: string, language: string): React.ReactNode[] {
  const lines = content.split('\n');
  if (language !== 'python') {
    return lines;
  }

  let inDocstring = false;
  return lines.map((line) => {
    const trimmed = line.trim();
    const tripleMatches = line.match(/"""/g)?.length ?? 0;

    if (inDocstring) {
      if (tripleMatches % 2 === 1) {
        inDocstring = false;
      }
      return <span className="text-slate-500 italic">{line}</span>;
    }

    if (tripleMatches > 0) {
      if (tripleMatches % 2 === 1) {
        inDocstring = true;
      }
      if (trimmed.startsWith('"""')) {
        return <span className="text-slate-500 italic">{line}</span>;
      }
    }

    if (trimmed.startsWith('#')) {
      return <span className="text-slate-400 italic">{line}</span>;
    }

    const tokens = line.split(/(\b[A-Za-z_][A-Za-z0-9_]*\b|"[^"]*"|'[^']*')/g);
    return tokens.map((tok, idx) => {
      if (!tok) return null;
      if (
        (tok.startsWith('"') && tok.endsWith('"')) ||
        (tok.startsWith("'") && tok.endsWith("'"))
      ) {
        return (
          <span key={idx} className="text-emerald-700">
            {tok}
          </span>
        );
      }
      if (PYTHON_KEYWORDS.has(tok)) {
        return (
          <span key={idx} className="text-blue-700 font-semibold">
            {tok}
          </span>
        );
      }
      return <React.Fragment key={idx}>{tok}</React.Fragment>;
    });
  });
}

export const PythonSourceView: React.FC = () => {
  const [files, setFiles] = useState<PythonSourceFile[]>([]);
  const [selectedFilename, setSelectedFilename] = useState<string>('main.py');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);

  useEffect(() => {
    let mounted = true;
    fetch('/api/python-source')
      .then((res) => res.json())
      .then((json) => {
        if (!mounted) return;
        if (!json.ok || !Array.isArray(json.files)) {
          throw new Error(json.error || 'Failed to load Python source modules.');
        }
        setFiles(json.files);
        if (json.files.length > 0) {
          setSelectedFilename(json.files[0].filename);
        }
      })
      .catch((err) => {
        if (!mounted) return;
        setError(err instanceof Error ? err.message : 'Unable to fetch Python source code.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const activeFile = files.find((f) => f.filename === selectedFilename) ?? files[0] ?? null;

  const handleCopyFile = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback textarea copy
      const ta = document.createElement('textarea');
      ta.value = activeFile.content;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleDownloadSingle = () => {
    if (!activeFile) return;
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadZip = async () => {
    if (files.length === 0) return;
    setDownloadingZip(true);
    try {
      const zip = new JSZip();
      const folder = zip.folder('statforge_python_gui');
      if (folder) {
        for (const f of files) {
          folder.file(f.filename, f.content);
        }
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'statforge_python_gui.zip';
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingZip(false);
    }
  };

  const totalLines = files.reduce((acc, f) => acc + f.lines, 0);
  const highlightedLines = activeFile
    ? computeHighlightedLines(activeFile.content, activeFile.language)
    : [];

  return (
    <div className="flex flex-col lg:h-[calc(100vh-3.5rem)] bg-white">
      {/* Header Bar */}
      <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-base sm:text-lg font-semibold text-slate-900">
            Python Desktop GUI Source Code (PySide6 + PostgreSQL + Azure Blob)
          </h1>
          <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
            {files.length} files · {totalLines} lines · PySide6, Matplotlib, SciPy, psycopg3, azure-storage-blob
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadZip}
          disabled={downloadingZip || files.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
        >
          <FolderArchive className="w-4 h-4" aria-hidden="true" />
          <span>{downloadingZip ? 'Packaging Zip…' : 'Download Full Project (.zip)'}</span>
        </button>
      </div>

      {loading ? (
        <div className="p-8 text-sm text-slate-500">Loading Python desktop source modules…</div>
      ) : error ? (
        <div role="alert" className="m-6 p-4 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-md">
          {error}
        </div>
      ) : (
        <div className="flex-1 flex flex-col lg:flex-row min-h-0">
          {/* Left Module Tree + Run Instructions */}
          <aside className="w-full lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-50 flex flex-col">
            <div className="p-3 border-b border-slate-200">
              <h2 className="text-xs font-semibold text-slate-700 px-2">Project Modules</h2>
            </div>
            <ul className="p-2 space-y-0.5 flex-1 overflow-y-auto">
              {files.map((file) => {
                const isSelected = activeFile?.filename === file.filename;
                return (
                  <li key={file.filename}>
                    <button
                      type="button"
                      onClick={() => setSelectedFilename(file.filename)}
                      className={`w-full px-2.5 py-2 rounded-md text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-white text-blue-700 border border-slate-200 font-medium'
                          : 'text-slate-700 hover:bg-slate-100 border border-transparent'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <FileCode2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span className="text-xs font-mono truncate">{file.filename}</span>
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                        {file.lines}L
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="p-4 border-t border-slate-200 bg-white space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Terminal className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                <span>Run Locally</span>
              </div>
              <pre className="p-2.5 bg-slate-50 border border-slate-200 rounded text-[11px] font-mono text-slate-700 overflow-x-auto leading-relaxed">
{`python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python main.py`}
              </pre>
            </div>
          </aside>

          {/* Right Code Viewer */}
          {activeFile && (
            <div className="flex-1 flex flex-col min-w-0 min-h-0">
              <div className="px-4 sm:px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-mono font-semibold text-slate-900">
                    {activeFile.path}
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5">{activeFile.summary}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopyFile}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-800 hover:bg-slate-100 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Copy File</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSingle}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-800 hover:bg-slate-100 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Download</span>
                  </button>
                </div>
              </div>

              <div
                data-testid="python-code-viewer"
                className="flex-1 overflow-auto bg-white p-4 font-mono text-xs leading-5"
              >
                <table className="w-full border-collapse">
                  <tbody>
                    {highlightedLines.map((renderedLine, i) => (
                      <tr key={i} className="hover:bg-slate-50/80">
                        <td className="w-11 pr-4 text-right select-none text-slate-400 tabular-nums align-top">
                          {i + 1}
                        </td>
                        <td className="whitespace-pre text-slate-800">{renderedLine}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

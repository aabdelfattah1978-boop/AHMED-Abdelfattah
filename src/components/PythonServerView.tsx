import React, { useState } from 'react';
import { Check, Copy, Download, FileCode2, FolderTree, Terminal } from 'lucide-react';
import { PYTHON_SERVER_FILES } from '../data/pythonServerFiles';
import { copyTextToClipboard } from '../utils/clipboard';

const QUICKSTART_CMD = `python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload`;

export function PythonServerView() {
  const [selectedPath, setSelectedPath] = useState<string>('app/main.py');
  const [copiedFile, setCopiedFile] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const activeFile =
    PYTHON_SERVER_FILES.find((f) => f.path === selectedPath) ?? PYTHON_SERVER_FILES[0];

  const lines = activeFile.content.split('\n');

  const handleCopyFile = async () => {
    const ok = await copyTextToClipboard(activeFile.content);
    if (ok) {
      setCopiedFile(true);
      window.setTimeout(() => setCopiedFile(false), 1800);
    }
  };

  const handleCopyCmd = async () => {
    const ok = await copyTextToClipboard(QUICKSTART_CMD);
    if (ok) {
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    }
  };

  return (
    <div className="space-y-6">
      {/* Quickstart Header */}
      <div className="bg-[#111827] border border-slate-800 rounded-lg p-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        <div className="lg:col-span-6 space-y-2">
          <h2 className="text-base font-semibold text-slate-100">
            sentinelvision-python-server (FastAPI + OpenCV + ONNX)
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Complete standalone Python 3.11 server codebase featuring threaded RTSP/webcam frame ingestion, Ultralytics/ONNX inference with OpenCV HOG fallback, point-in-polygon ROI checks, MJPEG streaming, and WebSocket event dispatch.
          </p>
          <div className="pt-1 flex flex-wrap items-center gap-3">
            <a
              href="/api/python-bundle.zip"
              download="sentinelvision-python-server.zip"
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download Complete ZIP ({PYTHON_SERVER_FILES.length} files)
            </a>
            <span className="text-xs font-mono text-slate-400">
              Docker &amp; Pytest included
            </span>
          </div>
        </div>

        <div className="lg:col-span-6 bg-[#0B0F17] border border-slate-800 rounded-md p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-300">
              <Terminal className="w-3.5 h-3.5 text-sky-400" />
              Local Launch Commands
            </span>
            <button
              type="button"
              onClick={handleCopyCmd}
              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              {copiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedCmd ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="text-[11px] font-mono text-slate-200 overflow-x-auto leading-relaxed">
            {QUICKSTART_CMD}
          </pre>
        </div>
      </div>

      {/* File Tree + Code Viewer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 border border-slate-800 rounded-lg overflow-hidden bg-[#111827]">
        {/* File Explorer */}
        <aside className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-slate-800 p-3 space-y-1">
          <div className="flex items-center gap-2 px-2 py-1.5 text-xs font-semibold text-slate-300">
            <FolderTree className="w-3.5 h-3.5 text-slate-400" />
            sentinelvision-python-server/
          </div>
          {PYTHON_SERVER_FILES.map((file) => {
            const active = file.path === activeFile.path;
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => setSelectedPath(file.path)}
                className={`w-full flex items-center gap-2 px-2.5 py-2 text-left text-xs font-mono rounded transition-colors cursor-pointer ${
                  active
                    ? 'bg-sky-500/15 text-sky-300 font-medium'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-75" />
                <span className="truncate">{file.path}</span>
              </button>
            );
          })}
        </aside>

        {/* Source Viewer */}
        <div className="lg:col-span-9 flex flex-col min-w-0 bg-[#0B0F17]">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-800 bg-[#111827]">
            <div className="min-w-0">
              <div className="text-xs font-mono font-semibold text-slate-100">
                {activeFile.path}
              </div>
              <div className="text-xs text-slate-400 truncate mt-0.5">
                {activeFile.summary} · {lines.length} lines
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyFile}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded transition-colors cursor-pointer shrink-0"
            >
              {copiedFile ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedFile ? 'Copied File' : 'Copy File'}
            </button>
          </div>

          <div className="overflow-auto max-h-[600px] p-4">
            <table className="w-full border-collapse font-mono text-[12px] leading-5">
              <tbody>
                {lines.map((line, i) => (
                  <tr key={i} className="hover:bg-slate-800/30">
                    <td className="select-none pr-4 text-right text-slate-600 tabular-nums w-10 align-top">
                      {i + 1}
                    </td>
                    <td className="text-slate-200 whitespace-pre">{line || ' '}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

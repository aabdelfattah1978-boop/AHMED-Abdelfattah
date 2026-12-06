import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bot,
  Camera,
  Car,
  Check,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileCode2,
  Globe,
  Home,
  ListFilter,
  RotateCw,
  ScanFace,
  Sliders,
  Smartphone,
  Terminal,
} from 'lucide-react';
import { copyTextToClipboard } from '../utils/clipboard';

export type ProjectNavTab =
  | 'monitor'
  | 'analytics'
  | 'events'
  | 'attendance'
  | 'anpr'
  | 'policy'
  | 'agent'
  | 'streams'
  | 'mobile'
  | 'python'
  | 'database'
  | 'api';

interface WebBrowserViewProps {
  onOpenSectionInApp?: (tab: ProjectNavTab) => void;
}

interface ProjectBookmark {
  id: ProjectNavTab | 'health';
  label: string;
  path: string;
  embedPath: string;
  icon: React.ComponentType<{ className?: string }>;
}

const PROJECT_BOOKMARKS: ProjectBookmark[] = [
  {
    id: 'monitor',
    label: 'Live View',
    path: '/?tab=monitor',
    embedPath: '/?tab=monitor&embed=1',
    icon: Activity,
  },
  {
    id: 'analytics',
    label: 'AI Analytics',
    path: '/?tab=analytics',
    embedPath: '/?tab=analytics&embed=1',
    icon: BarChart3,
  },
  {
    id: 'events',
    label: 'Incidents',
    path: '/?tab=events',
    embedPath: '/?tab=events&embed=1',
    icon: ListFilter,
  },
  {
    id: 'attendance',
    label: 'Face Attendance',
    path: '/?tab=attendance',
    embedPath: '/?tab=attendance&embed=1',
    icon: ScanFace,
  },
  {
    id: 'anpr',
    label: 'Plate Reader',
    path: '/?tab=anpr',
    embedPath: '/?tab=anpr&embed=1',
    icon: Car,
  },
  {
    id: 'policy',
    label: 'AI Policy',
    path: '/?tab=policy',
    embedPath: '/?tab=policy&embed=1',
    icon: Sliders,
  },
  {
    id: 'agent',
    label: 'AI Agent',
    path: '/?tab=agent',
    embedPath: '/?tab=agent&embed=1',
    icon: Bot,
  },
  {
    id: 'streams',
    label: 'NVR & Cameras',
    path: '/?tab=streams',
    embedPath: '/?tab=streams&embed=1',
    icon: Camera,
  },
  {
    id: 'mobile',
    label: 'Mobile Camera',
    path: '/?mobile=1',
    embedPath: '/?mobile=1',
    icon: Smartphone,
  },
  {
    id: 'python',
    label: 'Python Server',
    path: '/?tab=python',
    embedPath: '/?tab=python&embed=1',
    icon: FileCode2,
  },
  {
    id: 'database',
    label: 'Database',
    path: '/?tab=database',
    embedPath: '/?tab=database&embed=1',
    icon: Database,
  },
  {
    id: 'api',
    label: 'API Console',
    path: '/?tab=api',
    embedPath: '/?tab=api&embed=1',
    icon: Terminal,
  },
];

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function WebBrowserView({ onOpenSectionInApp }: WebBrowserViewProps) {
  const currentOrigin = window.location.origin;
  const sharedOrigin = useMemo(() => {
    if (currentOrigin.includes('https://ais-dev-')) {
      return currentOrigin.replace('https://ais-dev-', 'https://ais-pre-');
    }
    return null;
  }, [currentOrigin]);

  const [baseOrigin, setBaseOrigin] = useState<string>(currentOrigin);
  const [selectedPath, setSelectedPath] = useState<string>('/?tab=monitor');
  const [addressInput, setAddressInput] = useState<string>(`${currentOrigin}/?tab=monitor`);
  const [history, setHistory] = useState<string[]>(['/?tab=monitor&embed=1']);
  const [historyIndex, setHistoryIndex] = useState<number>(0);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [copiedUrl, setCopiedUrl] = useState<boolean>(false);
  const [qrSvg, setQrSvg] = useState<string>('');
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const cleanOrigin = baseOrigin.trim().replace(/\/+$/, '') || currentOrigin;
  const externalTargetUrl = useMemo(() => {
    const cleanPath = selectedPath.startsWith('/') ? selectedPath : `/${selectedPath}`;
    return `${cleanOrigin}${cleanPath}`;
  }, [cleanOrigin, selectedPath]);

  const currentEmbedSrc = useMemo(() => {
    const path = history[historyIndex] ?? '/?tab=monitor&embed=1';
    const sep = path.includes('?') ? '&' : '?';
    return `${currentOrigin}${path}${reloadNonce > 0 ? `${sep}_r=${reloadNonce}` : ''}`;
  }, [currentOrigin, history, historyIndex, reloadNonce]);

  useEffect(() => {
    setAddressInput(externalTargetUrl);
  }, [externalTargetUrl]);

  useEffect(() => {
    let active = true;
    QRCode.toString(externalTargetUrl, {
      type: 'svg',
      margin: 1,
      width: 152,
      color: {
        dark: '#f8fafc',
        light: '#0B0F17',
      },
    })
      .then((svg) => {
        if (active) setQrSvg(svg);
      })
      .catch(() => {
        if (active) setQrSvg('');
      });
    return () => {
      active = false;
    };
  }, [externalTargetUrl]);

  const navigateBrowserTo = (rawPath: string, rawEmbedPath?: string) => {
    const cleanPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
    const embedTarget =
      rawEmbedPath ??
      (cleanPath.startsWith('/api/')
        ? cleanPath
        : cleanPath.includes('embed=1') || cleanPath.includes('mobile=1')
        ? cleanPath
        : `${cleanPath}${cleanPath.includes('?') ? '&' : '?'}embed=1`);

    setSelectedPath(cleanPath);
    const nextHistory = history.slice(0, historyIndex + 1);
    nextHistory.push(embedTarget);
    setHistory(nextHistory);
    setHistoryIndex(nextHistory.length - 1);
  };

  const handleAddressSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = addressInput.trim();
    if (!trimmed) return;
    try {
      const parsed = new URL(trimmed, cleanOrigin);
      if (parsed.origin !== cleanOrigin && parsed.origin !== currentOrigin) {
        setBaseOrigin(parsed.origin);
      }
      const nextPath = `${parsed.pathname}${parsed.search}${parsed.hash}` || '/?tab=monitor';
      navigateBrowserTo(nextPath);
    } catch {
      navigateBrowserTo(trimmed.startsWith('/') ? trimmed : `/${trimmed}`);
    }
  };

  const handleCopyUrl = async () => {
    const ok = await copyTextToClipboard(externalTargetUrl);
    if (ok) {
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    }
  };

  const handleDownloadBrowserShortcut = () => {
    const safeUrl = escapeHtml(externalTargetUrl);
    const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Open SentinelVision in Web Browser</title>
    <meta http-equiv="refresh" content="0; url=${safeUrl}" />
    <style>
      body { font-family: system-ui, sans-serif; background: #0B0F17; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
      .card { background: #111827; border: 1px solid #1e293b; border-radius: 10px; padding: 24px 28px; max-width: 520px; text-align: center; }
      a { display: inline-block; margin-top: 14px; padding: 10px 18px; background: #0284c7; color: #fff; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 14px; }
      code { display: block; margin-top: 10px; padding: 8px 10px; background: #0B0F17; border: 1px solid #1e293b; border-radius: 6px; font-size: 12px; word-break: break-all; color: #7dd3fc; }
    </style>
  </head>
  <body>
    <div class="card">
      <h2>SentinelVision Web Browser Launcher</h2>
      <p>Opening SentinelVision in your browser...</p>
      <code>${safeUrl}</code>
      <a href="${safeUrl}">Open Project Now</a>
    </div>
    <script>window.location.replace(${JSON.stringify(externalTargetUrl)});</script>
  </body>
</html>
`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'SentinelVision-Web-Browser.html';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Launcher Header & Direct Browser Access */}
      <section className="sv-panel rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <Globe className="w-4 h-4 text-sky-400" />
              Web Browser — Open Project Anywhere
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              Launch SentinelVision directly in Chrome, Edge, Safari, or Firefox on desktop, laptop, or mobile, scan the QR code from another device, or preview any module inside the built-in browser window below.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyUrl()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#0B0F17] border border-slate-700 hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
            >
              {copiedUrl ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-sky-400" />
              )}
              {copiedUrl ? 'Copied URL' : 'Copy Browser URL'}
            </button>

            <button
              type="button"
              onClick={handleDownloadBrowserShortcut}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#0B0F17] border border-slate-700 hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" />
              Download .HTML Shortcut
            </button>

            <a
              href={externalTargetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open in Web Browser
            </a>
          </div>
        </div>

        {/* Origin Presets & QR */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center pt-1">
          <div className="lg:col-span-9 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-400 font-medium">Browser Host Target:</span>
              <button
                type="button"
                onClick={() => setBaseOrigin(currentOrigin)}
                className={`px-2.5 py-1 rounded border cursor-pointer ${
                  cleanOrigin === currentOrigin
                    ? 'bg-sky-500/15 border-sky-500/50 text-sky-300 font-medium'
                    : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                Current Server
              </button>
              {sharedOrigin && (
                <button
                  type="button"
                  onClick={() => setBaseOrigin(sharedOrigin)}
                  className={`px-2.5 py-1 rounded border cursor-pointer ${
                    cleanOrigin === sharedOrigin
                      ? 'bg-sky-500/15 border-sky-500/50 text-sky-300 font-medium'
                      : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Shared App URL
                </button>
              )}
              <button
                type="button"
                onClick={() => setBaseOrigin('http://localhost:3000')}
                className={`px-2.5 py-1 rounded border cursor-pointer ${
                  cleanOrigin === 'http://localhost:3000'
                    ? 'bg-sky-500/15 border-sky-500/50 text-sky-300 font-medium'
                    : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                Local Machine (localhost:3000)
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-2">
              {PROJECT_BOOKMARKS.map((bm) => {
                const Icon = bm.icon;
                const active = selectedPath === bm.path;
                return (
                  <div
                    key={bm.id}
                    className={`flex items-center justify-between gap-1 px-2.5 py-1.5 rounded border text-xs transition-colors ${
                      active
                        ? 'bg-sky-500/15 border-sky-500/50 text-sky-200'
                        : 'bg-[#0B0F17] border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => navigateBrowserTo(bm.path, bm.embedPath)}
                      className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                      title={`Preview ${bm.label} in embedded browser`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0 text-sky-400" />
                      <span className="truncate font-medium">{bm.label}</span>
                    </button>
                    <a
                      href={`${cleanOrigin}${bm.path}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`Open ${bm.label} in new browser tab`}
                      aria-label={`Open ${bm.label} in new browser tab`}
                      className="p-1 text-slate-400 hover:text-white shrink-0"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-3 flex items-center gap-3 bg-[#0B0F17] border border-slate-800 rounded-md p-3">
            {qrSvg ? (
              <div
                className="w-24 h-24 shrink-0 rounded overflow-hidden border border-slate-800 bg-[#0B0F17] flex items-center justify-center [&>svg]:w-full [&>svg]:h-full"
                dangerouslySetInnerHTML={{ __html: qrSvg }}
              />
            ) : (
              <div className="w-24 h-24 shrink-0 rounded border border-slate-800 flex items-center justify-center text-[11px] text-slate-500">
                QR
              </div>
            )}
            <div className="min-w-0 space-y-1">
              <div className="text-xs font-semibold text-slate-200">Scan to Open</div>
              <p className="text-[11px] text-slate-400 leading-snug">
                Scan with any phone or tablet camera to open this project view in its web browser.
              </p>
              {onOpenSectionInApp && (
                <button
                  type="button"
                  onClick={() => {
                    const matched = PROJECT_BOOKMARKS.find(
                      (b) => b.path === selectedPath && b.id !== 'health',
                    );
                    if (matched && matched.id !== 'health') {
                      onOpenSectionInApp(matched.id);
                    }
                  }}
                  className="text-[11px] font-medium text-sky-400 hover:text-sky-300 cursor-pointer"
                >
                  Switch Directly in App →
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Embedded Web Browser Frame */}
      <section className="bg-[#111827] border border-slate-800 rounded-lg overflow-hidden">
        {/* Browser Chrome / Toolbar */}
        <form
          onSubmit={handleAddressSubmit}
          className="px-3 py-2.5 bg-[#0B0F17] border-b border-slate-800 flex flex-wrap items-center gap-2"
        >
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Browser Back"
              disabled={historyIndex <= 0}
              onClick={() => {
                if (historyIndex > 0) {
                  const nextIdx = historyIndex - 1;
                  setHistoryIndex(nextIdx);
                  setSelectedPath(history[nextIdx].replace(/([?&])embed=1(&|$)/, '$1').replace(/[?&]$/, '') || '/?tab=monitor');
                }
              }}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded disabled:opacity-35 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Browser Forward"
              disabled={historyIndex >= history.length - 1}
              onClick={() => {
                if (historyIndex < history.length - 1) {
                  const nextIdx = historyIndex + 1;
                  setHistoryIndex(nextIdx);
                  setSelectedPath(history[nextIdx].replace(/([?&])embed=1(&|$)/, '$1').replace(/[?&]$/, '') || '/?tab=monitor');
                }
              }}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded disabled:opacity-35 cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Reload Browser"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Browser Home"
              onClick={() => navigateBrowserTo('/?tab=monitor', '/?tab=monitor&embed=1')}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded cursor-pointer"
            >
              <Home className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 min-w-[220px] flex items-center gap-2 bg-[#111827] border border-slate-700 rounded-md px-2.5 py-1 focus-within:border-sky-500">
            <Globe className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <input
              type="text"
              aria-label="Web Browser Address Bar"
              value={addressInput}
              onChange={(e) => setAddressInput(e.target.value)}
              className="w-full bg-transparent text-xs font-mono text-slate-100 focus:outline-none"
            />
            <button
              type="submit"
              className="px-2 py-0.5 text-[11px] font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded cursor-pointer shrink-0"
            >
              Go
            </button>
          </div>

          <a
            href={externalTargetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-300 bg-slate-800 hover:bg-slate-700 rounded-md whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            New Tab
          </a>
        </form>

        {/* Browser Viewport */}
        <div className="w-full h-[680px] bg-[#0B0F17]">
          <iframe
            ref={iframeRef}
            title="SentinelVision Built-in Web Browser"
            src={currentEmbedSrc}
            className="w-full h-full border-0 bg-[#0B0F17]"
          />
        </div>
      </section>
    </div>
  );
}

import React, { useState } from 'react';
import { Check, Copy, Play } from 'lucide-react';
import { copyTextToClipboard } from '../utils/clipboard';

interface EndpointPreset {
  id: string;
  method: 'GET' | 'POST';
  path: string;
  description: string;
  defaultBody?: string;
}

const PRESETS: EndpointPreset[] = [
  {
    id: 'health',
    method: 'GET',
    path: '/api/v1/health',
    description: 'Check runtime health, active stream count, and inference readiness.',
  },
  {
    id: 'streams-list',
    method: 'GET',
    path: '/api/v1/streams',
    description: 'List all registered camera streams and thresholds.',
  },
  {
    id: 'streams-create',
    method: 'POST',
    path: '/api/v1/streams',
    description: 'Register a new RTSP camera stream.',
    defaultBody: JSON.stringify(
      {
        name: 'South Yard Gate 04',
        location: 'Perimeter South',
        rtspUrl: 'rtsp://10.24.8.155:554/ch01/main',
        fps: 15,
        modelProfile: 'yolov8n.onnx',
        confidenceThreshold: 0.45,
        targetClasses: ['person', 'vehicle'],
      },
      null,
      2,
    ),
  },
  {
    id: 'zones-list',
    method: 'GET',
    path: '/api/v1/zones',
    description: 'Fetch configured polygon ROI intrusion zones.',
  },
  {
    id: 'events-list',
    method: 'GET',
    path: '/api/v1/events?limit=15',
    description: 'Retrieve recent detection, HSE PPE, smoking, and intrusion events.',
  },
  {
    id: 'nvr-test',
    method: 'POST',
    path: '/api/v1/nvr/test',
    description: 'Test TCP reachability and preview masked RTSP URL for an NVR or IP camera.',
    defaultBody: JSON.stringify(
      {
        vendor: 'hikvision',
        host: '192.168.1.108',
        port: 554,
        username: 'admin',
        password: 'camera-password',
        channel: 1,
        subtype: 'main',
      },
      null,
      2,
    ),
  },
  {
    id: 'policy-get',
    method: 'GET',
    path: '/api/v1/policy',
    description: 'Fetch active HSE PPE, smoking alert, motion sensitivity, and face attendance policy.',
  },
  {
    id: 'roster-list',
    method: 'GET',
    path: '/api/v1/roster',
    description: 'List enrolled employees in the face attendance roster.',
  },
  {
    id: 'attendance-list',
    method: 'GET',
    path: '/api/v1/attendance',
    description: 'Retrieve timestamped face attendance check-in records.',
  },
];

interface ApiConsoleViewProps {
  onMutatedState: () => void;
}

export function ApiConsoleView({ onMutatedState }: ApiConsoleViewProps) {
  const [selectedId, setSelectedId] = useState<string>('health');
  const [requestBody, setRequestBody] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [statusLine, setStatusLine] = useState<string | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [responseText, setResponseText] = useState<string>(
    'Select an endpoint and click Execute Request to inspect the live response.',
  );
  const [snippetLang, setSnippetLang] = useState<'curl' | 'python'>('python');
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const preset = PRESETS.find((p) => p.id === selectedId) ?? PRESETS[0];

  const handleSelectPreset = (p: EndpointPreset) => {
    setSelectedId(p.id);
    setRequestBody(p.defaultBody ?? '');
  };

  const handleExecute = async () => {
    setLoading(true);
    const t0 = performance.now();
    try {
      const init: RequestInit = { method: preset.method };
      if (preset.method === 'POST') {
        init.headers = { 'Content-Type': 'application/json' };
        init.body = requestBody;
      }
      const res = await fetch(preset.path, { credentials: 'same-origin', ...init });
      const elapsed = Math.round(performance.now() - t0);
      setLatencyMs(elapsed);
      setStatusLine(`${res.status} ${res.statusText}`);
      const raw = await res.text();
      try {
        setResponseText(JSON.stringify(JSON.parse(raw), null, 2));
      } catch {
        setResponseText(raw);
      }
      if (preset.method === 'POST' && res.ok) {
        onMutatedState();
      }
    } catch (err: unknown) {
      setStatusLine('Network Error');
      setResponseText(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setLoading(false);
    }
  };

  const snippet =
    snippetLang === 'curl'
      ? preset.method === 'POST'
        ? `curl -X POST http://localhost:8000${preset.path} \\\n  -H "Content-Type: application/json" \\\n  -d '${requestBody.replace(/\n/g, ' ')}'`
        : `curl http://localhost:8000${preset.path}`
      : preset.method === 'POST'
      ? `import httpx\n\npayload = ${requestBody || '{}'}\nres = httpx.post("http://localhost:8000${preset.path}", json=payload)\nprint(res.status_code, res.json())`
      : `import httpx\n\nres = httpx.get("http://localhost:8000${preset.path}")\nprint(res.status_code, res.json())`;

  const handleCopySnippet = async () => {
    const ok = await copyTextToClipboard(snippet);
    if (ok) {
      setCopiedSnippet(true);
      window.setTimeout(() => setCopiedSnippet(false), 1800);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left: Endpoint List + Request Builder */}
      <div className="xl:col-span-5 space-y-4">
        <div className="bg-[#111827] border border-slate-800 rounded-lg divide-y divide-slate-800/80">
          <div className="px-4 py-3 text-xs font-semibold text-slate-200">
            REST Endpoints
          </div>
          {PRESETS.map((p) => {
            const active = p.id === preset.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectPreset(p)}
                className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                  active ? 'bg-sky-500/10' : 'hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center gap-2.5 text-xs font-mono">
                  <span
                    className={`font-semibold ${
                      p.method === 'POST' ? 'text-amber-400' : 'text-emerald-400'
                    }`}
                  >
                    {p.method}
                  </span>
                  <span className="text-slate-100">{p.path}</span>
                </div>
                <div className="text-xs text-slate-400 mt-1">{p.description}</div>
              </button>
            );
          })}
        </div>

        {preset.method === 'POST' && (
          <div className="bg-[#111827] border border-slate-800 rounded-lg p-4 space-y-2">
            <label className="block text-xs font-semibold text-slate-200">
              JSON Request Body
            </label>
            <textarea
              rows={9}
              value={requestBody}
              onChange={(e) => setRequestBody(e.target.value)}
              className="w-full p-3 text-xs font-mono bg-[#0B0F17] border border-slate-800 rounded text-slate-200 focus:outline-none focus:border-sky-500"
            />
          </div>
        )}

        <button
          type="button"
          disabled={loading}
          onClick={handleExecute}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md transition-colors cursor-pointer disabled:opacity-60"
        >
          <Play className="w-3.5 h-3.5" />
          {loading ? 'Sending Request...' : `Execute ${preset.method} ${preset.path}`}
        </button>
      </div>

      {/* Right: Live Response + Client Snippet */}
      <div className="xl:col-span-7 space-y-5">
        <div className="bg-[#111827] border border-slate-800 rounded-lg overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 text-xs">
            <span className="font-semibold text-slate-200">Live Server Response</span>
            {statusLine && (
              <span className="font-mono tabular-nums text-slate-300">
                {statusLine} {latencyMs !== null ? `· ${latencyMs} ms` : ''}
              </span>
            )}
          </div>
          <pre className="p-4 bg-[#0B0F17] text-xs font-mono text-slate-200 overflow-auto max-h-[340px] leading-relaxed">
            {responseText}
          </pre>
        </div>

        <div className="bg-[#111827] border border-slate-800 rounded-lg overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800">
            <div className="inline-flex p-1 bg-[#0B0F17] border border-slate-800 rounded-md">
              <button
                type="button"
                onClick={() => setSnippetLang('python')}
                className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                  snippetLang === 'python' ? 'bg-slate-800 text-white' : 'text-slate-400'
                }`}
              >
                Python (httpx)
              </button>
              <button
                type="button"
                onClick={() => setSnippetLang('curl')}
                className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                  snippetLang === 'curl' ? 'bg-slate-800 text-white' : 'text-slate-400'
                }`}
              >
                cURL
              </button>
            </div>
            <button
              type="button"
              onClick={handleCopySnippet}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              {copiedSnippet ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedSnippet ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="p-4 bg-[#0B0F17] text-xs font-mono text-slate-300 overflow-x-auto leading-relaxed">
            {snippet}
          </pre>
        </div>
      </div>
    </div>
  );
}

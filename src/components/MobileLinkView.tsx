import React, { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  ExternalLink,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  Smartphone,
  Trash2,
  Wifi,
} from 'lucide-react';
import type { MobilePairSession } from '../types';
import { copyTextToClipboard } from '../utils/clipboard';

interface MobileLinkViewProps {
  onOpenStreamInMonitor: (streamId: string) => void;
  onSessionsChanged: () => void;
}

export function MobileLinkView({
  onOpenStreamInMonitor,
  onSessionsChanged,
}: MobileLinkViewProps) {
  const [sessions, setSessions] = useState<MobilePairSession[]>([]);
  const [selectedStreamId, setSelectedStreamId] = useState<string | null>(null);
  const [deviceName, setDeviceName] = useState('Mobile Field Camera');
  const [creating, setCreating] = useState(false);
  const [qrSvg, setQrSvg] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState<'direct' | 'code' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingStreamId, setEditingStreamId] = useState<string | null>(null);
  const [editDeviceName, setEditDeviceName] = useState('');
  const [savingDeviceName, setSavingDeviceName] = useState(false);

  const currentOrigin = window.location.origin;
  const sharedOriginSuggestion = useMemo(() => {
    if (currentOrigin.includes('https://ais-dev-')) {
      return currentOrigin.replace('https://ais-dev-', 'https://ais-pre-');
    }
    return null;
  }, [currentOrigin]);

  const [baseOrigin, setBaseOrigin] = useState<string>(currentOrigin);

  const loadSessions = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/mobile/sessions');
      if (!res.ok) return;
      const list = (await res.json()) as MobilePairSession[];
      setSessions(list);
      if (list.length > 0 && !list.some((s) => s.streamId === selectedStreamId)) {
        setSelectedStreamId(list[0].streamId);
      }
    } catch {
      // Ignore transient poll errors
    }
  }, [selectedStreamId]);

  useEffect(() => {
    loadSessions();
    const timer = window.setInterval(loadSessions, 2500);
    return () => window.clearInterval(timer);
  }, [loadSessions]);

  const activeSession =
    sessions.find((s) => s.streamId === selectedStreamId) ?? sessions[0] ?? null;

  const cleanBase = baseOrigin.trim().replace(/\/+$/, '') || currentOrigin;
  const mobileUrl = activeSession
    ? `${cleanBase}/?mobilePair=${encodeURIComponent(
        activeSession.streamId,
      )}&token=${encodeURIComponent(activeSession.token)}`
    : '';
  const codeEntryUrl = `${cleanBase}/?mobile=1`;

  useEffect(() => {
    if (!mobileUrl) {
      setQrSvg('');
      return;
    }
    QRCode.toString(mobileUrl, {
      type: 'svg',
      margin: 1,
      width: 196,
      color: {
        dark: '#f8fafc',
        light: '#111827',
      },
    })
      .then((svg) => setQrSvg(svg))
      .catch(() => setQrSvg(''));
  }, [mobileUrl]);

  const handleCreatePair = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/mobile/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceName: deviceName.trim() || 'Mobile Camera' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create pairing session.');
      await loadSessions();
      setSelectedStreamId(data.session.streamId);
      onSessionsChanged();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to create pairing.');
    } finally {
      setCreating(false);
    }
  };

  const handleUnpair = async (streamId: string) => {
    setError(null);
    try {
      const res = await fetch(`/api/v1/mobile/pair/${encodeURIComponent(streamId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to remove mobile pairing.');
      }
      if (selectedStreamId === streamId) setSelectedStreamId(null);
      if (editingStreamId === streamId) setEditingStreamId(null);
      await loadSessions();
      onSessionsChanged();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to unpair mobile camera.');
    }
  };

  const handleSaveDeviceName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStreamId || !editDeviceName.trim()) return;
    setSavingDeviceName(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/mobile/pair/${encodeURIComponent(editingStreamId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deviceName: editDeviceName.trim() }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to update camera label.');
      setEditingStreamId(null);
      await loadSessions();
      onSessionsChanged();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to rename device.');
    } finally {
      setSavingDeviceName(false);
    }
  };

  const handleCopy = async (text: string, kind: 'direct' | 'code') => {
    if (!text) return;
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedLink(kind);
      window.setTimeout(() => setCopiedLink(null), 1800);
    }
  };

  return (
    <div className="space-y-6">
      {/* Create New Pairing Bar */}
      <form
        onSubmit={handleCreatePair}
        className="bg-[#111827] border border-slate-800 rounded-lg p-5 flex flex-wrap items-end justify-between gap-4"
      >
        <div className="space-y-1 max-w-xl">
          <h2 className="text-base font-semibold text-slate-100">
            Access &amp; Stream via Phone Link
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Scan the QR code or copy the direct phone link to stream live video from iOS or Android into SentinelVision with zero app installation, or use the quick-code link on any phone browser.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Camera Label</label>
            <input
              type="text"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              placeholder="e.g. Gate Patrol Phone"
              className="px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 w-48 focus:outline-none focus:border-sky-500"
            />
          </div>
          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            {creating ? 'Creating Link...' : 'New Phone Link'}
          </button>
        </div>
      </form>

      {error && (
        <div className="px-4 py-3 text-xs text-red-200 bg-red-950/40 border border-red-800/60 rounded-md">
          {error}
        </div>
      )}

      {/* Active Pairing QR + Paired Devices */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
          {!activeSession ? (
            <div className="py-10 text-center space-y-2">
              <Smartphone className="w-8 h-8 text-slate-500 mx-auto" />
              <div className="text-sm font-medium text-slate-200">
                No Mobile Camera Paired Yet
              </div>
              <p className="text-xs text-slate-400 max-w-xs mx-auto">
                Click New Phone Link above to generate a live mobile uplink token and QR code.
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-semibold text-slate-100">
                    {activeSession.deviceName}
                  </div>
                  <div className="text-xs font-mono text-slate-400">
                    {activeSession.streamId}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-slate-400">Pairing Code</div>
                  <div className="text-lg font-mono font-bold tabular-nums text-sky-400">
                    {activeSession.pairingCode}
                  </div>
                </div>
              </div>

              <div className="flex justify-center py-3 bg-[#0B0F17] border border-slate-800 rounded-md">
                {qrSvg ? (
                  <div
                    className="w-48 h-48"
                    dangerouslySetInnerHTML={{ __html: qrSvg }}
                  />
                ) : (
                  <div className="w-48 h-48 flex items-center justify-center text-xs text-slate-500">
                    Generating QR...
                  </div>
                )}
              </div>

              {/* Base URL selector for Dev vs Shared / LAN */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <Link2 className="w-3 h-3 text-sky-400" /> Link Host Origin
                  </span>
                  {sharedOriginSuggestion && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setBaseOrigin(currentOrigin)}
                        className={`cursor-pointer ${
                          cleanBase === currentOrigin
                            ? 'text-sky-400 font-medium'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Dev Preview
                      </button>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => setBaseOrigin(sharedOriginSuggestion)}
                        className={`cursor-pointer ${
                          cleanBase === sharedOriginSuggestion
                            ? 'text-sky-400 font-medium'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Shared URL
                      </button>
                    </div>
                  )}
                </div>
                <input
                  type="text"
                  aria-label="Phone link host origin"
                  value={baseOrigin}
                  onChange={(e) => setBaseOrigin(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-[11px] font-mono bg-[#0B0F17] border border-slate-800 rounded text-slate-300 focus:outline-none focus:border-sky-500"
                />
              </div>

              {/* Direct Auto-Paired Link */}
              <div className="space-y-1.5">
                <div className="text-xs text-slate-300 font-medium">
                  1. Direct Auto-Paired Phone Link
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={mobileUrl}
                    className="flex-1 px-2.5 py-1.5 text-[11px] font-mono bg-[#0B0F17] border border-slate-800 rounded text-slate-300 truncate"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopy(mobileUrl, 'direct')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer shrink-0"
                  >
                    {copiedLink === 'direct' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedLink === 'direct' ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              {/* Manual Pairing Code Link */}
              <div className="space-y-1.5">
                <div className="text-xs text-slate-400">
                  2. Or open on phone &amp; enter code{' '}
                  <span className="font-mono text-sky-400 font-semibold">
                    {activeSession.pairingCode}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={codeEntryUrl}
                    className="flex-1 px-2.5 py-1.5 text-[11px] font-mono bg-[#0B0F17] border border-slate-800 rounded text-slate-300 truncate"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopy(codeEntryUrl, 'code')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer shrink-0"
                  >
                    {copiedLink === 'code' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedLink === 'code' ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <a
                  href={mobileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-400 hover:text-sky-300"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Uplink Page
                </a>

                <button
                  type="button"
                  onClick={() => onOpenStreamInMonitor(activeSession.streamId)}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md cursor-pointer"
                >
                  Open in Live View
                </button>
              </div>
            </>
          )}
        </div>

        {/* Paired Devices Table + Native IP Webcam Guide */}
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-[#111827] border border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">
                Paired Mobile Devices ({sessions.length})
              </span>
              <button
                type="button"
                onClick={loadSessions}
                className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" /> Refresh
              </button>
            </div>

            {sessions.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No paired mobile cameras yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/70">
                {sessions.map((s) =>
                  editingStreamId === s.streamId ? (
                    <form
                      key={s.streamId}
                      onSubmit={handleSaveDeviceName}
                      className="px-4 py-3 bg-[#0B0F17] flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <input
                        type="text"
                        required
                        value={editDeviceName}
                        onChange={(e) => setEditDeviceName(e.target.value)}
                        className="flex-1 min-w-[180px] px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setEditingStreamId(null)}
                          className="px-2.5 py-1 text-xs text-slate-300 hover:text-white cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={savingDeviceName}
                          className="px-3 py-1 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded cursor-pointer disabled:opacity-60"
                        >
                          {savingDeviceName ? 'Saving...' : 'Save'}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div
                      key={s.streamId}
                      onClick={() => setSelectedStreamId(s.streamId)}
                      className={`px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs cursor-pointer transition-colors ${
                        activeSession?.streamId === s.streamId
                          ? 'bg-sky-950/25'
                          : 'hover:bg-slate-800/30'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-100">{s.deviceName}</div>
                        <div className="font-mono text-slate-400 mt-0.5">
                          {s.streamId} · Code {s.pairingCode} · {s.resolution}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`font-mono tabular-nums ${
                            s.connected ? 'text-emerald-400' : 'text-amber-400'
                          }`}
                        >
                          {s.connected
                            ? `Streaming · ${s.fpsActual} fps · ${s.framesReceived}f`
                            : 'Waiting for phone'}
                        </span>
                        <button
                          type="button"
                          aria-label={`Edit ${s.deviceName}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingStreamId(s.streamId);
                            setEditDeviceName(s.deviceName);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-sky-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenStreamInMonitor(s.streamId);
                          }}
                          className="px-2.5 py-1 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                        >
                          Monitor
                        </button>
                        <button
                          type="button"
                          aria-label={`Unpair ${s.deviceName}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleUnpair(s.streamId);
                          }}
                          className="p-1.5 text-slate-400 hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ),
                )}
              </div>
            )}
          </div>

          <div className="bg-[#111827] border border-slate-800 rounded-lg p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Wifi className="w-3.5 h-3.5 text-sky-400" />
              Connecting a Native Mobile IP / RTSP Camera App (Local Python Server)
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              If you run the downloaded <span className="font-mono text-slate-200">sentinelvision-python-server</span> on your local network alongside a mobile IP camera app (such as IP Webcam on Android or Larix Broadcaster / RTSP Camera on iOS), register the phone&apos;s LAN stream URL under <span className="text-slate-200 font-medium">NVR &amp; Cameras</span>:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px] font-mono text-slate-300">
              <div className="bg-[#0B0F17] border border-slate-800 rounded px-3 py-2">
                Android IP Webcam: http://192.168.1.42:8080/video
              </div>
              <div className="bg-[#0B0F17] border border-slate-800 rounded px-3 py-2">
                Mobile RTSP Stream: rtsp://192.168.1.42:8554/live
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  RefreshCw,
  ScanFace,
  ScanSearch,
  Smartphone,
  SwitchCamera,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import type { AiModule, VisionAnalyzeResponse } from '../types';
import { fetchJson } from '../utils/api';
import {
  resetVoiceGreetingCooldownForAbsent,
  speakPersonNameHumanWay,
  unlockHumanVoiceAudio,
} from '../utils/humanVoice';

const MOBILE_MODULES: Array<{ id: AiModule; label: string }> = [
  { id: 'motion', label: 'Motion' },
  { id: 'hse_ppe', label: 'HSE PPE' },
  { id: 'fire_smoke', label: 'Fire & Smoke' },
  { id: 'smoking', label: 'Smoking' },
  { id: 'face_attendance', label: 'Face Attendance' },
  { id: 'anpr', label: 'Plate Reader' },
  { id: 'accident', label: 'Accident Alert' },
];

export function MobileCameraPage() {
  const params = new URLSearchParams(window.location.search);
  const initialStreamId = params.get('mobilePair') || '';
  const initialToken = params.get('token') || '';

  const [streamId, setStreamId] = useState(initialStreamId);
  const [token, setToken] = useState(initialToken);
  const [deviceName, setDeviceName] = useState('Mobile Phone Camera');
  const [codeInput, setCodeInput] = useState('');
  const [resolving, setResolving] = useState(false);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [targetFps, setTargetFps] = useState<number>(2);
  const [captureDelaySec, setCaptureDelaySec] = useState<number>(3);
  const [captureCountdown, setCaptureCountdown] = useState<number | null>(null);
  const [recordingSecondsLeft, setRecordingSecondsLeft] = useState<number | null>(null);
  const [recordedClipUrl, setRecordedClipUrl] = useState<string | null>(null);
  const [selectedModules, setSelectedModules] = useState<AiModule[]>([
    'motion',
    'hse_ppe',
    'fire_smoke',
    'smoking',
    'face_attendance',
    'anpr',
    'accident',
  ]);
  const [cameraReady, setCameraReady] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [framesSent, setFramesSent] = useState(0);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<VisionAnalyzeResponse | null>(null);
  const [autoBrowseFace, setAutoBrowseFace] = useState(true);
  const [voiceNameEnabled, setVoiceNameEnabled] = useState(true);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const streamMediaRef = useRef<MediaStream | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const recordingTimerRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedClipUrlRef = useRef<string | null>(null);
  recordedClipUrlRef.current = recordedClipUrl;
  const analyzingRef = useRef(false);
  analyzingRef.current = analyzing;

  // Start local phone camera preview once paired
  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      const hadActiveStream = Boolean(streamMediaRef.current);
      if (streamMediaRef.current) {
        streamMediaRef.current.getTracks().forEach((t) => t.stop());
        streamMediaRef.current = null;
      }
      if (videoRef.current?.srcObject) {
        (videoRef.current.srcObject as MediaStream).getTracks().forEach((t) => t.stop());
        videoRef.current.srcObject = null;
      }
      setErrorMsg(null);

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraReady(false);
        setErrorMsg('Browser camera API is unavailable. Open this page over HTTPS or localhost.');
        return;
      }

      if (hadActiveStream) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 200));
      }

      const attempts: MediaStreamConstraints[] = [
        {
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        },
        {
          video: { facingMode: mode },
          audio: false,
        },
        {
          video: true,
          audio: false,
        },
      ];

      let acquired: MediaStream | null = null;
      let lastErr: unknown = null;

      for (let i = 0; i < attempts.length; i++) {
        try {
          acquired = await navigator.mediaDevices.getUserMedia(attempts[i]);
          break;
        } catch (err: unknown) {
          lastErr = err;
          const name = err instanceof DOMException ? err.name : '';
          const msg = err instanceof Error ? err.message : '';
          const retryable =
            name === 'NotReadableError' ||
            name === 'TrackStartError' ||
            name === 'AbortError' ||
            name === 'OverconstrainedError' ||
            /in use/i.test(msg);
          if (!retryable) break;
          await new Promise<void>((resolve) => window.setTimeout(resolve, 350));
        }
      }

      if (acquired) {
        streamMediaRef.current = acquired;
        if (videoRef.current) {
          videoRef.current.srcObject = acquired;
          await videoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
        return;
      }

      setCameraReady(false);
      const name = lastErr instanceof DOMException ? lastErr.name : '';
      const rawMsg = lastErr instanceof Error ? lastErr.message : 'Unable to access mobile camera.';
      if (name === 'NotReadableError' || name === 'TrackStartError' || /in use/i.test(rawMsg)) {
        setErrorMsg(
          'Camera device is in use by another tab or app. Close the other camera stream and tap Retry.',
        );
      } else {
        setErrorMsg(`Camera permission error: ${rawMsg}`);
      }
    },
    [],
  );

  useEffect(() => {
    if (!streamId || !token) return;
    void startCamera(facingMode);
    return () => {
      if (streamMediaRef.current) {
        streamMediaRef.current.getTracks().forEach((t) => t.stop());
        streamMediaRef.current = null;
      }
    };
  }, [streamId, token, facingMode, startCamera]);

  // Manage WebSocket uplink when streaming is toggled on
  useEffect(() => {
    if (!streaming || !streamId || !token) {
      wsRef.current?.close();
      wsRef.current = null;
      setWsConnected(false);
      return;
    }

    let cancelled = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws/mobile?role=sender&streamId=${encodeURIComponent(
        streamId,
      )}&token=${encodeURIComponent(token)}`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!cancelled) setWsConnected(true);
      };

      ws.onclose = () => {
        if (!cancelled) {
          setWsConnected(false);
          reconnectTimer = window.setTimeout(connect, 1800);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
      setWsConnected(false);
    };
  }, [streaming, streamId, token]);

  // Capture & transmit JPEG frames at targetFps
  useEffect(() => {
    if (!streaming || !cameraReady || !streamId || !token) return;

    const intervalMs = Math.max(80, Math.round(1000 / targetFps));
    let busy = false;

    const timer = window.setInterval(async () => {
      if (busy) return;
      const video = videoRef.current;
      if (!video || video.readyState < 2) return;

      let canvas = canvasRef.current;
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvasRef.current = canvas;
      }
      const targetW = Math.min(960, video.videoWidth || 960);
      const targetH = Math.round(
        (targetW * (video.videoHeight || 540)) / Math.max(1, video.videoWidth || 960),
      );
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, targetW, targetH);
      const imageBase64 = canvas.toDataURL('image/jpeg', 0.72);

      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'frame',
            imageBase64,
            width: targetW,
            height: targetH,
            deviceName,
          }),
        );
        setFramesSent((n) => n + 1);
      } else {
        busy = true;
        try {
          const res = await fetch(`/api/v1/mobile/frame/${encodeURIComponent(streamId)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token, imageBase64, width: targetW, height: targetH }),
          });
          if (res.ok) setFramesSent((n) => n + 1);
        } catch {
          // Will retry on next tick
        } finally {
          busy = false;
        }
      }
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [streaming, cameraReady, streamId, token, targetFps, deviceName]);

  const handleResolveCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = codeInput.trim();
    if (!cleaned) return;
    setResolving(true);
    setErrorMsg(null);
    try {
      const data = await fetchJson<{
        streamId: string;
        token: string;
        deviceName?: string;
      }>(`/api/v1/mobile/resolve/${encodeURIComponent(cleaned)}`);
      setStreamId(data.streamId);
      setToken(data.token);
      setDeviceName(data.deviceName || 'Mobile Camera');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to pair with code.');
    } finally {
      setResolving(false);
    }
  };

  useEffect(() => {
    return () => {
      if (countdownTimerRef.current) window.clearInterval(countdownTimerRef.current);
      if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // Ignore recorder stop errors on unmount
      }
      if (recordedClipUrlRef.current) {
        URL.revokeObjectURL(recordedClipUrlRef.current);
      }
    };
  }, []);

  const executeSnapAnalyze = useCallback(
    async (fromAutoBrowse = false) => {
      if (analyzingRef.current) return;
      const video = videoRef.current;
      if (!video || video.readyState < 2) return;
      let canvas = canvasRef.current;
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvasRef.current = canvas;
      }
      const vw = video.videoWidth || 1280;
      const vh = video.videoHeight || 720;
      const scale = vw > 1024 ? 1024 / vw : 1;
      canvas.width = Math.max(1, Math.round(vw * scale));
      canvas.height = Math.max(1, Math.round(vh * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imageBase64 = canvas.toDataURL('image/jpeg', 0.82);

      analyzingRef.current = true;
      setAnalyzing(true);
      if (!fromAutoBrowse) setErrorMsg(null);
      try {
        const data = await fetchJson<VisionAnalyzeResponse>('/api/vision/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64,
            mimeType: 'image/jpeg',
            streamId,
            confidenceThreshold: 0.25,
            aiModules: selectedModules,
          }),
        });
        setAnalysis(data);

        const matchedMap = new Map<
          string,
          { name: string; status: 'authorized' | 'vip' | 'restricted' }
        >();
        for (const m of data.attendanceMatches ?? []) {
          if (!m.name?.trim()) continue;
          matchedMap.set(m.name.trim().toLowerCase(), {
            name: m.name.trim(),
            status: m.status === 'flagged' ? 'restricted' : 'authorized',
          });
        }
        for (const d of data.detections ?? []) {
          if (d.personName && d.personName.trim()) {
            const k = d.personName.trim().toLowerCase();
            if (!matchedMap.has(k)) {
              matchedMap.set(k, {
                name: d.personName.trim(),
                status: d.personStatus ?? 'authorized',
              });
            }
          }
        }
        const people = Array.from(matchedMap.values());
        resetVoiceGreetingCooldownForAbsent(people.map((p) => p.name));
        if (people.length > 0 && voiceNameEnabled) {
          for (const p of people) {
            void speakPersonNameHumanWay(p.name, p.status, {
              enabled: voiceNameEnabled,
              force: !fromAutoBrowse,
            });
          }
        }
      } catch (err: unknown) {
        if (!fromAutoBrowse) {
          setErrorMsg(err instanceof Error ? err.message : 'Analysis failed.');
        }
      } finally {
        analyzingRef.current = false;
        setAnalyzing(false);
      }
    },
    [streamId, selectedModules, voiceNameEnabled],
  );

  // Automatically browse mobile camera until a face is detected, frame it & say the name
  useEffect(() => {
    if (!cameraReady || !autoBrowseFace || !streamId || !token) return;
    const first = window.setTimeout(() => {
      void executeSnapAnalyze(true);
    }, 900);
    const id = window.setInterval(() => {
      void executeSnapAnalyze(true);
    }, 3000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [cameraReady, autoBrowseFace, streamId, token, executeSnapAnalyze]);

  const cancelCaptureCountdown = () => {
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCaptureCountdown(null);
  };

  const handleSnapAnalyze = () => {
    unlockHumanVoiceAudio();
    if (captureCountdown !== null) {
      cancelCaptureCountdown();
      return;
    }
    if (captureDelaySec <= 0) {
      void executeSnapAnalyze(false);
      return;
    }
    let remaining = captureDelaySec;
    setCaptureCountdown(remaining);
    countdownTimerRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        if (countdownTimerRef.current) {
          window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        setCaptureCountdown(null);
        void executeSnapAnalyze();
      } else {
        setCaptureCountdown(remaining);
      }
    }, 1000);
  };

  const handleRecordMobileClip = () => {
    if (recordingSecondsLeft !== null) {
      if (recordingTimerRef.current) {
        window.clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      setRecordingSecondsLeft(null);
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // Ignore stop error if stream already ended
      }
      return;
    }
    const media = streamMediaRef.current;
    if (
      !media ||
      !media.getVideoTracks().some((t) => t.readyState === 'live') ||
      typeof MediaRecorder === 'undefined'
    ) {
      setErrorMsg('Video clip recording is not supported or camera stream is inactive.');
      return;
    }

    const startNow = () => {
      try {
        const chunks: BlobPart[] = [];
        const recorder = new MediaRecorder(media);
        mediaRecorderRef.current = recorder;
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };
        recorder.onerror = () => {
          if (recordingTimerRef.current) {
            window.clearInterval(recordingTimerRef.current);
            recordingTimerRef.current = null;
          }
          setRecordingSecondsLeft(null);
          setErrorMsg('Video clip recording stopped due to a camera stream error.');
        };
        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: recorder.mimeType || 'video/webm' });
          setRecordedClipUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return URL.createObjectURL(blob);
          });
          setRecordingSecondsLeft(null);
        };
        recorder.start(500);
        let recLeft = 5;
        setRecordingSecondsLeft(recLeft);
        recordingTimerRef.current = window.setInterval(() => {
          recLeft -= 1;
          if (recLeft <= 0) {
            if (recordingTimerRef.current) {
              window.clearInterval(recordingTimerRef.current);
              recordingTimerRef.current = null;
            }
            setRecordingSecondsLeft(null);
            try {
              if (recorder.state !== 'inactive') recorder.stop();
            } catch {
              // Ignore stop error if stream ended
            }
            void executeSnapAnalyze();
          } else {
            setRecordingSecondsLeft(recLeft);
          }
        }, 1000);
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to record video clip.');
      }
    };

    cancelCaptureCountdown();
    if (captureDelaySec <= 0) {
      startNow();
      return;
    }
    let remaining = captureDelaySec;
    setCaptureCountdown(remaining);
    countdownTimerRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        if (countdownTimerRef.current) {
          window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        setCaptureCountdown(null);
        startNow();
      } else {
        setCaptureCountdown(remaining);
      }
    }, 1000);
  };

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col">
      <header className="h-14 px-4 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <Smartphone className="w-4 h-4 text-sky-400 shrink-0" />
          <span className="font-semibold text-sm text-white truncate">
            SentinelVision Mobile Uplink
          </span>
        </div>
        <a
          href="/"
          className="text-xs font-medium text-slate-300 hover:text-white whitespace-nowrap shrink-0"
        >
          Desktop Console
        </a>
      </header>

      <main className="flex-1 p-4 max-w-lg w-full mx-auto space-y-4">
        {!streamId || !token ? (
          <form
            onSubmit={handleResolveCode}
            className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4 mt-4"
          >
            <div className="space-y-1">
              <h1 className="text-base font-semibold text-white">
                Pair Mobile Camera
              </h1>
              <p className="text-xs text-slate-400">
                Enter the 4-digit pairing code shown on your desktop SentinelVision console.
              </p>
            </div>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              placeholder="e.g. 4829"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              className="w-full px-4 py-3 text-center text-lg font-mono tracking-widest bg-[#0B0F17] border border-slate-700 rounded-md text-white focus:outline-none focus:border-sky-500"
            />
            {errorMsg && (
              <div className="text-xs text-red-300 bg-red-950/40 border border-red-800/60 rounded px-3 py-2">
                {errorMsg}
              </div>
            )}
            <button
              type="submit"
              disabled={resolving}
              className="w-full py-3 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md cursor-pointer disabled:opacity-60"
            >
              {resolving ? 'Connecting...' : 'Link Camera'}
            </button>
          </form>
        ) : (
          <>
              <div className="relative aspect-video bg-black border border-slate-800 rounded-lg overflow-hidden">
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  autoPlay
                  className="w-full h-full object-cover"
                />
                {!cameraReady && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-slate-400 p-4 text-center">
                    <Camera className="w-7 h-7 text-slate-500" />
                    <span>Requesting camera access...</span>
                  </div>
                )}
                {captureCountdown !== null && captureCountdown > 0 && (
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-black/50">
                    <div className="px-4 py-2.5 rounded-lg bg-[#0B0F17]/90 border border-sky-500/60 text-center">
                      <div className="text-[11px] font-mono text-sky-300 uppercase">
                        Stabilizing Camera
                      </div>
                      <div className="text-3xl font-bold font-mono text-white tabular-nums">
                        {captureCountdown}s
                      </div>
                    </div>
                  </div>
                )}
                {recordingSecondsLeft !== null && recordingSecondsLeft > 0 && (
                  <div className="pointer-events-none absolute bottom-2.5 left-3 px-2.5 py-1 rounded bg-red-950/90 border border-red-500/70 text-[11px] font-mono text-red-100">
                    REC VIDEO · {recordingSecondsLeft}s
                  </div>
                )}
                <div className="pointer-events-none absolute top-2.5 left-3 right-3 flex items-center justify-between text-xs font-mono text-slate-100 bg-black/55 px-2.5 py-1 rounded">
                  <span>{streamId}</span>
                  <span className="tabular-nums">
                    {streaming ? (wsConnected ? 'WS LIVE' : 'HTTP UPLINK') : 'STANDBY'} · {framesSent} frames
                  </span>
                </div>
                {cameraReady && analysis && (
                  <svg
                    viewBox="0 0 1000 1000"
                    preserveAspectRatio="none"
                    className="pointer-events-none absolute inset-0 w-full h-full"
                  >
                    {analysis.detections
                      .filter(
                        (d) =>
                          Boolean(d.personName) ||
                          d.category === 'face_attendance' ||
                          d.label.toLowerCase().includes('face'),
                      )
                      .map((det) => {
                        const [ymin, xmin, ymax, xmax] = det.bbox;
                        const x = xmin * 1000;
                        const y = ymin * 1000;
                        const bw = Math.max(40, (xmax - xmin) * 1000);
                        const bh = Math.max(40, (ymax - ymin) * 1000);
                        const nameTag = det.personName || det.label;
                        const stroke = det.personName ? '#10B981' : '#38BDF8';
                        const labelText = `${nameTag} ${Math.round(det.confidence * 100)}%`;
                        return (
                          <g key={det.id}>
                            <rect
                              x={x}
                              y={y}
                              width={bw}
                              height={bh}
                              fill={det.personName ? 'rgba(16,185,129,0.14)' : 'rgba(56,189,248,0.08)'}
                              stroke={stroke}
                              strokeWidth={5}
                            />
                            <rect
                              x={x}
                              y={Math.max(0, y - 42)}
                              width={Math.min(980 - x, Math.max(180, labelText.length * 16))}
                              height={42}
                              fill={stroke}
                            />
                            <text
                              x={x + 12}
                              y={Math.max(28, y - 12)}
                              fill="#FFFFFF"
                              fontSize={26}
                              fontWeight={800}
                            >
                              {labelText}
                            </text>
                          </g>
                        );
                      })}
                  </svg>
                )}
                {cameraReady && (
                  <div className="pointer-events-none absolute bottom-2 inset-x-2 flex justify-center">
                    {analysis?.attendanceMatches && analysis.attendanceMatches.length > 0 ? (
                      <div className="px-3 py-1 rounded bg-emerald-950/90 border border-emerald-400/70 text-xs font-bold text-white flex items-center gap-1.5">
                        <Volume2 className="w-3.5 h-3.5 text-emerald-300" />
                        <span>{analysis.attendanceMatches.map((m) => m.name).join(' · ')}</span>
                      </div>
                    ) : autoBrowseFace ? (
                      <div className="px-3 py-1 rounded bg-slate-950/85 border border-slate-700 text-[11px] text-slate-200">
                        {analyzing ? 'Scanning for face...' : 'Browsing camera until your face appears...'}
                      </div>
                    ) : null}
                  </div>
                )}
              </div>

              {errorMsg && (
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs text-red-200 bg-red-950/40 border border-red-800/60 rounded-md">
                  <span>{errorMsg}</span>
                  <button
                    type="button"
                    onClick={() => startCamera(facingMode)}
                    className="inline-flex items-center gap-1 text-red-200 underline shrink-0"
                  >
                    <RefreshCw className="w-3 h-3" /> Retry
                  </button>
                </div>
              )}

              {/* Touch-friendly Controls */}
              <div className="bg-[#111827] border border-slate-800 rounded-lg p-4 space-y-4">
                <button
                  type="button"
                  disabled={!cameraReady}
                  onClick={() => {
                    unlockHumanVoiceAudio();
                    setStreaming((s) => !s);
                  }}
                  className={`w-full min-h-[48px] inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-semibold rounded-md transition-colors cursor-pointer disabled:opacity-50 ${
                    streaming
                      ? 'bg-red-600 hover:bg-red-500 text-white'
                      : 'bg-sky-600 hover:bg-sky-500 text-white'
                  }`}
                >
                  {streaming ? (
                    <>
                      <VideoOff className="w-4 h-4" /> Stop Streaming to Server
                    </>
                  ) : (
                    <>
                      <Video className="w-4 h-4" /> Start Streaming to Server
                    </>
                  )}
                </button>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      unlockHumanVoiceAudio();
                      setAutoBrowseFace((v) => !v);
                    }}
                    className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium border rounded-md cursor-pointer ${
                      autoBrowseFace
                        ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-200'
                        : 'bg-[#0B0F17] border-slate-700 text-slate-300'
                    }`}
                  >
                    <ScanFace className="w-4 h-4 shrink-0" />
                    {autoBrowseFace ? 'Auto-Browse Face: ON' : 'Auto-Browse Face: OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      unlockHumanVoiceAudio();
                      setVoiceNameEnabled((v) => !v);
                    }}
                    className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium border rounded-md cursor-pointer ${
                      voiceNameEnabled
                        ? 'bg-sky-500/15 border-sky-500/50 text-sky-200'
                        : 'bg-[#0B0F17] border-slate-700 text-slate-400'
                    }`}
                  >
                    <Volume2 className="w-4 h-4 shrink-0" />
                    {voiceNameEnabled ? 'Say Name: ON' : 'Say Name: OFF'}
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
                    }
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-200 bg-[#0B0F17] border border-slate-700 rounded-md cursor-pointer"
                  >
                    <SwitchCamera className="w-4 h-4 shrink-0" />
                    {facingMode === 'environment' ? 'Rear' : 'Front'}
                  </button>

                  <button
                    type="button"
                    disabled={!cameraReady || analyzing || recordingSecondsLeft !== null}
                    onClick={handleSnapAnalyze}
                    className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium border rounded-md cursor-pointer disabled:opacity-50 ${
                      captureCountdown !== null
                        ? 'bg-amber-600/20 border-amber-500 text-amber-200'
                        : 'text-slate-200 bg-[#0B0F17] border-slate-700'
                    }`}
                  >
                    <ScanSearch className="w-4 h-4 text-sky-400 shrink-0" />
                    {captureCountdown !== null
                      ? `Cancel (${captureCountdown}s)`
                      : analyzing
                      ? 'Analyzing...'
                      : captureDelaySec > 0
                      ? `Photo (${captureDelaySec}s)`
                      : 'Snap Photo'}
                  </button>

                  <button
                    type="button"
                    disabled={!cameraReady || captureCountdown !== null}
                    onClick={handleRecordMobileClip}
                    className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium border rounded-md cursor-pointer disabled:opacity-50 ${
                      recordingSecondsLeft !== null
                        ? 'bg-red-600 border-red-500 text-white'
                        : 'text-slate-200 bg-[#0B0F17] border-slate-700'
                    }`}
                  >
                    <Video className="w-4 h-4 text-red-400 shrink-0" />
                    {recordingSecondsLeft !== null
                      ? `Stop (${recordingSecondsLeft}s)`
                      : 'Video (5s)'}
                  </button>
                </div>

                {recordedClipUrl && (
                  <a
                    href={recordedClipUrl}
                    download={`mobile-clip-${streamId}.webm`}
                    className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Recorded 5s Clip
                  </a>
                )}

                <div className="space-y-2 pt-1">
                  <span className="block text-xs text-slate-400">AI Detection Modules</span>
                  <div className="flex flex-wrap gap-1.5">
                    {MOBILE_MODULES.map((m) => {
                      const active = selectedModules.includes(m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() =>
                            setSelectedModules((prev) =>
                              prev.includes(m.id)
                                ? prev.length > 1
                                  ? prev.filter((x) => x !== m.id)
                                  : prev
                                : [...prev, m.id],
                            )
                          }
                          className={`px-2.5 py-1.5 text-xs rounded border cursor-pointer ${
                            active
                              ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                              : 'bg-[#0B0F17] border-slate-800 text-slate-400'
                          }`}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-slate-400 inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-sky-400" />
                    Capture Timer
                  </span>
                  <div className="inline-flex p-1 bg-[#0B0F17] border border-slate-800 rounded-md">
                    {[0, 3, 5, 10].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setCaptureDelaySec(sec)}
                        className={`px-2.5 py-1 text-xs font-mono rounded cursor-pointer ${
                          captureDelaySec === sec
                            ? 'bg-slate-800 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-slate-400">Uplink Frame Rate</span>
                  <div className="inline-flex p-1 bg-[#0B0F17] border border-slate-800 rounded-md">
                    {[1, 2, 5].map((fps) => (
                      <button
                        key={fps}
                        type="button"
                        onClick={() => setTargetFps(fps)}
                        className={`px-3 py-1.5 text-xs font-mono rounded cursor-pointer ${
                          targetFps === fps
                            ? 'bg-slate-800 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {fps} fps
                      </button>
                    ))}
                  </div>
                </div>
              </div>

            {analysis && (
              <div className="bg-[#111827] border border-slate-800 rounded-lg p-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-sky-400">
                    Vision Detection Summary
                  </span>
                  <span className="font-mono tabular-nums text-slate-400">
                    {analysis.inferenceMs} ms
                  </span>
                </div>
                <p className="text-xs text-slate-200">{analysis.sceneSummary}</p>
                {analysis.detections.length > 0 && (
                  <div className="divide-y divide-slate-800/80 pt-1">
                    {analysis.detections.map((d) => {
                      const isAlert = Boolean(d.zoneViolation || d.isViolation);
                      return (
                        <div
                          key={d.id}
                          className="py-2 flex items-center justify-between text-xs"
                        >
                          <span className="inline-flex items-center gap-1.5 font-mono text-slate-100">
                            {isAlert ? (
                              <AlertTriangle className="w-3.5 h-3.5 text-red-400" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                            )}
                            {d.label}
                            {d.zoneViolation ? ` · ${d.zoneViolation}` : ''}
                          </span>
                          <span
                            className={`font-mono tabular-nums ${
                              isAlert ? 'text-red-400 font-semibold' : 'text-slate-300'
                            }`}
                          >
                            {(d.confidence * 100).toFixed(0)}%
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}

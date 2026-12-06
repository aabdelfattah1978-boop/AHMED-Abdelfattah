import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { CameraOff, Smartphone } from 'lucide-react';
import type {
  CameraStream,
  DetectionBox,
  PreWorkPpeCheck,
  RoiZone,
  ZonePoint,
} from '../types';
import { findZoneViolation } from '../utils/geometry';
import { formatHazardTag } from '../utils/fireSmokeStamp';

export interface CameraFeedHandle {
  captureCleanFrameBase64: () => string | null;
  getWebcamMediaStream: () => MediaStream | null;
}

export interface WebcamDeviceOption {
  deviceId: string;
  label: string;
}

interface CameraFeedCanvasProps {
  stream: CameraStream;
  detections: DetectionBox[];
  zones: RoiZone[];
  isPlaying: boolean;
  webcamActive?: boolean;
  webcamDeviceId?: string | null;
  webcamRetryKey?: number;
  uploadedImageUrl?: string | null;
  stabilizationSeconds?: number;
  countdownOverlay?: number | null;
  recordingOverlay?: number | null;
  draftPolygon?: ZonePoint[];
  onAddPolygonPoint?: (pt: ZonePoint) => void;
  onWebcamMotionDetections?: (boxes: DetectionBox[]) => void;
  onMobileMotionDetections?: (boxes: DetectionBox[]) => void;
  onWebcamError?: (msg: string) => void;
  onWebcamDevicesDetected?: (devices: WebcamDeviceOption[]) => void;
  preWorkCheck?: PreWorkPpeCheck | null;
  compact?: boolean;
}

export const CameraFeedCanvas = forwardRef<CameraFeedHandle, CameraFeedCanvasProps>(
  function CameraFeedCanvas(
    {
      stream,
      detections,
      zones,
      isPlaying,
      webcamActive = false,
      webcamDeviceId = null,
      webcamRetryKey = 0,
      uploadedImageUrl = null,
      stabilizationSeconds = 3,
      countdownOverlay = null,
      recordingOverlay = null,
      draftPolygon,
      onAddPolygonPoint,
      onWebcamMotionDetections,
      onMobileMotionDetections,
      onWebcamError,
      onWebcamDevicesDetected,
      preWorkCheck = null,
      compact = false,
    },
    ref,
  ) {
    const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const motionCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const imgRef = useRef<HTMLImageElement | null>(null);
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const prevGrayRef = useRef<Uint8ClampedArray | null>(null);
    const mobilePrevGrayRef = useRef<Uint8ClampedArray | null>(null);
    const mobileStartedAtRef = useRef<number>(0);
    const mobileMotionStreakRef = useRef<number>(0);
    const onWebcamErrorRef = useRef(onWebcamError);
    onWebcamErrorRef.current = onWebcamError;
    const onWebcamDevicesDetectedRef = useRef(onWebcamDevicesDetected);
    onWebcamDevicesDetectedRef.current = onWebcamDevicesDetected;

    const [imgLoaded, setImgLoaded] = useState(false);
    const [imgError, setImgError] = useState(false);
    const [mobileFrameSrc, setMobileFrameSrc] = useState<string | null>(null);
    const [mobileConnected, setMobileConnected] = useState(false);
    const [mobileFps, setMobileFps] = useState(0);

    const isMobileFeed = stream.sourceType === 'mobile' && !webcamActive && !uploadedImageUrl;
    const isEdgeFeed =
      (stream.sourceType === 'nvr' || stream.sourceType === 'rtsp') &&
      !webcamActive &&
      !uploadedImageUrl &&
      !stream.imageUrl;
    const isLiveSocketFeed = isMobileFeed || isEdgeFeed;
    const activeSrc =
      uploadedImageUrl || (isLiveSocketFeed ? mobileFrameSrc || '' : stream.imageUrl || '');

    useEffect(() => {
      if (!isLiveSocketFeed) {
        setImgLoaded(false);
        setImgError(false);
      }
    }, [activeSrc, isLiveSocketFeed]);

    // Subscribe to live WebSocket frames for linked mobile cameras or Python Edge Worker NVR feeds
    useEffect(() => {
      if (!isLiveSocketFeed) {
        setMobileFrameSrc(null);
        setMobileConnected(false);
        setMobileFps(0);
        mobilePrevGrayRef.current = null;
        return;
      }

      let cancelled = false;
      let reconnectTimer: number | null = null;
      let ws: WebSocket | null = null;

      const connect = () => {
        if (cancelled) return;
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsPath = isMobileFeed ? '/ws/mobile?role=viewer&' : '/ws/stream?';
        const url = `${proto}//${window.location.host}${wsPath}streamId=${encodeURIComponent(
          stream.id,
        )}`;
        ws = new WebSocket(url);

        ws.onmessage = (ev) => {
          if (cancelled) return;
          try {
            const msg = JSON.parse(ev.data as string) as {
              type?: string;
              imageBase64?: string;
              connected?: boolean;
              fpsActual?: number;
            };
            if (msg.type === 'status') {
              setMobileConnected(Boolean(msg.connected));
              if (typeof msg.fpsActual === 'number') setMobileFps(msg.fpsActual);
            } else if (msg.type === 'frame' && typeof msg.imageBase64 === 'string') {
              setMobileConnected(true);
              setMobileFrameSrc(msg.imageBase64);
              setImgError(false);
              setImgLoaded(true);
              if (typeof msg.fpsActual === 'number') setMobileFps(msg.fpsActual);
            }
          } catch {
            // Ignore malformed WS message
          }
        };

        ws.onclose = () => {
          if (!cancelled) {
            setMobileConnected(false);
            reconnectTimer = window.setTimeout(connect, 2000);
          }
        };

        ws.onerror = () => {
          ws?.close();
        };
      };

      connect();

      return () => {
        cancelled = true;
        if (reconnectTimer) window.clearTimeout(reconnectTimer);
        ws?.close();
      };
    }, [stream.id, isLiveSocketFeed, isMobileFeed]);

    // Manage browser webcam stream when webcamActive is toggled on (callbacks stored in refs so timer ticks never restart hardware)
    useEffect(() => {
      const stopActiveStream = () => {
        const videoEl = videoRef.current;
        if (videoEl?.srcObject) {
          const media = videoEl.srcObject as MediaStream;
          media.getTracks().forEach((t) => t.stop());
          videoEl.srcObject = null;
          return true;
        }
        return false;
      };

      if (!webcamActive) {
        stopActiveStream();
        prevGrayRef.current = null;
        return;
      }

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        onWebcamErrorRef.current?.(
          'Browser camera API is unavailable. Ensure the page is served over HTTPS or localhost.',
        );
        return;
      }

      let cancelled = false;
      const hadExisting = stopActiveStream();

      const waitMs = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

      const formatWebcamError = (err: unknown): string => {
        const name = err instanceof DOMException ? err.name : '';
        const rawMsg = err instanceof Error ? err.message : 'Unable to access webcam device.';
        if (
          name === 'NotReadableError' ||
          name === 'TrackStartError' ||
          /in use/i.test(rawMsg)
        ) {
          return 'Device in use — close any other browser tab, video call, or app holding the camera, select another camera, or click Retry.';
        }
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          return 'Camera permission was denied. Allow camera access in your browser site settings and click Retry.';
        }
        if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          return 'No camera hardware detected on this device.';
        }
        return rawMsg;
      };

      const isRetryableDeviceError = (err: unknown): boolean => {
        const name = err instanceof DOMException ? err.name : '';
        const msg = err instanceof Error ? err.message : '';
        return (
          name === 'NotReadableError' ||
          name === 'TrackStartError' ||
          name === 'AbortError' ||
          name === 'OverconstrainedError' ||
          /in use/i.test(msg)
        );
      };

      const acquireWebcamStream = async () => {
        if (hadExisting) {
          await waitMs(200);
        }
        if (cancelled) return;

        const baseVideo: MediaTrackConstraints = {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          ...(webcamDeviceId ? { deviceId: { exact: webcamDeviceId } } : {}),
        };

        const attempts: MediaStreamConstraints[] = [
          { video: baseVideo, audio: false },
          { video: webcamDeviceId ? { deviceId: { exact: webcamDeviceId } } : true, audio: false },
        ];

        let lastErr: unknown = null;
        let acquired: MediaStream | null = null;

        for (let i = 0; i < attempts.length; i++) {
          if (cancelled) return;
          try {
            acquired = await navigator.mediaDevices.getUserMedia(attempts[i]);
            break;
          } catch (err: unknown) {
            lastErr = err;
            if (!isRetryableDeviceError(err)) {
              throw err;
            }
            await waitMs(350);
          }
        }

        // If primary camera is busy, probe other available video inputs
        if (!acquired && navigator.mediaDevices.enumerateDevices) {
          try {
            const allDevices = await navigator.mediaDevices.enumerateDevices();
            const videoInputs = allDevices.filter((d) => d.kind === 'videoinput');
            const options: WebcamDeviceOption[] = videoInputs.map((d, idx) => ({
              deviceId: d.deviceId,
              label: d.label || `Camera ${idx + 1}`,
            }));
            if (options.length > 0 && !cancelled) {
              onWebcamDevicesDetectedRef.current?.(options);
            }
            const altDevices = videoInputs.filter(
              (d) => d.deviceId && d.deviceId !== webcamDeviceId,
            );
            for (const alt of altDevices) {
              if (cancelled) return;
              try {
                acquired = await navigator.mediaDevices.getUserMedia({
                  video: { deviceId: { exact: alt.deviceId } },
                  audio: false,
                });
                break;
              } catch (altErr: unknown) {
                lastErr = altErr;
              }
            }
          } catch {
            // Ignore enumerateDevices failure and surface primary error
          }
        }

        if (!acquired) {
          throw lastErr ?? new Error('Unable to access webcam device.');
        }

        if (cancelled) {
          acquired.getTracks().forEach((t) => t.stop());
          return;
        }

        if (videoRef.current) {
          videoRef.current.srcObject = acquired;
          videoRef.current.play().catch(() => {});
        }

        if (navigator.mediaDevices.enumerateDevices) {
          navigator.mediaDevices
            .enumerateDevices()
            .then((allDevices) => {
              if (cancelled) return;
              const options: WebcamDeviceOption[] = allDevices
                .filter((d) => d.kind === 'videoinput')
                .map((d, idx) => ({
                  deviceId: d.deviceId,
                  label: d.label || `Camera ${idx + 1}`,
                }));
              if (options.length > 0) {
                onWebcamDevicesDetectedRef.current?.(options);
              }
            })
            .catch(() => {});
        }
      };

      acquireWebcamStream().catch((err: unknown) => {
        if (!cancelled) {
          onWebcamErrorRef.current?.(formatWebcamError(err));
        }
      });

      return () => {
        cancelled = true;
        stopActiveStream();
      };
    }, [webcamActive, webcamDeviceId, webcamRetryKey]);

    // Stabilized client-side frame-differencing motion tracker with warm-up & multi-frame dwell
    useEffect(() => {
      if (!webcamActive || !isPlaying || !onWebcamMotionDetections) return;

      const mw = 96;
      const mh = 54;
      const startedAt = Date.now();
      const warmupMs = Math.max(1500, stabilizationSeconds * 1000);
      let motionStreak = 0;
      let calmStreak = 0;
      let currentlyFlagged = false;

      const timer = window.setInterval(() => {
        const video = videoRef.current;
        if (!video || video.readyState < 2) return;

        let mCanvas = motionCanvasRef.current;
        if (!mCanvas) {
          mCanvas = document.createElement('canvas');
          mCanvas.width = mw;
          mCanvas.height = mh;
          motionCanvasRef.current = mCanvas;
        }
        const ctx = mCanvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;

        ctx.drawImage(video, 0, 0, mw, mh);
        const frame = ctx.getImageData(0, 0, mw, mh).data;
        const gray = new Uint8ClampedArray(mw * mh);
        for (let i = 0; i < mw * mh; i++) {
          const r = frame[i * 4];
          const g = frame[i * 4 + 1];
          const b = frame[i * 4 + 2];
          gray[i] = (r * 77 + g * 150 + b * 29) >> 8;
        }

        const prev = prevGrayRef.current;
        prevGrayRef.current = gray;
        if (!prev) return;

        // Allow camera auto-exposure & focus to settle before flagging motion
        if (Date.now() - startedAt < warmupMs) {
          onWebcamMotionDetections([]);
          return;
        }

        // Divide into 12x9 grid cells to group sustained motion regions cleanly
        const cols = 12;
        const rows = 9;
        const cw = mw / cols;
        const ch = mh / rows;
        const activeCells: Array<{ cx: number; cy: number; score: number }> = [];

        for (let gy = 0; gy < rows; gy++) {
          for (let gx = 0; gx < cols; gx++) {
            let diffSum = 0;
            const startX = Math.floor(gx * cw);
            const startY = Math.floor(gy * ch);
            const endX = Math.floor((gx + 1) * cw);
            const endY = Math.floor((gy + 1) * ch);
            let count = 0;
            for (let y = startY; y < endY; y++) {
              for (let x = startX; x < endX; x++) {
                const idx = y * mw + x;
                diffSum += Math.abs(gray[idx] - prev[idx]);
                count++;
              }
            }
            const avg = diffSum / Math.max(1, count);
            if (avg > 20) {
              activeCells.push({ cx: gx, cy: gy, score: avg });
            }
          }
        }

        if (activeCells.length < 2) {
          motionStreak = 0;
          calmStreak += 1;
          if (currentlyFlagged && calmStreak >= 2) {
            currentlyFlagged = false;
            onWebcamMotionDetections([]);
          }
          return;
        }

        calmStreak = 0;
        motionStreak += 1;
        // Require 3 consecutive samples (~1.5s) of sustained motion before flagging
        if (motionStreak < 3) {
          return;
        }
        currentlyFlagged = true;

        const minX = Math.min(...activeCells.map((c) => c.cx)) / cols;
        const minY = Math.min(...activeCells.map((c) => c.cy)) / rows;
        const maxX = (Math.max(...activeCells.map((c) => c.cx)) + 1) / cols;
        const maxY = (Math.max(...activeCells.map((c) => c.cy)) + 1) / rows;
        const avgScore =
          activeCells.reduce((acc, c) => acc + c.score, 0) / activeCells.length;
        const conf = Math.min(0.97, Math.max(0.55, avgScore / 45));
        const bbox: [number, number, number, number] = [minY, minX, maxY, maxX];
        const violated = findZoneViolation(bbox, 'motion', zones);

        onWebcamMotionDetections([
          {
            id: 'webcam-motion-1',
            label: 'motion',
            confidence: Number(conf.toFixed(2)),
            bbox,
            trackId: 'M-01',
            zoneViolation: violated ? violated.name : null,
          },
        ]);
      }, 500);

      return () => window.clearInterval(timer);
    }, [webcamActive, isPlaying, zones, stabilizationSeconds, onWebcamMotionDetections]);

    useImperativeHandle(ref, () => ({
      getWebcamMediaStream: () => {
        if (webcamActive && videoRef.current?.srcObject) {
          return videoRef.current.srcObject as MediaStream;
        }
        return null;
      },
      captureCleanFrameBase64: () => {
        let cap = captureCanvasRef.current;
        if (!cap) {
          cap = document.createElement('canvas');
          captureCanvasRef.current = cap;
        }
        const ctx = cap.getContext('2d');
        if (!ctx) return null;

        const drawScaled = (src: CanvasImageSource, sw: number, sh: number) => {
          const maxW = 1024;
          const scale = sw > maxW ? maxW / sw : 1;
          cap!.width = Math.max(1, Math.round(sw * scale));
          cap!.height = Math.max(1, Math.round(sh * scale));
          ctx.drawImage(src, 0, 0, cap!.width, cap!.height);
          return cap!.toDataURL('image/jpeg', 0.82);
        };

        if (
          webcamActive &&
          videoRef.current &&
          videoRef.current.readyState >= 2 &&
          videoRef.current.videoWidth > 0 &&
          videoRef.current.videoHeight > 0
        ) {
          return drawScaled(
            videoRef.current,
            videoRef.current.videoWidth,
            videoRef.current.videoHeight,
          );
        }

        if (
          imgRef.current &&
          imgLoaded &&
          !imgError &&
          imgRef.current.naturalWidth > 0 &&
          imgRef.current.naturalHeight > 0
        ) {
          return drawScaled(
            imgRef.current,
            imgRef.current.naturalWidth,
            imgRef.current.naturalHeight,
          );
        }

        return null;
      },
    }));

    // Draw ROI zones + bounding boxes + draft polygon onto overlay canvas
    useEffect(() => {
      const canvas = overlayCanvasRef.current;
      if (!canvas) return;

      const draw = () => {
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        const w = Math.max(1, Math.floor(rect.width * dpr));
        const h = Math.max(1, Math.floor(rect.height * dpr));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, w, h);

        // 1. Existing ROI zones
        for (const zone of zones) {
          if (!zone || !zone.enabled || !Array.isArray(zone.points) || zone.points.length < 3) continue;
          const isAlert = zone.severity === 'alert';
          const stroke = isAlert ? '#DC2626' : '#D97706';
          const fill = isAlert ? 'rgba(220, 38, 38, 0.12)' : 'rgba(217, 119, 6, 0.12)';

          ctx.beginPath();
          zone.points.forEach((pt, idx) => {
            const px = pt.x * w;
            const py = pt.y * h;
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.closePath();
          ctx.fillStyle = fill;
          ctx.fill();
          ctx.lineWidth = 2 * dpr;
          ctx.setLineDash([6 * dpr, 4 * dpr]);
          ctx.strokeStyle = stroke;
          ctx.stroke();
          ctx.setLineDash([]);

          if (!compact) {
            const anchor = zone.points[0];
            const labelText = `${zone.name} (${isAlert ? 'ALERT' : 'WARN'})`;
            ctx.font = `600 ${11 * dpr}px "JetBrains Mono", monospace`;
            const tw = ctx.measureText(labelText).width;
            const lx = Math.min(w - tw - 14 * dpr, Math.max(6 * dpr, anchor.x * w));
            const ly = Math.max(20 * dpr, anchor.y * h - 6 * dpr);
            ctx.fillStyle = 'rgba(11, 15, 23, 0.85)';
            ctx.fillRect(lx, ly - 15 * dpr, tw + 10 * dpr, 18 * dpr);
            ctx.fillStyle = isAlert ? '#FCA5A5' : '#FCD34D';
            ctx.fillText(labelText, lx + 5 * dpr, ly - 2 * dpr);
          }
        }

        // 2. Draft polygon while drawing
        if (draftPolygon && draftPolygon.length > 0) {
          ctx.beginPath();
          draftPolygon.forEach((pt, idx) => {
            const px = pt.x * w;
            const py = pt.y * h;
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          if (draftPolygon.length >= 3) {
            ctx.closePath();
            ctx.fillStyle = 'rgba(14, 165, 233, 0.16)';
            ctx.fill();
          }
          ctx.lineWidth = 2 * dpr;
          ctx.strokeStyle = '#38BDF8';
          ctx.stroke();

          draftPolygon.forEach((pt, idx) => {
            ctx.beginPath();
            ctx.arc(pt.x * w, pt.y * h, 5 * dpr, 0, Math.PI * 2);
            ctx.fillStyle = idx === 0 ? '#38BDF8' : '#F8FAFC';
            ctx.fill();
            ctx.strokeStyle = '#0B0F17';
            ctx.lineWidth = 1.5 * dpr;
            ctx.stroke();
          });
        }

        // 3. Detection bounding boxes
        let detectedHasFire = false;
        let detectedHasSmoke = false;
        let detectedHasCigarette = false;
        let detectedHasSmoking = false;
        const recognizedPeopleInFrame: Array<{
          name: string;
          status: 'authorized' | 'vip' | 'restricted';
        }> = [];

        for (const det of detections) {
          if (!det || !Array.isArray(det.bbox) || det.bbox.length !== 4) continue;
          const [ymin, xmin, ymax, xmax] = det.bbox;
          if (![ymin, xmin, ymax, xmax].every((v) => Number.isFinite(v))) continue;
          const x = xmin * w;
          const y = ymin * h;
          const bw = Math.max(8 * dpr, (xmax - xmin) * w);
          const bh = Math.max(8 * dpr, (ymax - ymin) * h);
          const safeConf = Number.isFinite(det.confidence) ? det.confidence : 0;
          const safeLabel = typeof det.label === 'string' && det.label ? det.label : 'object';
          const hazardTag =
            formatHazardTag(safeLabel) ??
            (det.category === 'fire_smoke'
              ? 'FIRE'
              : det.category === 'smoking'
              ? 'CIGARETTE'
              : null);
          if (hazardTag === 'FIRE') detectedHasFire = true;
          if (hazardTag === 'SMOKE') detectedHasSmoke = true;
          if (hazardTag === 'CIGARETTE') detectedHasCigarette = true;
          if (hazardTag === 'SMOKING') detectedHasSmoking = true;

          const recognizedName =
            typeof det.personName === 'string' && det.personName.trim()
              ? det.personName.trim()
              : det.category === 'face_attendance' &&
                safeLabel.toLowerCase() !== 'person' &&
                safeLabel.toLowerCase() !== 'face'
              ? safeLabel
              : null;
          const personStatus = det.personStatus ?? 'authorized';
          if (
            recognizedName &&
            !recognizedPeopleInFrame.some(
              (p) => p.name.toLowerCase() === recognizedName.toLowerCase(),
            )
          ) {
            recognizedPeopleInFrame.push({ name: recognizedName, status: personStatus });
          }

          const isViolation =
            Boolean(hazardTag) ||
            Boolean(det.zoneViolation) ||
            Boolean(det.isViolation) ||
            det.category === 'smoking' ||
            det.category === 'intrusion' ||
            personStatus === 'restricted';
          const isCompliantPpe = det.category === 'hse_ppe' && !isViolation;

          const boxColor =
            hazardTag === 'FIRE'
              ? '#EF4444'
              : hazardTag === 'SMOKE'
              ? '#F97316'
              : hazardTag === 'CIGARETTE' || hazardTag === 'SMOKING'
              ? '#E11D48'
              : recognizedName
              ? personStatus === 'restricted'
                ? '#EF4444'
                : personStatus === 'vip'
                ? '#0EA5E9'
                : '#10B981'
              : isViolation
              ? '#DC2626'
              : isCompliantPpe
              ? '#16A34A'
              : '#0EA5E9';
          const fillTint =
            hazardTag === 'FIRE'
              ? 'rgba(239, 68, 68, 0.24)'
              : hazardTag === 'SMOKE'
              ? 'rgba(249, 115, 22, 0.24)'
              : hazardTag === 'CIGARETTE' || hazardTag === 'SMOKING'
              ? 'rgba(225, 29, 72, 0.24)'
              : recognizedName
              ? personStatus === 'restricted'
                ? 'rgba(239, 68, 68, 0.16)'
                : personStatus === 'vip'
                ? 'rgba(14, 165, 233, 0.14)'
                : 'rgba(16, 185, 129, 0.14)'
              : isViolation
              ? 'rgba(220, 38, 38, 0.12)'
              : isCompliantPpe
              ? 'rgba(22, 163, 74, 0.10)'
              : 'rgba(14, 165, 233, 0.08)';

          ctx.fillStyle = fillTint;
          ctx.fillRect(x, y, bw, bh);

          ctx.lineWidth = (hazardTag || recognizedName ? 2.8 : 1.75) * dpr;
          ctx.strokeStyle = boxColor;
          ctx.strokeRect(x, y, bw, bh);

          // Crisp corner ticks
          const corner = Math.min(12 * dpr, bw * 0.25, bh * 0.25);
          ctx.lineWidth = (hazardTag || recognizedName ? 3.5 : 3) * dpr;
          ctx.beginPath();
          // Top-left
          ctx.moveTo(x, y + corner);
          ctx.lineTo(x, y);
          ctx.lineTo(x + corner, y);
          // Top-right
          ctx.moveTo(x + bw - corner, y);
          ctx.lineTo(x + bw, y);
          ctx.lineTo(x + bw, y + corner);
          // Bottom-left
          ctx.moveTo(x, y + bh - corner);
          ctx.lineTo(x, y + bh);
          ctx.lineTo(x + corner, y + bh);
          // Bottom-right
          ctx.moveTo(x + bw - corner, y + bh);
          ctx.lineTo(x + bw, y + bh);
          ctx.lineTo(x + bw, y + bh - corner);
          ctx.stroke();

          const labelText = hazardTag
            ? `${hazardTag} ${(safeConf * 100).toFixed(0)}% · ALARM`
            : recognizedName
            ? `${recognizedName}${personStatus === 'vip' ? ' (VIP)' : personStatus === 'restricted' ? ' · WATCHLIST' : ''} ${(safeConf * 100).toFixed(0)}%`
            : det.zoneViolation
            ? `${safeLabel} ${(safeConf * 100).toFixed(0)}% · INTRUSION`
            : isViolation
            ? `${safeLabel} ${(safeConf * 100).toFixed(0)}% · ALERT`
            : `${det.trackId ? `${det.trackId} ` : ''}${safeLabel} ${(safeConf * 100).toFixed(0)}%`;

          ctx.font = `${hazardTag || recognizedName ? '800' : '600'} ${(compact ? (hazardTag || recognizedName ? 11 : 10) : hazardTag || recognizedName ? 13.5 : 11) * dpr}px "Plus Jakarta Sans", "JetBrains Mono", sans-serif`;
          const tw = ctx.measureText(labelText).width;
          const tagH = (compact ? 18 : hazardTag || recognizedName ? 24 : 19) * dpr;
          const tagY = y > tagH + 4 * dpr ? y - tagH : y;

          ctx.fillStyle = boxColor;
          ctx.fillRect(x, tagY, tw + 14 * dpr, tagH);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(labelText, x + 7 * dpr, tagY + tagH - (recognizedName ? 6.5 : 5.5) * dpr);
        }

        // 4. Prominent FIRE / SMOKE / CIGARETTE text banner stamped across the camera picture overlay
        if (detectedHasFire || detectedHasSmoke || detectedHasCigarette || detectedHasSmoking) {
          const bannerWord =
            detectedHasFire && detectedHasSmoke
              ? 'FIRE & SMOKE'
              : detectedHasFire
              ? 'FIRE'
              : detectedHasSmoke && (detectedHasCigarette || detectedHasSmoking)
              ? 'SMOKE & CIGARETTE'
              : detectedHasSmoke
              ? 'SMOKE'
              : detectedHasCigarette
              ? 'CIGARETTE'
              : 'SMOKING';
          const bannerFontPx = (compact ? 16 : 26) * dpr;
          ctx.font = `900 ${bannerFontPx}px "Plus Jakarta Sans", sans-serif`;
          const textW = ctx.measureText(bannerWord).width;
          const padX = (compact ? 12 : 20) * dpr;
          const boxW = textW + padX * 2;
          const boxH = (compact ? 26 : 40) * dpr;
          const bx = Math.max(8 * dpr, (w - boxW) / 2);
          const by = (compact ? 24 : 34) * dpr;

          ctx.fillStyle = detectedHasFire
            ? 'rgba(185, 28, 28, 0.92)'
            : detectedHasSmoke
            ? 'rgba(194, 65, 12, 0.92)'
            : 'rgba(190, 18, 60, 0.92)';
          ctx.fillRect(bx, by, boxW, boxH);
          ctx.lineWidth = 2 * dpr;
          ctx.strokeStyle = '#FECACA';
          ctx.strokeRect(bx, by, boxW, boxH);

          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(bannerWord, bx + padX, by + boxH - (compact ? 6.5 : 10) * dpr);
        }

        // 5. Prominent Recognized Person Name overlay inside the live camera frame
        if (recognizedPeopleInFrame.length > 0 && !compact) {
          const namesText = recognizedPeopleInFrame
            .map((p) => (p.status === 'vip' ? `Welcome, ${p.name}` : p.name))
            .join(' · ');
          const hasRestricted = recognizedPeopleInFrame.some((p) => p.status === 'restricted');
          const fontPx = 18 * dpr;
          ctx.font = `800 ${fontPx}px "Plus Jakarta Sans", sans-serif`;
          const tw = ctx.measureText(namesText).width;
          const padX = 18 * dpr;
          const boxW = Math.min(w - 24 * dpr, tw + padX * 2);
          const boxH = 34 * dpr;
          const bx = Math.max(12 * dpr, (w - boxW) / 2);
          const by = h - boxH - 14 * dpr;

          ctx.fillStyle = hasRestricted
            ? 'rgba(185, 28, 28, 0.9)'
            : 'rgba(6, 95, 70, 0.9)';
          ctx.fillRect(bx, by, boxW, boxH);
          ctx.lineWidth = 1.5 * dpr;
          ctx.strokeStyle = hasRestricted ? '#FCA5A5' : '#6EE7B7';
          ctx.strokeRect(bx, by, boxW, boxH);

          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(namesText, bx + padX, by + boxH - 10 * dpr, boxW - padX * 2);
        }

        // 6. OSHA Pre-Work Technician PPE Gate Verdict Stamp on Frame
        if (preWorkCheck && preWorkCheck.technicianDetected && !compact) {
          const permitLabel =
            preWorkCheck.workCategory === 'hot_work' ? 'OSHA HOT WORK' : 'OSHA COLD WORK';
          const verdictText = preWorkCheck.clearedToStartWork
            ? `${permitLabel} · CLEARED TO START WORK (${preWorkCheck.verifiedLabels.length}/${preWorkCheck.requiredItems.length} PPE)`
            : `${permitLabel} · HOLD WORK · MISSING: ${preWorkCheck.missingLabels.join(', ').toUpperCase()}`;
          const fontPx = 12.5 * dpr;
          ctx.font = `800 ${fontPx}px "Plus Jakarta Sans", "JetBrains Mono", sans-serif`;
          const padX = 12 * dpr;
          const tw = ctx.measureText(verdictText).width;
          const boxW = Math.min(w - 20 * dpr, tw + padX * 2);
          const boxH = 26 * dpr;
          const bx = 10 * dpr;
          const by = 28 * dpr;

          ctx.fillStyle = preWorkCheck.clearedToStartWork
            ? 'rgba(6, 95, 70, 0.92)'
            : 'rgba(153, 27, 27, 0.92)';
          ctx.fillRect(bx, by, boxW, boxH);
          ctx.lineWidth = 1.5 * dpr;
          ctx.strokeStyle = preWorkCheck.clearedToStartWork ? '#6EE7B7' : '#FCA5A5';
          ctx.strokeRect(bx, by, boxW, boxH);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(verdictText, bx + padX, by + boxH - 8 * dpr, boxW - padX * 2);
        }
      };

      draw();
      const ro = new ResizeObserver(draw);
      ro.observe(canvas);
      return () => ro.disconnect();
    }, [detections, zones, draftPolygon, preWorkCheck, compact]);

    const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (!onAddPolygonPoint) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      onAddPolygonPoint({ x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) });
    };

    return (
      <div className="relative w-full aspect-video bg-[#080B11] overflow-hidden rounded-md border border-slate-800 select-none">
        {webcamActive ? (
          <video
            ref={videoRef}
            muted
            playsInline
            className="w-full h-full object-cover"
          />
        ) : isMobileFeed && !mobileFrameSrc ? (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-slate-900 to-[#080B11] text-slate-400 p-6 text-center">
            <Smartphone className="w-7 h-7 text-sky-400" />
            <div className="text-sm font-medium text-slate-200">
              {mobileConnected ? 'Mobile Camera Connected' : 'Waiting for Mobile Camera Uplink'}
            </div>
            <div className="text-xs font-mono text-slate-400">
              {stream.id} · Open Mobile Camera tab to scan QR or pair
            </div>
          </div>
        ) : activeSrc && !imgError ? (
          <img
            ref={imgRef}
            src={activeSrc}
            alt={stream.name}
            referrerPolicy="no-referrer"
            onLoad={() => {
              setImgLoaded(true);
              if (isMobileFeed && isPlaying && onMobileMotionDetections && imgRef.current) {
                if (mobileStartedAtRef.current === 0) {
                  mobileStartedAtRef.current = Date.now();
                }
                const mw = 96;
                const mh = 54;
                let mCanvas = motionCanvasRef.current;
                if (!mCanvas) {
                  mCanvas = document.createElement('canvas');
                  mCanvas.width = mw;
                  mCanvas.height = mh;
                  motionCanvasRef.current = mCanvas;
                }
                const ctx = mCanvas.getContext('2d', { willReadFrequently: true });
                if (ctx) {
                  ctx.drawImage(imgRef.current, 0, 0, mw, mh);
                  const frame = ctx.getImageData(0, 0, mw, mh).data;
                  const gray = new Uint8ClampedArray(mw * mh);
                  for (let i = 0; i < mw * mh; i++) {
                    gray[i] = (frame[i * 4] * 77 + frame[i * 4 + 1] * 150 + frame[i * 4 + 2] * 29) >> 8;
                  }
                  const prev = mobilePrevGrayRef.current;
                  mobilePrevGrayRef.current = gray;
                  if (Date.now() - mobileStartedAtRef.current < Math.max(1500, stabilizationSeconds * 1000)) {
                    mobileMotionStreakRef.current = 0;
                    onMobileMotionDetections([]);
                  } else if (prev) {
                    const cols = 12;
                    const rows = 9;
                    const cw = mw / cols;
                    const ch = mh / rows;
                    const activeCells: Array<{ cx: number; cy: number; score: number }> = [];
                    for (let gy = 0; gy < rows; gy++) {
                      for (let gx = 0; gx < cols; gx++) {
                        let diffSum = 0;
                        let count = 0;
                        for (let y = Math.floor(gy * ch); y < Math.floor((gy + 1) * ch); y++) {
                          for (let x = Math.floor(gx * cw); x < Math.floor((gx + 1) * cw); x++) {
                            const idx = y * mw + x;
                            diffSum += Math.abs(gray[idx] - prev[idx]);
                            count++;
                          }
                        }
                        const avg = diffSum / Math.max(1, count);
                        if (avg > 20) activeCells.push({ cx: gx, cy: gy, score: avg });
                      }
                    }
                    if (activeCells.length < 2) {
                      mobileMotionStreakRef.current = 0;
                      onMobileMotionDetections([]);
                    } else {
                      mobileMotionStreakRef.current += 1;
                      if (mobileMotionStreakRef.current >= 2) {
                        const minX = Math.min(...activeCells.map((c) => c.cx)) / cols;
                        const minY = Math.min(...activeCells.map((c) => c.cy)) / rows;
                        const maxX = (Math.max(...activeCells.map((c) => c.cx)) + 1) / cols;
                        const maxY = (Math.max(...activeCells.map((c) => c.cy)) + 1) / rows;
                        const avgScore =
                          activeCells.reduce((acc, c) => acc + c.score, 0) / activeCells.length;
                        const conf = Math.min(0.97, Math.max(0.55, avgScore / 45));
                        const bbox: [number, number, number, number] = [minY, minX, maxY, maxX];
                        const violated = findZoneViolation(bbox, 'motion', zones);
                        onMobileMotionDetections([
                          {
                            id: 'mobile-motion-1',
                            label: 'motion',
                            confidence: Number(conf.toFixed(2)),
                            bbox,
                            trackId: 'MOB-01',
                            zoneViolation: violated ? violated.name : null,
                          },
                        ]);
                      }
                    }
                  }
                }
              }
            }}
            onError={() => setImgError(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-slate-900 to-[#080B11] text-slate-400 p-6 text-center">
            <CameraOff className="w-6 h-6 text-slate-500" />
            <div className="text-sm font-medium text-slate-200">{stream.name}</div>
            <div className="text-[11px] font-mono text-slate-400 truncate max-w-full">
              {stream.rtspUrl}
            </div>
            {(stream.sourceType === 'nvr' || stream.sourceType === 'rtsp') && (
              <div className="text-[11px] text-slate-500 mt-0.5">
                {stream.nvrVendor ? `${stream.nvrVendor.toUpperCase()} · CH ${stream.nvrChannel ?? 1}` : 'RTSP Stream'} · Upload frame or run Python worker for live decode
              </div>
            )}
          </div>
        )}

        {/* Measured subtle contrast scrim at top for camera label legibility */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-black/70 to-transparent" />

        <div className="pointer-events-none absolute top-2.5 left-3 right-3 flex items-center justify-between text-xs font-mono text-slate-200">
          <span className="truncate">
            {webcamActive ? 'WEBCAM · Live System Camera' : `${stream.id} · ${stream.name}`}
          </span>
          <span className="shrink-0 tabular-nums text-slate-300">
            {webcamActive
              ? 'WEBCAM LIVE'
              : isMobileFeed
              ? mobileConnected
                ? `MOBILE LIVE · ${mobileFps} FPS`
                : 'MOBILE STANDBY'
              : isEdgeFeed
              ? mobileConnected
                ? `EDGE LIVE · ${mobileFps} FPS`
                : 'EDGE STANDBY'
              : isPlaying
              ? `${stream.fps} FPS`
              : 'PAUSED'}
          </span>
        </div>

        {(countdownOverlay !== null && countdownOverlay !== undefined && countdownOverlay > 0) && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-black/45 backdrop-blur-[1px]">
            <div className="px-5 py-3 rounded-lg bg-[#0B0F17]/90 border border-sky-500/60 text-center space-y-1">
              <div className="text-[11px] font-mono uppercase tracking-wider text-sky-300">
                Stabilizing Camera
              </div>
              <div className="text-3xl font-bold font-mono tabular-nums text-white">
                {countdownOverlay}s
              </div>
            </div>
          </div>
        )}

        {(recordingOverlay !== null && recordingOverlay !== undefined && recordingOverlay > 0) && (
          <div className="pointer-events-none absolute bottom-3 left-3 px-3 py-1.5 rounded-md bg-red-950/90 border border-red-500/70 text-xs font-mono text-red-100 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-red-400 animate-pulse" />
            REC VIDEO · {recordingOverlay}s remaining
          </div>
        )}

        <canvas
          ref={overlayCanvasRef}
          onClick={handleCanvasClick}
          className={`absolute inset-0 w-full h-full ${onAddPolygonPoint ? 'cursor-crosshair' : 'pointer-events-none'}`}
        />
      </div>
    );
  },
);

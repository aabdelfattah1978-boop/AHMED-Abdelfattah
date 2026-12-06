import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  HardDrive,
  Lock,
  Network,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  SkipForward,
  Terminal,
  Trash2,
  Undo2,
  Video,
  Wifi,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AiModule,
  CameraStream,
  LocalBridgeStatus,
  NvrVendor,
  RoiZone,
  RtspBatchReport,
  RtspDiagnosticResult,
  ZonePoint,
} from '../types';
import { fetchJson } from '../utils/api';
import { copyTextToClipboard } from '../utils/clipboard';
import { CameraFeedCanvas } from './CameraFeedCanvas';

interface StreamsZonesViewProps {
  streams: CameraStream[];
  zones: RoiZone[];
  localBridgeStatus: LocalBridgeStatus;
  bridgeEnabled: boolean;
  onToggleBridge: () => void;
  onScanBridge: () => void;
  onOpenStreamInMonitor?: (streamId: string) => void;
  onCreateStream: (payload: {
    name: string;
    location: string;
    rtspUrl: string;
    fps: number;
    modelProfile: CameraStream['modelProfile'];
    confidenceThreshold: number;
    targetClasses: string[];
    aiModules?: AiModule[];
  }) => Promise<void>;
  onToggleStream: (stream: CameraStream) => Promise<void>;
  onUpdateStream?: (
    streamId: string,
    payload: {
      name: string;
      location: string;
      rtspUrl?: string;
      fps: number;
      modelProfile: CameraStream['modelProfile'];
      confidenceThreshold: number;
    },
  ) => Promise<void>;
  onUpdateStreamModules: (streamId: string, aiModules: AiModule[]) => Promise<void>;
  onDeleteStream: (streamId: string) => Promise<void>;
  onCreateZone: (payload: {
    streamId: string;
    name: string;
    severity: 'warning' | 'alert';
    points: ZonePoint[];
    classes: string[];
  }) => Promise<void>;
  onToggleZone: (zone: RoiZone) => Promise<void>;
  onUpdateZone?: (
    zoneId: string,
    payload: { name: string; severity: 'warning' | 'alert'; classes: string[] },
  ) => Promise<void>;
  onDeleteZone: (zoneId: string) => Promise<void>;
  onRefreshAll: () => Promise<void>;
}

const ZONE_CLASSES = ['person', 'forklift', 'vehicle', 'pallet', 'equipment', 'smoking', 'fire', 'smoke', 'accident'];
const AI_MODULES: Array<{ id: AiModule; label: string }> = [
  { id: 'motion', label: 'AI Motion' },
  { id: 'hse_ppe', label: 'HSE PPE' },
  { id: 'fire_smoke', label: 'Fire & Smoke' },
  { id: 'smoking', label: 'Smoking' },
  { id: 'face_attendance', label: 'Face Attendance' },
  { id: 'anpr', label: 'Plate Reader' },
  { id: 'accident', label: 'Accident Alert' },
];

export function StreamsZonesView({
  streams,
  zones,
  localBridgeStatus,
  bridgeEnabled,
  onToggleBridge,
  onScanBridge,
  onOpenStreamInMonitor,
  onCreateStream,
  onToggleStream,
  onUpdateStream,
  onUpdateStreamModules,
  onDeleteStream,
  onCreateZone,
  onToggleZone,
  onUpdateZone,
  onDeleteZone,
  onRefreshAll,
}: StreamsZonesViewProps) {
  // NVR / IP Camera Connection Wizard
  const [nvrVendor, setNvrVendor] = useState<NvrVendor>('hikvision');
  const [nvrHost, setNvrHost] = useState('192.168.1.108');
  const [nvrPort, setNvrPort] = useState(554);
  const [nvrUser, setNvrUser] = useState('admin');
  const [nvrPassword, setNvrPassword] = useState('');
  const [nvrName, setNvrName] = useState('Main Gate NVR');
  const [nvrLocation, setNvrLocation] = useState('Perimeter & Dock');
  const [chStart, setChStart] = useState(1);
  const [chEnd, setChEnd] = useState(4);
  const [subtype, setSubtype] = useState<'main' | 'sub'>('main');
  const [customPath, setCustomPath] = useState('/live');
  const [nvrModules, setNvrModules] = useState<AiModule[]>([
    'motion',
    'hse_ppe',
    'fire_smoke',
    'smoking',
    'face_attendance',
  ]);
  const [nvrTesting, setNvrTesting] = useState(false);
  const [nvrImporting, setNvrImporting] = useState(false);
  const [nvrTestResult, setNvrTestResult] = useState<{
    port: number;
    reachable: boolean;
    isPrivateLan?: boolean;
    latencyMs: number;
    rtspPreview: string;
    error: string | null;
    edgeToken?: string;
  } | null>(null);
  const [nvrNotice, setNvrNotice] = useState<string | null>(null);
  const [edgeInfo, setEdgeInfo] = useState<{
    edgeToken: string;
    streams: Array<{ id: string; name: string; rtspUrl: string; edgeConnected: boolean; framesReceived: number }>;
  } | null>(null);
  const [copiedEdgeCmd, setCopiedEdgeCmd] = useState(false);
  const [includeTypedPwd, setIncludeTypedPwd] = useState(false);

  // RTSP Ping & Network Diagnostic Tool
  const [diagMode, setDiagMode] = useState<'url' | 'stream'>('url');
  const [diagRtspUrl, setDiagRtspUrl] = useState('rtsp://admin@192.168.1.108:554/Streaming/Channels/101');
  const [diagStreamId, setDiagStreamId] = useState('');
  const [diagTimeoutMs, setDiagTimeoutMs] = useState(2500);
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagError, setDiagError] = useState<string | null>(null);
  const [diagResult, setDiagResult] = useState<RtspDiagnosticResult | null>(null);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [batchReport, setBatchReport] = useState<RtspBatchReport | null>(null);
  const [batchFilter, setBatchFilter] = useState<'all' | 'healthy' | 'issues' | 'private_lan'>('all');

  // Manual RTSP Form
  const [showAddStream, setShowAddStream] = useState(false);
  const [streamName, setStreamName] = useState('');
  const [streamLocation, setStreamLocation] = useState('');
  const [streamRtsp, setStreamRtsp] = useState('rtsp://10.24.8.140:554/ch01/main');
  const [streamModel, setStreamModel] =
    useState<CameraStream['modelProfile']>('yolov8n.onnx');
  const [streamFps, setStreamFps] = useState(15);
  const [streamConf, setStreamConf] = useState(0.3);
  const [streamSubmitting, setStreamSubmitting] = useState(false);

  // Edit Stream Inline State
  const [editingStreamId, setEditingStreamId] = useState<string | null>(null);
  const [editStreamName, setEditStreamName] = useState('');
  const [editStreamLocation, setEditStreamLocation] = useState('');
  const [editStreamRtsp, setEditStreamRtsp] = useState('');
  const [editStreamModel, setEditStreamModel] =
    useState<CameraStream['modelProfile']>('yolov8n.onnx');
  const [editStreamFps, setEditStreamFps] = useState(15);
  const [editStreamConf, setEditStreamConf] = useState(0.3);
  const [editStreamSaving, setEditStreamSaving] = useState(false);
  const [editStreamError, setEditStreamError] = useState<string | null>(null);

  // ROI Zone Editor
  const [editorStreamId, setEditorStreamId] = useState(streams[0]?.id ?? 'cam-dock-01');
  const [draftPoints, setDraftPoints] = useState<ZonePoint[]>([]);
  const [zoneName, setZoneName] = useState('');
  const [zoneSeverity, setZoneSeverity] = useState<'alert' | 'warning'>('alert');
  const [zoneClasses, setZoneClasses] = useState<string[]>(['person', 'forklift']);
  const [zoneSubmitting, setZoneSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Edit Zone Inline State
  const [editingZoneId, setEditingZoneId] = useState<string | null>(null);
  const [editZoneName, setEditZoneName] = useState('');
  const [editZoneSeverity, setEditZoneSeverity] = useState<'alert' | 'warning'>('alert');
  const [editZoneClasses, setEditZoneClasses] = useState<string[]>([]);
  const [editZoneSaving, setEditZoneSaving] = useState(false);
  const [editZoneError, setEditZoneError] = useState<string | null>(null);

  const editorStream = streams.find((s) => s.id === editorStreamId) ?? streams[0];
  const editorZones = zones.filter((z) => z.streamId === editorStream?.id);
  const rtspCameraCount = streams.filter(
    (s) =>
      s.sourceType !== 'mobile' &&
      s.sourceType !== 'webcam' &&
      s.sourceType !== 'upload' &&
      (s.sourceType === 'nvr' ||
        s.sourceType === 'rtsp' ||
        s.rtspUrl.toLowerCase().startsWith('rtsp://')),
  ).length;

  useEffect(() => {
    let active = true;
    fetchJson<{
      edgeToken: string;
      streams: Array<{ id: string; name: string; rtspUrl: string; edgeConnected: boolean; framesReceived: number }>;
    }>('/api/v1/edge/info')
      .then((data) => {
        if (active) setEdgeInfo(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [streams.length]);

  const handleToggleNvrModule = (mod: AiModule) => {
    setNvrModules((prev) =>
      prev.includes(mod) ? prev.filter((m) => m !== mod) : [...prev, mod],
    );
  };

  const handleTestNvr = async () => {
    if (!nvrHost.trim()) {
      setFormError('Enter an NVR or IP camera host address.');
      return;
    }
    setFormError(null);
    setNvrNotice(null);
    setNvrTesting(true);
    try {
      const res = await fetchJson<{
        port: number;
        reachable: boolean;
        isPrivateLan?: boolean;
        latencyMs: number;
        rtspPreview: string;
        error: string | null;
        edgeToken?: string;
      }>('/api/v1/nvr/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vendor: nvrVendor,
          host: nvrHost.trim(),
          port: nvrPort,
          username: nvrUser.trim(),
          password: nvrPassword,
          channel: chStart,
          subtype,
          customPath,
        }),
      });
      setNvrTestResult(res);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Connection test failed.');
    } finally {
      setNvrTesting(false);
    }
  };

  const handleImportNvr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nvrHost.trim()) {
      setFormError('NVR or Camera IP address is required.');
      return;
    }
    setFormError(null);
    setNvrNotice(null);
    setNvrImporting(true);
    try {
      const res = await fetchJson<{ count: number }>('/api/v1/nvr/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vendor: nvrVendor,
          host: nvrHost.trim(),
          port: nvrPort,
          username: nvrUser.trim(),
          password: nvrPassword,
          name: nvrName.trim() || `${nvrVendor.toUpperCase()} Camera`,
          location: nvrLocation.trim() || nvrHost.trim(),
          channelStart: chStart,
          channelEnd: chEnd,
          subtype,
          customPath,
          aiModules: nvrModules.length > 0 ? nvrModules : ['motion'],
        }),
      });
      setNvrNotice(`Imported ${res.count} camera channel(s) with credentials stored server-side.`);
      setNvrPassword('');
      await onRefreshAll();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to import NVR channels.');
    } finally {
      setNvrImporting(false);
    }
  };

  const handleAddStreamSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!streamName.trim() || !streamRtsp.trim()) {
      setFormError('Stream name and RTSP URL are required.');
      return;
    }
    setFormError(null);
    setStreamSubmitting(true);
    try {
      await onCreateStream({
        name: streamName.trim(),
        location: streamLocation.trim() || 'Facility Sector',
        rtspUrl: streamRtsp.trim(),
        fps: streamFps,
        modelProfile: streamModel,
        confidenceThreshold: streamConf,
        targetClasses: ['person', 'vehicle', 'forklift', 'missing_hardhat', 'smoking'],
        aiModules: ['motion', 'hse_ppe', 'smoking'],
      });
      setStreamName('');
      setStreamLocation('');
      setShowAddStream(false);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to create stream.');
    } finally {
      setStreamSubmitting(false);
    }
  };

  const buildWizardSampleRtsp = (includePassword: boolean) => {
    const ch = Math.max(1, chStart || 1);
    const subCode = subtype === 'sub' ? 1 : 0;
    const userPart = nvrUser.trim() || 'admin';
    const hostPart = nvrHost.trim() || '192.168.1.108';
    const portPart = nvrPort || 554;
    let pathPart = `/Streaming/Channels/${ch}0${subtype === 'sub' ? 2 : 1}`;
    if (nvrVendor === 'dahua') {
      pathPart = `/cam/realmonitor?channel=${ch}&subtype=${subCode}`;
    } else if (nvrVendor === 'uniview') {
      pathPart = `/unicast/c${ch}/s${subCode}/live`;
    } else if (nvrVendor === 'axis') {
      pathPart = `/axis-media/media.amp?camera=${ch}`;
    } else if (nvrVendor === 'reolink') {
      pathPart = `/h264Preview_${String(ch).padStart(2, '0')}_${subtype}`;
    } else if (nvrVendor === 'onvif') {
      pathPart = '/onvif1';
    } else if (nvrVendor === 'custom') {
      pathPart = (customPath || '/live').startsWith('/') ? customPath || '/live' : `/${customPath}`;
    }
    const auth = includePassword && nvrPassword
      ? `${encodeURIComponent(userPart)}:${encodeURIComponent(nvrPassword)}@`
      : `${encodeURIComponent(userPart)}@`;
    return `rtsp://${auth}${hostPart}:${portPart}${pathPart}`;
  };

  const handleRunRtspDiagnostic = async (
    viaLocalBridge = false,
    overrides?: { rtspUrl?: string; timeoutMs?: number; mode?: 'url' | 'stream' },
  ) => {
    const effectiveMode = overrides?.mode ?? diagMode;
    const effectiveTimeout = overrides?.timeoutMs ?? diagTimeoutMs;
    const effectiveUrl = (overrides?.rtspUrl ?? diagRtspUrl).trim();

    setDiagError(null);
    setDiagRunning(true);
    try {
      if (viaLocalBridge) {
        const target = effectiveMode === 'url' ? effectiveUrl : buildWizardSampleRtsp(true);
        if (!target) {
          throw new Error('Enter an RTSP URL to probe via the Local Bridge.');
        }
        const ctrl = new AbortController();
        const timer = window.setTimeout(() => ctrl.abort(), effectiveTimeout + 2000);
        const resp = await fetch('http://127.0.0.1:8765/diagnose', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rtspUrl: target, timeoutMs: effectiveTimeout }),
          signal: ctrl.signal,
        });
        window.clearTimeout(timer);
        if (!resp.ok) {
          throw new Error(`Local Bridge returned HTTP ${resp.status}`);
        }
        const res = (await resp.json()) as RtspDiagnosticResult;
        setDiagResult(res);
      } else {
        const payload =
          effectiveMode === 'stream' && diagStreamId
            ? { streamId: diagStreamId, timeoutMs: effectiveTimeout }
            : { rtspUrl: effectiveUrl, timeoutMs: effectiveTimeout };
        if (effectiveMode === 'url' && !effectiveUrl) {
          throw new Error('Enter an RTSP URL to diagnose.');
        }
        if (effectiveMode === 'stream' && !diagStreamId) {
          throw new Error('Select a registered camera stream to diagnose.');
        }
        const res = await fetchJson<RtspDiagnosticResult>('/api/v1/rtsp/diagnose', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        setDiagResult(res);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Diagnostic check failed.';
      setDiagError(
        viaLocalBridge && msg.toLowerCase().includes('fetch')
          ? 'Local Bridge (http://127.0.0.1:8765/diagnose) is not reachable. Start app/edge_relay.py on your LAN PC and open SentinelVision in a standalone tab.'
          : msg,
      );
    } finally {
      setDiagRunning(false);
    }
  };

  const handlePingAllCameras = async () => {
    setBatchError(null);
    setBatchRunning(true);
    try {
      const report = await fetchJson<RtspBatchReport>('/api/v1/rtsp/diagnose-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ timeoutMs: diagTimeoutMs }),
      });
      setBatchReport(report);
      setBatchFilter('all');
    } catch (err: unknown) {
      setBatchError(
        err instanceof Error ? err.message : 'Concurrent RTSP Ping All check failed.',
      );
    } finally {
      setBatchRunning(false);
    }
  };

  const getVerdictBadgeClasses = (verdict: RtspDiagnosticResult['verdict']) => {
    if (verdict === 'healthy') {
      return 'bg-emerald-950/50 border-emerald-700/60 text-emerald-300';
    }
    if (verdict === 'private_lan') {
      return 'bg-sky-950/50 border-sky-700/60 text-sky-300';
    }
    if (verdict === 'timeout') {
      return 'bg-amber-950/50 border-amber-700/60 text-amber-300';
    }
    return 'bg-red-950/50 border-red-700/60 text-red-300';
  };

  const replaceRtspPort = (rawUrl: string, nextPort: number): string | null => {
    const match = rawUrl.match(/^(rtsp:\/\/(?:[^@/]+@)?[^/:?#]+)(?::\d+)?(.*)$/i);
    if (!match) return null;
    return `${match[1]}:${nextPort}${match[2] || ''}`;
  };

  const toggleStreamChannelPath = (rawUrl: string): string | null => {
    if (/\/Streaming\/Channels\/(\d+)01\b/i.test(rawUrl)) {
      return rawUrl.replace(/(\/Streaming\/Channels\/\d+)01\b/i, '$102');
    }
    if (/\/Streaming\/Channels\/(\d+)02\b/i.test(rawUrl)) {
      return rawUrl.replace(/(\/Streaming\/Channels\/\d+)02\b/i, '$101');
    }
    if (/([?&]subtype=)0\b/i.test(rawUrl)) {
      return rawUrl.replace(/([?&]subtype=)0\b/i, '$11');
    }
    if (/([?&]subtype=)1\b/i.test(rawUrl)) {
      return rawUrl.replace(/([?&]subtype=)1\b/i, '$10');
    }
    return null;
  };

  const buildAutoFixSuggestions = (res: RtspDiagnosticResult) => {
    const hostLabel = res.host || 'the camera/NVR';
    const portLabel = res.port || 554;
    const isLocalOrigin = res.probeOrigin === 'local-bridge';
    const items: Array<{
      id: string;
      title: string;
      detail: string;
      actionLabel?: string;
      onAction?: () => void;
    }> = [];

    if (res.verdict === 'timeout' || res.verdict === 'refused') {
      items.push({
        id: 'firewall',
        title: 'Check NVR firewall settings',
        detail: `Verify NVR security ACLs, Windows/Linux firewall, and router rules allow inbound TCP traffic on port ${portLabel} to ${hostLabel}.`,
      });
      items.push({
        id: 'subnet-bridge',
        title: 'Ensure camera is on the same local subnet as the Python bridge',
        detail: `Confirm the host running app/edge_relay.py is on the same local network subnet as ${hostLabel} with Wi-Fi AP/client isolation disabled.`,
        actionLabel: !isLocalOrigin && diagMode === 'url' ? 'Run LAN Probe via 127.0.0.1:8765' : undefined,
        onAction:
          !isLocalOrigin && diagMode === 'url'
            ? () => void handleRunRtspDiagnostic(true)
            : undefined,
      });
      const port554Url = diagMode === 'url' && portLabel !== 554 ? replaceRtspPort(diagRtspUrl, 554) : null;
      items.push({
        id: 'rtsp-port-timeout',
        title: `Verify RTSP service is enabled on TCP port ${portLabel}`,
        detail: `In the NVR web interface → Network → Port, confirm RTSP is enabled on port ${portLabel}${
          portLabel !== 554 ? ' (standard RTSP port is 554)' : ''
        } and retry with a higher timeout if the NVR is slow to respond.`,
        actionLabel: port554Url
          ? 'Switch to Port 554 & Retry'
          : diagTimeoutMs < 4000
          ? 'Retry with 4000 ms Timeout'
          : undefined,
        onAction: port554Url
          ? () => {
              setDiagRtspUrl(port554Url);
              void handleRunRtspDiagnostic(isLocalOrigin, { rtspUrl: port554Url });
            }
          : diagTimeoutMs < 4000
          ? () => {
              setDiagTimeoutMs(4000);
              void handleRunRtspDiagnostic(isLocalOrigin, { timeoutMs: 4000 });
            }
          : undefined,
      });
    } else if (res.verdict === 'auth_failed') {
      const wizardUrlWithPwd = nvrPassword ? buildWizardSampleRtsp(true) : null;
      items.push({
        id: 'verify-creds',
        title: 'Verify RTSP credentials in the NVR web interface',
        detail: `Sign into the NVR web portal (${hostLabel}) → System → User Management to confirm username/password, replace any placeholder like YOUR_PASSWORD, and ensure the account is not locked after repeated failed attempts.`,
        actionLabel: wizardUrlWithPwd
          ? 'Load Wizard Credentials & Retry'
          : diagMode === 'stream'
          ? 'Switch to RTSP URL to Edit'
          : undefined,
        onAction: wizardUrlWithPwd
          ? () => {
              setDiagMode('url');
              setDiagRtspUrl(wizardUrlWithPwd);
              void handleRunRtspDiagnostic(isLocalOrigin, {
                mode: 'url',
                rtspUrl: wizardUrlWithPwd,
              });
            }
          : diagMode === 'stream'
          ? () => {
              const sample = buildWizardSampleRtsp(false);
              setDiagMode('url');
              setDiagRtspUrl(sample);
            }
          : undefined,
      });
      items.push({
        id: 'auth-mode',
        title: 'Check RTSP Authentication mode (Digest vs Basic)',
        detail:
          'In Hikvision/Dahua NVR Settings → System → Security → Authentication, set RTSP Authentication to "Digest" or "Digest/Basic" so standard RTSP clients can authenticate.',
      });
      items.push({
        id: 'special-chars',
        title: 'URL-encode special characters in password',
        detail:
          'Symbols such as @, :, #, /, or & in a raw password break RTSP URL parsing. Enter your password in the NVR Wizard above and click "Load from NVR Wizard above" to URL-encode it automatically.',
      });
    } else if (res.verdict === 'private_lan') {
      items.push({
        id: 'same-subnet',
        title: 'Ensure camera is on the same local subnet as the Python bridge',
        detail: `Cloud servers cannot route directly to private LAN IP ${hostLabel}. Start python -m app.edge_relay on a PC sharing ${hostLabel}'s subnet and run LAN Probe.`,
        actionLabel: diagMode === 'url' ? 'Run LAN Probe via 127.0.0.1:8765' : undefined,
        onAction: diagMode === 'url' ? () => void handleRunRtspDiagnostic(true) : undefined,
      });
      items.push({
        id: 'lan-firewall',
        title: 'Check NVR firewall settings & Wi-Fi AP isolation',
        detail:
          'Allow Python and TCP port 8765 in the local PC firewall and disable Guest Wi-Fi / client isolation so the bridge PC can open TCP connections to the NVR.',
      });
      items.push({
        id: 'wan-forward',
        title: 'Configure WAN port forwarding or DDNS for direct cloud probing',
        detail: `If you want cloud diagnostics without the Python bridge, forward external TCP port ${portLabel} to ${hostLabel}:${portLabel} on your router or use a DDNS hostname.`,
      });
    } else if (res.verdict === 'not_found') {
      const toggledUrl = diagMode === 'url' ? toggleStreamChannelPath(diagRtspUrl) : null;
      items.push({
        id: 'channel-path',
        title: 'Verify RTSP channel & sub-stream path in NVR web interface',
        detail:
          'Hikvision uses /Streaming/Channels/101 (Main) or 102 (Sub); Dahua uses /cam/realmonitor?channel=1&subtype=0 (Main) or 1 (Sub). Confirm the channel number exists.',
        actionLabel: toggledUrl ? 'Toggle Main / Sub Stream & Retry' : undefined,
        onAction: toggledUrl
          ? () => {
              setDiagRtspUrl(toggledUrl);
              void handleRunRtspDiagnostic(isLocalOrigin, { rtspUrl: toggledUrl });
            }
          : undefined,
      });
      items.push({
        id: 'stream-limit',
        title: 'Check camera online status & active RTSP session limits',
        detail:
          'Confirm the camera feed is live inside the NVR web interface and close idle RTSP viewer tabs if the NVR maximum concurrent stream limit is reached.',
      });
    } else if (res.verdict === 'dns_error') {
      items.push({
        id: 'dns-ip',
        title: 'Use the NVR static IP or verify DDNS resolution',
        detail: `DNS resolution failed for ${hostLabel}. Use the numeric LAN IPv4 address (e.g., 192.168.1.108) with the Python bridge, or verify your DDNS hostname is active.`,
      });
      items.push({
        id: 'dns-subnet',
        title: 'Ensure camera is on the same local subnet as the Python bridge',
        detail:
          'Local .local mDNS hostnames cannot be resolved from the cloud. Probe directly from a LAN PC running app/edge_relay.py.',
      });
    } else if (res.verdict !== 'healthy') {
      const port554Url =
        diagMode === 'url' && res.port && res.port !== 554 ? replaceRtspPort(diagRtspUrl, 554) : null;
      items.push({
        id: 'syntax-port',
        title: 'Verify rtsp:// URL format and RTSP port (554)',
        detail:
          'Ensure the endpoint begins with rtsp:// and targets the RTSP streaming port (554) rather than HTTP/SDK web ports (80, 443, 8000, or 8080).',
        actionLabel: port554Url ? 'Switch to Port 554 & Retry' : undefined,
        onAction: port554Url
          ? () => {
              setDiagRtspUrl(port554Url);
              void handleRunRtspDiagnostic(isLocalOrigin, { rtspUrl: port554Url });
            }
          : undefined,
      });
      items.push({
        id: 'fw-gateway',
        title: 'Check NVR firewall settings & RTSP protocol toggle',
        detail:
          'Verify RTSP streaming is enabled in the NVR network settings and no upstream proxy or firewall is returning non-RTSP responses.',
      });
    }

    return items;
  };

  const handleStartEditStream = (s: CameraStream) => {
    setEditingStreamId(s.id);
    setEditStreamName(s.name);
    setEditStreamLocation(s.location);
    setEditStreamRtsp('');
    setEditStreamModel(s.modelProfile);
    setEditStreamFps(s.fps);
    setEditStreamConf(s.confidenceThreshold);
    setEditStreamError(null);
  };

  const handleSaveEditStream = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStreamId || !onUpdateStream) return;
    if (!editStreamName.trim() || !editStreamLocation.trim()) {
      setEditStreamError('Camera name and location are required.');
      return;
    }
    setEditStreamSaving(true);
    setEditStreamError(null);
    try {
      await onUpdateStream(editingStreamId, {
        name: editStreamName.trim(),
        location: editStreamLocation.trim(),
        rtspUrl: editStreamRtsp.trim() || undefined,
        fps: editStreamFps,
        modelProfile: editStreamModel,
        confidenceThreshold: editStreamConf,
      });
      setEditingStreamId(null);
      setEditStreamRtsp('');
    } catch (err: unknown) {
      setEditStreamError(err instanceof Error ? err.message : 'Failed to update stream.');
    } finally {
      setEditStreamSaving(false);
    }
  };

  const handleStartEditZone = (zone: RoiZone) => {
    setEditingZoneId(zone.id);
    setEditZoneName(zone.name);
    setEditZoneSeverity(zone.severity);
    setEditZoneClasses([...zone.classes]);
    setEditZoneError(null);
  };

  const handleSaveEditZone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingZoneId || !onUpdateZone) return;
    if (!editZoneName.trim()) {
      setEditZoneError('Zone name is required.');
      return;
    }
    setEditZoneSaving(true);
    setEditZoneError(null);
    try {
      await onUpdateZone(editingZoneId, {
        name: editZoneName.trim(),
        severity: editZoneSeverity,
        classes: editZoneClasses.length > 0 ? editZoneClasses : ['person'],
      });
      setEditingZoneId(null);
    } catch (err: unknown) {
      setEditZoneError(err instanceof Error ? err.message : 'Failed to update ROI zone.');
    } finally {
      setEditZoneSaving(false);
    }
  };

  const handleSaveZone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editorStream) return;
    if (!zoneName.trim()) {
      setFormError('Enter a name for the ROI zone.');
      return;
    }
    if (draftPoints.length < 3) {
      setFormError('Click at least 3 points on the camera frame to define a polygon.');
      return;
    }
    setFormError(null);
    setZoneSubmitting(true);
    try {
      await onCreateZone({
        streamId: editorStream.id,
        name: zoneName.trim(),
        severity: zoneSeverity,
        points: draftPoints,
        classes: zoneClasses,
      });
      setZoneName('');
      setDraftPoints([]);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to save zone.');
    } finally {
      setZoneSubmitting(false);
    }
  };

  return (
    <div className="space-y-8">
      {formError && (
        <div className="flex items-center justify-between px-4 py-2.5 text-xs text-red-200 bg-red-950/40 border border-red-800/60 rounded-md">
          <span>{formError}</span>
          <button
            type="button"
            onClick={() => setFormError(null)}
            className="underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Section 1: NVR / IP Camera Integration Wizard */}
      <section className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-sky-400" />
              Connect NVR System or IP Camera
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Enter your NVR or IP camera IP address, port, and login password to test RTSP reachability and import single or multi-channel streams.
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-400">
            Credentials encrypted &amp; masked in UI
          </span>
        </div>

        <form onSubmit={handleImportNvr} className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
          <div>
            <label className="block text-xs text-slate-300 mb-1">NVR / Camera Vendor</label>
            <select
              value={nvrVendor}
              onChange={(e) => setNvrVendor(e.target.value as NvrVendor)}
              className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100"
            >
              <option value="hikvision">Hikvision / HiLook</option>
              <option value="dahua">Dahua / Amcrest</option>
              <option value="uniview">Uniview (UNV)</option>
              <option value="axis">Axis Communications</option>
              <option value="reolink">Reolink</option>
              <option value="onvif">Generic ONVIF</option>
              <option value="custom">Custom RTSP Path</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">IP Address / Host</label>
            <input
              type="text"
              required
              placeholder="192.168.1.108"
              value={nvrHost}
              onChange={(e) => setNvrHost(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">RTSP Port</label>
            <input
              type="number"
              min={1}
              max={65535}
              value={nvrPort}
              onChange={(e) => setNvrPort(Number(e.target.value))}
              className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Stream Quality</label>
            <select
              value={subtype}
              onChange={(e) => setSubtype(e.target.value as 'main' | 'sub')}
              className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100"
            >
              <option value="main">Main Stream (1080p/4K)</option>
              <option value="sub">Sub Stream (Low Bandwidth)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Username</label>
            <input
              type="text"
              placeholder="admin"
              value={nvrUser}
              onChange={(e) => setNvrUser(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Password</label>
            <input
              type="password"
              placeholder="••••••••"
              value={nvrPassword}
              onChange={(e) => setNvrPassword(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Label Prefix</label>
            <input
              type="text"
              placeholder="Warehouse NVR"
              value={nvrName}
              onChange={(e) => setNvrName(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Start CH</label>
              <input
                type="number"
                min={1}
                max={16}
                value={chStart}
                onChange={(e) => setChStart(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">End CH</label>
              <input
                type="number"
                min={chStart}
                max={16}
                value={chEnd}
                onChange={(e) => setChEnd(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100"
              />
            </div>
          </div>

          {nvrVendor === 'custom' && (
            <div className="md:col-span-2">
              <label className="block text-xs text-slate-300 mb-1">Custom RTSP Path</label>
              <input
                type="text"
                value={customPath}
                onChange={(e) => setCustomPath(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100"
              />
            </div>
          )}

          <div className="md:col-span-4 flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-400 mr-1">Enabled AI Modules:</span>
              {AI_MODULES.map((m) => {
                const active = nvrModules.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleToggleNvrModule(m.id)}
                    className={`px-2.5 py-1 text-xs rounded border cursor-pointer ${
                      active
                        ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                        : 'bg-[#0B0F17] border-slate-800 text-slate-500'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={nvrTesting}
                onClick={handleTestNvr}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#0B0F17] border border-slate-700 hover:bg-slate-800 rounded-md cursor-pointer disabled:opacity-60"
              >
                <Wifi className="w-3.5 h-3.5 text-sky-400" />
                {nvrTesting ? 'Testing TCP...' : 'Test Connection'}
              </button>
              <button
                type="submit"
                disabled={nvrImporting}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md cursor-pointer disabled:opacity-60"
              >
                <Network className="w-3.5 h-3.5" />
                {nvrImporting
                  ? 'Importing...'
                  : chEnd > chStart
                  ? `Import CH ${chStart}–${chEnd}`
                  : 'Import Camera'}
              </button>
            </div>
          </div>
        </form>

        {nvrTestResult && (
          <div className="px-4 py-3 bg-[#0B0F17] border border-slate-800 rounded text-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={
                  nvrTestResult.reachable
                    ? 'text-emerald-400 font-medium'
                    : nvrTestResult.isPrivateLan
                    ? 'text-sky-300 font-medium'
                    : 'text-amber-300 font-medium'
                }
              >
                {nvrTestResult.reachable
                  ? `Direct Cloud Reachable on Port ${nvrTestResult.port} (${nvrTestResult.latencyMs} ms)`
                  : nvrTestResult.isPrivateLan
                  ? `Private LAN IP (${nvrHost}) formatted cleanly — run the Python Edge Relay below on your LAN PC to stream live frames to this cloud console (no port forwarding required)`
                  : `Public host unreachable on port ${nvrTestResult.port} (${nvrTestResult.error}) — verify router port forwarding or use Python Edge Relay`}
              </span>
            </div>
            <div className="font-mono text-slate-400 truncate">
              RTSP Endpoint: {nvrTestResult.rtspPreview}
            </div>
          </div>
        )}

        {nvrNotice && (
          <div className="flex items-center gap-2 px-3.5 py-2 bg-emerald-950/30 border border-emerald-800/60 rounded text-xs text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{nvrNotice}</span>
          </div>
        )}

        {/* Python Edge Worker LAN Bridge Command */}
        {edgeInfo && (() => {
          const ch = Math.max(1, chStart || 1);
          const subCode = subtype === 'sub' ? 1 : 0;
          const userPart = nvrUser.trim() || 'admin';
          const hostPart = nvrHost.trim() || '192.168.1.108';
          const portPart = nvrPort || 554;
          let pathPart = `/Streaming/Channels/${ch}0${subtype === 'sub' ? 2 : 1}`;
          if (nvrVendor === 'dahua') {
            pathPart = `/cam/realmonitor?channel=${ch}&subtype=${subCode}`;
          } else if (nvrVendor === 'uniview') {
            pathPart = `/unicast/c${ch}/s${subCode}/live`;
          } else if (nvrVendor === 'axis') {
            pathPart = `/axis-media/media.amp?camera=${ch}`;
          } else if (nvrVendor === 'reolink') {
            pathPart = `/h264Preview_${String(ch).padStart(2, '0')}_${subtype}`;
          } else if (nvrVendor === 'onvif') {
            pathPart = '/onvif1';
          } else if (nvrVendor === 'custom') {
            pathPart = (customPath || '/live').startsWith('/') ? customPath || '/live' : `/${customPath}`;
          }
          const pwdToken =
            includeTypedPwd && nvrPassword ? nvrPassword : 'YOUR_PASSWORD';
          const sampleRtsp = `rtsp://${userPart}:${pwdToken}@${hostPart}:${portPart}${pathPart}`;
          const targetStreamId =
            streams.find((s) => s.sourceType === 'nvr')?.id || 'nvr-ch1';
          const edgeCmd = `python -m app.edge_relay --cloud-url "${window.location.origin}" --edge-token "${edgeInfo.edgeToken}" --stream-id "${targetStreamId}" --rtsp "${sampleRtsp}"`;

          return (
            <div className="p-3.5 bg-[#0B0F17] border border-slate-800 rounded-md space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
                  <Terminal className="w-3.5 h-3.5 text-sky-400" />
                  LAN Python Edge Relay Bridge (for 192.168.x.x / 10.x.x.x NVRs)
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onScanBridge}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-300 bg-slate-900 border border-slate-700 hover:bg-slate-800 rounded cursor-pointer"
                  >
                    Scan 127.0.0.1:8765
                  </button>
                  <button
                    type="button"
                    onClick={onToggleBridge}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                      bridgeEnabled
                        ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-300'
                        : 'bg-slate-900 border-slate-700 text-slate-400'
                    }`}
                  >
                    {bridgeEnabled ? 'Browser Bridge ON' : 'Browser Bridge OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyTextToClipboard(edgeCmd);
                      if (ok) {
                        setCopiedEdgeCmd(true);
                        window.setTimeout(() => setCopiedEdgeCmd(false), 1800);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                  >
                    {copiedEdgeCmd ? (
                      <Check className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    {copiedEdgeCmd ? 'Copied Command' : 'Copy Edge Relay Command'}
                  </button>
                </div>
              </div>

              {localBridgeStatus.blockedByIframe && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-amber-950/35 border border-amber-700/60 rounded text-[11px] text-amber-200">
                  <span>
                    Browser iframe security blocks <span className="font-mono">http://127.0.0.1:8765</span> inside embedded previews. Open SentinelVision in a standalone tab on your LAN PC to allow Local Bridge frame relay.
                  </span>
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400 rounded shrink-0"
                  >
                    <ExternalLink className="w-3 h-3" />
                    Open in New Tab
                  </a>
                </div>
              )}

              <div className="text-[11px] text-slate-400 space-y-1 leading-relaxed">
                <p>
                  1. Unzip <span className="font-mono text-slate-200">sentinelvision-python-server.zip</span>, enter that folder, and install only OpenCV: <span className="font-mono text-sky-300">pip install opencv-python-headless</span>
                </p>
                <p>
                  2. Run the command below inside <span className="font-mono text-slate-200">sentinelvision-python-server/</span> (replace <span className="font-mono text-amber-300">YOUR_PASSWORD</span> with your NVR password), then verify video at <span className="font-mono text-slate-200">http://127.0.0.1:8765/</span>.
                </p>
              </div>

              {nvrPassword && (
                <label className="inline-flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeTypedPwd}
                    onChange={(e) => setIncludeTypedPwd(e.target.checked)}
                    className="rounded border-slate-700 bg-[#111827]"
                  />
                  Include password typed above in copied command (local browser only)
                </label>
              )}

              <pre className="p-2.5 bg-[#111827] border border-slate-800 rounded text-[11px] font-mono text-sky-300 overflow-x-auto">
                {edgeCmd}
              </pre>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80 text-[11px]">
                <span
                  className={
                    localBridgeStatus.state === 'streaming'
                      ? 'text-emerald-400 font-medium'
                      : localBridgeStatus.state === 'error'
                      ? 'text-red-300 font-medium'
                      : localBridgeStatus.state === 'connecting'
                      ? 'text-sky-300 font-medium'
                      : 'text-slate-400'
                  }
                >
                  {localBridgeStatus.state === 'streaming'
                    ? `Local Bridge Connected (${localBridgeStatus.resolution ?? 'RTSP'} · ${localBridgeStatus.fpsActual} FPS · ${localBridgeStatus.framesRelayed} frames relayed to ${localBridgeStatus.targetStreamId})`
                    : localBridgeStatus.state === 'error'
                    ? `Local Bridge Warning: ${localBridgeStatus.error}`
                    : localBridgeStatus.state === 'connecting'
                    ? `Local Bridge detected on 127.0.0.1:8765 — waiting for RTSP frames...${
                        localBridgeStatus.error ? ` (${localBridgeStatus.error})` : ''
                      }`
                    : bridgeEnabled
                    ? 'Local Bridge standby — waiting for python -m app.edge_relay on http://127.0.0.1:8765'
                    : 'Local Bridge paused'}
                </span>
                <div className="flex items-center gap-3">
                  {localBridgeStatus.targetStreamId && onOpenStreamInMonitor && (
                    <button
                      type="button"
                      onClick={() => onOpenStreamInMonitor(localBridgeStatus.targetStreamId!)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded cursor-pointer"
                    >
                      <Video className="w-3 h-3" />
                      Open Live View
                    </button>
                  )}
                  <span className="font-mono text-slate-500">
                    Token: {edgeInfo.edgeToken}
                  </span>
                </div>
              </div>
            </div>
          );
        })()}
      </section>

      {/* Section 1B: RTSP Ping & Network Diagnostic Tool */}
      <section className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <Activity className="w-4 h-4 text-sky-400" />
              RTSP Ping &amp; Network Accessibility Diagnostic
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Validates URL syntax, DNS lookup, TCP port 554 reachability, RTSP OPTIONS, and Basic/Digest authentication (401/403/404/timeout).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={batchRunning || rtspCameraCount === 0}
              onClick={handlePingAllCameras}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${batchRunning ? 'animate-spin' : ''}`} />
              {batchRunning ? `Pinging ${rtspCameraCount}...` : `Ping All (${rtspCameraCount})`}
            </button>
            <div className="flex items-center gap-1.5 bg-[#0B0F17] p-1 rounded border border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setDiagMode('url')}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  diagMode === 'url' ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                RTSP URL
              </button>
              <button
                type="button"
                onClick={() => {
                  setDiagMode('stream');
                  if (!diagStreamId) {
                    const first = streams.find((s) => s.sourceType !== 'mobile');
                    if (first) setDiagStreamId(first.id);
                  }
                }}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  diagMode === 'stream' ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Saved Camera
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          {diagMode === 'url' ? (
            <div className="md:col-span-7">
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs text-slate-300">Target RTSP Endpoint</label>
                <button
                  type="button"
                  onClick={() => setDiagRtspUrl(buildWizardSampleRtsp(true))}
                  className="text-[11px] text-sky-400 hover:text-sky-300 cursor-pointer"
                >
                  Load from NVR Wizard above
                </button>
              </div>
              <input
                type="text"
                value={diagRtspUrl}
                onChange={(e) => setDiagRtspUrl(e.target.value)}
                placeholder="rtsp://admin:password@host:554/Streaming/Channels/101"
                className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
          ) : (
            <div className="md:col-span-7">
              <label className="block text-xs text-slate-300 mb-1">
                Registered Camera (uses stored server credentials)
              </label>
              <select
                value={diagStreamId}
                onChange={(e) => setDiagStreamId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100"
              >
                {streams
                  .filter((s) => s.sourceType !== 'mobile')
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.rtspUrl})
                    </option>
                  ))}
              </select>
            </div>
          )}

          <div className="md:col-span-2">
            <label className="block text-xs text-slate-300 mb-1">Probe Timeout</label>
            <select
              value={diagTimeoutMs}
              onChange={(e) => setDiagTimeoutMs(Number(e.target.value))}
              className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100"
            >
              <option value={1500}>1500 ms</option>
              <option value={2500}>2500 ms</option>
              <option value={4000}>4000 ms</option>
            </select>
          </div>

          <div className="md:col-span-3 flex items-center gap-2">
            <button
              type="button"
              disabled={diagRunning}
              onClick={() => handleRunRtspDiagnostic(false)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <Wifi className="w-3.5 h-3.5" />
              {diagRunning ? 'Probing...' : 'Ping RTSP'}
            </button>
            {diagMode === 'url' && (
              <button
                type="button"
                disabled={diagRunning}
                onClick={() => handleRunRtspDiagnostic(true)}
                title="Run TCP + RTSP handshake from your LAN PC via http://127.0.0.1:8765"
                className="px-3 py-2 text-xs font-medium text-slate-200 bg-[#0B0F17] border border-slate-700 hover:bg-slate-800 rounded-md cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                LAN Probe
              </button>
            )}
          </div>
        </div>

        {diagError && (
          <div className="px-3.5 py-2.5 bg-red-950/35 border border-red-800/60 rounded text-xs text-red-200">
            {diagError}
          </div>
        )}

        {diagResult && (
          <div className="bg-[#0B0F17] border border-slate-800 rounded-md p-4 space-y-3">
            {/* Verdict Summary Header */}
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-800">
              <div className="flex items-start gap-2.5 min-w-0">
                {diagResult.verdict === 'healthy' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : diagResult.verdict === 'auth_failed' ? (
                  <Lock className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                ) : diagResult.verdict === 'timeout' ? (
                  <Clock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                ) : diagResult.verdict === 'private_lan' ? (
                  <AlertTriangle className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`px-2 py-0.5 font-mono text-[11px] font-semibold rounded border ${
                        diagResult.verdict === 'healthy'
                          ? 'bg-emerald-950/50 border-emerald-700/60 text-emerald-300'
                          : diagResult.verdict === 'private_lan'
                          ? 'bg-sky-950/50 border-sky-700/60 text-sky-300'
                          : diagResult.verdict === 'timeout'
                          ? 'bg-amber-950/50 border-amber-700/60 text-amber-300'
                          : 'bg-red-950/50 border-red-700/60 text-red-300'
                      }`}
                    >
                      {diagResult.verdict.toUpperCase()}
                      {diagResult.rtspStatusCode ? ` · RTSP ${diagResult.rtspStatusCode}` : ''}
                    </span>
                    <span className="text-slate-200 font-medium">{diagResult.summary}</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 truncate">
                    Target: {diagResult.maskedUrl || `${diagResult.host}:${diagResult.port}`}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                <span>
                  Origin: {diagResult.probeOrigin === 'local-bridge' ? 'LAN Bridge' : 'Cloud Host'}
                </span>
                {diagResult.authScheme && <span>Auth: {diagResult.authScheme}</span>}
                {diagResult.sdpCodec && <span className="text-emerald-300">Codec: {diagResult.sdpCodec}</span>}
                <span>Total: {diagResult.totalLatencyMs} ms</span>
              </div>
            </div>

            {/* Step-by-step Diagnostic Readout */}
            <div className="divide-y divide-slate-800/70">
              {diagResult.steps.map((st, idx) => (
                <div key={`${st.name}-${idx}`} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {st.status === 'pass' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : st.status === 'warn' ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    ) : st.status === 'skip' ? (
                      <SkipForward className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    ) : (
                      <ShieldAlert className="w-3.5 h-3.5 text-red-400 shrink-0" />
                    )}
                    <span className="font-medium text-slate-200 w-40 shrink-0">{st.name}</span>
                    <span className="text-slate-400 break-words">{st.detail}</span>
                  </div>
                  {typeof st.latencyMs === 'number' && (
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                      {st.latencyMs} ms
                    </span>
                  )}
                </div>
              ))}
            </div>

            {/* Remediation Readout */}
            <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 text-[11px]">
              <span className="text-slate-300">
                <span className="font-semibold text-slate-100">Next Step:</span> {diagResult.remediation}
              </span>
              {diagResult.verdict === 'private_lan' && diagMode === 'url' && (
                <button
                  type="button"
                  disabled={diagRunning}
                  onClick={() => handleRunRtspDiagnostic(true)}
                  className="px-2.5 py-1 font-semibold text-sky-200 bg-sky-950/60 border border-sky-700/60 hover:bg-sky-900/60 rounded cursor-pointer shrink-0"
                >
                  Run LAN Probe via 127.0.0.1:8765
                </button>
              )}
            </div>

            {/* Auto-Fix Suggestions */}
            {diagResult.verdict !== 'healthy' && (() => {
              const suggestions = buildAutoFixSuggestions(diagResult);
              if (suggestions.length === 0) return null;
              return (
                <div className="pt-3 border-t border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                      <Wrench className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      Auto-Fix Suggestions
                    </div>
                    <span className="text-[11px] font-mono text-slate-500">
                      {suggestions.length} recommended check{suggestions.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {suggestions.map((item, idx) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-start justify-between gap-3 p-2.5 bg-[#111827] border border-slate-800 rounded"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="text-xs font-medium text-slate-100">
                            {idx + 1}. {item.title}
                          </div>
                          <p className="text-[11px] text-slate-400 leading-relaxed">
                            {item.detail}
                          </p>
                        </div>
                        {item.actionLabel && item.onAction && (
                          <button
                            type="button"
                            disabled={diagRunning}
                            onClick={item.onAction}
                            className="px-2.5 py-1 text-[11px] font-semibold text-sky-200 bg-sky-950/60 border border-sky-700/60 hover:bg-sky-900/60 rounded cursor-pointer disabled:opacity-60 shrink-0 self-center"
                          >
                            {item.actionLabel}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {batchError && (
          <div className="px-3.5 py-2.5 bg-red-950/35 border border-red-800/60 rounded text-xs text-red-200">
            {batchError}
          </div>
        )}

        {batchReport && (
          <div className="bg-[#0B0F17] border border-slate-800 rounded-md p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
              <div>
                <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                  <Network className="w-4 h-4 text-emerald-400" />
                  Consolidated Ping All Connectivity Report
                </h3>
                <p className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
                  Checked {new Date(batchReport.checkedAt).toLocaleTimeString()} · Timeout {batchReport.timeoutMs} ms · Concurrent wall-clock {batchReport.totalDurationMs} ms · Avg {batchReport.avgLatencyMs} ms
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={batchRunning}
                  onClick={handlePingAllCameras}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-200 bg-[#111827] border border-slate-700 hover:bg-slate-800 rounded cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3 h-3 ${batchRunning ? 'animate-spin' : ''}`} />
                  Re-run Ping All
                </button>
                <button
                  type="button"
                  aria-label="Close batch report"
                  onClick={() => setBatchReport(null)}
                  className="p-1 text-slate-400 hover:text-slate-200 rounded cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Summary KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3 bg-[#111827] border border-slate-800 rounded">
                <div className="text-[11px] text-slate-400">RTSP Cameras Tested</div>
                <div className="text-lg font-semibold font-mono text-slate-100 tabular-nums mt-0.5">
                  {batchReport.totalTested}
                </div>
                {batchReport.skippedNonRtsp > 0 && (
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {batchReport.skippedNonRtsp} non-RTSP skipped
                  </div>
                )}
              </div>
              <div className="p-3 bg-[#111827] border border-emerald-900/50 rounded">
                <div className="text-[11px] text-emerald-300/80">Healthy / Verified</div>
                <div className="text-lg font-semibold font-mono text-emerald-400 tabular-nums mt-0.5">
                  {batchReport.healthyCount}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">RTSP DESCRIBE 200 OK</div>
              </div>
              <div className="p-3 bg-[#111827] border border-sky-900/50 rounded">
                <div className="text-[11px] text-sky-300/80">Private LAN / Auth</div>
                <div className="text-lg font-semibold font-mono text-sky-300 tabular-nums mt-0.5">
                  {batchReport.privateLanCount} <span className="text-xs text-slate-500">LAN</span> ·{' '}
                  <span className={batchReport.authFailedCount > 0 ? 'text-red-400' : 'text-slate-300'}>
                    {batchReport.authFailedCount}
                  </span>{' '}
                  <span className="text-xs text-slate-500">Auth</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">Requires LAN bridge or credentials</div>
              </div>
              <div className="p-3 bg-[#111827] border border-amber-900/50 rounded">
                <div className="text-[11px] text-amber-300/80">Unreachable / Timeout</div>
                <div className="text-lg font-semibold font-mono text-amber-300 tabular-nums mt-0.5">
                  {batchReport.unreachableCount}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">Firewall, port, or path error</div>
              </div>
            </div>

            {/* Report Filter Tabs */}
            {batchReport.results.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: `All (${batchReport.totalTested})` },
                      { id: 'healthy', label: `Healthy (${batchReport.healthyCount})` },
                      {
                        id: 'issues',
                        label: `Issues (${batchReport.authFailedCount + batchReport.unreachableCount})`,
                      },
                      { id: 'private_lan', label: `Private LAN (${batchReport.privateLanCount})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setBatchFilter(tab.id)}
                      className={`px-2.5 py-1 rounded border cursor-pointer ${
                        batchFilter === tab.id
                          ? 'bg-slate-800 border-slate-600 text-white font-medium'
                          : 'bg-[#111827] border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <span className="text-slate-500">
                  Click Inspect on any row to view step-by-step trace &amp; Auto-Fix Suggestions
                </span>
              </div>
            )}

            {/* Per-Camera Consolidated Table */}
            {batchReport.results.length === 0 ? (
              <div className="p-4 bg-[#111827] border border-slate-800 rounded text-xs text-slate-400">
                No registered RTSP cameras found. Add an NVR or manual RTSP camera above to run concurrent connectivity diagnostics.
              </div>
            ) : (
              <div className="bg-[#111827] border border-slate-800 rounded overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-2.5 px-3 font-medium">Camera</th>
                      <th className="py-2.5 px-3 font-medium">Masked Endpoint</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 px-3 font-medium">RTSP / Auth</th>
                      <th className="py-2.5 px-3 font-medium text-right">Latency</th>
                      <th className="py-2.5 px-3 font-medium">Summary</th>
                      <th className="py-2.5 px-3 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {batchReport.results
                      .filter((r) => {
                        if (batchFilter === 'healthy') return r.diagnostic.verdict === 'healthy';
                        if (batchFilter === 'private_lan') {
                          return r.diagnostic.verdict === 'private_lan';
                        }
                        if (batchFilter === 'issues') {
                          return (
                            r.diagnostic.verdict !== 'healthy' &&
                            r.diagnostic.verdict !== 'private_lan'
                          );
                        }
                        return true;
                      })
                      .map((row) => (
                        <tr key={row.streamId} className="hover:bg-slate-800/30 transition-colors">
                          <td className="py-2.5 px-3 align-top">
                            <div className="font-medium text-slate-100">{row.streamName}</div>
                            <div className="text-[11px] text-slate-400">{row.location}</div>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-slate-300 max-w-[240px] truncate align-top">
                            {row.diagnostic.maskedUrl}
                          </td>
                          <td className="py-2.5 px-3 align-top whitespace-nowrap">
                            <div className="flex flex-col items-start gap-1">
                              <span
                                className={`px-2 py-0.5 font-mono text-[11px] font-semibold rounded border ${getVerdictBadgeClasses(
                                  row.diagnostic.verdict,
                                )}`}
                              >
                                {row.diagnostic.verdict.toUpperCase()}
                              </span>
                              {row.edgeConnected && (
                                <span className="px-1.5 py-0.5 font-mono text-[10px] rounded border bg-emerald-950/40 border-emerald-700/50 text-emerald-300">
                                  BRIDGE LIVE
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-slate-300 align-top whitespace-nowrap">
                            {row.diagnostic.rtspStatusCode ? `RTSP ${row.diagnostic.rtspStatusCode}` : '—'}
                            {row.diagnostic.authScheme ? ` · ${row.diagnostic.authScheme}` : ''}
                            {row.diagnostic.sdpCodec ? ` · ${row.diagnostic.sdpCodec}` : ''}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-slate-300 text-right tabular-nums align-top whitespace-nowrap">
                            {row.diagnostic.totalLatencyMs} ms
                          </td>
                          <td className="py-2.5 px-3 text-[11px] text-slate-400 max-w-xs align-top">
                            {row.diagnostic.summary}
                          </td>
                          <td className="py-2.5 px-3 text-right align-top whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setDiagMode('stream');
                                setDiagStreamId(row.streamId);
                                setDiagResult(row.diagnostic);
                              }}
                              className="px-2.5 py-1 text-[11px] font-medium text-sky-200 bg-sky-950/60 border border-sky-700/60 hover:bg-sky-900/60 rounded cursor-pointer"
                            >
                              Inspect
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Section 2: Registered Camera Streams */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Registered Camera &amp; NVR Streams ({streams.length})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Toggle per-camera AI modules (Motion, HSE PPE, Smoking, Face Attendance) and inspect masked RTSP endpoints.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={batchRunning || rtspCameraCount === 0}
              onClick={handlePingAllCameras}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-200 bg-emerald-950/50 border border-emerald-700/60 hover:bg-emerald-900/60 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${batchRunning ? 'animate-spin' : ''}`} />
              {batchRunning ? 'Pinging All...' : `Ping All RTSP (${rtspCameraCount})`}
            </button>
            <button
              type="button"
              onClick={() => setShowAddStream((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#111827] border border-slate-800 hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
            >
              {showAddStream ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              {showAddStream ? 'Close Manual Form' : 'Manual RTSP URL'}
            </button>
          </div>
        </div>

        {showAddStream && (
          <form
            onSubmit={handleAddStreamSubmit}
            className="bg-[#111827] border border-slate-800 rounded-lg p-5 grid grid-cols-1 md:grid-cols-3 gap-4"
          >
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Stream Name
              </label>
              <input
                type="text"
                required
                placeholder="e.g. East Gate Perimeter"
                value={streamName}
                onChange={(e) => setStreamName(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Location
              </label>
              <input
                type="text"
                placeholder="e.g. Sector 4 · Vehicle Gate"
                value={streamLocation}
                onChange={(e) => setStreamLocation(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                RTSP or Source URL
              </label>
              <input
                type="text"
                required
                value={streamRtsp}
                onChange={(e) => setStreamRtsp(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Model Profile
              </label>
              <select
                value={streamModel}
                onChange={(e) =>
                  setStreamModel(e.target.value as CameraStream['modelProfile'])
                }
                className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-500"
              >
                <option value="yolov8n.onnx">yolov8n.onnx (Fast Edge)</option>
                <option value="yolov8s.onnx">yolov8s.onnx (Balanced)</option>
                <option value="rtdetr-l.pt">rtdetr-l.pt (High Accuracy)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Target FPS
              </label>
              <input
                type="number"
                min={1}
                max={60}
                value={streamFps}
                onChange={(e) => setStreamFps(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Confidence Threshold
              </label>
              <input
                type="number"
                min={0.1}
                max={0.95}
                step={0.05}
                value={streamConf}
                onChange={(e) => setStreamConf(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
            <div className="md:col-span-3 flex items-center justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={() => setShowAddStream(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={streamSubmitting}
                className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md cursor-pointer disabled:opacity-60"
              >
                {streamSubmitting ? 'Registering...' : 'Register Stream'}
              </button>
            </div>
          </form>
        )}

        <div className="bg-[#111827] border border-slate-800 rounded-lg overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-3 px-4 font-medium">Camera / NVR</th>
                <th className="py-3 px-4 font-medium">RTSP Endpoint (Masked)</th>
                <th className="py-3 px-4 font-medium">AI Modules</th>
                <th className="py-3 px-4 font-medium text-right">FPS</th>
                <th className="py-3 px-4 font-medium">State</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {streams.map((s) => (
                <React.Fragment key={s.id}>
                  <tr className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-100">{s.name}</div>
                      <div className="text-slate-400">
                        {s.id} · {s.location}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-300 max-w-xs">
                      <div className="truncate">{s.rtspUrl}</div>
                      {(() => {
                        const batchEntry = batchReport?.results.find((r) => r.streamId === s.id);
                        if (!batchEntry) return null;
                        return (
                          <div className="mt-1 flex items-center gap-1.5">
                            <span
                              className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border ${getVerdictBadgeClasses(
                                batchEntry.diagnostic.verdict,
                              )}`}
                            >
                              {batchEntry.diagnostic.verdict.toUpperCase()}
                            </span>
                            <span className="text-[10px] text-slate-500 tabular-nums">
                              {batchEntry.diagnostic.totalLatencyMs} ms
                            </span>
                          </div>
                        );
                      })()}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap gap-1">
                        {AI_MODULES.map((m) => {
                          const active = s.aiModules.includes(m.id);
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                const next = active
                                  ? s.aiModules.filter((x) => x !== m.id)
                                  : [...s.aiModules, m.id];
                                onUpdateStreamModules(s.id, next.length > 0 ? next : ['motion']);
                              }}
                              className={`px-2 py-0.5 text-[11px] rounded border cursor-pointer ${
                                active
                                  ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                                  : 'bg-[#0B0F17] border-slate-800 text-slate-500'
                              }`}
                            >
                              {m.label}
                            </button>
                          );
                        })}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-200">
                      {s.fps}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-medium ${
                          s.enabled ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {s.enabled ? 'Active' : 'Paused'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                      {onUpdateStream && (
                        <button
                          type="button"
                          aria-label={`Edit ${s.name}`}
                          onClick={() => handleStartEditStream(s)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-sky-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          Edit
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onToggleStream(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                      >
                        {s.enabled ? (
                          <>
                            <Pause className="w-3 h-3" /> Pause
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3" /> Resume
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${s.name}`}
                        onClick={() => onDeleteStream(s.id)}
                        className="inline-flex items-center p-1.5 text-slate-400 hover:text-red-400 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                  {editingStreamId === s.id && (
                    <tr className="bg-[#0B0F17]">
                      <td colSpan={6} className="p-4 border-t border-sky-500/40">
                        <form onSubmit={handleSaveEditStream} className="space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-sky-300">
                              Edit Camera Settings ({s.id})
                            </span>
                            {editStreamError && (
                              <span className="text-xs text-red-400">{editStreamError}</span>
                            )}
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            <div>
                              <label className="block text-[11px] text-slate-400 mb-1">
                                Camera Name
                              </label>
                              <input
                                type="text"
                                required
                                value={editStreamName}
                                onChange={(e) => setEditStreamName(e.target.value)}
                                className="w-full px-3 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-400 mb-1">
                                Location / Zone Label
                              </label>
                              <input
                                type="text"
                                required
                                value={editStreamLocation}
                                onChange={(e) => setEditStreamLocation(e.target.value)}
                                className="w-full px-3 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-400 mb-1">
                                New RTSP URL (optional)
                              </label>
                              <input
                                type="text"
                                placeholder="Leave blank to keep existing credentials"
                                value={editStreamRtsp}
                                onChange={(e) => setEditStreamRtsp(e.target.value)}
                                className="w-full px-3 py-1.5 text-xs font-mono bg-[#111827] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-400 mb-1">
                                Model Profile
                              </label>
                              <select
                                value={editStreamModel}
                                onChange={(e) =>
                                  setEditStreamModel(
                                    e.target.value as CameraStream['modelProfile'],
                                  )
                                }
                                className="w-full px-3 py-1.5 text-xs font-mono bg-[#111827] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                              >
                                <option value="yolov8n.onnx">yolov8n.onnx (Fast Edge)</option>
                                <option value="yolov8s.onnx">yolov8s.onnx (Balanced)</option>
                                <option value="rtdetr-l.pt">rtdetr-l.pt (High Accuracy)</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-400 mb-1">
                                Target FPS
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={60}
                                value={editStreamFps}
                                onChange={(e) => setEditStreamFps(Number(e.target.value))}
                                className="w-full px-3 py-1.5 text-xs font-mono bg-[#111827] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-400 mb-1">
                                Confidence Threshold
                              </label>
                              <input
                                type="number"
                                min={0.1}
                                max={0.95}
                                step={0.05}
                                value={editStreamConf}
                                onChange={(e) => setEditStreamConf(Number(e.target.value))}
                                className="w-full px-3 py-1.5 text-xs font-mono bg-[#111827] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                              />
                            </div>
                          </div>
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingStreamId(null)}
                              className="px-3 py-1.5 text-xs text-slate-300 hover:text-white cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={editStreamSaving}
                              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded cursor-pointer disabled:opacity-60"
                            >
                              {editStreamSaving ? 'Saving...' : 'Save Changes'}
                            </button>
                          </div>
                        </form>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 3: Interactive Polygon ROI Zone Editor */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Interactive Polygon ROI Zone Editor
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Click directly on the camera frame to place polygon vertices, then save an intrusion or no-smoking boundary.
            </p>
          </div>
          <select
            aria-label="Target camera for zone editing"
            value={editorStream?.id ?? ''}
            onChange={(e) => {
              setEditorStreamId(e.target.value);
              setDraftPoints([]);
            }}
            className="bg-[#111827] border border-slate-800 text-slate-200 text-xs font-medium rounded-md px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            {streams.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.id})
              </option>
            ))}
          </select>
        </div>

        {editorStream && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <div className="xl:col-span-7 space-y-2.5">
              <CameraFeedCanvas
                stream={editorStream}
                detections={[]}
                zones={editorZones}
                isPlaying={false}
                draftPolygon={draftPoints}
                onAddPolygonPoint={(pt) => setDraftPoints((prev) => [...prev, pt])}
              />
              <div className="flex items-center justify-between text-xs text-slate-400 px-1">
                <span>
                  Click frame to add vertices · {draftPoints.length} points placed
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={draftPoints.length === 0}
                    onClick={() => setDraftPoints((prev) => prev.slice(0, -1))}
                    className="inline-flex items-center gap-1 text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer"
                  >
                    <Undo2 className="w-3.5 h-3.5" /> Undo Point
                  </button>
                  <button
                    type="button"
                    disabled={draftPoints.length === 0}
                    onClick={() => setDraftPoints([])}
                    className="text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer"
                  >
                    Clear Draft
                  </button>
                </div>
              </div>
            </div>

            <div className="xl:col-span-5 space-y-5">
              <form
                onSubmit={handleSaveZone}
                className="bg-[#111827] border border-slate-800 rounded-lg p-4 space-y-4"
              >
                <div className="text-xs font-semibold text-slate-200">New Polygon Zone</div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1.5">Zone Name</label>
                  <input
                    type="text"
                    placeholder="e.g. No-Smoking Atrium Buffer"
                    value={zoneName}
                    onChange={(e) => setZoneName(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1.5">Rule Severity</label>
                  <div className="inline-flex p-1 bg-[#0B0F17] border border-slate-800 rounded-md">
                    <button
                      type="button"
                      onClick={() => setZoneSeverity('alert')}
                      className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                        zoneSeverity === 'alert'
                          ? 'bg-red-600/20 text-red-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Alert
                    </button>
                    <button
                      type="button"
                      onClick={() => setZoneSeverity('warning')}
                      className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                        zoneSeverity === 'warning'
                          ? 'bg-amber-600/20 text-amber-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Warning
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1.5">Monitored Classes</label>
                  <div className="flex flex-wrap gap-1.5">
                    {ZONE_CLASSES.map((cls) => {
                      const active = zoneClasses.includes(cls);
                      return (
                        <button
                          key={cls}
                          type="button"
                          onClick={() =>
                            setZoneClasses((prev) =>
                              prev.includes(cls)
                                ? prev.filter((c) => c !== cls)
                                : [...prev, cls],
                            )
                          }
                          className={`px-2.5 py-1 text-xs font-mono rounded border cursor-pointer ${
                            active
                              ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                              : 'bg-[#0B0F17] border-slate-800 text-slate-500'
                          }`}
                        >
                          {cls}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={zoneSubmitting}
                  className="w-full py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md transition-colors cursor-pointer disabled:opacity-60"
                >
                  {zoneSubmitting ? 'Saving Zone...' : 'Save ROI Zone'}
                </button>
              </form>

              <div className="bg-[#111827] border border-slate-800 rounded-lg divide-y divide-slate-800/80">
                <div className="px-4 py-3 text-xs font-semibold text-slate-200">
                  Configured Zones on {editorStream.name} ({editorZones.length})
                </div>
                {editorZones.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No ROI zones configured on this stream yet.
                  </div>
                ) : (
                  editorZones.map((zone) =>
                    editingZoneId === zone.id ? (
                      <form
                        key={zone.id}
                        onSubmit={handleSaveEditZone}
                        className="p-4 bg-[#0B0F17] space-y-3 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-sky-300">
                            Edit ROI Zone
                          </span>
                          {editZoneError && (
                            <span className="text-red-400">{editZoneError}</span>
                          )}
                        </div>
                        <input
                          type="text"
                          required
                          placeholder="Zone Name"
                          value={editZoneName}
                          onChange={(e) => setEditZoneName(e.target.value)}
                          className="w-full px-3 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                        />
                        <div className="inline-flex p-1 bg-[#111827] border border-slate-800 rounded-md">
                          <button
                            type="button"
                            onClick={() => setEditZoneSeverity('alert')}
                            className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                              editZoneSeverity === 'alert'
                                ? 'bg-red-600/20 text-red-300'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            Alert
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditZoneSeverity('warning')}
                            className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                              editZoneSeverity === 'warning'
                                ? 'bg-amber-600/20 text-amber-300'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            Warning
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {ZONE_CLASSES.map((cls) => {
                            const active = editZoneClasses.includes(cls);
                            return (
                              <button
                                key={cls}
                                type="button"
                                onClick={() =>
                                  setEditZoneClasses((prev) =>
                                    prev.includes(cls)
                                      ? prev.filter((c) => c !== cls)
                                      : [...prev, cls],
                                  )
                                }
                                className={`px-2 py-0.5 text-[11px] font-mono rounded border cursor-pointer ${
                                  active
                                    ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                                    : 'bg-[#111827] border-slate-800 text-slate-500'
                                }`}
                              >
                                {cls}
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingZoneId(null)}
                            className="px-2.5 py-1 text-[11px] text-slate-300 hover:text-white cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={editZoneSaving}
                            className="px-3 py-1 text-[11px] font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded cursor-pointer disabled:opacity-60"
                          >
                            {editZoneSaving ? 'Saving...' : 'Save Changes'}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div
                        key={zone.id}
                        className="px-4 py-3 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 font-medium text-slate-100">
                            <ShieldAlert
                              className={`w-3.5 h-3.5 shrink-0 ${
                                zone.severity === 'alert' ? 'text-red-400' : 'text-amber-400'
                              }`}
                            />
                            <span className="truncate">{zone.name}</span>
                          </div>
                          <div className="text-slate-400 font-mono mt-0.5">
                            {zone.points.length} vertices · {zone.classes.join(', ')}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {onUpdateZone && (
                            <button
                              type="button"
                              aria-label={`Edit zone ${zone.name}`}
                              onClick={() => handleStartEditZone(zone)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-sky-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onToggleZone(zone)}
                            className={`px-2.5 py-1 text-xs rounded border cursor-pointer ${
                              zone.enabled
                                ? 'border-emerald-700/60 text-emerald-400 bg-emerald-950/20'
                                : 'border-slate-700 text-slate-400'
                            }`}
                          >
                            {zone.enabled ? 'Enabled' : 'Disabled'}
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete zone ${zone.name}`}
                            onClick={() => onDeleteZone(zone.id)}
                            className="p-1.5 text-slate-400 hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ),
                  )
                )}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

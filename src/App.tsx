import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  BellOff,
  Bot,
  Brain,
  Camera,
  Car,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Code2,
  Database,
  Download,
  FileCode2,
  Globe,
  GripVertical,
  ListFilter,
  Mail,
  Menu,
  Pause,
  RefreshCw,
  RotateCcw,
  ScanFace,
  Siren,
  Sliders,
  Smartphone,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  AiModule,
  AiPolicyConfig,
  AttendanceRecord,
  CameraStream,
  DetectionEvent,
  GridLayoutMode,
  LocalBridgeStatus,
  PlateReadRecord,
  RegisteredPlate,
  RoiZone,
  RosterPerson,
  SavedCameraView,
  ServerHealth,
  ZonePoint,
} from './types';
import { LiveMonitorView } from './components/LiveMonitorView';
import { AnalyticsView } from './components/AnalyticsView';
import { StreamsZonesView } from './components/StreamsZonesView';
import { EventLogView } from './components/EventLogView';
import { FaceAttendanceView } from './components/FaceAttendanceView';
import { PlateReaderView } from './components/PlateReaderView';
import { AiPolicyView } from './components/AiPolicyView';
import { AiAgentView } from './components/AiAgentView';
import { PythonServerView } from './components/PythonServerView';
import { ApiConsoleView } from './components/ApiConsoleView';
import { DatabaseView } from './components/DatabaseView';
import { MobileLinkView } from './components/MobileLinkView';
import { MobileCameraPage } from './components/MobileCameraPage';
import { WebBrowserView } from './components/WebBrowserView';
import { ModelLearningView } from './components/ModelLearningView';
import {
  FireEmailConfirmModal,
  type PendingFireEmailAlert,
} from './components/FireEmailConfirmModal';
import { SystemReportModal } from './components/SystemReportModal';
import {
  DEFAULT_AUDIO_ALERTS,
  normalizeAudioAlerts,
  playSeverityAlertAudio,
} from './utils/audioAlerts';
import {
  getGmailAccessToken,
  googleSignInForGmail,
  initGmailAuth,
  logoutGmail,
} from './utils/gmailAuth';
import { dispatchFullSystemReportEmail } from './utils/systemReportDispatch';

type NavTab =
  | 'monitor'
  | 'analytics'
  | 'events'
  | 'attendance'
  | 'anpr'
  | 'policy'
  | 'agent'
  | 'models'
  | 'streams'
  | 'mobile'
  | 'python'
  | 'database'
  | 'api'
  | 'browser';

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'browser', label: 'Web Browser', icon: Globe },
  { id: 'monitor', label: 'Live View', icon: Activity },
  { id: 'analytics', label: 'AI Analytics', icon: BarChart3 },
  { id: 'events', label: 'Incidents', icon: ListFilter },
  { id: 'attendance', label: 'Face Attendance', icon: ScanFace },
  { id: 'anpr', label: 'Plate Reader', icon: Car },
  { id: 'policy', label: 'AI Policy', icon: Sliders },
  { id: 'agent', label: 'AI Agent', icon: Bot },
  { id: 'models', label: 'Model Lab', icon: Brain },
  { id: 'streams', label: 'NVR & Cameras', icon: Camera },
  { id: 'mobile', label: 'Mobile Camera', icon: Smartphone },
  { id: 'python', label: 'Python Server', icon: FileCode2 },
  { id: 'database', label: 'Database', icon: Database },
  { id: 'api', label: 'API Console', icon: Terminal },
];

const NAV_ORDER_STORAGE_KEY = 'sentinelvision_nav_order_v1';
const DEFAULT_NAV_ORDER: NavTab[] = NAV_ITEMS.map((item) => item.id);

function loadInitialNavOrder(): NavTab[] {
  try {
    const raw = window.localStorage.getItem(NAV_ORDER_STORAGE_KEY);
    if (!raw) return DEFAULT_NAV_ORDER;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_NAV_ORDER;
    const validSet = new Set<NavTab>(DEFAULT_NAV_ORDER);
    const cleaned = parsed.filter(
      (id): id is NavTab => typeof id === 'string' && validSet.has(id as NavTab),
    );
    const unique = Array.from(new Set(cleaned));
    for (const id of DEFAULT_NAV_ORDER) {
      if (!unique.includes(id)) unique.push(id);
    }
    return unique;
  } catch {
    return DEFAULT_NAV_ORDER;
  }
}

const DEFAULT_POLICY: AiPolicyConfig = {
  motionSensitivity: 0.65,
  captureDelaySeconds: 3,
  flagCooldownSeconds: 8,
  requireHardhat: true,
  requireVest: true,
  requireMask: false,
  requireGloves: true,
  requireSafetyShoes: true,
  requireEarProtection: false,
  requireSafetyGlasses: true,
  workPermitCategory: 'cold_work',
  activeMissionId: 'cold-mechanical',
  smokingAlertEnabled: true,
  fireSmokeAlertEnabled: true,
  fireAlertRecipientEmail: 'aabdelfattah@asec-engineering.com',
  faceAttendanceEnabled: true,
  voiceGreetingEnabled: true,
  plateReaderEnabled: true,
  accidentAlertEnabled: true,
  autoLogViolations: true,
  autoSystemReportEnabled: true,
  autoSystemReportIntervalMinutes: 30,
  systemReportRecipientEmail: 'aabdelfattah@asec-engineering.com',
  audioAlerts: DEFAULT_AUDIO_ALERTS,
};

export default function App() {
  const searchParams = new URLSearchParams(window.location.search);
  const isMobileUplinkMode =
    searchParams.has('mobilePair') || searchParams.get('mobile') === '1';

  if (isMobileUplinkMode) {
    return <MobileCameraPage />;
  }

  return <DesktopConsole />;
}

function DesktopConsole() {
  const initialParams = new URLSearchParams(window.location.search);
  const isEmbeddedBrowser = initialParams.get('embed') === '1';
  const requestedTab = initialParams.get('tab') as NavTab | null;
  const validInitialTab: NavTab =
    requestedTab &&
    NAV_ITEMS.some((item) => item.id === requestedTab) &&
    !(isEmbeddedBrowser && requestedTab === 'browser')
      ? requestedTab
      : 'monitor';

  const [activeTab, setActiveTab] = useState<NavTab>(validInitialTab);
  const [navOrder, setNavOrder] = useState<NavTab[]>(loadInitialNavOrder);
  const [arrangeIcons, setArrangeIcons] = useState(false);
  const [draggedNavId, setDraggedNavId] = useState<NavTab | null>(null);
  const [dragOverNavId, setDragOverNavId] = useState<NavTab | null>(null);
  const [monitorStreamOverride, setMonitorStreamOverride] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(NAV_ORDER_STORAGE_KEY, JSON.stringify(navOrder));
    } catch {
      // Ignore storage quota errors
    }
  }, [navOrder]);

  const moveNavItemByOffset = (id: NavTab, offset: -1 | 1) => {
    setNavOrder((prev) => {
      const idx = prev.indexOf(id);
      if (idx === -1) return prev;
      const targetIdx = idx + offset;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
  };

  const moveNavItemToTarget = (sourceId: NavTab, targetId: NavTab) => {
    if (sourceId === targetId) return;
    setNavOrder((prev) => {
      const fromIdx = prev.indexOf(sourceId);
      const toIdx = prev.indexOf(targetId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const resetNavOrder = () => {
    setNavOrder(DEFAULT_NAV_ORDER);
  };

  const orderedNavItems = navOrder
    .map((id) => NAV_ITEMS.find((item) => item.id === id))
    .filter((item): item is (typeof NAV_ITEMS)[number] =>
      Boolean(item && !(isEmbeddedBrowser && item.id === 'browser')),
    );

  const isCustomOrder = navOrder.some((id, idx) => DEFAULT_NAV_ORDER[idx] !== id);

  const [health, setHealth] = useState<ServerHealth | null>(null);
  const [streams, setStreams] = useState<CameraStream[]>([]);
  const [zones, setZones] = useState<RoiZone[]>([]);
  const [events, setEvents] = useState<DetectionEvent[]>([]);
  const [roster, setRoster] = useState<RosterPerson[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [plates, setPlates] = useState<RegisteredPlate[]>([]);
  const [plateReads, setPlateReads] = useState<PlateReadRecord[]>([]);
  const [policy, setPolicy] = useState<AiPolicyConfig>(DEFAULT_POLICY);
  const [savedViews, setSavedViews] = useState<SavedCameraView[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bridgeEnabled, setBridgeEnabled] = useState(true);
  const [bridgeScanCount, setBridgeScanCount] = useState(0);
  const [localBridgeStatus, setLocalBridgeStatus] = useState<LocalBridgeStatus>({
    state: 'offline',
    fpsActual: 0,
    framesRelayed: 0,
    error: null,
  });
  const edgeTokenRef = useRef<string | null>(null);
  const lastSeqRef = useRef<number>(0);
  const framesRelayedRef = useRef<number>(0);
  const seenEventIdsRef = useRef<Set<string>>(new Set());
  const eventsInitializedRef = useRef(false);
  const lastAudioPlayedAtRef = useRef(0);
  const lastCategoryAudioAtRef = useRef<Record<string, number>>({});
  const policyRef = useRef<AiPolicyConfig>(policy);
  policyRef.current = policy;

  const [newAlarmIds, setNewAlarmIds] = useState<string[]>([]);
  const [acknowledgingAlarmId, setAcknowledgingAlarmId] = useState<string | null>(null);
  const [acknowledgingAll, setAcknowledgingAll] = useState(false);
  const [alarmPaceMode, setAlarmPaceMode] = useState<'slow' | 'spotlight' | 'paused'>('slow');
  const [alarmSeverityFilter, setAlarmSeverityFilter] = useState<'all' | 'critical'>('all');
  const [alarmQueueExpanded, setAlarmQueueExpanded] = useState(false);
  const [spotlightIndex, setSpotlightIndex] = useState(0);
  const [snoozedAlarmGroups, setSnoozedAlarmGroups] = useState<Record<string, number>>({});

  const [gmailUser, setGmailUser] = useState<User | null>(null);
  const [gmailToken, setGmailToken] = useState<string | null>(() => getGmailAccessToken());
  const [pendingEmailAlert, setPendingEmailAlert] = useState<PendingFireEmailAlert | null>(null);
  const [showSystemReportModal, setShowSystemReportModal] = useState(false);
  const [emailSentToast, setEmailSentToast] = useState<string | null>(null);
  const autoReportInFlightRef = useRef(false);

  useEffect(() => {
    return initGmailAuth(
      (user, token) => {
        setGmailUser(user);
        setGmailToken(token);
      },
      (user) => {
        setGmailUser(user);
        setGmailToken(getGmailAccessToken());
      },
    );
  }, []);

  const handleGoogleSignInForGmail = useCallback(async (): Promise<string | null> => {
    const res = await googleSignInForGmail();
    if (res) {
      setGmailUser(res.user);
      setGmailToken(res.accessToken);
      return res.accessToken;
    }
    return null;
  }, []);

  const handleLogoutGmail = useCallback(async () => {
    await logoutGmail();
    setGmailUser(null);
    setGmailToken(null);
  }, []);

  // Automatic scheduled System Report dispatch (Details PDF + Annotated Picture + Database JSON/SQL)
  useEffect(() => {
    if (!gmailToken || policy.autoSystemReportEnabled === false) return;

    const runScheduledReportIfDue = async () => {
      if (autoReportInFlightRef.current) return;
      const intervalMin = Math.max(5, policy.autoSystemReportIntervalMinutes ?? 30);
      const lastSentMs = policy.lastSystemReportSentAt
        ? new Date(policy.lastSystemReportSentAt).getTime()
        : 0;
      const elapsedMs = Date.now() - (Number.isFinite(lastSentMs) ? lastSentMs : 0);
      if (lastSentMs > 0 && elapsedMs < intervalMin * 60_000) {
        return;
      }

      autoReportInFlightRef.current = true;
      try {
        const recipient =
          policy.systemReportRecipientEmail ||
          policy.fireAlertRecipientEmail ||
          'aabdelfattah@asec-engineering.com';
        const res = await dispatchFullSystemReportEmail({
          accessToken: gmailToken,
          recipientEmail: recipient,
          triggerReason: 'automatic',
        });
        setPolicy((prev) => ({
          ...prev,
          lastSystemReportSentAt: res.sentAt,
        }));
        setEmailSentToast(
          `Automatic System Report (PDF Details + Picture + Database) sent to ${res.recipient} (Gmail ID: ${res.messageId}).`,
        );
      } catch {
        // Automatic retry occurs on next interval or manually via Auto System Report
      } finally {
        autoReportInFlightRef.current = false;
      }
    };

    const initialTimer = window.setTimeout(() => {
      void runScheduledReportIfDue();
    }, 3500);
    const intervalId = window.setInterval(() => {
      void runScheduledReportIfDue();
    }, 60_000);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
    };
  }, [
    gmailToken,
    policy.autoSystemReportEnabled,
    policy.autoSystemReportIntervalMinutes,
    policy.systemReportRecipientEmail,
    policy.fireAlertRecipientEmail,
    policy.lastSystemReportSentAt,
  ]);

  const openFireEmailWithNotifyPrompt = useCallback((alert: PendingFireEmailAlert) => {
    setPendingEmailAlert(alert);
    if (
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'default'
    ) {
      void Notification.requestPermission().catch(() => {});
    }
  }, []);

  const triggerAudioForNewEvents = useCallback((incoming: DetectionEvent[]) => {
    if (!eventsInitializedRef.current) {
      incoming.forEach((ev) => seenEventIdsRef.current.add(ev.id));
      eventsInitializedRef.current = true;
      return;
    }

    const unseen: DetectionEvent[] = [];
    for (const ev of incoming) {
      if (!seenEventIdsRef.current.has(ev.id)) {
        seenEventIdsRef.current.add(ev.id);
        unseen.push(ev);
      }
    }
    if (unseen.length === 0) return;

    const unseenAlarmIds = unseen
      .filter(
        (ev) =>
          !ev.acknowledged &&
          (ev.category === 'fire_smoke' ||
            ev.category === 'accident' ||
            ev.severity === 'alert' ||
            ev.severity === 'warning'),
      )
      .map((ev) => ev.id);
    if (unseenAlarmIds.length > 0) {
      setNewAlarmIds((prev) =>
        Array.from(new Set([...unseenAlarmIds, ...prev])).slice(0, 100),
      );
    }

    const unseenFire = unseen.find(
      (ev) => (ev.category === 'fire_smoke' || ev.category === 'smoking') && !ev.acknowledged,
    );
    if (
      unseenFire &&
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      try {
        new Notification(`SentinelVision ${unseenFire.label} ALARM`, {
          body: `${unseenFire.streamName}: ${unseenFire.summary || unseenFire.label}`,
        });
      } catch {
        // Ignore browser notification errors in restricted frames
      }
    }

    const audioCfg = normalizeAudioAlerts(policyRef.current.audioAlerts);
    if (!audioCfg.masterEnabled) return;

    const now = Date.now();
    // Global calm cooldown + per-camera/category smart debounce (minimum 15s for repeated warnings)
    const minGlobalCooldownMs = Math.max(audioCfg.cooldownSeconds * 1000, 6000);
    if (now - lastAudioPlayedAtRef.current < minGlobalCooldownMs) {
      return;
    }

    const priority: Array<DetectionEvent['severity']> = ['alert', 'warning', 'nominal'];
    const matchedEvent = priority
      .filter((sev) => audioCfg.severities[sev].enabled)
      .flatMap((sev) => unseen.filter((ev) => ev.severity === sev))
      .find((ev) => {
        const key = `${ev.streamId}::${ev.category}`;
        const lastCatAt = lastCategoryAudioAtRef.current[key] ?? 0;
        const perKeyCooldownMs =
          ev.category === 'fire_smoke' || ev.category === 'accident'
            ? 12_000
            : Math.max(audioCfg.cooldownSeconds * 1000, 18_000);
        return now - lastCatAt >= perKeyCooldownMs;
      });

    if (matchedEvent) {
      const key = `${matchedEvent.streamId}::${matchedEvent.category}`;
      lastAudioPlayedAtRef.current = now;
      lastCategoryAudioAtRef.current[key] = now;
      void playSeverityAlertAudio(audioCfg, matchedEvent.severity);
    }
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const [hRes, sRes, zRes, eRes, rRes, aRes, pRes, vRes, plRes, prRes] = await Promise.all([
        fetch('/api/v1/health'),
        fetch('/api/v1/streams'),
        fetch('/api/v1/zones'),
        fetch('/api/v1/events?limit=250'),
        fetch('/api/v1/roster'),
        fetch('/api/v1/attendance'),
        fetch('/api/v1/policy'),
        fetch('/api/v1/views'),
        fetch('/api/v1/plates'),
        fetch('/api/v1/plate-reads'),
      ]);
      if (!hRes.ok || !sRes.ok || !zRes.ok || !eRes.ok) {
        throw new Error('Failed to load SentinelVision server state.');
      }
      const [hData, sData, zData, eData, rData, aData, pData, vData, plData, prData] = await Promise.all([
        hRes.json(),
        sRes.json(),
        zRes.json(),
        eRes.json(),
        rRes.ok ? rRes.json() : [],
        aRes.ok ? aRes.json() : [],
        pRes.ok ? pRes.json() : DEFAULT_POLICY,
        vRes.ok ? vRes.json() : [],
        plRes.ok ? plRes.json() : [],
        prRes.ok ? prRes.json() : [],
      ]);
      setHealth(hData);
      setStreams(sData);
      setZones(zData);
      setEvents(eData);
      triggerAudioForNewEvents(eData as DetectionEvent[]);
      setRoster(rData);
      setAttendance(aData);
      setPolicy(pData);
      setSavedViews(vData);
      setPlates(plData);
      setPlateReads(prData);
      setLoadError(null);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach server.');
    } finally {
      setLoading(false);
    }
  }, [triggerAudioForNewEvents]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Authenticated Local Browser Bridge: relays local app.edge_relay (http://127.0.0.1:8765) frames
  // through this authenticated browser tab to /api/v1/edge/frame/:streamId (works behind AI Studio auth proxy)
  const streamsRef = useRef<CameraStream[]>(streams);
  streamsRef.current = streams;

  useEffect(() => {
    if (!bridgeEnabled) {
      setLocalBridgeStatus({
        state: 'offline',
        fpsActual: 0,
        framesRelayed: framesRelayedRef.current,
        blockedByIframe: false,
        error: null,
      });
      return;
    }

    let cancelled = false;
    let timer: number | null = null;
    const inIframe = (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

    const pollBridge = async () => {
      let nextDelay = 3500;
      try {
        if (!edgeTokenRef.current) {
          const infoRes = await fetch('/api/v1/edge/info');
          if (infoRes.ok) {
            const infoData = (await infoRes.json()) as { edgeToken?: string };
            if (infoData.edgeToken) edgeTokenRef.current = infoData.edgeToken;
          }
        }

        const ctrl = new AbortController();
        const timeout = window.setTimeout(() => ctrl.abort(), 1400);
        const res = await fetch('http://127.0.0.1:8765/frame', {
          signal: ctrl.signal,
          cache: 'no-store',
        });
        window.clearTimeout(timeout);

        if (!res.ok) throw new Error(`Bridge HTTP ${res.status}`);
        const data = (await res.json()) as {
          ok?: boolean;
          streamId?: string;
          connected?: boolean;
          imageBase64?: string | null;
          width?: number;
          height?: number;
          fpsActual?: number;
          seq?: number;
          error?: string | null;
        };

        const currentStreams = streamsRef.current;
        const nvrStreams = currentStreams.filter(
          (s) => s.sourceType === 'nvr' || s.sourceType === 'rtsp',
        );
        const bridgeStreamId = (data.streamId || '').trim() || 'nvr-edge-01';
        const exactMatch = currentStreams.find((s) => s.id === bridgeStreamId);
        const targetId = exactMatch?.id || nvrStreams[0]?.id || bridgeStreamId;
        const needsRefresh = !currentStreams.some((s) => s.id === targetId);

        if (data.error) {
          setLocalBridgeStatus({
            state: 'error',
            streamId: bridgeStreamId,
            targetStreamId: targetId,
            fpsActual: 0,
            framesRelayed: framesRelayedRef.current,
            blockedByIframe: false,
            error: data.error,
          });
          nextDelay = 1500;
        } else if (data.ok && data.imageBase64 && edgeTokenRef.current) {
          if (typeof data.seq === 'number' && data.seq !== lastSeqRef.current) {
            lastSeqRef.current = data.seq;
            const pushRes = await fetch(
              `/api/v1/edge/frame/${encodeURIComponent(targetId)}`,
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'x-edge-token': edgeTokenRef.current,
                },
                body: JSON.stringify({
                  imageBase64: data.imageBase64,
                  width: data.width,
                  height: data.height,
                }),
              },
            );
            if (pushRes.ok) {
              framesRelayedRef.current += 1;
              if (needsRefresh) {
                void loadAll();
              }
            }
          }
          setLocalBridgeStatus({
            state: 'streaming',
            streamId: bridgeStreamId,
            targetStreamId: targetId,
            fpsActual: data.fpsActual ?? 0,
            resolution:
              data.width && data.height ? `${data.width}x${data.height}` : undefined,
            framesRelayed: framesRelayedRef.current,
            blockedByIframe: false,
            error: null,
          });
          nextDelay = 250;
        } else {
          setLocalBridgeStatus({
            state: 'connecting',
            streamId: bridgeStreamId,
            targetStreamId: targetId,
            fpsActual: 0,
            framesRelayed: framesRelayedRef.current,
            blockedByIframe: false,
            error: null,
          });
          nextDelay = 1000;
        }
      } catch {
        setLocalBridgeStatus((prev) => ({
          state: 'offline',
          fpsActual: 0,
          framesRelayed: prev.framesRelayed,
          blockedByIframe: inIframe,
          error: null,
        }));
        nextDelay = 3500;
      } finally {
        if (!cancelled) {
          timer = window.setTimeout(pollBridge, nextDelay);
        }
      }
    };

    pollBridge();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [bridgeEnabled, bridgeScanCount, loadAll]);

  const refreshEvents = useCallback(async () => {
    try {
      const [eRes, hRes, aRes, prRes] = await Promise.all([
        fetch('/api/v1/events?limit=250'),
        fetch('/api/v1/health'),
        fetch('/api/v1/attendance'),
        fetch('/api/v1/plate-reads'),
      ]);
      if (eRes.ok) {
        const nextEvents = (await eRes.json()) as DetectionEvent[];
        setEvents(nextEvents);
        triggerAudioForNewEvents(nextEvents);
      }
      if (hRes.ok) setHealth(await hRes.json());
      if (aRes.ok) setAttendance(await aRes.json());
      if (prRes.ok) setPlateReads(await prRes.json());
    } catch {
      // Transient polling errors are retried automatically on the next cycle
    }
  }, [triggerAudioForNewEvents]);

  // Automatic background alarm & event polling every 4s so any new alarm immediately moves onto the dashboard
  useEffect(() => {
    const interval = window.setInterval(() => {
      void refreshEvents();
    }, 4000);
    return () => window.clearInterval(interval);
  }, [refreshEvents]);

  const refreshPlates = useCallback(async () => {
    try {
      const [plRes, prRes, hRes] = await Promise.all([
        fetch('/api/v1/plates'),
        fetch('/api/v1/plate-reads'),
        fetch('/api/v1/health'),
      ]);
      if (plRes.ok) setPlates(await plRes.json());
      if (prRes.ok) setPlateReads(await prRes.json());
      if (hRes.ok) setHealth(await hRes.json());
    } catch {
      // Keep existing state on transient network failure
    }
  }, []);

  const refreshAttendance = useCallback(async () => {
    try {
      const [aRes, eRes, hRes] = await Promise.all([
        fetch('/api/v1/attendance'),
        fetch('/api/v1/events?limit=250'),
        fetch('/api/v1/health'),
      ]);
      if (aRes.ok) setAttendance(await aRes.json());
      if (eRes.ok) {
        const nextEvents = (await eRes.json()) as DetectionEvent[];
        setEvents(nextEvents);
        triggerAudioForNewEvents(nextEvents);
      }
      if (hRes.ok) setHealth(await hRes.json());
    } catch {
      // Keep existing state on transient network failure
    }
  }, [triggerAudioForNewEvents]);

  const handleUpdateStreamThreshold = async (streamId: string, threshold: number) => {
    setStreams((prev) =>
      prev.map((s) =>
        s.id === streamId ? { ...s, confidenceThreshold: threshold } : s,
      ),
    );
    try {
      await fetch(`/api/v1/streams/${encodeURIComponent(streamId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confidenceThreshold: threshold }),
      });
    } catch {
      await loadAll();
    }
  };

  const handleUpdateStreamModules = async (streamId: string, aiModules: AiModule[]) => {
    setStreams((prev) =>
      prev.map((s) => (s.id === streamId ? { ...s, aiModules } : s)),
    );
    try {
      await fetch(`/api/v1/streams/${encodeURIComponent(streamId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aiModules }),
      });
    } catch {
      await loadAll();
    }
  };

  const handleCreateStream = async (payload: {
    name: string;
    location: string;
    rtspUrl: string;
    fps: number;
    modelProfile: CameraStream['modelProfile'];
    confidenceThreshold: number;
    targetClasses: string[];
    aiModules?: AiModule[];
  }) => {
    const res = await fetch('/api/v1/streams', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to add stream');
    }
    await loadAll();
  };

  const handleToggleStream = async (stream: CameraStream) => {
    try {
      const res = await fetch(`/api/v1/streams/${encodeURIComponent(stream.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !stream.enabled }),
      });
      if (res.ok) {
        await loadAll();
      }
    } catch {
      // Ignore transient toggle errors
    }
  };

  const handleDeleteStream = async (streamId: string) => {
    try {
      const res = await fetch(`/api/v1/streams/${encodeURIComponent(streamId)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        await loadAll();
      }
    } catch {
      // Ignore transient delete errors
    }
  };

  const handleUpdateStreamDetails = async (
    streamId: string,
    payload: {
      name: string;
      location: string;
      rtspUrl?: string;
      fps: number;
      modelProfile: CameraStream['modelProfile'];
      confidenceThreshold: number;
    },
  ) => {
    const body: Record<string, unknown> = {
      name: payload.name,
      location: payload.location,
      fps: payload.fps,
      modelProfile: payload.modelProfile,
      confidenceThreshold: payload.confidenceThreshold,
    };
    if (
      payload.rtspUrl &&
      payload.rtspUrl.trim() &&
      !payload.rtspUrl.includes('****') &&
      !payload.rtspUrl.includes('••••')
    ) {
      body.rtspUrl = payload.rtspUrl.trim();
    }
    const res = await fetch(`/api/v1/streams/${encodeURIComponent(streamId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to update camera stream');
    }
    await loadAll();
  };

  const handleCreateZone = async (payload: {
    streamId: string;
    name: string;
    severity: 'warning' | 'alert';
    points: ZonePoint[];
    classes: string[];
  }) => {
    const res = await fetch('/api/v1/zones', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to save ROI zone');
    }
    await loadAll();
  };

  const handleToggleZone = async (zone: RoiZone) => {
    try {
      const res = await fetch(`/api/v1/zones/${encodeURIComponent(zone.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !zone.enabled }),
      });
      if (res.ok) {
        await loadAll();
      }
    } catch {
      // Ignore transient toggle errors
    }
  };

  const handleUpdateZoneDetails = async (
    zoneId: string,
    payload: { name: string; severity: 'warning' | 'alert'; classes: string[] },
  ) => {
    const res = await fetch(`/api/v1/zones/${encodeURIComponent(zoneId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to update ROI zone');
    }
    await loadAll();
  };

  const handleDeleteZone = async (zoneId: string) => {
    try {
      const res = await fetch(`/api/v1/zones/${encodeURIComponent(zoneId)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        await loadAll();
      }
    } catch {
      // Ignore transient delete errors
    }
  };

  const handleClearEvents = async () => {
    try {
      const res = await fetch('/api/v1/events', { method: 'DELETE' });
      if (res.ok) {
        await refreshEvents();
      }
    } catch {
      // Ignore transient clear errors
    }
  };

  const handleUpdateEvent = async (
    eventId: string,
    payload: {
      label: string;
      severity: DetectionEvent['severity'];
      category: DetectionEvent['category'];
      zoneName: string;
      summary: string;
    },
  ): Promise<DetectionEvent> => {
    const res = await fetch(`/api/v1/events/${encodeURIComponent(eventId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as DetectionEvent & { error?: string };
    if (!res.ok || !data.id) {
      throw new Error(data.error || 'Failed to update incident event');
    }
    await refreshEvents();
    return data;
  };

  const handleEventFeedback = async (
    eventId: string,
    verdict: 'confirmed' | 'false_positive',
    note?: string,
  ) => {
    const res = await fetch(`/api/v1/events/${encodeURIComponent(eventId)}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ verdict, note }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to record AI learning feedback');
    }
    await refreshEvents();
  };

  const handleSavePolicy = async (next: AiPolicyConfig) => {
    const res = await fetch('/api/v1/policy', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to save AI policy.');
    }
    setPolicy(await res.json());
  };

  const handleSaveReportSettings = async (patch: Partial<AiPolicyConfig>) => {
    const merged: AiPolicyConfig = { ...policy, ...patch };
    await handleSavePolicy(merged);
  };

  const handleCreateSavedView = async (payload: {
    name: string;
    layout: GridLayoutMode;
    streamIds: string[];
  }) => {
    const res = await fetch('/api/v1/views', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to save camera view.');
    }
    const created = (await res.json()) as SavedCameraView;
    setSavedViews((prev) => [...prev, created]);
  };

  const handleUpdateSavedView = async (
    viewId: string,
    payload: { name: string; layout: GridLayoutMode },
  ) => {
    const res = await fetch(`/api/v1/views/${encodeURIComponent(viewId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as SavedCameraView & { error?: string };
    if (!res.ok || !data.id) {
      throw new Error(data.error || 'Failed to update saved view');
    }
    setSavedViews((prev) => prev.map((v) => (v.id === viewId ? data : v)));
  };

  const handleDeleteSavedView = async (viewId: string) => {
    try {
      const res = await fetch(`/api/v1/views/${encodeURIComponent(viewId)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setSavedViews((prev) => prev.filter((v) => v.id !== viewId));
      }
    } catch {
      // Ignore transient delete errors
    }
  };

  const handleAcknowledgeEvent = async (eventIds: string | string[]) => {
    const ids = Array.isArray(eventIds) ? eventIds : [eventIds];
    if (ids.length === 0) return;
    setAcknowledgingAlarmId(ids[0]);
    try {
      await Promise.all(
        ids.map((id) =>
          fetch(`/api/v1/events/${encodeURIComponent(id)}/acknowledge`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ acknowledgedBy: 'Dashboard Operator' }),
          }),
        ),
      );
      const idSet = new Set(ids);
      setNewAlarmIds((prev) => prev.filter((id) => !idSet.has(id)));
      await refreshEvents();
    } finally {
      setAcknowledgingAlarmId(null);
    }
  };

  const handleAcknowledgeAllAlarms = async () => {
    setAcknowledgingAll(true);
    try {
      const res = await fetch('/api/v1/events/acknowledge-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ acknowledgedBy: 'Dashboard Operator' }),
      });
      if (res.ok) {
        setNewAlarmIds([]);
        setSnoozedAlarmGroups({});
        setAlarmQueueExpanded(false);
        await refreshEvents();
      }
    } finally {
      setAcknowledgingAll(false);
    }
  };

  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? 'Live View';
  const newAlarmSet = useMemo(() => new Set(newAlarmIds), [newAlarmIds]);

  const rawActiveAlarms = useMemo(
    () =>
      events.filter(
        (e) =>
          !e.acknowledged &&
          (e.category === 'fire_smoke' ||
            e.category === 'accident' ||
            e.severity === 'alert' ||
            e.severity === 'warning'),
      ),
    [events],
  );

  const smartAlarmSummary = useMemo(() => {
    const nowMs = Date.now();
    const groups = new Map<
      string,
      {
        key: string;
        representative: DetectionEvent;
        eventIds: string[];
        count: number;
        hasNew: boolean;
        latestMs: number;
        isCritical: boolean;
        priorityScore: number;
        priorityLabel: 'CRITICAL' | 'ELEVATED' | 'WATCH';
        smartInsight: string;
        relativeAge: string;
      }
    >();

    const catWeight = (ev: DetectionEvent) => {
      if (ev.category === 'fire_smoke') return 100;
      if (ev.category === 'accident') return 92;
      if (ev.category === 'smoking') return 76;
      if (ev.category === 'intrusion') return 68;
      if (ev.category === 'anpr') return 56;
      if (ev.category === 'hse_ppe') return 48;
      return 40;
    };

    const formatAge = (ms: number) => {
      const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
      if (diffSec < 45) return 'just now';
      const mins = Math.floor(diffSec / 60);
      if (mins < 60) return `${mins}m ago`;
      const hrs = Math.floor(mins / 60);
      return `${hrs}h ago`;
    };

    for (const ev of rawActiveAlarms) {
      const normLabel = ev.label.toLowerCase().replace(/\s+/g, '_');
      const key = `${ev.streamId}::${ev.category}::${normLabel}`;
      const evMs = new Date(ev.timestamp).getTime() || nowMs;
      const isNew = newAlarmSet.has(ev.id);
      const isCrit =
        ev.category === 'fire_smoke' || ev.category === 'accident' || ev.severity === 'alert';

      const existing = groups.get(key);
      if (!existing) {
        groups.set(key, {
          key,
          representative: ev,
          eventIds: [ev.id],
          count: 1,
          hasNew: isNew,
          latestMs: evMs,
          isCritical: isCrit,
          priorityScore: 0,
          priorityLabel: isCrit ? 'CRITICAL' : 'WATCH',
          smartInsight: ev.summary || ev.zoneName || 'Active alarm notification',
          relativeAge: formatAge(evMs),
        });
      } else {
        existing.eventIds.push(ev.id);
        existing.count += 1;
        existing.hasNew = existing.hasNew || isNew;
        existing.isCritical = existing.isCritical || isCrit;
        if (evMs >= existing.latestMs) {
          existing.latestMs = evMs;
          existing.representative = ev;
          existing.relativeAge = formatAge(evMs);
        }
      }
    }

    let snoozedCount = 0;
    const activeGroups: Array<{
      key: string;
      representative: DetectionEvent;
      eventIds: string[];
      count: number;
      hasNew: boolean;
      latestMs: number;
      isCritical: boolean;
      priorityScore: number;
      priorityLabel: 'CRITICAL' | 'ELEVATED' | 'WATCH';
      smartInsight: string;
      relativeAge: string;
    }> = [];

    for (const grp of groups.values()) {
      const snoozedUntil = snoozedAlarmGroups[grp.key];
      const isSnoozed =
        typeof snoozedUntil === 'number' &&
        snoozedUntil > nowMs &&
        !(grp.representative.category === 'fire_smoke' && grp.latestMs > snoozedUntil - 5 * 60_000);
      if (isSnoozed) {
        snoozedCount += 1;
        continue;
      }

      const ageMin = Math.max(0, (nowMs - grp.latestMs) / 60_000);
      const freshnessBonus = ageMin < 2 ? 24 : ageMin < 10 ? 12 : 0;
      const repeatBonus = Math.min(20, (grp.count - 1) * 6);
      const newBonus = grp.hasNew ? 35 : 0;
      const sevBonus = grp.representative.severity === 'alert' ? 25 : 10;
      grp.priorityScore =
        catWeight(grp.representative) + sevBonus + freshnessBonus + repeatBonus + newBonus;
      grp.priorityLabel = grp.isCritical
        ? 'CRITICAL'
        : grp.count >= 2 || grp.hasNew
        ? 'ELEVATED'
        : 'WATCH';

      if (grp.count > 1) {
        grp.smartInsight =
          grp.representative.category === 'fire_smoke' || grp.representative.category === 'smoking'
            ? `Grouped ${grp.count}× on ${grp.representative.streamName} — inspect & notify`
            : `Grouped ${grp.count}× repeated events — ${grp.representative.summary || 'review feed'}`;
      } else {
        grp.smartInsight =
          grp.representative.summary || grp.representative.zoneName || 'Active alarm notification';
      }

      activeGroups.push(grp);
    }

    activeGroups.sort((a, b) => {
      if (a.priorityScore !== b.priorityScore) return b.priorityScore - a.priorityScore;
      return b.latestMs - a.latestMs;
    });

    const filtered =
      alarmSeverityFilter === 'critical'
        ? activeGroups.filter((g) => g.isCritical)
        : activeGroups;

    return {
      allGroups: activeGroups,
      visibleGroups: filtered.length > 0 ? filtered : activeGroups,
      snoozedCount,
      rawCount: rawActiveAlarms.length,
    };
  }, [rawActiveAlarms, newAlarmSet, snoozedAlarmGroups, alarmSeverityFilter]);

  const activeAlarms = smartAlarmSummary.visibleGroups;
  const hasCriticalAlarm = smartAlarmSummary.allGroups.some((g) => g.isCritical);

  // Calm spotlight auto-rotation (every 9s when Spotlight mode is selected)
  useEffect(() => {
    if (activeAlarms.length === 0) {
      setSpotlightIndex(0);
      return;
    }
    if (spotlightIndex >= activeAlarms.length) {
      setSpotlightIndex(0);
    }
    if (alarmPaceMode !== 'spotlight' || activeAlarms.length <= 1) return;
    const timer = window.setInterval(() => {
      setSpotlightIndex((prev) => (prev + 1) % activeAlarms.length);
    }, 9000);
    return () => window.clearInterval(timer);
  }, [alarmPaceMode, activeAlarms.length, spotlightIndex]);

  const triggerFireEmailFromAlarm = useCallback(
    (alarm: DetectionEvent) => {
      const upper = alarm.label.toUpperCase();
      const hasFire = upper.includes('FIRE') || upper.includes('FLAME');
      const hasSmoke = upper.includes('SMOKE') && !upper.includes('SMOKING');
      const hasCig = upper.includes('CIGARETTE') || upper.includes('CIGAR');
      const detectionType: PendingFireEmailAlert['detectionType'] =
        hasFire && hasSmoke
          ? 'FIRE & SMOKE'
          : hasFire
          ? 'FIRE'
          : hasSmoke && hasCig
          ? 'SMOKE & CIGARETTE'
          : hasSmoke
          ? 'SMOKE'
          : hasCig
          ? 'CIGARETTE'
          : alarm.category === 'smoking'
          ? 'SMOKING'
          : 'FIRE';
      openFireEmailWithNotifyPrompt({
        id: alarm.id,
        detectionType,
        cameraName: alarm.streamName,
        streamId: alarm.streamId,
        timestamp: alarm.timestamp,
        summary: alarm.summary || `${alarm.label} detected on ${alarm.streamName}`,
        recipientEmail:
          policy.fireAlertRecipientEmail || 'aabdelfattah@asec-engineering.com',
      });
    },
    [openFireEmailWithNotifyPrompt, policy.fireAlertRecipientEmail],
  );

  const marqueeDurationSec = Math.min(240, Math.max(60, activeAlarms.length * 28));

  return (
    <div className="min-h-screen sv-workspace-backdrop text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-[236px] md:shrink-0 flex-col border-r border-slate-800/90 bg-[#0E131D]">
        <div className="h-14 px-5 flex items-center border-b border-slate-800/90">
          <a
            href="#monitor"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('monitor');
            }}
            className="text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            SentinelVision
          </a>
        </div>

        <div className="px-3 pt-3 pb-1 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setArrangeIcons((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
              arrangeIcons
                ? 'bg-sky-500/15 text-sky-300 border border-sky-500/40'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
            title="Drag icons or use arrows to reorder"
          >
            <ArrowUpDown className="w-3 h-3" />
            {arrangeIcons ? 'Done Moving' : 'Move Icons'}
          </button>
          {isCustomOrder && (
            <button
              type="button"
              onClick={resetNavOrder}
              title="Reset icon order"
              className="inline-flex items-center gap-1 px-1.5 py-1 text-[11px] text-slate-400 hover:text-slate-200 rounded cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
          )}
        </div>

        <nav className="flex-1 px-3 pb-3 pt-1 space-y-1 overflow-y-auto">
          {orderedNavItems.map((item, idx) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const isDragging = draggedNavId === item.id;
            const isDragTarget = dragOverNavId === item.id && draggedNavId !== item.id;
            return (
              <div
                key={item.id}
                draggable
                onDragStart={(e) => {
                  setDraggedNavId(item.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', item.id);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverNavId !== item.id) {
                    setDragOverNavId(item.id);
                  }
                }}
                onDragLeave={() => {
                  if (dragOverNavId === item.id) {
                    setDragOverNavId(null);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const source = (e.dataTransfer.getData('text/plain') as NavTab) || draggedNavId;
                  if (source) {
                    moveNavItemToTarget(source, item.id);
                  }
                  setDraggedNavId(null);
                  setDragOverNavId(null);
                }}
                onDragEnd={() => {
                  setDraggedNavId(null);
                  setDragOverNavId(null);
                }}
                className={`group flex items-center gap-1 rounded-md transition-colors ${
                  isDragging ? 'opacity-45' : ''
                } ${
                  isDragTarget ? 'ring-1 ring-sky-400 bg-sky-500/10' : ''
                } ${
                  active
                    ? 'bg-slate-800/90 text-white'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/40'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className="flex-1 min-w-0 flex items-center gap-2.5 px-2.5 py-2 text-sm font-medium rounded-md cursor-pointer whitespace-nowrap text-left"
                >
                  <GripVertical
                    className={`w-3.5 h-3.5 shrink-0 cursor-grab transition-opacity ${
                      arrangeIcons
                        ? 'opacity-80 text-sky-400'
                        : 'opacity-25 group-hover:opacity-70 text-slate-500'
                    }`}
                  />
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-sky-400' : 'text-slate-500'}`} />
                  <span className="truncate">{item.label}</span>
                </button>
                {arrangeIcons && (
                  <div className="flex items-center pr-1.5 shrink-0">
                    <button
                      type="button"
                      aria-label={`Move ${item.label} up`}
                      disabled={idx === 0}
                      onClick={() => moveNavItemByOffset(item.id, -1)}
                      className="p-0.5 text-slate-400 hover:text-white disabled:opacity-25 cursor-pointer"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${item.label} down`}
                      disabled={idx === orderedNavItems.length - 1}
                      onClick={() => moveNavItemByOffset(item.id, 1)}
                      className="p-0.5 text-slate-400 hover:text-white disabled:opacity-25 cursor-pointer"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/90 space-y-2 text-xs text-slate-400">
          <div className="flex items-center justify-between">
            <span>Active Cameras</span>
            <span className="font-mono tabular-nums text-slate-200">
              {health ? `${health.activeStreams}/${health.totalStreams}` : '—'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>Incidents</span>
            <span className="font-mono tabular-nums text-slate-200">
              {health ? health.totalEvents : '—'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>Face Roster</span>
            <span className="font-mono tabular-nums text-slate-200">
              {health ? health.totalRoster : '—'}
            </span>
          </div>
          <div className="pt-2 border-t border-slate-800/70 flex items-center gap-1.5 text-[11px] text-slate-500">
            <Code2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Python 3.11 · FastAPI · OpenCV</span>
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 w-64 bg-[#0E131D] border-r border-slate-800 flex flex-col">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-800">
              <span className="text-base font-bold text-white">SentinelVision</span>
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-3 pt-3 pb-1 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setArrangeIcons((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded cursor-pointer ${
                  arrangeIcons
                    ? 'bg-sky-500/15 text-sky-300 border border-sky-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <ArrowUpDown className="w-3 h-3" />
                {arrangeIcons ? 'Done Moving' : 'Move Icons'}
              </button>
              {isCustomOrder && (
                <button
                  type="button"
                  onClick={resetNavOrder}
                  className="inline-flex items-center gap-1 px-1.5 py-1 text-[11px] text-slate-400 hover:text-slate-200 rounded cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              )}
            </div>
            <nav className="p-3 space-y-1 overflow-y-auto">
              {orderedNavItems.map((item, idx) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <div
                    key={item.id}
                    className={`flex items-center gap-1 rounded-md ${
                      active ? 'bg-slate-800 text-white' : 'text-slate-400'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMobileNavOpen(false);
                      }}
                      className="flex-1 min-w-0 flex items-center gap-3 px-3 py-2 text-sm font-medium text-left"
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                    {arrangeIcons && (
                      <div className="flex items-center pr-1.5 shrink-0">
                        <button
                          type="button"
                          aria-label={`Move ${item.label} up`}
                          disabled={idx === 0}
                          onClick={() => moveNavItemByOffset(item.id, -1)}
                          className="p-1 text-slate-400 hover:text-white disabled:opacity-25"
                        >
                          <ChevronUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Move ${item.label} down`}
                          disabled={idx === orderedNavItems.length - 1}
                          onClick={() => moveNavItemByOffset(item.id, 1)}
                          className="p-1 text-slate-400 hover:text-white disabled:opacity-25"
                        >
                          <ChevronDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary action on right */}
        <header className="h-14 px-6 border-b border-slate-800/90 bg-[#0B0F17] flex items-center justify-between gap-8 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setMobileNavOpen(true)}
              className="md:hidden p-1.5 text-slate-300 hover:text-white rounded"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 hidden sm:inline">SentinelVision</span>
              <span className="text-slate-600 hidden sm:inline" aria-hidden="true">/</span>
              <h1 className="font-semibold text-slate-100 truncate">{activeNavLabel}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowSystemReportModal(true)}
              title="Send automatic system report (PDF details, camera picture, and SQLite database) to aabdelfattah@asec-engineering.com"
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                gmailToken && policy.autoSystemReportEnabled !== false
                  ? 'bg-emerald-950/70 hover:bg-emerald-900/70 text-emerald-200 border-emerald-600/70'
                  : 'bg-[#111827] hover:bg-slate-800 text-slate-200 border-slate-700'
              }`}
            >
              <Mail className="w-3.5 h-3.5 text-sky-400" />
              Auto System Report
            </button>

            <a
              href="/api/python-bundle.zip"
              download="sentinelvision-python-server.zip"
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Download Server ZIP
            </a>
          </div>
        </header>

        <main className="flex-1 p-5 max-w-[1600px] w-full mx-auto">
          {(activeAlarms.length > 0 || smartAlarmSummary.snoozedCount > 0) && (
            <section
              aria-live="polite"
              aria-label="Live smart alarm notifications"
              className={`mb-4 rounded-lg overflow-hidden border transition-colors ${
                hasCriticalAlarm
                  ? 'bg-red-950/65 border-red-600/80'
                  : 'bg-amber-950/55 border-amber-600/75'
              }`}
            >
              <div className="flex items-stretch">
                <button
                  type="button"
                  onClick={() => setAlarmQueueExpanded((v) => !v)}
                  title="Expand smart alarm queue"
                  className={`px-3.5 py-2 text-white flex items-center gap-2 shrink-0 cursor-pointer ${
                    hasCriticalAlarm
                      ? 'bg-red-600 hover:bg-red-500 sv-alert-beacon'
                      : 'bg-amber-600 hover:bg-amber-500'
                  }`}
                >
                  {hasCriticalAlarm ? (
                    <Siren className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  )}
                  <span className="text-xs font-bold tracking-wide whitespace-nowrap">
                    LIVE ALARMS ({activeAlarms.length}
                    {smartAlarmSummary.rawCount > activeAlarms.length
                      ? ` · ${smartAlarmSummary.rawCount} events`
                      : ''}
                    )
                  </span>
                  {alarmQueueExpanded ? (
                    <ChevronUp className="w-3.5 h-3.5 opacity-90" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 opacity-90" />
                  )}
                </button>

                {activeAlarms.length === 0 ? (
                  <div className="flex-1 flex items-center justify-between px-3 py-1.5 text-xs text-slate-300">
                    <span>
                      {smartAlarmSummary.snoozedCount} alarm group(s) temporarily snoozed for 5 minutes.
                    </span>
                    <button
                      type="button"
                      onClick={() => setSnoozedAlarmGroups({})}
                      className="px-2 py-0.5 text-[11px] font-medium text-sky-300 bg-slate-900 border border-slate-700 rounded cursor-pointer hover:text-white"
                    >
                      Restore Snoozed
                    </button>
                  </div>
                ) : alarmPaceMode === 'spotlight' ? (
                  (() => {
                    const current =
                      activeAlarms[spotlightIndex % activeAlarms.length] ?? activeAlarms[0];
                    const alarm = current.representative;
                    const isCrit = current.isCritical;
                    const catLabel =
                      alarm.category === 'fire_smoke'
                        ? 'FIRE / SMOKE'
                        : alarm.category === 'accident'
                        ? 'ACCIDENT'
                        : alarm.category === 'hse_ppe'
                        ? 'HSE PPE'
                        : alarm.category === 'smoking'
                        ? 'SMOKING'
                        : alarm.category === 'intrusion'
                        ? 'INTRUSION'
                        : alarm.category === 'anpr'
                        ? 'ANPR'
                        : 'ALARM';
                    return (
                      <div className="flex-1 min-w-0 flex items-center justify-between gap-3 px-3 py-1.5 text-xs">
                        <div className="flex items-center gap-2.5 min-w-0 overflow-hidden">
                          {activeAlarms.length > 1 && (
                            <div className="inline-flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                aria-label="Previous alarm"
                                onClick={() =>
                                  setSpotlightIndex(
                                    (prev) =>
                                      (prev - 1 + activeAlarms.length) % activeAlarms.length,
                                  )
                                }
                                className="p-0.5 rounded bg-black/30 hover:bg-black/50 text-slate-200 cursor-pointer"
                              >
                                <ChevronLeft className="w-3.5 h-3.5" />
                              </button>
                              <span className="font-mono text-[10px] text-slate-300 tabular-nums px-1">
                                {(spotlightIndex % activeAlarms.length) + 1}/{activeAlarms.length}
                              </span>
                              <button
                                type="button"
                                aria-label="Next alarm"
                                onClick={() =>
                                  setSpotlightIndex((prev) => (prev + 1) % activeAlarms.length)
                                }
                                className="p-0.5 rounded bg-black/30 hover:bg-black/50 text-slate-200 cursor-pointer"
                              >
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                          {current.hasNew && (
                            <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold uppercase bg-white text-red-700 rounded shrink-0">
                              NEW
                            </span>
                          )}
                          <span
                            className={`font-mono text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border shrink-0 ${
                              isCrit
                                ? 'bg-red-900/70 text-red-100 border-red-500/60'
                                : 'bg-amber-900/70 text-amber-100 border-amber-500/60'
                            }`}
                          >
                            {catLabel}
                          </span>
                          {current.count > 1 && (
                            <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-900/80 text-sky-300 border border-sky-500/40 shrink-0">
                              ×{current.count}
                            </span>
                          )}
                          <span
                            className={`font-mono font-semibold uppercase shrink-0 ${
                              isCrit ? 'text-red-200' : 'text-amber-200'
                            }`}
                          >
                            {alarm.label.replace(/_/g, ' ')}
                          </span>
                          <span className="text-slate-100 font-medium shrink-0">
                            {alarm.streamName}
                          </span>
                          <span className="text-slate-300 truncate">{current.smartInsight}</span>
                          <span className="font-mono text-[11px] text-slate-300 shrink-0">
                            {current.relativeAge}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {(alarm.category === 'fire_smoke' || alarm.category === 'smoking') && (
                            <button
                              type="button"
                              onClick={() => triggerFireEmailFromAlarm(alarm)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-500 rounded cursor-pointer"
                            >
                              <Mail className="w-3 h-3" />
                              Send Email
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setMonitorStreamOverride(alarm.streamId);
                              setActiveTab('monitor');
                            }}
                            className={`px-2 py-0.5 text-[11px] font-medium text-white border rounded cursor-pointer ${
                              isCrit
                                ? 'bg-red-900/80 hover:bg-red-800 border-red-500/60'
                                : 'bg-amber-900/80 hover:bg-amber-800 border-amber-500/60'
                            }`}
                          >
                            Focus Camera
                          </button>
                          <button
                            type="button"
                            disabled={acknowledgingAlarmId === current.eventIds[0]}
                            onClick={() => void handleAcknowledgeEvent(current.eventIds)}
                            className={`px-2 py-0.5 text-[11px] font-medium bg-[#0B0F17] hover:bg-slate-900 border rounded cursor-pointer disabled:opacity-50 ${
                              isCrit
                                ? 'text-red-200 border-red-700/70'
                                : 'text-amber-200 border-amber-700/70'
                            }`}
                          >
                            {acknowledgingAlarmId === current.eventIds[0]
                              ? 'Clearing...'
                              : 'Acknowledge'}
                          </button>
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <div className="flex-1 min-w-0 sv-marquee-viewport flex items-center py-1.5 px-3">
                    <div
                      style={
                        {
                          '--sv-marquee-duration': `${marqueeDurationSec}s`,
                        } as React.CSSProperties
                      }
                      className={`sv-marquee-track items-center gap-10 ${
                        alarmPaceMode === 'paused' ? 'is-paused' : ''
                      }`}
                    >
                      {(activeAlarms.length === 1
                        ? activeAlarms
                        : [...activeAlarms, ...activeAlarms]
                      ).map((grp, idx) => {
                        const alarm = grp.representative;
                        const isNew = grp.hasNew;
                        const isCrit = grp.isCritical;
                        const catLabel =
                          alarm.category === 'fire_smoke'
                            ? 'FIRE / SMOKE'
                            : alarm.category === 'accident'
                            ? 'ACCIDENT'
                            : alarm.category === 'hse_ppe'
                            ? 'HSE PPE'
                            : alarm.category === 'smoking'
                            ? 'SMOKING'
                            : alarm.category === 'intrusion'
                            ? 'INTRUSION'
                            : alarm.category === 'anpr'
                            ? 'ANPR'
                            : 'ALARM';
                        return (
                          <div
                            key={`${grp.key}-g-${idx}`}
                            className={`inline-flex items-center gap-2.5 text-xs whitespace-nowrap shrink-0 pr-8 border-r ${
                              isCrit ? 'border-red-800/70' : 'border-amber-800/70'
                            }`}
                          >
                            {isNew && (
                              <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold uppercase bg-white text-red-700 rounded">
                                NEW
                              </span>
                            )}
                            <span
                              className={`font-mono text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border ${
                                isCrit
                                  ? 'bg-red-900/70 text-red-100 border-red-500/60'
                                  : 'bg-amber-900/70 text-amber-100 border-amber-500/60'
                              }`}
                            >
                              {catLabel}
                            </span>
                            {grp.count > 1 && (
                              <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-900/80 text-sky-300 border border-sky-500/40">
                                ×{grp.count}
                              </span>
                            )}
                            <span
                              className={`font-mono font-semibold uppercase ${
                                isCrit ? 'text-red-200' : 'text-amber-200'
                              }`}
                            >
                              {alarm.label.replace(/_/g, ' ')}
                            </span>
                            <span className={isCrit ? 'text-red-100' : 'text-amber-100'}>
                              {alarm.streamName}
                            </span>
                            <span
                              className={`max-w-sm truncate ${
                                isCrit ? 'text-red-300/90' : 'text-amber-300/90'
                              }`}
                            >
                              {grp.smartInsight}
                            </span>
                            <span
                              className={`font-mono tabular-nums text-[11px] ${
                                isCrit ? 'text-red-300' : 'text-amber-300'
                              }`}
                            >
                              {grp.relativeAge} ·{' '}
                              {new Date(alarm.timestamp).toLocaleTimeString([], {
                                hour12: false,
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })}
                            </span>
                            {(alarm.category === 'fire_smoke' || alarm.category === 'smoking') && (
                              <button
                                type="button"
                                onClick={() => triggerFireEmailFromAlarm(alarm)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-500 rounded cursor-pointer"
                              >
                                <Mail className="w-3 h-3" />
                                Send Email
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setMonitorStreamOverride(alarm.streamId);
                                setActiveTab('monitor');
                              }}
                              className={`px-2 py-0.5 text-[11px] font-medium text-white border rounded cursor-pointer ${
                                isCrit
                                  ? 'bg-red-900/80 hover:bg-red-800 border-red-500/60'
                                  : 'bg-amber-900/80 hover:bg-amber-800 border-amber-500/60'
                              }`}
                            >
                              Focus Camera
                            </button>
                            <button
                              type="button"
                              disabled={acknowledgingAlarmId === grp.eventIds[0]}
                              onClick={() => void handleAcknowledgeEvent(grp.eventIds)}
                              className={`px-2 py-0.5 text-[11px] font-medium bg-[#0B0F17] hover:bg-slate-900 border rounded cursor-pointer disabled:opacity-50 ${
                                isCrit
                                  ? 'text-red-200 border-red-700/70'
                                  : 'text-amber-200 border-amber-700/70'
                              }`}
                            >
                              {acknowledgingAlarmId === grp.eventIds[0]
                                ? 'Clearing...'
                                : grp.count > 1
                                ? `Ack (${grp.count})`
                                : 'Acknowledge'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Smart Pace, Filter & Queue Controls */}
                <div className="flex items-center gap-1 px-2 border-l border-white/10 bg-black/20 shrink-0">
                  <button
                    type="button"
                    title="Cycle alarm pace: Slow Scroll -> Calm Spotlight (9s) -> Paused"
                    onClick={() =>
                      setAlarmPaceMode((m) =>
                        m === 'slow' ? 'spotlight' : m === 'spotlight' ? 'paused' : 'slow',
                      )
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-mono font-semibold text-slate-200 bg-black/30 hover:bg-black/50 border border-white/10 rounded cursor-pointer whitespace-nowrap"
                  >
                    {alarmPaceMode === 'paused' ? (
                      <Pause className="w-3 h-3 text-amber-300" />
                    ) : alarmPaceMode === 'spotlight' ? (
                      <Sparkles className="w-3 h-3 text-sky-300" />
                    ) : (
                      <Clock className="w-3 h-3 text-emerald-300" />
                    )}
                    {alarmPaceMode === 'slow'
                      ? 'Slow'
                      : alarmPaceMode === 'spotlight'
                      ? 'Calm 9s'
                      : 'Paused'}
                  </button>

                  {smartAlarmSummary.allGroups.some((g) => g.isCritical) &&
                    smartAlarmSummary.allGroups.some((g) => !g.isCritical) && (
                      <button
                        type="button"
                        title="Toggle between all alarms and critical alarms only"
                        onClick={() =>
                          setAlarmSeverityFilter((f) => (f === 'all' ? 'critical' : 'all'))
                        }
                        className={`px-2 py-1 text-[10px] font-mono font-semibold rounded border cursor-pointer whitespace-nowrap ${
                          alarmSeverityFilter === 'critical'
                            ? 'bg-red-600/80 text-white border-red-400/60'
                            : 'bg-black/30 text-slate-300 border-white/10 hover:bg-black/50'
                        }`}
                      >
                        {alarmSeverityFilter === 'critical' ? 'Critical Only' : 'All'}
                      </button>
                    )}

                  <button
                    type="button"
                    onClick={() => setAlarmQueueExpanded((v) => !v)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-mono font-semibold text-slate-200 bg-black/30 hover:bg-black/50 border border-white/10 rounded cursor-pointer whitespace-nowrap"
                  >
                    {alarmQueueExpanded ? 'Hide List' : 'Smart List'}
                  </button>
                </div>

                <button
                  type="button"
                  disabled={acknowledgingAll || rawActiveAlarms.length === 0}
                  onClick={() => void handleAcknowledgeAllAlarms()}
                  className={`px-3 py-2 text-[11px] font-semibold whitespace-nowrap shrink-0 border-l transition-colors cursor-pointer disabled:opacity-50 ${
                    hasCriticalAlarm
                      ? 'bg-red-950/90 hover:bg-red-900/80 text-red-100 border-red-800/70'
                      : 'bg-amber-950/90 hover:bg-amber-900/80 text-amber-100 border-amber-800/70'
                  }`}
                >
                  {acknowledgingAll ? 'Clearing...' : 'Ack All'}
                </button>
              </div>

              {alarmQueueExpanded && activeAlarms.length > 0 && (
                <div className="border-t border-white/10 bg-[#0B0F17]/90 divide-y divide-slate-800/80 max-h-72 overflow-y-auto">
                  {activeAlarms.map((grp) => {
                    const alarm = grp.representative;
                    const isCrit = grp.isCritical;
                    return (
                      <div
                        key={grp.key}
                        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <span
                            className={`px-1.5 py-0.5 text-[10px] font-mono font-bold rounded border shrink-0 ${
                              grp.priorityLabel === 'CRITICAL'
                                ? 'bg-red-950/90 text-red-200 border-red-600/60'
                                : grp.priorityLabel === 'ELEVATED'
                                ? 'bg-amber-950/90 text-amber-200 border-amber-600/60'
                                : 'bg-slate-800 text-slate-300 border-slate-700'
                            }`}
                          >
                            {grp.priorityLabel}
                          </span>
                          {grp.count > 1 && (
                            <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold rounded bg-sky-950/80 text-sky-300 border border-sky-600/50 shrink-0">
                              ×{grp.count}
                            </span>
                          )}
                          <span className="font-mono font-semibold text-slate-100 uppercase shrink-0">
                            {alarm.label.replace(/_/g, ' ')}
                          </span>
                          <span className="text-sky-300 font-medium shrink-0">
                            {alarm.streamName}
                          </span>
                          <span className="text-slate-400 truncate">{grp.smartInsight}</span>
                          <span className="text-slate-500 font-mono text-[11px] shrink-0">
                            {grp.relativeAge}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {(alarm.category === 'fire_smoke' || alarm.category === 'smoking') && (
                            <button
                              type="button"
                              onClick={() => triggerFireEmailFromAlarm(alarm)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-500 rounded cursor-pointer"
                            >
                              <Mail className="w-3 h-3" />
                              Send Email
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setMonitorStreamOverride(alarm.streamId);
                              setActiveTab('monitor');
                            }}
                            className="px-2.5 py-1 text-[11px] font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                          >
                            Focus Camera
                          </button>
                          <button
                            type="button"
                            title="Snooze repeated alarms from this camera & rule for 5 minutes"
                            onClick={() =>
                              setSnoozedAlarmGroups((prev) => ({
                                ...prev,
                                [grp.key]: Date.now() + 5 * 60_000,
                              }))
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-amber-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                          >
                            <BellOff className="w-3 h-3" />
                            Snooze 5m
                          </button>
                          <button
                            type="button"
                            disabled={acknowledgingAlarmId === grp.eventIds[0]}
                            onClick={() => void handleAcknowledgeEvent(grp.eventIds)}
                            className={`px-2.5 py-1 text-[11px] font-semibold rounded border cursor-pointer disabled:opacity-50 ${
                              isCrit
                                ? 'bg-red-900/60 hover:bg-red-800 text-red-100 border-red-500/60'
                                : 'bg-amber-900/60 hover:bg-amber-800 text-amber-100 border-amber-500/60'
                            }`}
                          >
                            {acknowledgingAlarmId === grp.eventIds[0]
                              ? 'Clearing...'
                              : grp.count > 1
                              ? `Acknowledge All (${grp.count})`
                              : 'Acknowledge'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {smartAlarmSummary.snoozedCount > 0 && (
                    <div className="px-4 py-2 flex items-center justify-between text-[11px] text-slate-400 bg-slate-950/60">
                      <span>{smartAlarmSummary.snoozedCount} snoozed alarm group(s) hidden</span>
                      <button
                        type="button"
                        onClick={() => setSnoozedAlarmGroups({})}
                        className="text-sky-400 hover:text-sky-300 underline cursor-pointer"
                      >
                        Restore All Snoozed
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
          {emailSentToast && (
            <div className="mb-4 flex items-center justify-between gap-3 px-4 py-2.5 bg-emerald-950/50 border border-emerald-700/70 rounded-md text-xs text-emerald-200">
              <span>{emailSentToast}</span>
              <button
                type="button"
                onClick={() => setEmailSentToast(null)}
                className="text-emerald-300 hover:text-white underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}
          {loadError ? (
            <div className="bg-red-950/30 border border-red-800/60 rounded-lg p-6 flex items-center justify-between gap-4">
              <div className="text-sm text-red-200">{loadError}</div>
              <button
                type="button"
                onClick={loadAll}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-600 rounded-md cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry
              </button>
            </div>
          ) : loading ? (
            <div className="space-y-4">
              <div className="h-10 bg-slate-800/50 rounded" />
              <div className="aspect-video max-w-4xl bg-slate-800/40 rounded-lg" />
            </div>
          ) : (
            <>
              {activeTab === 'monitor' && (
                <LiveMonitorView
                  streams={streams}
                  zones={zones}
                  events={events}
                  attendance={attendance}
                  savedViews={savedViews}
                  policy={policy}
                  selectedStreamIdOverride={monitorStreamOverride}
                  onNavigateToMobileLink={() => setActiveTab('mobile')}
                  onOpenFireEmailModal={openFireEmailWithNotifyPrompt}
                  onRefreshEvents={refreshEvents}
                  onUpdateStreamThreshold={handleUpdateStreamThreshold}
                  onUpdateStreamModules={handleUpdateStreamModules}
                  onCreateSavedView={handleCreateSavedView}
                  onUpdateSavedView={handleUpdateSavedView}
                  onDeleteSavedView={handleDeleteSavedView}
                />
              )}
              {activeTab === 'analytics' && (
                <AnalyticsView
                  events={events}
                  streams={streams}
                  attendance={attendance}
                  onOpenSystemReportModal={() => setShowSystemReportModal(true)}
                />
              )}
              {activeTab === 'events' && (
                <EventLogView
                  events={events}
                  streams={streams}
                  attendance={attendance}
                  onClearEvents={handleClearEvents}
                  onAcknowledgeEvent={handleAcknowledgeEvent}
                  onUpdateEvent={handleUpdateEvent}
                  onEventFeedback={handleEventFeedback}
                />
              )}
              {activeTab === 'attendance' && (
                <FaceAttendanceView
                  roster={roster}
                  attendance={attendance}
                  streams={streams}
                  onRefreshAttendance={refreshAttendance}
                  onRefreshAll={loadAll}
                />
              )}
              {activeTab === 'anpr' && (
                <PlateReaderView
                  plates={plates}
                  plateReads={plateReads}
                  streams={streams}
                  onRefreshPlates={refreshPlates}
                  onRefreshEvents={refreshEvents}
                />
              )}
              {activeTab === 'policy' && (
                <AiPolicyView
                  policy={policy}
                  onSavePolicy={handleSavePolicy}
                  googleUser={gmailUser}
                  gmailToken={gmailToken}
                  onGoogleSignIn={handleGoogleSignInForGmail}
                  onGoogleSignOut={handleLogoutGmail}
                />
              )}
              {activeTab === 'agent' && (
                <AiAgentView
                  streams={streams}
                  events={events}
                  onStateChanged={loadAll}
                />
              )}
              {activeTab === 'models' && (
                <ModelLearningView
                  streams={streams}
                  onStateChanged={loadAll}
                />
              )}
              {activeTab === 'streams' && (
                <StreamsZonesView
                  streams={streams}
                  zones={zones}
                  localBridgeStatus={localBridgeStatus}
                  bridgeEnabled={bridgeEnabled}
                  onToggleBridge={() => setBridgeEnabled((v) => !v)}
                  onScanBridge={() => setBridgeScanCount((c) => c + 1)}
                  onOpenStreamInMonitor={(streamId) => {
                    setMonitorStreamOverride(streamId);
                    setActiveTab('monitor');
                  }}
                  onCreateStream={handleCreateStream}
                  onToggleStream={handleToggleStream}
                  onUpdateStream={handleUpdateStreamDetails}
                  onUpdateStreamModules={handleUpdateStreamModules}
                  onDeleteStream={handleDeleteStream}
                  onCreateZone={handleCreateZone}
                  onToggleZone={handleToggleZone}
                  onUpdateZone={handleUpdateZoneDetails}
                  onDeleteZone={handleDeleteZone}
                  onRefreshAll={loadAll}
                />
              )}
              {activeTab === 'mobile' && (
                <MobileLinkView
                  onOpenStreamInMonitor={(streamId) => {
                    setMonitorStreamOverride(streamId);
                    setActiveTab('monitor');
                  }}
                  onSessionsChanged={loadAll}
                />
              )}
              {activeTab === 'python' && <PythonServerView />}
              {activeTab === 'database' && <DatabaseView onDatabaseRestored={loadAll} />}
              {activeTab === 'api' && <ApiConsoleView onMutatedState={loadAll} />}
              {activeTab === 'browser' && (
                <WebBrowserView onOpenSectionInApp={(tab) => setActiveTab(tab)} />
              )}
            </>
          )}
        </main>
      </div>

      <FireEmailConfirmModal
        alert={pendingEmailAlert}
        googleUser={gmailUser}
        gmailToken={gmailToken}
        onGoogleSignIn={handleGoogleSignInForGmail}
        onClose={() => setPendingEmailAlert(null)}
        onSentSuccess={(recipient, messageId) => {
          setEmailSentToast(
            `Fire & Smoke email alert sent to ${recipient} (Gmail ID: ${messageId}).`,
          );
        }}
      />

      <SystemReportModal
        open={showSystemReportModal}
        policy={policy}
        googleUser={gmailUser}
        gmailToken={gmailToken}
        onGoogleSignIn={handleGoogleSignInForGmail}
        onSaveReportSettings={handleSaveReportSettings}
        onClose={() => setShowSystemReportModal(false)}
        onSentSuccess={(recipient, messageId, sentAt) => {
          setPolicy((prev) => ({ ...prev, lastSystemReportSentAt: sentAt }));
          setEmailSentToast(
            `System Report (Details + Picture + Database) sent to ${recipient} (Gmail ID: ${messageId}).`,
          );
        }}
      />
    </div>
  );
}

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bookmark,
  Camera,
  Car,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Clock,
  Download,
  FileText,
  Flame,
  Grid2x2,
  Grid3x3,
  HardHat,
  LayoutGrid,
  Mail,
  Maximize2,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Save,
  ScanFace,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  Siren,
  Smartphone,
  Square,
  Trash2,
  Upload,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AiModule,
  AiPolicyConfig,
  AttendanceRecord,
  CameraStream,
  DetectionBox,
  DetectionEvent,
  GridLayoutMode,
  RoiZone,
  SavedCameraView,
  VisionAnalyzeResponse,
} from '../types';
import { getSimulatedDetections } from '../utils/geometry';
import { fetchJson } from '../utils/api';
import { exportIncidentAnalyticsPdf } from '../utils/pdfReport';
import { formatHazardTag, stampFireSmokeOnImage } from '../utils/fireSmokeStamp';
import {
  resetVoiceGreetingCooldownForAbsent,
  speakPersonNameHumanWay,
  unlockHumanVoiceAudio,
} from '../utils/humanVoice';
import {
  getMissionById,
  OSHA_WORK_MISSIONS,
  type OshaWorkCategory,
} from '../utils/oshaPpeStandards';
import type { PendingFireEmailAlert } from './FireEmailConfirmModal';
import {
  CameraFeedCanvas,
  type CameraFeedHandle,
  type WebcamDeviceOption,
} from './CameraFeedCanvas';

interface LiveMonitorViewProps {
  streams: CameraStream[];
  zones: RoiZone[];
  events: DetectionEvent[];
  attendance?: AttendanceRecord[];
  savedViews: SavedCameraView[];
  policy?: AiPolicyConfig;
  selectedStreamIdOverride?: string | null;
  onNavigateToMobileLink?: () => void;
  onOpenFireEmailModal?: (alert: PendingFireEmailAlert) => void;
  onRefreshEvents: () => void;
  onUpdateStreamThreshold: (streamId: string, threshold: number) => void;
  onUpdateStreamModules: (streamId: string, aiModules: AiModule[]) => void;
  onCreateSavedView: (payload: {
    name: string;
    layout: GridLayoutMode;
    streamIds: string[];
  }) => Promise<void>;
  onUpdateSavedView?: (
    viewId: string,
    payload: { name: string; layout: GridLayoutMode },
  ) => Promise<void>;
  onDeleteSavedView: (viewId: string) => Promise<void>;
}

const AI_MODULES_META: Array<{
  id: AiModule;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'motion', label: 'AI Motion', icon: Activity },
  { id: 'hse_ppe', label: 'HSE PPE', icon: HardHat },
  { id: 'fire_smoke', label: 'Fire & Smoke', icon: Flame },
  { id: 'smoking', label: 'Smoking', icon: Flame },
  { id: 'face_attendance', label: 'Face Attendance', icon: ScanFace },
  { id: 'anpr', label: 'Plate Reader', icon: Car },
  { id: 'accident', label: 'Accident Alert', icon: Siren },
];

const ALL_CLASSES = [
  'person',
  'face',
  'forklift',
  'vehicle',
  'license_plate',
  'pallet',
  'equipment',
  'motion',
  'hardhat',
  'safety_vest',
  'gloves',
  'safety_shoes',
  'mask',
  'ear_protection',
  'safety_glasses',
  'missing_hardhat',
  'missing_vest',
  'missing_gloves',
  'missing_safety_shoes',
  'missing_mask',
  'missing_ear_protection',
  'missing_safety_glasses',
  'smoking',
  'cigarette',
  'cigar',
  'fire',
  'smoke',
  'flame',
  'accident',
  'vehicle_accident',
  'slip_fall',
];

export function LiveMonitorView({
  streams,
  zones,
  events,
  attendance = [],
  savedViews,
  policy,
  selectedStreamIdOverride,
  onNavigateToMobileLink,
  onOpenFireEmailModal,
  onRefreshEvents,
  onUpdateStreamThreshold,
  onUpdateStreamModules,
  onCreateSavedView,
  onUpdateSavedView,
  onDeleteSavedView,
}: LiveMonitorViewProps) {
  const [selectedStreamId, setSelectedStreamId] = useState<string>(
    selectedStreamIdOverride || streams[0]?.id || 'cam-dock-01',
  );
  const [gridLayout, setGridLayout] = useState<GridLayoutMode>('2x2');
  const [isPlaying, setIsPlaying] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Left drawer section collapse states
  const [openCameras, setOpenCameras] = useState(true);
  const [openViews, setOpenViews] = useState(false);
  const [openProfiles, setOpenProfiles] = useState(true);

  // Save View inline prompt
  const [showSaveView, setShowSaveView] = useState(false);
  const [newViewName, setNewViewName] = useState('');
  const [savingView, setSavingView] = useState(false);

  // Edit Saved View inline state
  const [editingViewId, setEditingViewId] = useState<string | null>(null);
  const [editViewName, setEditViewName] = useState('');
  const [editViewLayout, setEditViewLayout] = useState<GridLayoutMode>('2x2');
  const [editViewSaving, setEditViewSaving] = useState(false);

  // Focus stream interactive inputs
  const [webcamActive, setWebcamActive] = useState(false);
  const [webcamError, setWebcamError] = useState<string | null>(null);
  const [webcamDevices, setWebcamDevices] = useState<WebcamDeviceOption[]>([]);
  const [webcamDeviceId, setWebcamDeviceId] = useState<string | null>(null);
  const [webcamRetryKey, setWebcamRetryKey] = useState(0);
  const [webcamDetections, setWebcamDetections] = useState<DetectionBox[]>([]);
  const [mobileDetections, setMobileDetections] = useState<DetectionBox[]>([]);
  const [uploadedImageUrl, setUploadedImageUrl] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);

  const [inferenceResult, setInferenceResult] = useState<VisionAnalyzeResponse | null>(null);
  const [inferenceLoading, setInferenceLoading] = useState(false);
  const [inferenceError, setInferenceError] = useState<string | null>(null);

  const handleWebcamError = useCallback((msg: string) => {
    setWebcamError(msg);
    setWebcamActive(false);
  }, []);

  const handleWebcamDevicesDetected = useCallback((devices: WebcamDeviceOption[]) => {
    setWebcamDevices(devices);
  }, []);

  // Compliance toast banner
  const [alertToast, setAlertToast] = useState<{
    title: string;
    detail: string;
    camera: string;
  } | null>(null);

  // Report Accident inline panel
  const [showReportAccident, setShowReportAccident] = useState(false);
  const [accidentType, setAccidentType] = useState<string>('vehicle_accident');
  const [accidentNote, setAccidentNote] = useState<string>('');
  const [reportingAccident, setReportingAccident] = useState(false);

  // Automatic Fire, Smoke & Cigarette Watch (armed by default for Webcam, Live feeds, and Uploaded frames)
  const [continuousWatch, setContinuousWatch] = useState(true);
  const [manualWatchForced, setManualWatchForced] = useState(false);
  const [voiceGreetingEnabled, setVoiceGreetingEnabled] = useState(
    policy?.voiceGreetingEnabled !== false,
  );
  const [selectedWorkCategory, setSelectedWorkCategory] = useState<OshaWorkCategory>(
    policy?.workPermitCategory === 'hot_work' ? 'hot_work' : 'cold_work',
  );
  const [selectedMissionId, setSelectedMissionId] = useState<string>(
    policy?.activeMissionId || 'cold-mechanical',
  );
  const [fireAlertBanner, setFireAlertBanner] = useState<PendingFireEmailAlert | null>(null);
  const [showReportFireSmoke, setShowReportFireSmoke] = useState(false);
  const [fireReportType, setFireReportType] = useState<PendingFireEmailAlert['detectionType']>('FIRE');
  const [fireReportNote, setFireReportNote] = useState('');
  const [reportingFire, setReportingFire] = useState(false);

  // Camera capture timer & stabilized video clip recording
  const [captureDelaySec, setCaptureDelaySec] = useState<number>(
    policy?.captureDelaySeconds ?? 3,
  );
  const [captureCountdown, setCaptureCountdown] = useState<number | null>(null);
  const [recordingSecondsLeft, setRecordingSecondsLeft] = useState<number | null>(null);
  const [recordedClipUrl, setRecordedClipUrl] = useState<string | null>(null);
  const [recordedClipName, setRecordedClipName] = useState<string | null>(null);
  const [pendingImmediateCapture, setPendingImmediateCapture] = useState(false);

  const feedRef = useRef<CameraFeedHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const recordingTimerRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedClipUrlRef = useRef<string | null>(null);
  recordedClipUrlRef.current = recordedClipUrl;
  const inferenceLoadingRef = useRef(false);
  inferenceLoadingRef.current = inferenceLoading;
  const lastAutoFireModalAtRef = useRef(0);

  useEffect(() => {
    if (typeof policy?.captureDelaySeconds === 'number') {
      setCaptureDelaySec(policy.captureDelaySeconds);
    }
  }, [policy?.captureDelaySeconds]);

  useEffect(() => {
    if (typeof policy?.voiceGreetingEnabled === 'boolean') {
      setVoiceGreetingEnabled(policy.voiceGreetingEnabled);
    }
  }, [policy?.voiceGreetingEnabled]);

  useEffect(() => {
    if (policy?.workPermitCategory === 'hot_work' || policy?.workPermitCategory === 'cold_work') {
      setSelectedWorkCategory(policy.workPermitCategory);
    }
    if (policy?.activeMissionId) {
      setSelectedMissionId(policy.activeMissionId);
    }
  }, [policy?.workPermitCategory, policy?.activeMissionId]);

  const activeOshaMission = useMemo(
    () => getMissionById(selectedMissionId),
    [selectedMissionId],
  );
  const filteredOshaMissions = useMemo(
    () => OSHA_WORK_MISSIONS.filter((m) => m.workCategory === selectedWorkCategory),
    [selectedWorkCategory],
  );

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

  useEffect(() => {
    if (selectedStreamIdOverride) {
      setSelectedStreamId(selectedStreamIdOverride);
      setGridLayout('1x1');
    }
  }, [selectedStreamIdOverride]);

  useEffect(() => {
    if (!streams.some((s) => s.id === selectedStreamId) && streams.length > 0) {
      setSelectedStreamId(streams[0].id);
    }
  }, [streams, selectedStreamId]);

  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 0.08);
    }, 260);
    return () => window.clearInterval(id);
  }, [isPlaying]);

  const activeStream = useMemo(
    () => streams.find((s) => s.id === selectedStreamId) ?? streams[0],
    [streams, selectedStreamId],
  );

  const activeZones = useMemo(
    () => zones.filter((z) => z.streamId === activeStream?.id),
    [zones, activeStream?.id],
  );

  const visibleGridStreams = useMemo(() => {
    const capacity =
      gridLayout === '1x1'
        ? 1
        : gridLayout === '2x2'
        ? 4
        : gridLayout === '3x3'
        ? 9
        : 16;
    if (gridLayout === '1x1' && activeStream) {
      return [activeStream];
    }
    const prioritized = [...streams].sort((a, b) => {
      const score = (s: CameraStream) => {
        if (s.id === activeStream?.id) return 0;
        if (s.sourceType === 'nvr' || s.sourceType === 'rtsp') return 1;
        if (s.sourceType === 'mobile' && s.status === 'active') return 2;
        if (s.sourceType === 'facility') return 3;
        return 4;
      };
      return score(a) - score(b);
    });
    return prioritized.slice(0, capacity);
  }, [streams, gridLayout, activeStream]);

  const activeRawDetections = useMemo(() => {
    if (!activeStream) return [];
    if (inferenceResult && inferenceResult.streamId === activeStream.id) {
      return inferenceResult.detections;
    }
    if (webcamActive) return webcamDetections;
    if (uploadedImageUrl) return [];
    if (activeStream.sourceType === 'mobile') return mobileDetections;
    if (!activeStream.enabled) return [];
    return getSimulatedDetections(
      activeStream.id,
      elapsedSec,
      activeZones,
      activeStream.aiModules,
    );
  }, [
    activeStream,
    inferenceResult,
    webcamActive,
    webcamDetections,
    mobileDetections,
    uploadedImageUrl,
    elapsedSec,
    activeZones,
  ]);

  const visibleDetections = useMemo(() => {
    const threshold = activeStream?.confidenceThreshold ?? 0.3;
    const faceFloor = Math.min(threshold, 0.2);
    return activeRawDetections.filter((d) => {
      const lower = d.label.toLowerCase();
      const isFaceOrPerson =
        d.category === 'face_attendance' ||
        Boolean(d.personName) ||
        lower.includes('face') ||
        lower === 'person';
      return d.confidence >= (isFaceOrPerson ? faceFloor : threshold);
    });
  }, [activeRawDetections, activeStream?.confidenceThreshold]);

  const recentIncidents = useMemo(() => events.slice(0, 14), [events]);

  const handleReportAccident = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetStream = activeStream ?? streams[0];
    if (!targetStream) return;
    setReportingAccident(true);
    setInferenceError(null);
    try {
      await fetchJson('/api/v1/events/accident', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          streamId: targetStream.id,
          label: accidentType,
          summary:
            accidentNote.trim() ||
            `${accidentType.replace(/_/g, ' ')} reported on ${targetStream.name} (${targetStream.location}).`,
        }),
      });
      setAccidentNote('');
      setShowReportAccident(false);
      onRefreshEvents();
    } catch (err: unknown) {
      setInferenceError(
        err instanceof Error ? err.message : 'Unable to dispatch accident alert.',
      );
    } finally {
      setReportingAccident(false);
    }
  };

  const handleReportFireSmoke = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetStream = activeStream ?? streams[0];
    if (!targetStream) return;
    setReportingFire(true);
    setInferenceError(null);
    try {
      const nowIso = new Date().toISOString();
      const summary =
        fireReportNote.trim() ||
        `CRITICAL ${fireReportType} ALARM detected on ${targetStream.name} (${targetStream.location}).`;
      const rawFrame = feedRef.current?.captureCleanFrameBase64() ?? null;
      let stampedPicture: string | null = null;
      if (rawFrame) {
        const isSmokingOnly =
          fireReportType === 'CIGARETTE' || fireReportType === 'SMOKING';
        const firstTag =
          fireReportType === 'SMOKE'
            ? 'SMOKE'
            : fireReportType === 'CIGARETTE'
            ? 'CIGARETTE'
            : fireReportType === 'SMOKING'
            ? 'SMOKING'
            : fireReportType === 'SMOKE & CIGARETTE'
            ? 'SMOKE'
            : 'FIRE';
        const syntheticBoxes: DetectionBox[] = [
          {
            id: `fire-manual-${Date.now().toString(36)}`,
            label: firstTag,
            confidence: 0.97,
            bbox: [0.18, 0.22, 0.78, 0.78],
            category: isSmokingOnly ? 'smoking' : 'fire_smoke',
            isViolation: true,
          },
        ];
        if (fireReportType === 'FIRE & SMOKE') {
          syntheticBoxes.push({
            id: `smoke-manual-${Date.now().toString(36)}`,
            label: 'SMOKE',
            confidence: 0.94,
            bbox: [0.08, 0.14, 0.56, 0.86],
            category: 'fire_smoke',
            isViolation: true,
          });
        } else if (fireReportType === 'SMOKE & CIGARETTE') {
          syntheticBoxes.push({
            id: `cig-manual-${Date.now().toString(36)}`,
            label: 'CIGARETTE',
            confidence: 0.94,
            bbox: [0.32, 0.34, 0.68, 0.66],
            category: 'smoking',
            isViolation: true,
          });
        }
        stampedPicture = await stampFireSmokeOnImage(
          rawFrame,
          syntheticBoxes,
          targetStream.name,
          nowIso,
        );
      }

      const evt = await fetchJson<DetectionEvent>('/api/v1/events/fire-smoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          streamId: targetStream.id,
          detectionType: fireReportType,
          summary,
        }),
      });

      const alertPayload: PendingFireEmailAlert = {
        id: evt.id,
        detectionType: fireReportType,
        cameraName: targetStream.name,
        streamId: targetStream.id,
        timestamp: evt.timestamp,
        summary,
        recipientEmail: policy?.fireAlertRecipientEmail || 'aabdelfattah@asec-engineering.com',
        annotatedImageUrl: stampedPicture,
      };
      setFireAlertBanner(alertPayload);
      setAlertToast({
        title: `${fireReportType} ALARM TRIGGERED`,
        detail: `${summary} · Ready to notify ${alertPayload.recipientEmail}`,
        camera: targetStream.name,
      });
      setFireReportNote('');
      setShowReportFireSmoke(false);
      onRefreshEvents();
      onOpenFireEmailModal?.(alertPayload);
    } catch (err: unknown) {
      setInferenceError(
        err instanceof Error ? err.message : 'Unable to trigger fire/smoke alarm.',
      );
    } finally {
      setReportingFire(false);
    }
  };

  const handleUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    unlockHumanVoiceAudio();
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setWebcamActive(false);
        setInferenceResult(null);
        setInferenceError(null);
        setUploadedImageUrl(reader.result);
        setUploadedFileName(file.name);
        setGridLayout('1x1');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleResetSource = () => {
    setWebcamActive(false);
    setWebcamError(null);
    setWebcamDetections([]);
    setUploadedImageUrl(null);
    setUploadedFileName(null);
    setInferenceResult(null);
    setInferenceError(null);
  };

  const handleToggleAiModule = (moduleId: AiModule) => {
    if (!activeStream) return;
    const exists = activeStream.aiModules.includes(moduleId);
    const next = exists
      ? activeStream.aiModules.filter((m) => m !== moduleId)
      : [...activeStream.aiModules, moduleId];
    onUpdateStreamModules(activeStream.id, next.length > 0 ? next : ['motion']);
  };

  const handleSaveCurrentView = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newViewName.trim()) return;
    setSavingView(true);
    setInferenceError(null);
    try {
      await onCreateSavedView({
        name: newViewName.trim(),
        layout: gridLayout,
        streamIds: visibleGridStreams.map((s) => s.id),
      });
      setNewViewName('');
      setShowSaveView(false);
      setOpenViews(true);
    } catch (err: unknown) {
      setInferenceError(
        err instanceof Error ? err.message : 'Unable to save camera view preset.',
      );
    } finally {
      setSavingView(false);
    }
  };

  const handleRunVisionInference = useCallback(async (fromContinuousWatch = false) => {
    if (!activeStream || !feedRef.current) return;
    const dataUrl = feedRef.current.captureCleanFrameBase64();
    if (!dataUrl) {
      if (!fromContinuousWatch) {
        setInferenceError(
          'Wait for the camera frame or uploaded image to finish loading (switch to 1x1 focus or select an image stream).',
        );
      }
      return;
    }

    setInferenceLoading(true);
    setInferenceError(null);
    try {
      const payload = await fetchJson<VisionAnalyzeResponse>('/api/vision/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType: 'image/jpeg',
          streamId: activeStream.id,
          confidenceThreshold: activeStream.confidenceThreshold,
          targetClasses: ALL_CLASSES,
          aiModules: activeStream.aiModules,
          workPermitCategory: selectedWorkCategory,
          missionId: selectedMissionId,
        }),
      });
      setInferenceResult(payload);

      const recognizedPeopleMap = new Map<
        string,
        { name: string; status: 'authorized' | 'vip' | 'restricted' }
      >();
      for (const det of payload.detections) {
        if (det.personName && det.personName.trim()) {
          recognizedPeopleMap.set(det.personName.trim().toLowerCase(), {
            name: det.personName.trim(),
            status: det.personStatus ?? 'authorized',
          });
        }
      }
      for (const match of payload.attendanceMatches ?? []) {
        if (match.name && match.name.trim()) {
          const key = match.name.trim().toLowerCase();
          if (!recognizedPeopleMap.has(key)) {
            recognizedPeopleMap.set(key, {
              name: match.name.trim(),
              status: match.status === 'flagged' ? 'restricted' : 'authorized',
            });
          }
        }
      }
      const recognizedPeople = Array.from(recognizedPeopleMap.values());
      resetVoiceGreetingCooldownForAbsent(recognizedPeople.map((p) => p.name));
      if (recognizedPeople.length > 0 && voiceGreetingEnabled) {
        for (const person of recognizedPeople) {
          void speakPersonNameHumanWay(person.name, person.status, {
            enabled: voiceGreetingEnabled,
            force: !fromContinuousWatch,
          });
        }
      }

      const hazardDets = payload.detections.filter(
        (d) =>
          d.category === 'fire_smoke' ||
          d.category === 'smoking' ||
          formatHazardTag(d.label) !== null,
      );
      if (hazardDets.length > 0) {
        const resolvedTags = hazardDets.map(
          (d) =>
            formatHazardTag(d.label) ??
            (d.category === 'smoking' ? 'CIGARETTE' : 'FIRE'),
        );
        const hasFire = resolvedTags.includes('FIRE');
        const hasSmoke = resolvedTags.includes('SMOKE');
        const hasCigarette = resolvedTags.includes('CIGARETTE');
        const hasSmoking = resolvedTags.includes('SMOKING');
        const detectionType: PendingFireEmailAlert['detectionType'] =
          hasFire && hasSmoke
            ? 'FIRE & SMOKE'
            : hasFire
            ? 'FIRE'
            : hasSmoke && (hasCigarette || hasSmoking)
            ? 'SMOKE & CIGARETTE'
            : hasSmoke
            ? 'SMOKE'
            : hasCigarette
            ? 'CIGARETTE'
            : 'SMOKING';
        const stampedDataUrl = await stampFireSmokeOnImage(
          dataUrl,
          hazardDets,
          activeStream.name,
          payload.analyzedAt,
        );
        const recipientEmail =
          policy?.fireAlertRecipientEmail || 'aabdelfattah@asec-engineering.com';
        const fireAlertPayload: PendingFireEmailAlert = {
          id: `fire-${Date.now().toString(36)}`,
          detectionType,
          cameraName: activeStream.name,
          streamId: activeStream.id,
          timestamp: payload.analyzedAt,
          summary:
            payload.sceneSummary ||
            `${detectionType} detected on ${activeStream.name}.`,
          recipientEmail,
          annotatedImageUrl: stampedDataUrl,
        };
        setFireAlertBanner(fireAlertPayload);
        setAlertToast({
          title: `${detectionType} ALARM DETECTED`,
          detail: `${detectionType} written on picture · Ready to send email to ${recipientEmail}`,
          camera: activeStream.name,
        });
        const nowMs = Date.now();
        if (!fromContinuousWatch || nowMs - lastAutoFireModalAtRef.current > 25_000) {
          lastAutoFireModalAtRef.current = nowMs;
          onOpenFireEmailModal?.(fireAlertPayload);
        }
      } else {
        const blockedPlate = payload.plateMatches?.find((p) => p.status === 'blocked');
        const criticalDet = payload.detections.find(
          (d) =>
            d.isViolation ||
            d.zoneViolation ||
            d.category === 'accident' ||
            (d.category === 'hse_ppe' && d.label.startsWith('missing_')),
        );
        if (blockedPlate) {
          setAlertToast({
            title: 'BLOCKED VEHICLE PLATE ALERT',
            detail: `Plate ${blockedPlate.plateNumber}${blockedPlate.matchedOwner ? ` · ${blockedPlate.matchedOwner}` : ''}`,
            camera: activeStream.name,
          });
        } else if (
          payload.preWorkCheck &&
          payload.preWorkCheck.technicianDetected &&
          !payload.preWorkCheck.clearedToStartWork
        ) {
          setAlertToast({
            title: `HOLD WORK — MISSING OSHA PPE (${payload.preWorkCheck.workCategory === 'hot_work' ? 'HOT WORK' : 'COLD WORK'})`,
            detail: `${payload.preWorkCheck.missionName}: Missing ${payload.preWorkCheck.missingLabels.join(', ')}`,
            camera: activeStream.name,
          });
        } else if (criticalDet) {
          setAlertToast({
            title:
              criticalDet.category === 'accident'
                ? 'EMERGENCY ACCIDENT ALERT'
                : criticalDet.zoneViolation
                ? 'ZONE INTRUSION ALERT'
                : 'SAFETY & PPE COMPLIANCE ALERT',
            detail: criticalDet.label.replace(/_/g, ' '),
            camera: activeStream.name,
          });
        } else if (recognizedPeople.length > 0) {
          setAlertToast({
            title: `PERSON RECOGNIZED: ${recognizedPeople.map((p) => p.name).join(', ')}`,
            detail: voiceGreetingEnabled
              ? 'Name displayed in camera frame & spoken automatically'
              : 'Name displayed in camera frame · Checked In',
            camera: activeStream.name,
          });
        }
      }

      onRefreshEvents();
    } catch (err: unknown) {
      if (!fromContinuousWatch) {
        setInferenceError(
          err instanceof Error ? err.message : 'Unable to analyze frame.',
        );
      }
    } finally {
      setInferenceLoading(false);
    }
  }, [
    activeStream,
    onRefreshEvents,
    onOpenFireEmailModal,
    policy?.fireAlertRecipientEmail,
    voiceGreetingEnabled,
    selectedWorkCategory,
    selectedMissionId,
  ]);

  const cancelPendingCaptureTimer = useCallback(() => {
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCaptureCountdown(null);
  }, []);

  // Automatically scan live camera feeds (Webcam, Mobile uplink, Edge NVR) or explicitly watched streams
  useEffect(() => {
    if (!continuousWatch) return;
    const isLiveSocketStream =
      gridLayout === '1x1' &&
      !uploadedImageUrl &&
      (activeStream?.sourceType === 'mobile' ||
        activeStream?.sourceType === 'nvr' ||
        activeStream?.sourceType === 'rtsp');
    const shouldPollLiveFeed = webcamActive || isLiveSocketStream || manualWatchForced;
    if (!shouldPollLiveFeed) return;

    if (gridLayout !== '1x1') setGridLayout('1x1');

    // Run an early first automatic check shortly after live feed turns on, then browse continuously
    const initialTimer = window.setTimeout(() => {
      if (!inferenceLoadingRef.current) {
        void handleRunVisionInference(true);
      }
    }, webcamActive ? 900 : 750);

    const pollIntervalMs = webcamActive || manualWatchForced ? 2600 : 5000;
    const id = window.setInterval(() => {
      if (!inferenceLoadingRef.current) {
        void handleRunVisionInference(true);
      }
    }, pollIntervalMs);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(id);
    };
  }, [
    continuousWatch,
    webcamActive,
    uploadedImageUrl,
    gridLayout,
    activeStream?.sourceType,
    manualWatchForced,
    handleRunVisionInference,
  ]);

  // Automatically analyze newly uploaded image frames for Fire, Smoke & Cigarettes when armed
  useEffect(() => {
    if (!continuousWatch || !uploadedImageUrl) return;
    let cancelled = false;
    let attempts = 0;
    const tryScanUpload = () => {
      if (cancelled) return;
      if (inferenceLoadingRef.current) return;
      const frame = feedRef.current?.captureCleanFrameBase64();
      if (frame) {
        void handleRunVisionInference(true);
      } else if (attempts < 6) {
        attempts += 1;
        window.setTimeout(tryScanUpload, 250);
      }
    };
    const timer = window.setTimeout(tryScanUpload, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [continuousWatch, uploadedImageUrl, handleRunVisionInference]);

  useEffect(() => {
    if (!pendingImmediateCapture || gridLayout !== '1x1') return;
    setPendingImmediateCapture(false);
    const id = window.setTimeout(() => {
      void handleRunVisionInference();
    }, 80);
    return () => window.clearTimeout(id);
  }, [pendingImmediateCapture, gridLayout, handleRunVisionInference]);

  const handleTimedAnalyzeFrame = useCallback(() => {
    unlockHumanVoiceAudio();
    const switchingFromGrid = gridLayout !== '1x1';
    if (switchingFromGrid) setGridLayout('1x1');
    cancelPendingCaptureTimer();

    const isLiveCamera =
      webcamActive || (activeStream?.sourceType === 'mobile' && !uploadedImageUrl);
    if (!isLiveCamera || captureDelaySec <= 0) {
      if (switchingFromGrid || !feedRef.current) {
        setPendingImmediateCapture(true);
      } else {
        void handleRunVisionInference();
      }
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
        void handleRunVisionInference();
      } else {
        setCaptureCountdown(remaining);
      }
    }, 1000);
  }, [
    gridLayout,
    webcamActive,
    activeStream?.sourceType,
    uploadedImageUrl,
    captureDelaySec,
    cancelPendingCaptureTimer,
    handleRunVisionInference,
  ]);

  const stopClipRecording = useCallback(() => {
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
  }, []);

  const handleStartTimedVideoClip = useCallback(() => {
    if (!webcamActive || !feedRef.current) {
      setInferenceError('Enable Webcam first to record a stabilized video clip.');
      return;
    }
    const media = feedRef.current.getWebcamMediaStream();
    if (
      !media ||
      !media.getVideoTracks().some((t) => t.readyState === 'live') ||
      typeof MediaRecorder === 'undefined'
    ) {
      setInferenceError('Live video clip recording is not available in this browser or stream.');
      return;
    }

    const startRecordingNow = () => {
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
          setInferenceError('Video clip recording stopped due to a webcam error.');
        };
        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: recorder.mimeType || 'video/webm' });
          setRecordedClipUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return URL.createObjectURL(blob);
          });
          setRecordedClipName(
            `sentinelvision-${activeStream?.id ?? 'camera'}-${new Date().toISOString().slice(11, 19).replace(/:/g, '-')}.webm`,
          );
          setRecordingSecondsLeft(null);
        };
        recorder.start(500);
        let recLeft = 5;
        setRecordingSecondsLeft(recLeft);
        recordingTimerRef.current = window.setInterval(() => {
          recLeft -= 1;
          if (recLeft <= 0) {
            stopClipRecording();
            void handleRunVisionInference();
          } else {
            setRecordingSecondsLeft(recLeft);
          }
        }, 1000);
      } catch (err: unknown) {
        setInferenceError(
          err instanceof Error ? err.message : 'Unable to start video clip recording.',
        );
      }
    };

    cancelPendingCaptureTimer();
    if (captureDelaySec <= 0) {
      startRecordingNow();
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
        startRecordingNow();
      } else {
        setCaptureCountdown(remaining);
      }
    }, 1000);
  }, [
    webcamActive,
    activeStream?.id,
    captureDelaySec,
    cancelPendingCaptureTimer,
    stopClipRecording,
    handleRunVisionInference,
  ]);

  if (!activeStream) {
    return (
      <div className="border border-slate-800 bg-[#111827] rounded-lg p-10 text-center">
        <Camera className="w-8 h-8 text-slate-500 mx-auto mb-3" />
        <h2 className="text-base font-semibold text-slate-100">No Camera Streams Configured</h2>
        <p className="text-sm text-slate-400 mt-1">
          Add an NVR, IP camera, or mobile feed under NVR &amp; Cameras.
        </p>
      </div>
    );
  }

  const gridColsClass =
    gridLayout === '1x1'
      ? 'grid-cols-1'
      : gridLayout === '2x2'
      ? 'grid-cols-1 md:grid-cols-2'
      : gridLayout === '3x3'
      ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3'
      : 'grid-cols-2 lg:grid-cols-4';

  return (
    <div className="space-y-4">
      {/* Compliance Alert Toast Banner */}
      {alertToast && (
        <div className="flex items-center justify-between gap-4 px-4 py-3 bg-amber-950/50 border border-amber-600/70 rounded-md text-xs">
          <div className="flex items-center gap-3 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <div className="font-semibold text-amber-300 tracking-wide">
                {alertToast.title}
              </div>
              <div className="text-slate-200 truncate">
                {alertToast.detail} · {alertToast.camera}
              </div>
            </div>
          </div>
          <button
            type="button"
            aria-label="Dismiss alert"
            onClick={() => setAlertToast(null)}
            className="text-slate-400 hover:text-white p-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Command Center Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800/90">
        <div className="flex flex-wrap items-center gap-2.5">
          {!webcamActive ? (
            <>
              {/* Matrix Layout Switcher */}
              <div className="inline-flex items-center p-1 bg-[#111827] border border-slate-800 rounded-md">
                {(
                  [
                    { id: '1x1', label: '1x1', icon: Square },
                    { id: '2x2', label: '2x2', icon: Grid2x2 },
                    { id: '3x3', label: '3x3', icon: Grid3x3 },
                    { id: '4x4', label: '4x4', icon: LayoutGrid },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = gridLayout === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setGridLayout(opt.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-sky-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setShowSaveView((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#111827] border border-slate-800 hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5 text-sky-400" />
                Save View
              </button>
            </>
          ) : (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-emerald-200 bg-emerald-950/50 border border-emerald-500/40 rounded-md">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              Webcam Focus Mode · Camera Farm Hidden
            </div>
          )}

          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#111827] border border-slate-800 hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isPlaying ? 'Pause AI' : 'Resume AI'}
          </button>
        </div>

        {/* Selected Camera Action Bar */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              unlockHumanVoiceAudio();
              setUploadedImageUrl(null);
              setUploadedFileName(null);
              setInferenceResult(null);
              setInferenceError(null);
              setWebcamError(null);
              setGridLayout('1x1');
              setWebcamActive((v) => {
                const next = !v;
                if (next) setContinuousWatch(true);
                return next;
              });
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-md cursor-pointer whitespace-nowrap ${
              webcamActive
                ? 'bg-sky-500/15 border-sky-500/50 text-sky-300'
                : 'bg-[#111827] border-slate-800 text-slate-200 hover:bg-slate-800'
            }`}
          >
            {webcamActive ? <VideoOff className="w-3.5 h-3.5" /> : <Video className="w-3.5 h-3.5" />}
            {webcamActive ? 'Stop Webcam' : 'Webcam'}
          </button>

          {webcamDevices.length > 1 && (webcamActive || webcamError) && (
            <select
              aria-label="Select webcam device"
              value={webcamDeviceId ?? ''}
              onChange={(e) => {
                setWebcamDeviceId(e.target.value || null);
                setWebcamError(null);
                setWebcamRetryKey((k) => k + 1);
                setWebcamActive(true);
              }}
              className="px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded-md text-slate-200 max-w-[180px] focus:outline-none focus:border-sky-500"
            >
              <option value="">Auto Camera</option>
              {webcamDevices.map((dev, idx) => (
                <option key={dev.deviceId || idx} value={dev.deviceId}>
                  {dev.label || `Camera ${idx + 1}`}
                </option>
              ))}
            </select>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleUploadFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#111827] border border-slate-800 hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Frame
          </button>

          {onNavigateToMobileLink && (
            <button
              type="button"
              onClick={onNavigateToMobileLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#111827] border border-slate-800 hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
            >
              <Smartphone className="w-3.5 h-3.5 text-sky-400" />
              Mobile Link
            </button>
          )}

          {(webcamActive || uploadedImageUrl || inferenceResult) && (
            <button
              type="button"
              onClick={handleResetSource}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 bg-[#111827] border border-slate-800 hover:bg-slate-800 rounded-md cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            title="Continuously browses live cameras for Faces (speaks names), Fire, Smoke & PPE"
            onClick={() => {
              unlockHumanVoiceAudio();
              const next = !continuousWatch;
              setContinuousWatch(next);
              setManualWatchForced(next);
              if (next) {
                if (gridLayout !== '1x1') setGridLayout('1x1');
                if (!inferenceLoadingRef.current) {
                  window.setTimeout(() => void handleRunVisionInference(true), 120);
                }
              }
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-md cursor-pointer whitespace-nowrap ${
              continuousWatch
                ? 'bg-red-600/20 border-red-500/70 text-red-200'
                : 'bg-[#111827] border-slate-800 text-orange-300 hover:bg-orange-950/30 hover:border-orange-700/60'
            }`}
          >
            <ScanFace className="w-3.5 h-3.5" />
            {continuousWatch ? 'Auto AI Browse: ON' : 'Auto AI Browse: OFF'}
          </button>

          <button
            type="button"
            title="Automatically greet recognized people by name in a natural human voice"
            onClick={() => {
              unlockHumanVoiceAudio();
              setVoiceGreetingEnabled((v) => !v);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-md cursor-pointer whitespace-nowrap ${
              voiceGreetingEnabled
                ? 'bg-emerald-600/20 border-emerald-500/70 text-emerald-200'
                : 'bg-[#111827] border-slate-800 text-slate-400 hover:bg-slate-800'
            }`}
          >
            {voiceGreetingEnabled ? (
              <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-slate-500" />
            )}
            {voiceGreetingEnabled ? 'Voice Name: ON' : 'Voice Name: OFF'}
          </button>

          <button
            type="button"
            onClick={() => setShowReportFireSmoke((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-md cursor-pointer whitespace-nowrap ${
              showReportFireSmoke
                ? 'bg-red-600/25 border-red-500 text-red-100'
                : 'bg-[#111827] border-slate-800 text-red-300 hover:bg-red-950/40 hover:border-red-700/60'
            }`}
          >
            <Flame className="w-3.5 h-3.5 text-red-400" />
            Report Fire / Smoke / Cigarette
          </button>

          <button
            type="button"
            onClick={() => setShowReportAccident((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-md cursor-pointer whitespace-nowrap ${
              showReportAccident
                ? 'bg-red-600/20 border-red-500/60 text-red-200'
                : 'bg-[#111827] border-slate-800 text-red-300 hover:bg-red-950/40 hover:border-red-700/60'
            }`}
          >
            <Siren className="w-3.5 h-3.5" />
            Report Accident
          </button>

          <button
            type="button"
            onClick={() =>
              exportIncidentAnalyticsPdf({
                title: 'SentinelVision Live Dashboard Report',
                scopeLabel: `All Cameras (${streams.length}) · ${events.length} Logged Incidents`,
                events,
                allEventsCount: events.length,
                streams,
                attendance,
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#111827] border border-slate-800 hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5 text-sky-400" />
            Export Report
          </button>

          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#111827] border border-slate-800 rounded-md text-xs">
            <Clock className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <label htmlFor="live-capture-delay" className="text-slate-400 whitespace-nowrap">
              Capture Timer
            </label>
            <select
              id="live-capture-delay"
              value={captureDelaySec}
              onChange={(e) => setCaptureDelaySec(Number(e.target.value))}
              className="bg-[#0B0F17] border border-slate-700 rounded px-1.5 py-0.5 text-[11px] font-mono text-slate-100 focus:outline-none"
            >
              <option value={0}>0s</option>
              <option value={2}>2s</option>
              <option value={3}>3s</option>
              <option value={5}>5s</option>
              <option value={10}>10s</option>
            </select>
          </div>

          {webcamActive && (
            <button
              type="button"
              onClick={
                recordingSecondsLeft !== null
                  ? stopClipRecording
                  : handleStartTimedVideoClip
              }
              disabled={captureCountdown !== null}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-md cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                recordingSecondsLeft !== null
                  ? 'bg-red-600 border-red-500 text-white'
                  : 'bg-[#111827] border-slate-800 text-slate-200 hover:bg-slate-800'
              }`}
            >
              <CircleDot className="w-3.5 h-3.5 text-red-400" />
              {recordingSecondsLeft !== null
                ? `Stop Rec (${recordingSecondsLeft}s)`
                : 'Record 5s Video'}
            </button>
          )}

          <button
            type="button"
            disabled={inferenceLoading || recordingSecondsLeft !== null}
            onClick={
              captureCountdown !== null
                ? cancelPendingCaptureTimer
                : handleTimedAnalyzeFrame
            }
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold text-white rounded-md cursor-pointer whitespace-nowrap disabled:opacity-60 ${
              captureCountdown !== null
                ? 'bg-amber-600 hover:bg-amber-500'
                : 'bg-sky-600 hover:bg-sky-500'
            }`}
          >
            <ScanSearch className="w-3.5 h-3.5" />
            {captureCountdown !== null
              ? `Cancel (${captureCountdown}s)`
              : inferenceLoading
              ? 'Analyzing...'
              : captureDelaySec > 0 &&
                (webcamActive || (activeStream.sourceType === 'mobile' && !uploadedImageUrl))
              ? `Take Photo (${captureDelaySec}s)`
              : 'Analyze Frame'}
          </button>
        </div>
      </div>

      {recordedClipUrl && recordedClipName && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-[#111827] border border-sky-500/40 rounded-md text-xs">
          <div className="flex items-center gap-2 text-slate-200">
            <Video className="w-4 h-4 text-sky-400" />
            <span>
              Recorded stabilized 5s clip: <strong className="font-mono">{recordedClipName}</strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={recordedClipUrl}
              download={recordedClipName}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded"
            >
              <Download className="w-3.5 h-3.5" />
              Download Video
            </a>
            <button
              type="button"
              onClick={() => {
                URL.revokeObjectURL(recordedClipUrl);
                setRecordedClipUrl(null);
                setRecordedClipName(null);
              }}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Inline Report Fire / Smoke Alarm Panel */}
      {showReportFireSmoke && (
        <form
          onSubmit={handleReportFireSmoke}
          className="flex flex-wrap items-center gap-3 p-3.5 bg-red-950/35 border border-red-700/70 rounded-md text-xs"
        >
          <span className="inline-flex items-center gap-1.5 font-semibold text-red-200">
            <Flame className="w-3.5 h-3.5 text-red-400" />
            Trigger Fire / Smoke / Cigarette Alarm &amp; Picture Stamp on {activeStream.name}:
          </span>
          <select
            aria-label="Fire, smoke, or cigarette type"
            value={fireReportType}
            onChange={(e) =>
              setFireReportType(e.target.value as PendingFireEmailAlert['detectionType'])
            }
            className="px-2.5 py-1.5 bg-[#0B0F17] border border-red-800/60 rounded text-slate-100 font-semibold"
          >
            <option value="FIRE">FIRE</option>
            <option value="SMOKE">SMOKE</option>
            <option value="FIRE & SMOKE">FIRE &amp; SMOKE</option>
            <option value="CIGARETTE">CIGARETTE</option>
            <option value="SMOKING">SMOKING</option>
            <option value="SMOKE & CIGARETTE">SMOKE &amp; CIGARETTE</option>
          </select>
          <input
            type="text"
            placeholder="Location or hazard details..."
            value={fireReportNote}
            onChange={(e) => setFireReportNote(e.target.value)}
            className="px-3 py-1.5 bg-[#0B0F17] border border-slate-700 rounded text-slate-100 w-64 focus:outline-none focus:border-red-500"
          />
          <button
            type="submit"
            disabled={reportingFire}
            className="px-3.5 py-1.5 bg-red-600 hover:bg-red-500 text-white font-semibold rounded cursor-pointer disabled:opacity-60"
          >
            {reportingFire ? 'Triggering...' : 'Trigger Alarm & Prepare Email'}
          </button>
          <button
            type="button"
            onClick={() => setShowReportFireSmoke(false)}
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            Cancel
          </button>
        </form>
      )}

      {/* Inline Report Accident Alert Panel */}
      {showReportAccident && (
        <form
          onSubmit={handleReportAccident}
          className="flex flex-wrap items-center gap-3 p-3.5 bg-red-950/25 border border-red-800/60 rounded-md text-xs"
        >
          <span className="inline-flex items-center gap-1.5 font-semibold text-red-200">
            <Siren className="w-3.5 h-3.5 text-red-400" />
            Dispatch Moving Accident Alert on {activeStream.name}:
          </span>
          <select
            aria-label="Accident type"
            value={accidentType}
            onChange={(e) => setAccidentType(e.target.value)}
            className="px-2.5 py-1.5 bg-[#0B0F17] border border-red-800/60 rounded text-slate-100"
          >
            <option value="vehicle_accident">Vehicle Collision / Accident</option>
            <option value="forklift_collision">Forklift Impact / Collision</option>
            <option value="slip_fall">Worker Slip &amp; Fall</option>
            <option value="equipment_emergency">Equipment / Machinery Accident</option>
          </select>
          <input
            type="text"
            placeholder="Incident details or bay location..."
            value={accidentNote}
            onChange={(e) => setAccidentNote(e.target.value)}
            className="px-3 py-1.5 bg-[#0B0F17] border border-slate-700 rounded text-slate-100 w-64 focus:outline-none focus:border-red-500"
          />
          <button
            type="submit"
            disabled={reportingAccident}
            className="px-3.5 py-1.5 bg-red-600 hover:bg-red-500 text-white font-semibold rounded cursor-pointer disabled:opacity-60"
          >
            {reportingAccident ? 'Dispatching...' : 'Trigger Moving Alert'}
          </button>
          <button
            type="button"
            onClick={() => setShowReportAccident(false)}
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            Cancel
          </button>
        </form>
      )}

      {/* Inline Save View Input */}
      {showSaveView && (
        <form
          onSubmit={handleSaveCurrentView}
          className="flex flex-wrap items-center gap-3 p-3 bg-[#111827] border border-slate-800 rounded-md text-xs"
        >
          <span className="text-slate-300 font-medium">
            Save {gridLayout} preset ({visibleGridStreams.length} cameras):
          </span>
          <input
            type="text"
            required
            placeholder="e.g. Gate & HSE Dock Wall"
            value={newViewName}
            onChange={(e) => setNewViewName(e.target.value)}
            className="px-3 py-1.5 bg-[#0B0F17] border border-slate-700 rounded text-slate-100 w-60 focus:outline-none focus:border-sky-500"
          />
          <button
            type="submit"
            disabled={savingView}
            className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white font-semibold rounded cursor-pointer"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => setShowSaveView(false)}
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            Cancel
          </button>
        </form>
      )}

      {webcamError && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs text-amber-200 bg-amber-950/40 border border-amber-800/60 rounded-md">
          <span>Webcam access error: {webcamError}</span>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setWebcamError(null);
                setGridLayout('1x1');
                setWebcamRetryKey((k) => k + 1);
                setWebcamActive(true);
              }}
              className="px-2.5 py-1 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-100 font-semibold rounded cursor-pointer"
            >
              Retry Webcam
            </button>
            <button
              type="button"
              onClick={() => setWebcamError(null)}
              className="text-amber-300 underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {inferenceError && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs text-red-200 bg-red-950/40 border border-red-800/60 rounded-md">
          <span>Vision inference error: {inferenceError}</span>
          <button
            type="button"
            onClick={() => setInferenceError(null)}
            className="text-red-300 underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 3-Column Command Center Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left Drawer: Available Cameras, Saved Views, AI Profiles (hidden while webcam is working) */}
        {!webcamActive && (
          <aside className="xl:col-span-2 bg-[#111827] border border-slate-800 rounded-lg divide-y divide-slate-800/80 overflow-hidden">
          {/* Available Cameras */}
          <div>
            <button
              type="button"
              onClick={() => setOpenCameras((v) => !v)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-200 hover:bg-slate-800/40 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Camera className="w-3.5 h-3.5 text-sky-400" />
                Available Cameras
              </span>
              {openCameras ? (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              )}
            </button>
            {openCameras && (
              <div className="px-2 pb-2.5 space-y-1 max-h-64 overflow-y-auto">
                {streams.map((s) => {
                  const selected = s.id === activeStream.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setSelectedStreamId(s.id);
                        handleResetSource();
                      }}
                      className={`w-full text-left px-2.5 py-2 rounded text-xs transition-colors cursor-pointer ${
                        selected
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-300 hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium truncate">{s.name}</span>
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            s.enabled ? 'bg-emerald-400' : 'bg-slate-500'
                          }`}
                        />
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 truncate">
                        {s.id}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Saved Views */}
          <div>
            <button
              type="button"
              onClick={() => setOpenViews((v) => !v)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-200 hover:bg-slate-800/40 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Bookmark className="w-3.5 h-3.5 text-sky-400" />
                Saved Views
              </span>
              {openViews ? (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              )}
            </button>
            {openViews && (
              <div className="px-2 pb-2.5 space-y-1">
                {savedViews.length === 0 ? (
                  <div className="px-2 py-2 text-[11px] text-slate-500">
                    No saved grid views yet.
                  </div>
                ) : (
                  savedViews.map((v) =>
                    editingViewId === v.id ? (
                      <form
                        key={v.id}
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!onUpdateSavedView || !editViewName.trim()) return;
                          setEditViewSaving(true);
                          setInferenceError(null);
                          try {
                            await onUpdateSavedView(v.id, {
                              name: editViewName.trim(),
                              layout: editViewLayout,
                            });
                            setEditingViewId(null);
                          } catch (err: unknown) {
                            setInferenceError(
                              err instanceof Error ? err.message : 'Failed to update saved view.',
                            );
                          } finally {
                            setEditViewSaving(false);
                          }
                        }}
                        className="p-2 bg-[#0B0F17] border border-sky-500/40 rounded space-y-1.5 text-xs"
                      >
                        <input
                          type="text"
                          required
                          value={editViewName}
                          onChange={(e) => setEditViewName(e.target.value)}
                          className="w-full px-2 py-1 text-[11px] bg-[#111827] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                        />
                        <div className="flex items-center justify-between gap-1">
                          <select
                            aria-label="Edit saved view layout"
                            value={editViewLayout}
                            onChange={(e) =>
                              setEditViewLayout(e.target.value as GridLayoutMode)
                            }
                            className="px-1.5 py-1 text-[11px] bg-[#111827] border border-slate-700 rounded text-slate-200 focus:outline-none"
                          >
                            <option value="1x1">1x1</option>
                            <option value="2x2">2x2</option>
                            <option value="3x3">3x3</option>
                          </select>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setEditingViewId(null)}
                              className="px-1.5 py-0.5 text-[11px] text-slate-400 hover:text-white cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={editViewSaving}
                              className="px-2 py-0.5 text-[11px] font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded cursor-pointer disabled:opacity-60"
                            >
                              {editViewSaving ? '...' : 'Save'}
                            </button>
                          </div>
                        </div>
                      </form>
                    ) : (
                      <div
                        key={v.id}
                        className="flex items-center justify-between gap-1 px-2 py-1.5 rounded hover:bg-slate-800/50 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setGridLayout(v.layout);
                            if (v.streamIds[0]) setSelectedStreamId(v.streamIds[0]);
                          }}
                          className="text-left text-slate-200 hover:text-white truncate flex-1 cursor-pointer"
                        >
                          {v.name}
                        </button>
                        {onUpdateSavedView && (
                          <button
                            type="button"
                            aria-label={`Edit view ${v.name}`}
                            onClick={() => {
                              setEditingViewId(v.id);
                              setEditViewName(v.name);
                              setEditViewLayout(v.layout);
                            }}
                            className="text-slate-400 hover:text-sky-300 p-0.5 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`Delete view ${v.name}`}
                          onClick={() => onDeleteSavedView(v.id)}
                          className="text-slate-500 hover:text-red-400 p-0.5 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ),
                  )
                )}
              </div>
            )}
          </div>

          {/* AI Profiles for Active Camera */}
          <div>
            <button
              type="button"
              onClick={() => setOpenProfiles((v) => !v)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-200 hover:bg-slate-800/40 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <ShieldAlert className="w-3.5 h-3.5 text-sky-400" />
                AI Profiles
              </span>
              {openProfiles ? (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              )}
            </button>
            {openProfiles && (
              <div className="px-2.5 pb-3 space-y-1.5">
                <div className="text-[11px] text-slate-500 truncate px-1">
                  Active on {activeStream.name}
                </div>
                {AI_MODULES_META.map((mod) => {
                  const Icon = mod.icon;
                  const active = activeStream.aiModules.includes(mod.id);
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => handleToggleAiModule(mod.id)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs rounded border transition-colors cursor-pointer ${
                        active
                          ? 'bg-sky-500/15 border-sky-500/40 text-sky-200'
                          : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        {mod.label}
                      </span>
                      {active && <Check className="w-3 h-3 text-sky-400 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
        )}

        {/* Center Video Matrix / Focus Canvas */}
        <div className={`${webcamActive ? 'xl:col-span-9' : 'xl:col-span-7'} space-y-3`}>
          {/* OSHA Cold / Hot Work Pre-Work Technician PPE Gate */}
          <div className="bg-[#111827] border border-slate-800 rounded-lg p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                <HardHat className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Pre-Work Technician PPE Gate</span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-amber-300">
                  OSHA Cold &amp; Hot Work
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-md bg-[#0B0F17] border border-slate-800 p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedWorkCategory('cold_work');
                      const first = OSHA_WORK_MISSIONS.find((m) => m.workCategory === 'cold_work');
                      if (first) setSelectedMissionId(first.id);
                    }}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer transition-colors ${
                      selectedWorkCategory === 'cold_work'
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Cold Work
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedWorkCategory('hot_work');
                      const first = OSHA_WORK_MISSIONS.find((m) => m.workCategory === 'hot_work');
                      if (first) setSelectedMissionId(first.id);
                    }}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer transition-colors ${
                      selectedWorkCategory === 'hot_work'
                        ? 'bg-orange-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Hot Work
                  </button>
                </div>

                <select
                  aria-label="Select mission for pre-work PPE check"
                  value={activeOshaMission.id}
                  onChange={(e) => {
                    const next = getMissionById(e.target.value);
                    setSelectedWorkCategory(next.workCategory);
                    setSelectedMissionId(next.id);
                  }}
                  className="px-2.5 py-1 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100 max-w-[230px] focus:outline-none focus:border-sky-500"
                >
                  {filteredOshaMissions.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  disabled={inferenceLoading}
                  onClick={() => {
                    unlockHumanVoiceAudio();
                    if (gridLayout !== '1x1') {
                      setGridLayout('1x1');
                      setPendingImmediateCapture(true);
                    } else {
                      void handleRunVisionInference(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-amber-600 hover:bg-amber-500 rounded cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Check Technician PPE Before Work
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
              <span className="truncate">
                <strong className="text-slate-300">Equipment:</strong> {activeOshaMission.equipmentUsed}
              </span>
              <span className="font-mono text-amber-300/90 shrink-0">
                {activeOshaMission.oshaReference}
              </span>
            </div>
          </div>

          {gridLayout === '1x1' || webcamActive ? (
            <div className="space-y-3">
              <CameraFeedCanvas
                ref={feedRef}
                stream={activeStream}
                detections={visibleDetections}
                zones={activeZones}
                isPlaying={isPlaying && activeStream.enabled}
                webcamActive={webcamActive}
                webcamDeviceId={webcamDeviceId}
                webcamRetryKey={webcamRetryKey}
                uploadedImageUrl={uploadedImageUrl}
                stabilizationSeconds={captureDelaySec}
                countdownOverlay={captureCountdown}
                recordingOverlay={recordingSecondsLeft}
                preWorkCheck={
                  inferenceResult?.streamId === activeStream.id
                    ? inferenceResult.preWorkCheck ?? null
                    : null
                }
                onWebcamMotionDetections={setWebcamDetections}
                onMobileMotionDetections={setMobileDetections}
                onWebcamError={handleWebcamError}
                onWebcamDevicesDetected={handleWebcamDevicesDetected}
              />
              <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-slate-400">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-slate-200">
                    {webcamActive ? 'Local System Webcam' : activeStream.name}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {webcamActive
                      ? 'Live Browser Camera'
                      : uploadedFileName
                      ? `Uploaded: ${uploadedFileName}`
                      : activeStream.location}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {webcamActive ? 'LIVE' : activeStream.resolution}
                  </span>
                </div>
                <div className="font-mono text-slate-400 truncate max-w-sm">
                  {webcamActive ? 'device://navigator.mediaDevices' : activeStream.rtspUrl}
                </div>
              </div>
            </div>
          ) : (
            <div className={`grid ${gridColsClass} gap-3`}>
              {visibleGridStreams.map((stream) => {
                const isSelected = stream.id === activeStream.id;
                const sZones = zones.filter((z) => z.streamId === stream.id);
                const faceFloor = Math.min(stream.confidenceThreshold, 0.2);
                const sDets = stream.enabled
                  ? getSimulatedDetections(
                      stream.id,
                      elapsedSec,
                      sZones,
                      stream.aiModules,
                    ).filter((d) => {
                      const lower = d.label.toLowerCase();
                      const isFaceOrPerson =
                        d.category === 'face_attendance' ||
                        Boolean(d.personName) ||
                        lower.includes('face') ||
                        lower === 'person';
                      return d.confidence >= (isFaceOrPerson ? faceFloor : stream.confidenceThreshold);
                    })
                  : [];
                const alertCount = sDets.filter(
                  (d) => d.isViolation || d.zoneViolation,
                ).length;

                return (
                  <div
                    key={stream.id}
                    onClick={() => setSelectedStreamId(stream.id)}
                    className={`bg-[#111827] border rounded-lg p-2 space-y-2 cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-sky-500/80'
                        : 'border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <CameraFeedCanvas
                      stream={stream}
                      detections={sDets}
                      zones={sZones}
                      isPlaying={isPlaying && stream.enabled}
                      compact
                    />
                    <div className="flex items-center justify-between gap-2 px-1 text-xs">
                      <span className="font-medium text-slate-100 truncate">
                        {stream.name}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`font-mono tabular-nums text-[11px] ${
                            alertCount > 0 ? 'text-red-400' : 'text-emerald-400'
                          }`}
                        >
                          {alertCount > 0 ? `${alertCount} Alert` : `${sDets.length} Tracked`}
                        </span>
                        <button
                          type="button"
                          title="Focus 1x1"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedStreamId(stream.id);
                            setGridLayout('1x1');
                          }}
                          className="p-1 text-slate-400 hover:text-white cursor-pointer"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {fireAlertBanner && (
            <div className="bg-red-950/45 border border-red-600/80 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Flame className="w-5 h-5 text-red-400 shrink-0" />
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-red-200">
                      {fireAlertBanner.detectionType} DETECTED ON {fireAlertBanner.cameraName}
                    </div>
                    <div className="text-[11px] text-red-300">
                      {fireAlertBanner.summary}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {fireAlertBanner.annotatedImageUrl && (
                    <a
                      href={fireAlertBanner.annotatedImageUrl}
                      download={`sentinelvision-${fireAlertBanner.detectionType.toLowerCase().replace(/[^a-z]+/g, '-')}.jpg`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-100 bg-[#0B0F17] border border-slate-700 hover:bg-slate-800 rounded"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download Picture
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenFireEmailModal?.(fireAlertBanner)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-500 rounded cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    Send Email to {fireAlertBanner.recipientEmail}
                  </button>
                  <button
                    type="button"
                    onClick={() => setFireAlertBanner(null)}
                    className="p-1 text-red-300 hover:text-white cursor-pointer"
                    aria-label="Dismiss fire alert card"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              {fireAlertBanner.annotatedImageUrl && (
                <img
                  src={fireAlertBanner.annotatedImageUrl}
                  alt={`${fireAlertBanner.detectionType} annotated camera snapshot`}
                  className="w-full max-h-64 object-contain bg-black rounded border border-red-800/70"
                />
              )}
            </div>
          )}

          {inferenceResult && inferenceResult.streamId === activeStream.id && (
            <div className="bg-[#111827] border border-slate-800 rounded-lg p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-4 text-xs text-slate-400">
                <span className="font-semibold text-sky-400">
                  Frame Vision Inference ({inferenceResult.model})
                </span>
                <span className="font-mono tabular-nums">
                  {inferenceResult.inferenceMs} ms · {inferenceResult.detections.length} detections
                </span>
              </div>
              <p className="text-sm text-slate-200 leading-relaxed">
                {inferenceResult.sceneSummary}
              </p>
              {inferenceResult.preWorkCheck && (
                <div
                  className={`mt-2.5 p-3 rounded-md border space-y-2 ${
                    !inferenceResult.preWorkCheck.technicianDetected
                      ? 'bg-slate-900/70 border-slate-700 text-slate-200'
                      : inferenceResult.preWorkCheck.clearedToStartWork
                      ? 'bg-emerald-950/35 border-emerald-700/70 text-emerald-100'
                      : 'bg-red-950/40 border-red-700/70 text-red-100'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold">
                      {inferenceResult.preWorkCheck.clearedToStartWork ? (
                        <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
                      )}
                      <span>
                        {!inferenceResult.preWorkCheck.technicianDetected
                          ? 'NO TECHNICIAN IN FRAME'
                          : inferenceResult.preWorkCheck.clearedToStartWork
                          ? 'CLEARED TO START WORK — ALL OSHA PPE VERIFIED'
                          : 'HOLD WORK — DO NOT START UNTIL MISSING PPE WORN'}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-black/35 border border-white/10">
                      {inferenceResult.preWorkCheck.workCategory === 'hot_work'
                        ? 'OSHA HOT WORK'
                        : 'OSHA COLD WORK'}{' '}
                      · {inferenceResult.preWorkCheck.missionName}
                    </span>
                  </div>

                  <div className="text-[11px] opacity-90">
                    {inferenceResult.preWorkCheck.verdictMessage}
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {inferenceResult.preWorkCheck.requiredItems.map((item) => (
                      <span
                        key={item.id}
                        title={item.oshaStandard}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border ${
                          item.status === 'verified'
                            ? 'bg-emerald-950/70 border-emerald-600/60 text-emerald-200'
                            : item.status === 'missing'
                            ? 'bg-red-950/70 border-red-600/70 text-red-200'
                            : 'bg-amber-950/60 border-amber-700/60 text-amber-200'
                        }`}
                      >
                        {item.status === 'verified' ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : item.status === 'missing' ? (
                          <X className="w-3 h-3 text-red-400" />
                        ) : (
                          <AlertTriangle className="w-3 h-3 text-amber-400" />
                        )}
                        <span>{item.label}</span>
                        <span className="text-[10px] opacity-75 uppercase">
                          {item.status === 'verified'
                            ? 'OK'
                            : item.status === 'missing'
                            ? 'MISSING'
                            : 'UNVERIFIED'}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {inferenceResult.plateMatches && inferenceResult.plateMatches.length > 0 && (
                <div className="pt-2 flex flex-wrap gap-2">
                  {inferenceResult.plateMatches.map((pm) => (
                    <span
                      key={pm.id}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 font-mono text-xs rounded border ${
                        pm.status === 'blocked'
                          ? 'bg-red-950/50 border-red-700/60 text-red-200'
                          : pm.status === 'unknown'
                          ? 'bg-amber-950/50 border-amber-700/60 text-amber-200'
                          : 'bg-emerald-950/50 border-emerald-700/60 text-emerald-200'
                      }`}
                    >
                      <Car className="w-3.5 h-3.5" />
                      <span className="font-bold">{pm.plateNumber}</span>
                      <span className="text-[10px] opacity-80">
                        {pm.status.toUpperCase()}
                        {pm.matchedOwner ? ` · ${pm.matchedOwner}` : ''}
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Panel: Live Incidents Feed + Video Details */}
        <aside className="xl:col-span-3 space-y-4">
          {/* Incidents Feed */}
          <div className="bg-[#111827] border border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-100">Incidents</span>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {recentIncidents.length} recent
              </span>
            </div>
            <div className="divide-y divide-slate-800/70 max-h-80 overflow-y-auto">
              {recentIncidents.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No incidents logged yet.
                </div>
              ) : (
                recentIncidents.map((evt) => {
                  const isCrit = evt.severity === 'alert';
                  const isWarn = evt.severity === 'warning';
                  return (
                    <button
                      key={evt.id}
                      type="button"
                      onClick={() => setSelectedStreamId(evt.streamId)}
                      className="w-full text-left px-3.5 py-2.5 hover:bg-slate-800/40 transition-colors cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5 min-w-0 font-medium">
                          {evt.category === 'accident' ? (
                            <Siren className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                          ) : evt.category === 'fire_smoke' ? (
                            <Flame className="w-3.5 h-3.5 text-red-500 shrink-0" />
                          ) : evt.category === 'smoking' ? (
                            <Flame className="w-3.5 h-3.5 text-red-400 shrink-0" />
                          ) : isCrit ? (
                            <ShieldAlert className="w-3.5 h-3.5 text-red-400 shrink-0" />
                          ) : isWarn ? (
                            <HardHat className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          ) : (
                            <Activity className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          )}
                          <span
                            className={`truncate ${
                              isCrit
                                ? 'text-red-300'
                                : isWarn
                                ? 'text-amber-300'
                                : 'text-slate-100'
                            }`}
                          >
                            {evt.label.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                          {new Date(evt.timestamp).toLocaleTimeString([], {
                            hour12: false,
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5 pl-5">
                        {evt.streamName}
                        {evt.zoneName ? ` · ${evt.zoneName}` : ''}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Video Details Card */}
          <div className="bg-[#111827] border border-slate-800 rounded-lg p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-100">Video Details</span>
              <span className="font-mono text-[11px] text-slate-400">
                {webcamActive ? 'webcam-local' : activeStream.id}
              </span>
            </div>

            <div className="space-y-1.5 text-slate-300">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Camera</span>
                <span className="font-medium text-right truncate">
                  {webcamActive ? 'Local System Webcam' : activeStream.name}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Source</span>
                <span className="font-mono text-right">
                  {webcamActive
                    ? 'LOCAL WEBCAM'
                    : activeStream.nvrVendor
                    ? `${activeStream.nvrVendor.toUpperCase()} CH ${activeStream.nvrChannel ?? 1}`
                    : activeStream.sourceType.toUpperCase()}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Stream</span>
                <span className="font-mono tabular-nums text-right">
                  {webcamActive ? 'Live MediaStream' : `${activeStream.resolution} · ${activeStream.fps} FPS`}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Model</span>
                <span className="font-mono text-right">{activeStream.modelProfile}</span>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Confidence Threshold</span>
                <span className="font-mono tabular-nums text-sky-400">
                  {(activeStream.confidenceThreshold * 100).toFixed(0)}%
                </span>
              </div>
              <input
                type="range"
                min={0.15}
                max={0.95}
                step={0.05}
                value={activeStream.confidenceThreshold}
                onChange={(e) =>
                  onUpdateStreamThreshold(activeStream.id, Number(e.target.value))
                }
                className="w-full accent-sky-500 cursor-pointer"
              />
              <p className="text-[11px] text-emerald-400/90">
                High-sensitivity face detection active across all cameras (floor ≤ 20%).
              </p>
            </div>

            <div className="pt-2 border-t border-slate-800/80 text-[11px] font-mono text-slate-400 truncate">
              {webcamActive ? 'device://navigator.mediaDevices' : activeStream.rtspUrl}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

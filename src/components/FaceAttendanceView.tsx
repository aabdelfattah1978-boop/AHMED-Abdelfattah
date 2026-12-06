import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Download,
  FlipHorizontal2,
  Pencil,
  RefreshCw,
  RotateCw,
  ScanFace,
  ShieldAlert,
  Sun,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Video,
  VideoOff,
  Volume2,
  X,
  ZoomIn,
} from 'lucide-react';
import type {
  AttendanceRecord,
  CameraStream,
  RosterPerson,
  VisionAnalyzeResponse,
} from '../types';
import { fetchJson } from '../utils/api';
import {
  resetVoiceGreetingCooldownForAbsent,
  speakPersonNameHumanWay,
  unlockHumanVoiceAudio,
} from '../utils/humanVoice';

interface FaceAttendanceViewProps {
  roster: RosterPerson[];
  attendance: AttendanceRecord[];
  streams: CameraStream[];
  onRefreshAttendance: () => Promise<void>;
  onRefreshAll: () => Promise<void>;
}

interface LiveCameraDeviceOption {
  deviceId: string;
  label: string;
}

type LiveCameraTarget = 'enroll' | 'edit' | 'scan' | null;
type SnapshotEditTarget = 'enroll' | 'edit' | 'scan' | null;

function resizeDataUrl(dataUrl: string, maxW = 512): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = img.width > maxW ? maxW / img.width : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.88));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function transformDataUrl(
  dataUrl: string,
  action: 'rotate90' | 'cropCenter' | 'brighten',
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      if (action === 'rotate90') {
        canvas.width = img.height;
        canvas.height = img.width;
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate(Math.PI / 2);
        ctx.drawImage(img, -img.width / 2, -img.height / 2);
      } else if (action === 'cropCenter') {
        const cropRatio = 0.76;
        const sw = Math.max(1, Math.round(img.width * cropRatio));
        const sh = Math.max(1, Math.round(img.height * cropRatio));
        const sx = Math.round((img.width - sw) / 2);
        const sy = Math.round((img.height - sh) / 2);
        canvas.width = sw;
        canvas.height = sh;
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      } else {
        canvas.width = img.width;
        canvas.height = img.height;
        ctx.filter = 'brightness(1.16) contrast(1.06)';
        ctx.drawImage(img, 0, 0);
      }
      resolve(canvas.toDataURL('image/jpeg', 0.9));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export function FaceAttendanceView({
  roster,
  attendance,
  streams,
  onRefreshAttendance,
  onRefreshAll,
}: FaceAttendanceViewProps) {
  const [name, setName] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [department, setDepartment] = useState('Operations');
  const [role, setRole] = useState('Technician');
  const [status, setStatus] = useState<RosterPerson['status']>('authorized');
  const [photoBase64, setPhotoBase64] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Roster inline edit state
  const [editingPersonId, setEditingPersonId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmployeeId, setEditEmployeeId] = useState('');
  const [editDepartment, setEditDepartment] = useState('');
  const [editRole, setEditRole] = useState('');
  const [editStatus, setEditStatus] = useState<RosterPerson['status']>('authorized');
  const [editPhotoBase64, setEditPhotoBase64] = useState<string | undefined>(undefined);
  const [editSaving, setEditSaving] = useState(false);

  // Face Scanner state
  const [scanStreamId, setScanStreamId] = useState(streams[0]?.id ?? 'cam-lobby-02');
  const [scanPreview, setScanPreview] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<VisionAnalyzeResponse | null>(null);

  // Attendance Log inline edit state (bottom table)
  const [editingAttendanceId, setEditingAttendanceId] = useState<string | null>(null);
  const [editAttName, setEditAttName] = useState('');
  const [editAttEmployeeId, setEditAttEmployeeId] = useState('');
  const [editAttDepartment, setEditAttDepartment] = useState('');
  const [editAttStreamName, setEditAttStreamName] = useState('');
  const [editAttStatus, setEditAttStatus] =
    useState<AttendanceRecord['status']>('checked_in');
  const [editAttConfidence, setEditAttConfidence] = useState('95');
  const [editAttSaving, setEditAttSaving] = useState(false);

  // Snapshot quick editor state
  const [snapshotEditorTarget, setSnapshotEditorTarget] =
    useState<SnapshotEditTarget>(null);

  // Live System Camera Snapshot state
  const [liveCameraTarget, setLiveCameraTarget] = useState<LiveCameraTarget>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraDevices, setCameraDevices] = useState<LiveCameraDeviceOption[]>([]);
  const [cameraDeviceId, setCameraDeviceId] = useState<string | null>(null);
  const [cameraRetryKey, setCameraRetryKey] = useState(0);
  const [mirrorPreview, setMirrorPreview] = useState(true);
  const [autoBrowseLive, setAutoBrowseLive] = useState(true);
  const [liveVoiceEnabled, setLiveVoiceEnabled] = useState(true);
  const [liveScanResult, setLiveScanResult] = useState<VisionAnalyzeResponse | null>(null);
  const [liveBrowseBusy, setLiveBrowseBusy] = useState(false);

  const portraitInputRef = useRef<HTMLInputElement | null>(null);
  const editPortraitInputRef = useRef<HTMLInputElement | null>(null);
  const scanInputRef = useRef<HTMLInputElement | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const activeMediaStreamRef = useRef<MediaStream | null>(null);
  const liveBrowseBusyRef = useRef(false);
  liveBrowseBusyRef.current = liveBrowseBusy;

  const stopLiveCameraTracks = useCallback(() => {
    if (activeMediaStreamRef.current) {
      activeMediaStreamRef.current.getTracks().forEach((t) => t.stop());
      activeMediaStreamRef.current = null;
    }
    if (liveVideoRef.current?.srcObject) {
      const media = liveVideoRef.current.srcObject as MediaStream;
      media.getTracks().forEach((t) => t.stop());
      liveVideoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  // Manage shared live system camera stream when liveCameraTarget is open
  useEffect(() => {
    if (!liveCameraTarget) {
      stopLiveCameraTracks();
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Browser camera API is unavailable. Ensure the page is served over HTTPS or localhost.',
      );
      setCameraReady(false);
      return;
    }

    let cancelled = false;
    const hadPrevious = Boolean(activeMediaStreamRef.current);
    stopLiveCameraTracks();
    setCameraError(null);

    const waitMs = (ms: number) =>
      new Promise<void>((resolve) => window.setTimeout(resolve, ms));

    const formatErr = (err: unknown): string => {
      const name = err instanceof DOMException ? err.name : '';
      const rawMsg = err instanceof Error ? err.message : 'Unable to access live camera.';
      if (
        name === 'NotReadableError' ||
        name === 'TrackStartError' ||
        /in use/i.test(rawMsg)
      ) {
        return 'Camera device is in use by another view, tab, or app. Close the other camera stream, pick another camera, or click Retry.';
      }
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        return 'Camera permission was denied. Allow camera access in browser site settings and click Retry.';
      }
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        return 'No camera hardware detected on this system.';
      }
      return rawMsg;
    };

    const isRetryable = (err: unknown): boolean => {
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

    const startLiveSystemCamera = async () => {
      if (hadPrevious) {
        await waitMs(220);
      }
      if (cancelled) return;

      const baseConstraints: MediaTrackConstraints = {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        ...(cameraDeviceId ? { deviceId: { exact: cameraDeviceId } } : {}),
      };

      const attempts: MediaStreamConstraints[] = [
        { video: baseConstraints, audio: false },
        {
          video: cameraDeviceId ? { deviceId: { exact: cameraDeviceId } } : true,
          audio: false,
        },
      ];

      let acquired: MediaStream | null = null;
      let lastErr: unknown = null;

      for (const attempt of attempts) {
        if (cancelled) return;
        try {
          acquired = await navigator.mediaDevices.getUserMedia(attempt);
          break;
        } catch (err: unknown) {
          lastErr = err;
          if (!isRetryable(err)) {
            throw err;
          }
          await waitMs(350);
        }
      }

      if (!acquired && navigator.mediaDevices.enumerateDevices) {
        try {
          const all = await navigator.mediaDevices.enumerateDevices();
          const videoInputs = all.filter((d) => d.kind === 'videoinput');
          if (!cancelled && videoInputs.length > 0) {
            setCameraDevices(
              videoInputs.map((d, idx) => ({
                deviceId: d.deviceId,
                label: d.label || `Camera ${idx + 1}`,
              })),
            );
          }
          for (const alt of videoInputs.filter(
            (d) => d.deviceId && d.deviceId !== cameraDeviceId,
          )) {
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
          // Ignore enumerateDevices failure
        }
      }

      if (!acquired) {
        throw lastErr ?? new Error('Unable to open live camera.');
      }

      if (cancelled) {
        acquired.getTracks().forEach((t) => t.stop());
        return;
      }

      activeMediaStreamRef.current = acquired;
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = acquired;
        await liveVideoRef.current.play().catch(() => {});
      }
      setCameraReady(true);

      if (navigator.mediaDevices.enumerateDevices) {
        navigator.mediaDevices
          .enumerateDevices()
          .then((all) => {
            if (cancelled) return;
            const opts = all
              .filter((d) => d.kind === 'videoinput')
              .map((d, idx) => ({
                deviceId: d.deviceId,
                label: d.label || `Camera ${idx + 1}`,
              }));
            if (opts.length > 0) setCameraDevices(opts);
          })
          .catch(() => {});
      }
    };

    void startLiveSystemCamera().catch((err: unknown) => {
      if (!cancelled) {
        setCameraReady(false);
        setCameraError(formatErr(err));
      }
    });

    return () => {
      cancelled = true;
      stopLiveCameraTracks();
    };
  }, [liveCameraTarget, cameraDeviceId, cameraRetryKey, stopLiveCameraTracks]);

  const captureVideoSnapshotDataUrl = useCallback(
    (maxWidth = 1024): string | null => {
      const video = liveVideoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
        return null;
      }
      const scale = video.videoWidth > maxWidth ? maxWidth / video.videoWidth : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      if (mirrorPreview) {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.9);
    },
    [mirrorPreview],
  );

  const handleOpenLiveCamera = (target: Exclude<LiveCameraTarget, null>) => {
    unlockHumanVoiceAudio();
    setCameraError(null);
    setLiveScanResult(null);
    setLiveCameraTarget((prev) => (prev === target ? null : target));
  };

  // Continuously browse live camera in Scan mode until a face appears, frame & speak the name
  const runLiveBrowseScan = useCallback(async () => {
    if (liveBrowseBusyRef.current) return;
    const frameDataUrl = captureVideoSnapshotDataUrl(1024);
    if (!frameDataUrl) return;

    liveBrowseBusyRef.current = true;
    setLiveBrowseBusy(true);
    try {
      const res = await fetchJson<VisionAnalyzeResponse>('/api/vision/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: frameDataUrl,
          mimeType: 'image/jpeg',
          streamId: scanStreamId,
          confidenceThreshold: 0.25,
          targetClasses: ['person', 'face'],
          aiModules: ['face_attendance'],
        }),
      });
      setLiveScanResult(res);

      const matchedMap = new Map<
        string,
        { name: string; status: 'authorized' | 'vip' | 'restricted' }
      >();
      for (const match of res.attendanceMatches ?? []) {
        if (!match.name?.trim()) continue;
        const rosterPerson = roster.find(
          (r) =>
            r.employeeId === match.employeeId ||
            r.name.toLowerCase() === match.name.toLowerCase(),
        );
        matchedMap.set(match.name.trim().toLowerCase(), {
          name: match.name.trim(),
          status:
            match.status === 'flagged'
              ? 'restricted'
              : rosterPerson?.status ?? 'authorized',
        });
      }
      for (const det of res.detections ?? []) {
        if (det.personName && det.personName.trim()) {
          const key = det.personName.trim().toLowerCase();
          if (!matchedMap.has(key)) {
            matchedMap.set(key, {
              name: det.personName.trim(),
              status: det.personStatus ?? 'authorized',
            });
          }
        }
      }

      const recognizedList = Array.from(matchedMap.values());
      resetVoiceGreetingCooldownForAbsent(recognizedList.map((p) => p.name));

      if (recognizedList.length > 0 && liveVoiceEnabled) {
        for (const person of recognizedList) {
          void speakPersonNameHumanWay(person.name, person.status, {
            enabled: liveVoiceEnabled,
          });
        }
      }
      if ((res.attendanceMatches?.length ?? 0) > 0) {
        void onRefreshAttendance();
      }
    } catch {
      // Keep browsing smoothly on transient frame errors
    } finally {
      liveBrowseBusyRef.current = false;
      setLiveBrowseBusy(false);
    }
  }, [
    captureVideoSnapshotDataUrl,
    scanStreamId,
    roster,
    liveVoiceEnabled,
    onRefreshAttendance,
  ]);

  useEffect(() => {
    if (liveCameraTarget !== 'scan') {
      setLiveScanResult(null);
      return;
    }
    if (!cameraReady || !autoBrowseLive) return;

    const firstTimer = window.setTimeout(() => {
      void runLiveBrowseScan();
    }, 750);

    const intervalId = window.setInterval(() => {
      void runLiveBrowseScan();
    }, 2600);

    return () => {
      window.clearTimeout(firstTimer);
      window.clearInterval(intervalId);
    };
  }, [liveCameraTarget, cameraReady, autoBrowseLive, runLiveBrowseScan]);

  const handlePortraitUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        const resized = await resizeDataUrl(reader.result, 480);
        setPhotoBase64(resized);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleEnrollSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !employeeId.trim()) {
      setErrorMsg('Employee name and ID are required.');
      return;
    }
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await fetchJson('/api/v1/roster', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          employeeId: employeeId.trim(),
          department: department.trim() || 'Operations',
          role: role.trim() || 'Staff',
          status,
          photoBase64,
        }),
      });
      setName('');
      setEmployeeId('');
      setPhotoBase64(undefined);
      if (snapshotEditorTarget === 'enroll') setSnapshotEditorTarget(null);
      await onRefreshAll();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to enroll employee.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeletePerson = async (id: string) => {
    setErrorMsg(null);
    try {
      await fetchJson(`/api/v1/roster/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (editingPersonId === id) setEditingPersonId(null);
      await onRefreshAll();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to remove employee from roster.');
    }
  };

  const handleStartEditPerson = (person: RosterPerson) => {
    setEditingPersonId(person.id);
    setEditName(person.name);
    setEditEmployeeId(person.employeeId);
    setEditDepartment(person.department);
    setEditRole(person.role);
    setEditStatus(person.status);
    setEditPhotoBase64(person.photoBase64);
    setErrorMsg(null);
  };

  const handleEditPortraitUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        const resized = await resizeDataUrl(reader.result, 480);
        setEditPhotoBase64(resized);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveEditPerson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPersonId || !editName.trim() || !editEmployeeId.trim()) {
      setErrorMsg('Employee name and ID are required.');
      return;
    }
    setEditSaving(true);
    setErrorMsg(null);
    try {
      await fetchJson(`/api/v1/roster/${encodeURIComponent(editingPersonId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editName.trim(),
          employeeId: editEmployeeId.trim(),
          department: editDepartment.trim() || 'Operations',
          role: editRole.trim() || 'Staff',
          status: editStatus,
          photoBase64: editPhotoBase64 ?? '',
        }),
      });
      setEditingPersonId(null);
      if (snapshotEditorTarget === 'edit') setSnapshotEditorTarget(null);
      await onRefreshAll();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update employee profile.');
    } finally {
      setEditSaving(false);
    }
  };

  const handleManualCheckIn = async (personId: string) => {
    setErrorMsg(null);
    try {
      await fetchJson('/api/v1/attendance/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ personId, streamId: scanStreamId }),
      });
      await onRefreshAttendance();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Manual check-in failed.');
    }
  };

  const handleScanImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        const resized = await resizeDataUrl(reader.result, 1024);
        setScanPreview(resized);
        setScanResult(null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const runFaceScanWithImage = async (overrideImageUrl?: string) => {
    unlockHumanVoiceAudio();
    setScanning(true);
    setErrorMsg(null);
    try {
      let imageDataUrl = overrideImageUrl ?? scanPreview;
      if (!imageDataUrl) {
        const targetStream = streams.find((s) => s.id === scanStreamId);
        if (targetStream?.imageUrl) {
          const resp = await fetch(targetStream.imageUrl);
          if (!resp.ok) {
            throw new Error(`Unable to load camera frame (${resp.status}).`);
          }
          const blob = await resp.blob();
          imageDataUrl = await new Promise<string>((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(String(r.result));
            r.onerror = () => reject(new Error('Failed to read camera frame image.'));
            r.readAsDataURL(blob);
          });
        }
      }

      if (!imageDataUrl) {
        setErrorMsg(
          'Open Live Camera to take a snapshot, upload a gate snapshot, or select a facility camera feed.',
        );
        return;
      }

      const res = await fetchJson<VisionAnalyzeResponse>('/api/vision/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: imageDataUrl,
          mimeType: 'image/jpeg',
          streamId: scanStreamId,
          confidenceThreshold: 0.25,
          targetClasses: ['person', 'face'],
          aiModules: ['face_attendance'],
        }),
      });
      setScanResult(res);
      if (res.attendanceMatches && res.attendanceMatches.length > 0) {
        for (const match of res.attendanceMatches) {
          const rosterPerson = roster.find(
            (r) =>
              r.employeeId === match.employeeId ||
              r.name.toLowerCase() === match.name.toLowerCase(),
          );
          const voiceStatus =
            match.status === 'flagged'
              ? 'restricted'
              : rosterPerson?.status ?? 'authorized';
          void speakPersonNameHumanWay(match.name, voiceStatus, { force: true });
        }
      }
      await onRefreshAttendance();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Face scan failed.');
    } finally {
      setScanning(false);
    }
  };

  const handleCaptureLiveSnapshot = async (andScan = false) => {
    const captured = captureVideoSnapshotDataUrl(liveCameraTarget === 'scan' ? 1024 : 480);
    if (!captured) {
      setCameraError('Live camera feed is still warming up. Wait a moment and try again.');
      return;
    }

    if (liveCameraTarget === 'enroll') {
      setPhotoBase64(captured);
      setLiveCameraTarget(null);
      return;
    }

    if (liveCameraTarget === 'edit') {
      setEditPhotoBase64(captured);
      setLiveCameraTarget(null);
      return;
    }

    // liveCameraTarget === 'scan'
    setScanPreview(captured);
    setScanResult(null);
    if (andScan) {
      setLiveCameraTarget(null);
      await runFaceScanWithImage(captured);
    }
  };

  const handleApplySnapshotEdit = async (
    target: Exclude<SnapshotEditTarget, null>,
    action: 'rotate90' | 'cropCenter' | 'brighten',
  ) => {
    if (target === 'enroll' && photoBase64) {
      const updated = await transformDataUrl(photoBase64, action);
      setPhotoBase64(updated);
    } else if (target === 'edit' && editPhotoBase64) {
      const updated = await transformDataUrl(editPhotoBase64, action);
      setEditPhotoBase64(updated);
    } else if (target === 'scan' && scanPreview) {
      const updated = await transformDataUrl(scanPreview, action);
      setScanPreview(updated);
    }
  };

  const handleStartEditAttendance = (rec: AttendanceRecord) => {
    setEditingAttendanceId(rec.id);
    setEditAttName(rec.name);
    setEditAttEmployeeId(rec.employeeId);
    setEditAttDepartment(rec.department);
    setEditAttStreamName(rec.streamName);
    setEditAttStatus(rec.status);
    setEditAttConfidence(String(Math.round(rec.confidence * 100)));
    setErrorMsg(null);
  };

  const handleSaveEditAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAttendanceId || !editAttName.trim() || !editAttEmployeeId.trim()) {
      setErrorMsg('Employee name and ID are required for attendance records.');
      return;
    }
    const pct = Number(editAttConfidence);
    const normalizedConfidence = Number.isFinite(pct)
      ? Math.max(0, Math.min(1, pct / 100))
      : 0.95;
    setEditAttSaving(true);
    setErrorMsg(null);
    try {
      await fetchJson(`/api/v1/attendance/${encodeURIComponent(editingAttendanceId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editAttName.trim(),
          employeeId: editAttEmployeeId.trim(),
          department: editAttDepartment.trim() || 'Operations',
          streamName: editAttStreamName.trim() || 'Manual Check-In',
          status: editAttStatus,
          confidence: normalizedConfidence,
        }),
      });
      setEditingAttendanceId(null);
      await onRefreshAttendance();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to update attendance record.',
      );
    } finally {
      setEditAttSaving(false);
    }
  };

  const handleDeleteAttendanceRecord = async (id: string) => {
    setErrorMsg(null);
    try {
      await fetchJson(`/api/v1/attendance/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (editingAttendanceId === id) setEditingAttendanceId(null);
      await onRefreshAttendance();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to delete attendance record.',
      );
    }
  };

  const handleClearAttendance = async () => {
    setErrorMsg(null);
    try {
      await fetchJson('/api/v1/attendance', { method: 'DELETE' });
      setEditingAttendanceId(null);
      await onRefreshAttendance();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to clear attendance log.');
    }
  };

  const handleExportAttendanceCsv = () => {
    const headers = ['id', 'timestamp', 'employee_id', 'name', 'department', 'camera', 'confidence', 'status'];
    const rows = attendance.map((a) => [
      a.id,
      a.timestamp,
      a.employeeId,
      `"${a.name.replace(/"/g, '""')}"`,
      `"${a.department.replace(/"/g, '""')}"`,
      `"${a.streamName.replace(/"/g, '""')}"`,
      a.confidence.toFixed(2),
      a.status,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sentinelvision-attendance-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const renderLiveCameraPanel = (target: Exclude<LiveCameraTarget, null>) => {
    if (liveCameraTarget !== target) return null;
    const isScan = target === 'scan';
    return (
      <div className="p-3 bg-[#0B0F17] border border-sky-500/40 rounded-lg space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-sky-300">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            Live System Camera · {isScan ? 'Gate Attendance Snapshot' : 'Face Portrait Capture'}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isScan && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    unlockHumanVoiceAudio();
                    setAutoBrowseLive((v) => !v);
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                    autoBrowseLive
                      ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-200'
                      : 'bg-[#111827] border-slate-700 text-slate-300'
                  }`}
                  title="Continuously browse camera until a face appears"
                >
                  <ScanFace className="w-3 h-3" />
                  {autoBrowseLive ? 'Auto-Browse: ON' : 'Auto-Browse: OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    unlockHumanVoiceAudio();
                    setLiveVoiceEnabled((v) => !v);
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                    liveVoiceEnabled
                      ? 'bg-sky-500/15 border-sky-500/50 text-sky-200'
                      : 'bg-[#111827] border-slate-700 text-slate-400'
                  }`}
                  title="Speak recognized person name aloud automatically"
                >
                  <Volume2 className="w-3 h-3" />
                  {liveVoiceEnabled ? 'Say Name: ON' : 'Say Name: OFF'}
                </button>
              </>
            )}
            {cameraDevices.length > 1 && (
              <select
                aria-label="Select live system camera"
                value={cameraDeviceId ?? ''}
                onChange={(e) => {
                  setCameraDeviceId(e.target.value || null);
                  setCameraError(null);
                  setCameraRetryKey((k) => k + 1);
                }}
                className="px-2 py-1 text-[11px] bg-[#111827] border border-slate-700 rounded text-slate-200 max-w-[160px]"
              >
                <option value="">Auto Camera</option>
                {cameraDevices.map((dev, idx) => (
                  <option key={dev.deviceId || idx} value={dev.deviceId}>
                    {dev.label || `Camera ${idx + 1}`}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => setMirrorPreview((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border cursor-pointer ${
                mirrorPreview
                  ? 'bg-sky-500/15 border-sky-500/50 text-sky-200'
                  : 'bg-[#111827] border-slate-700 text-slate-300'
              }`}
              title="Toggle mirror preview"
            >
              <FlipHorizontal2 className="w-3 h-3" />
              Mirror
            </button>
            <button
              type="button"
              onClick={() => setLiveCameraTarget(null)}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-slate-300 bg-[#111827] border border-slate-700 hover:text-white rounded cursor-pointer"
            >
              <X className="w-3 h-3" />
              Close
            </button>
          </div>
        </div>

        <div className="relative aspect-video bg-black rounded-md overflow-hidden border border-slate-800">
          <video
            ref={liveVideoRef}
            autoPlay
            muted
            playsInline
            className={`w-full h-full object-cover ${mirrorPreview ? '-scale-x-100' : ''}`}
          />
          {!cameraReady && !cameraError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-slate-400 bg-black/65">
              <Camera className="w-6 h-6 text-sky-400 animate-pulse" />
              <span>Opening live camera in system...</span>
            </div>
          )}
          {cameraReady && !liveScanResult?.detections?.length && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-36 h-44 sm:w-44 sm:h-52 rounded-xl border-2 border-dashed border-sky-400/50" />
            </div>
          )}
          {isScan && cameraReady && liveScanResult && (
            <svg
              viewBox="0 0 1000 1000"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 w-full h-full"
            >
              {liveScanResult.detections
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
                  const stroke =
                    det.personStatus === 'restricted'
                      ? '#EF4444'
                      : det.personStatus === 'vip'
                      ? '#0EA5E9'
                      : det.personName
                      ? '#10B981'
                      : '#38BDF8';
                  const labelText = `${nameTag} ${Math.round(det.confidence * 100)}%`;
                  return (
                    <g key={det.id}>
                      <rect
                        x={x}
                        y={y}
                        width={bw}
                        height={bh}
                        fill={
                          det.personName
                            ? 'rgba(16, 185, 129, 0.12)'
                            : 'rgba(56, 189, 248, 0.08)'
                        }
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
                        fontFamily="Plus Jakarta Sans, sans-serif"
                      >
                        {labelText}
                      </text>
                    </g>
                  );
                })}
            </svg>
          )}
          {isScan && cameraReady && (
            <div className="pointer-events-none absolute bottom-2 inset-x-2 flex items-center justify-center">
              {liveScanResult?.attendanceMatches && liveScanResult.attendanceMatches.length > 0 ? (
                <div className="px-3.5 py-1 rounded bg-emerald-950/90 border border-emerald-400/70 text-xs font-bold text-white shadow flex items-center gap-2">
                  <Volume2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                  <span>
                    Recognized:{' '}
                    {liveScanResult.attendanceMatches
                      .map((m) => `${m.name} (${Math.round(m.confidence * 100)}%)`)
                      .join(' · ')}
                  </span>
                </div>
              ) : (
                <div className="px-3 py-1 rounded bg-slate-950/85 border border-slate-700 text-[11px] font-medium text-slate-200">
                  {liveBrowseBusy
                    ? 'Scanning camera for your face...'
                    : autoBrowseLive
                    ? 'Browsing live camera until your face appears...'
                    : 'Auto-Browse paused · Click Snapshot & Check-In or enable Auto-Browse'}
                </div>
              )}
            </div>
          )}
        </div>

        {cameraError && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs text-amber-200 bg-amber-950/40 border border-amber-800/60 rounded">
            <span>{cameraError}</span>
            <button
              type="button"
              onClick={() => {
                setCameraError(null);
                setCameraRetryKey((k) => k + 1);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-100 font-semibold rounded cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              Retry Camera
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={!cameraReady}
            onClick={() => void handleCaptureLiveSnapshot(false)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded cursor-pointer disabled:opacity-50"
          >
            <Camera className="w-3.5 h-3.5" />
            Take Snapshot
          </button>
          {isScan && (
            <button
              type="button"
              disabled={!cameraReady || scanning}
              onClick={() => void handleCaptureLiveSnapshot(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded cursor-pointer disabled:opacity-50"
            >
              <UserCheck className="w-3.5 h-3.5" />
              {scanning ? 'Matching...' : 'Snapshot & Check-In'}
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderSnapshotEditor = (target: Exclude<SnapshotEditTarget, null>) => {
    if (snapshotEditorTarget !== target) return null;
    return (
      <div className="flex flex-wrap items-center gap-2 p-2.5 bg-[#0B0F17] border border-sky-500/40 rounded-md text-[11px]">
        <span className="font-semibold text-sky-300 mr-1">Edit Snapshot:</span>
        <button
          type="button"
          onClick={() => void handleApplySnapshotEdit(target, 'rotate90')}
          className="inline-flex items-center gap-1 px-2 py-1 bg-[#111827] border border-slate-700 hover:bg-slate-800 text-slate-200 rounded cursor-pointer"
        >
          <RotateCw className="w-3 h-3" />
          Rotate 90°
        </button>
        <button
          type="button"
          onClick={() => void handleApplySnapshotEdit(target, 'cropCenter')}
          className="inline-flex items-center gap-1 px-2 py-1 bg-[#111827] border border-slate-700 hover:bg-slate-800 text-slate-200 rounded cursor-pointer"
        >
          <ZoomIn className="w-3 h-3" />
          Zoom Face
        </button>
        <button
          type="button"
          onClick={() => void handleApplySnapshotEdit(target, 'brighten')}
          className="inline-flex items-center gap-1 px-2 py-1 bg-[#111827] border border-slate-700 hover:bg-slate-800 text-slate-200 rounded cursor-pointer"
        >
          <Sun className="w-3 h-3" />
          Brighten
        </button>
        <button
          type="button"
          onClick={() => {
            setSnapshotEditorTarget(null);
            setLiveCameraTarget(target);
          }}
          className="inline-flex items-center gap-1 px-2 py-1 bg-sky-600/20 border border-sky-500/40 hover:bg-sky-600/30 text-sky-200 rounded cursor-pointer"
        >
          <Video className="w-3 h-3" />
          Retake
        </button>
        <button
          type="button"
          onClick={() => setSnapshotEditorTarget(null)}
          className="ml-auto text-slate-400 hover:text-white cursor-pointer"
        >
          Done
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 text-xs text-red-200 bg-red-950/40 border border-red-800/60 rounded-md">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-red-300 hover:text-white underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Top Grid: Enroll Employee + Live Face Attendance Scanner */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Enroll Roster Profile */}
        <form
          onSubmit={handleEnrollSubmit}
          className="xl:col-span-6 bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <UserPlus className="w-4 h-4 text-sky-400" />
              Enroll Personnel for Face Attendance
            </div>
            {editingPersonId && (
              <span className="text-[11px] font-mono text-sky-300">
                Editing Roster Entry
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Full Name</label>
              <input
                type="text"
                required
                placeholder="e.g. Karim El-Sayed"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Employee ID</label>
              <input
                type="text"
                required
                placeholder="e.g. SV-0718"
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Department</label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Role / Title</label>
              <input
                type="text"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Access Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as RosterPerson['status'])}
                className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-500"
              >
                <option value="authorized">Authorized Staff</option>
                <option value="vip">VIP / Executive</option>
                <option value="restricted">Restricted / Watchlist</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                ref={portraitInputRef}
                type="file"
                accept="image/*"
                onChange={handlePortraitUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => portraitInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#0B0F17] border border-slate-700 hover:bg-slate-800 rounded-md cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                {photoBase64 ? 'Change Portrait' : 'Upload Face Portrait'}
              </button>
              <button
                type="button"
                onClick={() => handleOpenLiveCamera('enroll')}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border rounded-md cursor-pointer ${
                  liveCameraTarget === 'enroll'
                    ? 'bg-sky-500/15 border-sky-500/50 text-sky-300'
                    : 'bg-[#0B0F17] border-slate-700 text-slate-200 hover:bg-slate-800'
                }`}
              >
                {liveCameraTarget === 'enroll' ? (
                  <VideoOff className="w-3.5 h-3.5" />
                ) : (
                  <Video className="w-3.5 h-3.5 text-sky-400" />
                )}
                {liveCameraTarget === 'enroll' ? 'Close Camera' : 'Take Camera Snapshot'}
              </button>
              {photoBase64 && (
                <div className="flex items-center gap-2">
                  <img
                    src={photoBase64}
                    alt="Enrolled face preview"
                    className="w-9 h-9 rounded object-cover border border-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setSnapshotEditorTarget((t) => (t === 'enroll' ? null : 'enroll'))
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-sky-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    Edit
                  </button>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md cursor-pointer disabled:opacity-60"
            >
              {submitting ? 'Enrolling...' : 'Enroll Employee'}
            </button>
          </div>

          {renderLiveCameraPanel('enroll')}
          {photoBase64 && renderSnapshotEditor('enroll')}
        </form>

        {/* Live Face Attendance Scanner */}
        <div className="xl:col-span-6 bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <ScanFace className="w-4 h-4 text-emerald-400" />
              Face Attendance Scanner
            </div>
            {liveCameraTarget !== 'scan' ? (
              <select
                aria-label="Select camera for attendance scan"
                value={scanStreamId}
                onChange={(e) => setScanStreamId(e.target.value)}
                className="bg-[#0B0F17] border border-slate-700 text-slate-200 text-xs rounded-md px-3 py-1.5"
              >
                {streams.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 bg-emerald-950/50 border border-emerald-500/40 rounded-md">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Webcam Active · Other Cameras Hidden
              </span>
            )}
          </div>

          <p className="text-xs text-slate-400">
            Open the live system camera to take a snapshot, upload a gate photo, or scan the selected camera frame against enrolled employee portraits.
          </p>

          <div className="flex flex-wrap items-center gap-2.5">
            <input
              ref={scanInputRef}
              type="file"
              accept="image/*"
              onChange={handleScanImageUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => handleOpenLiveCamera('scan')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border rounded-md cursor-pointer ${
                liveCameraTarget === 'scan'
                  ? 'bg-sky-500/15 border-sky-500/50 text-sky-300'
                  : 'bg-[#0B0F17] border-slate-700 text-slate-200 hover:bg-slate-800'
              }`}
            >
              {liveCameraTarget === 'scan' ? (
                <VideoOff className="w-3.5 h-3.5" />
              ) : (
                <Video className="w-3.5 h-3.5 text-sky-400" />
              )}
              {liveCameraTarget === 'scan' ? 'Close Live Camera' : 'Open Live Camera'}
            </button>

            <button
              type="button"
              onClick={() => scanInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#0B0F17] border border-slate-700 hover:bg-slate-800 rounded-md cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              {scanPreview ? 'Replace Gate Snapshot' : 'Upload Gate Snapshot'}
            </button>

            <button
              type="button"
              disabled={scanning}
              onClick={() => void runFaceScanWithImage()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-md cursor-pointer disabled:opacity-60"
            >
              <UserCheck className="w-3.5 h-3.5" />
              {scanning ? 'Matching Faces...' : 'Scan & Check-In'}
            </button>

            {scanPreview && (
              <button
                type="button"
                onClick={() => {
                  setScanPreview(null);
                  setScanResult(null);
                  if (snapshotEditorTarget === 'scan') setSnapshotEditorTarget(null);
                }}
                className="text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                Use Camera Feed
              </button>
            )}
          </div>

          {renderLiveCameraPanel('scan')}

          {scanPreview && (
            <div className="space-y-2.5">
              {scanResult &&
                (scanResult.detections.some((d) => Boolean(d.personName) || d.category === 'face_attendance') ||
                  (scanResult.attendanceMatches && scanResult.attendanceMatches.length > 0)) && (
                  <div className="relative w-full max-h-72 aspect-video bg-black rounded-md overflow-hidden border border-emerald-600/60">
                    <img
                      src={scanPreview}
                      alt="Framed face recognition result"
                      className="w-full h-full object-contain"
                    />
                    <svg
                      viewBox="0 0 1000 1000"
                      preserveAspectRatio="none"
                      className="pointer-events-none absolute inset-0 w-full h-full"
                    >
                      {scanResult.detections
                        .filter((d) => Boolean(d.personName) || d.category === 'face_attendance')
                        .map((det) => {
                          const [ymin, xmin, ymax, xmax] = det.bbox;
                          const x = xmin * 1000;
                          const y = ymin * 1000;
                          const bw = Math.max(40, (xmax - xmin) * 1000);
                          const bh = Math.max(40, (ymax - ymin) * 1000);
                          const nameTag = det.personName || det.label;
                          const stroke =
                            det.personStatus === 'restricted'
                              ? '#EF4444'
                              : det.personStatus === 'vip'
                              ? '#0EA5E9'
                              : '#10B981';
                          const labelText = `${nameTag} ${Math.round(det.confidence * 100)}%`;
                          return (
                            <g key={det.id}>
                              <rect
                                x={x}
                                y={y}
                                width={bw}
                                height={bh}
                                fill="rgba(16, 185, 129, 0.10)"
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
                                fontFamily="Plus Jakarta Sans, sans-serif"
                              >
                                {labelText}
                              </text>
                            </g>
                          );
                        })}
                    </svg>
                    {scanResult.attendanceMatches && scanResult.attendanceMatches.length > 0 && (
                      <div className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 px-4 py-1 rounded bg-emerald-950/90 border border-emerald-400/70 text-xs font-bold text-white shadow">
                        {scanResult.attendanceMatches.map((m) => m.name).join(' · ')}
                      </div>
                    )}
                  </div>
                )}

              <div className="flex items-center justify-between gap-3 p-2.5 bg-[#0B0F17] border border-slate-800 rounded-md">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative w-24 h-16 rounded overflow-hidden border border-slate-700 shrink-0">
                    <img
                      src={scanPreview}
                      alt="Captured gate snapshot"
                      className="w-full h-full object-cover"
                    />
                    {scanResult?.attendanceMatches && scanResult.attendanceMatches.length > 0 && (
                      <div className="absolute inset-x-0 bottom-0 px-1 py-0.5 bg-emerald-950/90 border-t border-emerald-500/70 text-[10px] font-semibold text-emerald-200 truncate text-center">
                        {scanResult.attendanceMatches.map((m) => m.name).join(', ')}
                      </div>
                    )}
                  </div>
                  <div className="text-xs min-w-0">
                    <div className="font-medium text-slate-200">
                      {scanResult?.attendanceMatches && scanResult.attendanceMatches.length > 0
                        ? `Recognized: ${scanResult.attendanceMatches.map((m) => m.name).join(', ')}`
                        : 'Captured Snapshot Ready'}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Click Scan &amp; Check-In to match faces or Edit to adjust the image.
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setSnapshotEditorTarget((t) => (t === 'scan' ? null : 'scan'))
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-sky-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setScanPreview(null);
                      if (snapshotEditorTarget === 'scan') setSnapshotEditorTarget(null);
                    }}
                    className="p-1 text-slate-400 hover:text-red-400 cursor-pointer"
                    aria-label="Clear snapshot"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              {renderSnapshotEditor('scan')}
            </div>
          )}

          {scanResult && (
            <div className="p-3 bg-[#0B0F17] border border-slate-800 rounded text-xs space-y-2">
              <div className="flex items-center justify-between text-slate-400">
                <span className="font-semibold text-emerald-400">
                  {scanResult.attendanceMatches && scanResult.attendanceMatches.length > 0
                    ? `${scanResult.attendanceMatches.length} Employee Match(es) Logged`
                    : 'Scan Complete'}
                </span>
                <span className="font-mono tabular-nums">{scanResult.inferenceMs} ms</span>
              </div>
              {scanResult.attendanceMatches && scanResult.attendanceMatches.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {scanResult.attendanceMatches.map((m) => {
                    const rosterPerson = roster.find(
                      (r) =>
                        r.employeeId === m.employeeId ||
                        r.name.toLowerCase() === m.name.toLowerCase(),
                    );
                    const voiceStatus =
                      m.status === 'flagged'
                        ? 'restricted'
                        : rosterPerson?.status ?? 'authorized';
                    return (
                      <div
                        key={`${m.employeeId}-${m.name}`}
                        className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-emerald-950/60 border border-emerald-600/60 text-emerald-200"
                      >
                        <span className="font-semibold">{m.name}</span>
                        <span className="font-mono text-[10px] text-emerald-300/90">
                          {m.employeeId} · {Math.round(m.confidence * 100)}%
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            unlockHumanVoiceAudio();
                            void speakPersonNameHumanWay(m.name, voiceStatus, { force: true });
                          }}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium bg-emerald-700/60 hover:bg-emerald-600/80 text-white rounded cursor-pointer"
                          title={`Say ${m.name}'s name aloud`}
                        >
                          <Volume2 className="w-3 h-3" />
                          Say Name
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
              <p className="text-slate-300">{scanResult.sceneSummary}</p>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Split: Enrolled Roster & Attendance Log */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Roster Table */}
        <div className="xl:col-span-5 bg-[#111827] border border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-100">
              Enrolled Roster ({roster.length})
            </span>
            <span className="text-[11px] text-slate-400">Click Check-In or Edit profile</span>
          </div>
          <input
            ref={editPortraitInputRef}
            type="file"
            accept="image/*"
            onChange={handleEditPortraitUpload}
            className="hidden"
          />
          <div className="divide-y divide-slate-800/70">
            {roster.map((person) =>
              editingPersonId === person.id ? (
                <form
                  key={person.id}
                  onSubmit={handleSaveEditPerson}
                  className="p-4 bg-[#0B0F17]/90 space-y-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sky-300">
                      Edit Profile · {person.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPersonId(null);
                        if (liveCameraTarget === 'edit') setLiveCameraTarget(null);
                        if (snapshotEditorTarget === 'edit') setSnapshotEditorTarget(null);
                      }}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Full Name</label>
                      <input
                        type="text"
                        required
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Employee ID</label>
                      <input
                        type="text"
                        required
                        value={editEmployeeId}
                        onChange={(e) => setEditEmployeeId(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#111827] border border-slate-700 rounded text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Department</label>
                      <input
                        type="text"
                        value={editDepartment}
                        onChange={(e) => setEditDepartment(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Role</label>
                      <input
                        type="text"
                        value={editRole}
                        onChange={(e) => setEditRole(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-slate-400 mb-1">Access Status</label>
                      <select
                        value={editStatus}
                        onChange={(e) => setEditStatus(e.target.value as RosterPerson['status'])}
                        className="w-full px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                      >
                        <option value="authorized">Authorized Staff</option>
                        <option value="vip">VIP / Executive</option>
                        <option value="restricted">Restricted / Watchlist</option>
                      </select>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => editPortraitInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] text-slate-200 bg-[#111827] border border-slate-700 hover:bg-slate-800 rounded cursor-pointer"
                      >
                        <Upload className="w-3 h-3" />
                        {editPhotoBase64 ? 'Change Photo' : 'Upload Photo'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenLiveCamera('edit')}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] text-sky-200 bg-[#111827] border border-slate-700 hover:bg-slate-800 rounded cursor-pointer"
                      >
                        <Video className="w-3 h-3 text-sky-400" />
                        {liveCameraTarget === 'edit' ? 'Close Camera' : 'Camera Snapshot'}
                      </button>
                      {editPhotoBase64 && (
                        <>
                          <img
                            src={editPhotoBase64}
                            alt="Edited face preview"
                            className="w-7 h-7 rounded object-cover border border-slate-700"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setSnapshotEditorTarget((t) => (t === 'edit' ? null : 'edit'))
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-sky-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            Edit
                          </button>
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPersonId(null);
                          if (liveCameraTarget === 'edit') setLiveCameraTarget(null);
                          if (snapshotEditorTarget === 'edit') setSnapshotEditorTarget(null);
                        }}
                        className="px-2.5 py-1 text-[11px] text-slate-300 hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={editSaving}
                        className="px-3 py-1 text-[11px] font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded cursor-pointer disabled:opacity-60"
                      >
                        {editSaving ? 'Saving...' : 'Save Changes'}
                      </button>
                    </div>
                  </div>
                  {renderLiveCameraPanel('edit')}
                  {editPhotoBase64 && renderSnapshotEditor('edit')}
                </form>
              ) : (
                <div
                  key={person.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {person.photoBase64 ? (
                      <img
                        src={person.photoBase64}
                        alt={person.name}
                        className="w-9 h-9 rounded object-cover border border-slate-700 shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-400 font-mono text-[11px] shrink-0">
                        {person.name
                          .split(' ')
                          .map((n) => n[0])
                          .join('')
                          .slice(0, 2)
                          .toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="font-medium text-slate-100 truncate">
                        {person.name}{' '}
                        <span className="text-slate-500 font-mono">({person.employeeId})</span>
                      </div>
                      <div className="text-slate-400 truncate">
                        {person.department} · {person.role} ·{' '}
                        <span
                          className={
                            person.status === 'restricted'
                              ? 'text-red-400'
                              : person.status === 'vip'
                              ? 'text-sky-400'
                              : 'text-emerald-400'
                          }
                        >
                          {person.status}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      aria-label={`Say ${person.name} aloud`}
                      onClick={() => {
                        unlockHumanVoiceAudio();
                        void speakPersonNameHumanWay(person.name, person.status, { force: true });
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-emerald-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                      title="Say name in human voice"
                    >
                      <Volume2 className="w-3 h-3" />
                      Say Name
                    </button>
                    <button
                      type="button"
                      onClick={() => handleManualCheckIn(person.id)}
                      className="px-2.5 py-1 text-[11px] font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                    >
                      Check-In
                    </button>
                    <button
                      type="button"
                      aria-label={`Edit ${person.name}`}
                      onClick={() => handleStartEditPerson(person)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-sky-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      Edit
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${person.name}`}
                      onClick={() => handleDeletePerson(person.id)}
                      className="p-1.5 text-slate-500 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ),
            )}
          </div>
        </div>

        {/* Attendance Log Table */}
        <div className="xl:col-span-7 bg-[#111827] border border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-100">
              Face Attendance Log ({attendance.length})
            </span>
            <div className="flex items-center gap-2">
              {attendance.length > 0 && !editingAttendanceId && (
                <button
                  type="button"
                  onClick={() => handleStartEditAttendance(attendance[0])}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-sky-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                >
                  <Pencil className="w-3 h-3" />
                  Edit Latest
                </button>
              )}
              <button
                type="button"
                disabled={attendance.length === 0}
                onClick={handleExportAttendanceCsv}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer disabled:opacity-40"
              >
                <Download className="w-3 h-3" /> Export CSV
              </button>
              <button
                type="button"
                disabled={attendance.length === 0}
                onClick={handleClearAttendance}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-300 bg-slate-800 hover:text-red-300 rounded cursor-pointer disabled:opacity-40"
              >
                Clear
              </button>
            </div>
          </div>

          {editingAttendanceId && (
            <form
              onSubmit={handleSaveEditAttendance}
              className="p-4 bg-[#0B0F17] border-b border-slate-800 space-y-3 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sky-300">
                  Edit Attendance Record
                </span>
                <button
                  type="button"
                  onClick={() => setEditingAttendanceId(null)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Employee Name</label>
                  <input
                    type="text"
                    required
                    value={editAttName}
                    onChange={(e) => setEditAttName(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Employee ID</label>
                  <input
                    type="text"
                    required
                    value={editAttEmployeeId}
                    onChange={(e) => setEditAttEmployeeId(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#111827] border border-slate-700 rounded text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Department</label>
                  <input
                    type="text"
                    value={editAttDepartment}
                    onChange={(e) => setEditAttDepartment(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Camera</label>
                  <input
                    type="text"
                    value={editAttStreamName}
                    onChange={(e) => setEditAttStreamName(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Status</label>
                  <select
                    value={editAttStatus}
                    onChange={(e) =>
                      setEditAttStatus(e.target.value as AttendanceRecord['status'])
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                  >
                    <option value="checked_in">Checked In</option>
                    <option value="flagged">Flagged</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Match (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={editAttConfidence}
                    onChange={(e) => setEditAttConfidence(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#111827] border border-slate-700 rounded text-slate-100"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingAttendanceId(null)}
                  className="px-3 py-1.5 text-[11px] text-slate-300 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editAttSaving}
                  className="px-3.5 py-1.5 text-[11px] font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded cursor-pointer disabled:opacity-60"
                >
                  {editAttSaving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          )}

          {attendance.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              No attendance check-ins recorded yet. Open Live Camera to take a snapshot, upload a gate frame, or trigger a manual check-in.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2.5 px-4 font-medium">Time</th>
                    <th className="py-2.5 px-4 font-medium">Employee</th>
                    <th className="py-2.5 px-4 font-medium">Department</th>
                    <th className="py-2.5 px-4 font-medium">Camera</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium text-right">Match</th>
                    <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {attendance.map((rec) => (
                    <tr
                      key={rec.id}
                      className={`hover:bg-slate-800/30 ${
                        editingAttendanceId === rec.id ? 'bg-sky-950/25' : ''
                      }`}
                    >
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                        {new Date(rec.timestamp).toLocaleTimeString([], {
                          hour12: false,
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-100 whitespace-nowrap">
                        {rec.name}{' '}
                        <span className="text-slate-500 font-mono">{rec.employeeId}</span>
                      </td>
                      <td className="py-2.5 px-4 text-slate-300">{rec.department}</td>
                      <td className="py-2.5 px-4 text-slate-300 whitespace-nowrap">
                        {rec.streamName}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        {rec.status === 'flagged' ? (
                          <span className="inline-flex items-center gap-1 text-red-400 font-medium">
                            <ShieldAlert className="w-3.5 h-3.5" /> Flagged
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Checked In
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-200">
                        {(rec.confidence * 100).toFixed(0)}%
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            aria-label={`Edit attendance ${rec.name}`}
                            onClick={() => handleStartEditAttendance(rec)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-sky-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete attendance ${rec.name}`}
                            onClick={() => void handleDeleteAttendanceRecord(rec.id)}
                            className="p-1 text-slate-500 hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

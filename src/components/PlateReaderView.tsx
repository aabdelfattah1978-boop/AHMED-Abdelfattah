import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Car,
  CheckCircle2,
  Download,
  Pencil,
  Plus,
  ScanSearch,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AnprScanResponse,
  CameraStream,
  PlateReadRecord,
  RegisteredPlate,
} from '../types';
import { fetchJson } from '../utils/api';

interface PlateReaderViewProps {
  plates: RegisteredPlate[];
  plateReads: PlateReadRecord[];
  streams: CameraStream[];
  onRefreshPlates: () => Promise<void>;
  onRefreshEvents: () => Promise<void>;
}

const STATUS_BADGE: Record<PlateReadRecord['status'], string> = {
  authorized: 'bg-emerald-950/50 border-emerald-700/60 text-emerald-300',
  vip: 'bg-sky-950/50 border-sky-700/60 text-sky-300',
  unknown: 'bg-amber-950/50 border-amber-700/60 text-amber-300',
  blocked: 'bg-red-950/50 border-red-700/60 text-red-300',
};

export function PlateReaderView({
  plates,
  plateReads,
  streams,
  onRefreshPlates,
  onRefreshEvents,
}: PlateReaderViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Scanner state
  const [scanImageUrl, setScanImageUrl] = useState<string>(
    streams[0]?.imageUrl || '',
  );
  const [scanStreamId, setScanStreamId] = useState<string>(
    streams[0]?.id || 'anpr-upload',
  );
  const [scanBusy, setScanBusy] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<AnprScanResponse | null>(null);

  // Plate registration form
  const [plateNumber, setPlateNumber] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [vehicleModel, setVehicleModel] = useState('');
  const [department, setDepartment] = useState('Fleet & Logistics');
  const [region, setRegion] = useState('');
  const [regStatus, setRegStatus] =
    useState<RegisteredPlate['status']>('authorized');
  const [regBusy, setRegBusy] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);

  // Plate inline edit state
  const [editingPlateId, setEditingPlateId] = useState<string | null>(null);
  const [editPlateNumber, setEditPlateNumber] = useState('');
  const [editOwnerName, setEditOwnerName] = useState('');
  const [editVehicleModel, setEditVehicleModel] = useState('');
  const [editDepartment, setEditDepartment] = useState('');
  const [editRegion, setEditRegion] = useState('');
  const [editStatus, setEditStatus] =
    useState<RegisteredPlate['status']>('authorized');
  const [editSaving, setEditSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Log filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'all' | PlateReadRecord['status']
  >('all');

  const stats = useMemo(() => {
    return {
      totalReads: plateReads.length,
      authorizedOrVip: plateReads.filter(
        (r) => r.status === 'authorized' || r.status === 'vip',
      ).length,
      unknown: plateReads.filter((r) => r.status === 'unknown').length,
      blocked: plateReads.filter((r) => r.status === 'blocked').length,
    };
  }, [plateReads]);

  const filteredReads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return plateReads.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.plateNumber.toLowerCase().includes(q) ||
        r.normalizedPlate.toLowerCase().includes(q) ||
        (r.matchedOwner ?? '').toLowerCase().includes(q) ||
        (r.matchedVehicleModel ?? '').toLowerCase().includes(q) ||
        r.vehicleType.toLowerCase().includes(q) ||
        r.streamName.toLowerCase().includes(q)
      );
    });
  }, [plateReads, searchQuery, statusFilter]);

  const handleUploadCarPhoto = (file: File | undefined) => {
    if (!file) return;
    setScanError(null);
    setScanResult(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setScanImageUrl(reader.result);
        setScanStreamId('anpr-upload');
      }
    };
    reader.readAsDataURL(file);
  };

  const toJpegBase64 = async (src: string): Promise<string> => {
    if (src.startsWith('data:image/')) return src;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Unable to load camera frame image.'));
      img.src = src;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 1280;
    canvas.height = img.naturalHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.9);
  };

  const handleRunPlateScan = async () => {
    if (!scanImageUrl) {
      setScanError('Upload a car photo or select a camera snapshot first.');
      return;
    }
    setScanBusy(true);
    setScanError(null);
    try {
      const dataUrl = await toJpegBase64(scanImageUrl);
      const res = await fetchJson<AnprScanResponse>('/api/v1/anpr/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType: 'image/jpeg',
          streamId: scanStreamId,
        }),
      });
      setScanResult(res);
      await Promise.all([onRefreshPlates(), onRefreshEvents()]);
    } catch (err: unknown) {
      setScanError(
        err instanceof Error ? err.message : 'License plate recognition failed.',
      );
    } finally {
      setScanBusy(false);
    }
  };

  const handleRegisterPlate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plateNumber.trim() || !ownerName.trim()) {
      setRegError('Plate number and owner/driver name are required.');
      return;
    }
    setRegBusy(true);
    setRegError(null);
    try {
      await fetchJson('/api/v1/plates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plateNumber: plateNumber.trim(),
          ownerName: ownerName.trim(),
          vehicleModel: vehicleModel.trim() || 'Passenger Vehicle',
          department: department.trim() || 'Operations',
          region: region.trim() || undefined,
          status: regStatus,
        }),
      });
      setPlateNumber('');
      setOwnerName('');
      setVehicleModel('');
      setRegion('');
      await onRefreshPlates();
    } catch (err: unknown) {
      setRegError(
        err instanceof Error ? err.message : 'Failed to register plate.',
      );
    } finally {
      setRegBusy(false);
    }
  };

  const handleQuickRegister = async (
    read: PlateReadRecord,
    targetStatus: RegisteredPlate['status'],
  ) => {
    setActionError(null);
    try {
      await fetchJson('/api/v1/plates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plateNumber: read.plateNumber,
          ownerName:
            targetStatus === 'blocked' ? 'Watchlist Vehicle' : 'Gate Visitor / Fleet',
          vehicleModel: `${read.vehicleColor ? `${read.vehicleColor} ` : ''}${read.vehicleType}`,
          department: targetStatus === 'blocked' ? 'Security Watchlist' : 'Gate Access',
          region: read.region,
          status: targetStatus,
        }),
      });
      await onRefreshPlates();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Failed to register plate.');
    }
  };

  const handleCyclePlateStatus = async (plate: RegisteredPlate) => {
    setActionError(null);
    try {
      const order: RegisteredPlate['status'][] = ['authorized', 'vip', 'blocked'];
      const next = order[(order.indexOf(plate.status) + 1) % order.length];
      await fetchJson(`/api/v1/plates/${encodeURIComponent(plate.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: next }),
      });
      await onRefreshPlates();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Failed to update plate status.');
    }
  };

  const handleDeletePlate = async (id: string) => {
    setActionError(null);
    try {
      await fetchJson(`/api/v1/plates/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (editingPlateId === id) setEditingPlateId(null);
      await onRefreshPlates();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete registered plate.');
    }
  };

  const handleStartEditPlate = (plate: RegisteredPlate) => {
    setEditingPlateId(plate.id);
    setEditPlateNumber(plate.plateNumber);
    setEditOwnerName(plate.ownerName);
    setEditVehicleModel(plate.vehicleModel);
    setEditDepartment(plate.department);
    setEditRegion(plate.region ?? '');
    setEditStatus(plate.status);
    setRegError(null);
  };

  const handleSaveEditPlate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlateId || !editPlateNumber.trim() || !editOwnerName.trim()) {
      setRegError('Plate number and owner/driver name are required.');
      return;
    }
    setEditSaving(true);
    setRegError(null);
    try {
      await fetchJson(`/api/v1/plates/${encodeURIComponent(editingPlateId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plateNumber: editPlateNumber.trim(),
          ownerName: editOwnerName.trim(),
          vehicleModel: editVehicleModel.trim() || 'Passenger Vehicle',
          department: editDepartment.trim() || 'Operations',
          region: editRegion.trim(),
          status: editStatus,
        }),
      });
      setEditingPlateId(null);
      await onRefreshPlates();
    } catch (err: unknown) {
      setRegError(err instanceof Error ? err.message : 'Failed to update vehicle plate.');
    } finally {
      setEditSaving(false);
    }
  };

  const handleClearPlateLog = async () => {
    setActionError(null);
    try {
      await fetchJson('/api/v1/plate-reads', { method: 'DELETE' });
      await onRefreshPlates();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Failed to clear plate read log.');
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Timestamp',
      'Plate Number',
      'Vehicle Type',
      'Color',
      'Region',
      'Status',
      'Matched Owner',
      'Camera',
      'Confidence',
    ];
    const rows = filteredReads.map((r) => [
      r.timestamp,
      r.plateNumber,
      r.vehicleType,
      r.vehicleColor ?? '',
      r.region ?? '',
      r.status,
      r.matchedOwner ?? '',
      r.streamName,
      (r.confidence * 100).toFixed(1) + '%',
    ]);
    const csv = [headers, ...rows]
      .map((line) =>
        line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','),
      )
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sentinelvision-anpr-plates-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {actionError && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 text-xs text-red-200 bg-red-950/40 border border-red-800/60 rounded-md">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-red-300 hover:text-white underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111827] border border-slate-800 rounded-lg p-4">
          <div className="text-xs text-slate-400">Total Plate Reads</div>
          <div className="text-2xl font-semibold font-mono text-slate-100 tabular-nums mt-1">
            {stats.totalReads}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {plates.length} registered in plate registry
          </div>
        </div>
        <div className="bg-[#111827] border border-emerald-900/50 rounded-lg p-4">
          <div className="text-xs text-emerald-300/80">Authorized / VIP</div>
          <div className="text-2xl font-semibold font-mono text-emerald-400 tabular-nums mt-1">
            {stats.authorizedOrVip}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Verified fleet &amp; permit vehicles
          </div>
        </div>
        <div className="bg-[#111827] border border-amber-900/50 rounded-lg p-4">
          <div className="text-xs text-amber-300/80">Unregistered Vehicles</div>
          <div className="text-2xl font-semibold font-mono text-amber-300 tabular-nums mt-1">
            {stats.unknown}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Flagged as unknown visitor plates
          </div>
        </div>
        <div className="bg-[#111827] border border-red-900/50 rounded-lg p-4">
          <div className="text-xs text-red-300/80">Blocked Watchlist Hits</div>
          <div className="text-2xl font-semibold font-mono text-red-400 tabular-nums mt-1">
            {stats.blocked}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Immediate gate alert severity
          </div>
        </div>
      </div>

      {/* Scanner & Vehicle Registry Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* ANPR Frame / Car Photo Plate Scanner */}
        <section className="xl:col-span-7 bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
                <Car className="w-4 h-4 text-sky-400" />
                AI License Plate Reader (ANPR)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Upload a car photo or select a camera frame to extract Latin or Arabic license plates and match gate permits.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleUploadCarPhoto(e.target.files?.[0])}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#0B0F17] border border-slate-700 hover:bg-slate-800 rounded-md cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-sky-400" />
                Upload Car Photo
              </button>
              <button
                type="button"
                disabled={scanBusy || !scanImageUrl}
                onClick={handleRunPlateScan}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md cursor-pointer disabled:opacity-50"
              >
                <ScanSearch className="w-3.5 h-3.5" />
                {scanBusy ? 'Reading Plate...' : 'Read License Plate'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-400 flex items-center gap-1">
              <Camera className="w-3.5 h-3.5" />
              Camera Snapshot:
            </span>
            {streams
              .filter((s) => Boolean(s.imageUrl))
              .map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setScanImageUrl(s.imageUrl || '');
                    setScanStreamId(s.id);
                    setScanResult(null);
                    setScanError(null);
                  }}
                  className={`px-2.5 py-1 rounded border cursor-pointer ${
                    scanStreamId === s.id && scanImageUrl === s.imageUrl
                      ? 'bg-slate-800 border-sky-500/60 text-white font-medium'
                      : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {s.name}
                </button>
              ))}
          </div>

          <div className="relative bg-[#0B0F17] border border-slate-800 rounded-md overflow-hidden aspect-video flex items-center justify-center">
            {scanImageUrl ? (
              <>
                <img
                  src={scanImageUrl}
                  alt="Vehicle ANPR scan target"
                  className="w-full h-full object-contain"
                />
                {scanResult?.plateReads.map((read) => {
                  if (!read.bbox) return null;
                  const [ymin, xmin, ymax, xmax] = read.bbox;
                  const top = `${ymin * 100}%`;
                  const left = `${xmin * 100}%`;
                  const height = `${Math.max(4, (ymax - ymin) * 100)}%`;
                  const width = `${Math.max(6, (xmax - xmin) * 100)}%`;
                  const borderColor =
                    read.status === 'blocked'
                      ? 'border-red-500 bg-red-500/15'
                      : read.status === 'unknown'
                      ? 'border-amber-400 bg-amber-400/15'
                      : 'border-emerald-400 bg-emerald-400/15';
                  return (
                    <div
                      key={read.id}
                      style={{ top, left, width, height }}
                      className={`absolute border-2 pointer-events-none ${borderColor}`}
                    >
                      <span className="absolute -top-6 left-0 px-1.5 py-0.5 text-[11px] font-mono font-semibold bg-slate-950/90 text-white border border-slate-700 whitespace-nowrap">
                        {read.plateNumber} · {Math.round(read.confidence * 100)}%
                      </span>
                    </div>
                  );
                })}
              </>
            ) : (
              <div className="text-center p-6 text-xs text-slate-500">
                Upload a car image or pick a camera snapshot above to extract license plates.
              </div>
            )}
          </div>

          {scanError && (
            <div className="px-3.5 py-2.5 bg-red-950/35 border border-red-800/60 rounded text-xs text-red-200">
              {scanError}
            </div>
          )}

          {scanResult && (
            <div className="p-3.5 bg-[#0B0F17] border border-slate-800 rounded-md space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-200 font-medium">
                  {scanResult.sceneSummary}
                </span>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {scanResult.model} · {scanResult.inferenceMs} ms
                </span>
              </div>

              {scanResult.plateReads.length === 0 ? (
                <div className="text-xs text-slate-400">
                  No readable license plate detected in this frame. Try a closer or clearer front/rear vehicle view.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {scanResult.plateReads.map((read) => (
                    <div
                      key={read.id}
                      className="p-3 bg-[#111827] border border-slate-700/80 rounded flex items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2.5 py-0.5 font-mono text-sm font-bold tracking-wider bg-slate-950 text-white border border-slate-600 rounded">
                            {read.plateNumber}
                          </span>
                          <span
                            className={`px-2 py-0.5 font-mono text-[10px] font-semibold rounded border ${STATUS_BADGE[read.status]}`}
                          >
                            {read.status.toUpperCase()}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {read.vehicleColor ? `${read.vehicleColor} ` : ''}
                          {read.vehicleType}
                          {read.region ? ` · ${read.region}` : ''} ·{' '}
                          <span className="font-mono tabular-nums">
                            {Math.round(read.confidence * 100)}%
                          </span>
                        </div>
                        {read.matchedOwner && (
                          <div className="text-[11px] text-emerald-300">
                            {read.matchedOwner} ({read.matchedVehicleModel})
                          </div>
                        )}
                      </div>
                      {read.status === 'unknown' && (
                        <button
                          type="button"
                          onClick={() => {
                            setPlateNumber(read.plateNumber);
                            setVehicleModel(
                              `${read.vehicleColor ? `${read.vehicleColor} ` : ''}${read.vehicleType}`,
                            );
                            setRegion(read.region ?? '');
                          }}
                          className="px-2 py-1 text-[11px] font-medium text-sky-200 bg-sky-950/60 border border-sky-700/60 hover:bg-sky-900/60 rounded cursor-pointer shrink-0"
                        >
                          Register
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Vehicle Plate Registry (Whitelist & Watchlist) */}
        <section className="xl:col-span-5 bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4 flex flex-col">
          <div>
            <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              Vehicle Plate Whitelist &amp; Watchlist
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Register authorized company cars, VIP plates, or blocked watchlist vehicles for automatic gate verification.
            </p>
          </div>

          <form onSubmit={handleRegisterPlate} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Plate Number
              </label>
              <input
                type="text"
                required
                placeholder="e.g. ABC-4821 or د د و 877"
                value={plateNumber}
                onChange={(e) => setPlateNumber(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Owner / Driver Name
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Fleet Unit 09"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Vehicle Make &amp; Color
              </label>
              <input
                type="text"
                placeholder="e.g. White Sedan"
                value={vehicleModel}
                onChange={(e) => setVehicleModel(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Gate Access Status
              </label>
              <select
                value={regStatus}
                onChange={(e) =>
                  setRegStatus(e.target.value as RegisteredPlate['status'])
                }
                className="w-full px-3 py-1.5 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100"
              >
                <option value="authorized">Authorized (Nominal)</option>
                <option value="vip">VIP Access (Nominal)</option>
                <option value="blocked">Blocked Watchlist (Alert)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Department
              </label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Region (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. Egypt, EU, US"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100"
              />
            </div>
            <div className="sm:col-span-2 flex items-center justify-between gap-2 pt-1">
              {regError ? (
                <span className="text-[11px] text-red-300">{regError}</span>
              ) : (
                <span className="text-[11px] text-slate-500">
                  Whitespace &amp; hyphens are normalized during gate matching.
                </span>
              )}
              <button
                type="submit"
                disabled={regBusy}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded cursor-pointer disabled:opacity-60 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                {regBusy ? 'Saving...' : 'Add Vehicle Plate'}
              </button>
            </div>
          </form>

          <div className="flex-1 overflow-y-auto max-h-80 divide-y divide-slate-800/70 border-t border-slate-800 pt-2">
            {plates.map((p) =>
              editingPlateId === p.id ? (
                <form
                  key={p.id}
                  onSubmit={handleSaveEditPlate}
                  className="p-3 bg-[#0B0F17] rounded-md border border-slate-700 my-1 space-y-2.5 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sky-300">
                      Edit Vehicle · {p.plateNumber}
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditingPlateId(null)}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      placeholder="Plate Number"
                      value={editPlateNumber}
                      onChange={(e) => setEditPlateNumber(e.target.value)}
                      className="px-2.5 py-1.5 text-xs font-mono bg-[#111827] border border-slate-700 rounded text-slate-100"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Owner / Driver"
                      value={editOwnerName}
                      onChange={(e) => setEditOwnerName(e.target.value)}
                      className="px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                    />
                    <input
                      type="text"
                      placeholder="Vehicle Make & Color"
                      value={editVehicleModel}
                      onChange={(e) => setEditVehicleModel(e.target.value)}
                      className="px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                    />
                    <select
                      value={editStatus}
                      onChange={(e) =>
                        setEditStatus(e.target.value as RegisteredPlate['status'])
                      }
                      className="px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                    >
                      <option value="authorized">Authorized</option>
                      <option value="vip">VIP Access</option>
                      <option value="blocked">Blocked Watchlist</option>
                    </select>
                    <input
                      type="text"
                      placeholder="Department"
                      value={editDepartment}
                      onChange={(e) => setEditDepartment(e.target.value)}
                      className="px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                    />
                    <input
                      type="text"
                      placeholder="Region"
                      value={editRegion}
                      onChange={(e) => setEditRegion(e.target.value)}
                      className="px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingPlateId(null)}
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
                </form>
              ) : (
                <div
                  key={p.id}
                  className="py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 font-mono font-bold bg-[#0B0F17] border border-slate-700 text-slate-100 rounded">
                        {p.plateNumber}
                      </span>
                      <span className="font-medium text-slate-200 truncate">
                        {p.ownerName}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                      {p.vehicleModel} · {p.department}
                      {p.region ? ` · ${p.region}` : ''}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      title="Click to cycle gate status"
                      onClick={() => void handleCyclePlateStatus(p)}
                      className={`px-2 py-0.5 font-mono text-[10px] font-semibold rounded border cursor-pointer ${STATUS_BADGE[p.status]}`}
                    >
                      {p.status.toUpperCase()}
                    </button>
                    <button
                      type="button"
                      aria-label={`Edit plate ${p.plateNumber}`}
                      onClick={() => handleStartEditPlate(p)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-sky-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      Edit
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove plate ${p.plateNumber}`}
                      onClick={() => void handleDeletePlate(p.id)}
                      className="p-1 text-slate-400 hover:text-red-400 rounded cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ),
            )}
          </div>
        </section>
      </div>

      {/* Consolidated Plate Detection Log */}
      <section className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              License Plate Recognition Log ({filteredReads.length})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Real-time ANPR reads from live vision scans, mobile cameras, and uploaded vehicle snapshots.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search plate, owner, gate..."
                className="pl-8 pr-3 py-1.5 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(
                  e.target.value as 'all' | PlateReadRecord['status'],
                )
              }
              className="px-2.5 py-1.5 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100"
            >
              <option value="all">All Statuses</option>
              <option value="authorized">Authorized</option>
              <option value="vip">VIP</option>
              <option value="unknown">Unknown</option>
              <option value="blocked">Blocked</option>
            </select>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#0B0F17] border border-slate-700 hover:bg-slate-800 rounded cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => void handleClearPlateLog()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-300 bg-red-950/40 border border-red-800/60 hover:bg-red-900/50 rounded cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Log
            </button>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-800 rounded-md">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0B0F17] text-slate-400">
                <th className="py-2.5 px-3 font-medium">Time</th>
                <th className="py-2.5 px-3 font-medium">Plate Number</th>
                <th className="py-2.5 px-3 font-medium">Vehicle</th>
                <th className="py-2.5 px-3 font-medium">Camera / Source</th>
                <th className="py-2.5 px-3 font-medium">Matched Registry</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
                <th className="py-2.5 px-3 font-medium text-right">Conf</th>
                <th className="py-2.5 px-3 font-medium text-right">Quick Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredReads.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-slate-500">
                    No license plate reads match the current filter.
                  </td>
                </tr>
              ) : (
                filteredReads.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                      {new Date(row.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="px-2.5 py-0.5 font-mono font-bold tracking-wider bg-[#0B0F17] border border-slate-600 text-white rounded">
                        {row.plateNumber}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-300 capitalize">
                      {row.vehicleColor ? `${row.vehicleColor} ` : ''}
                      {row.vehicleType}
                      {row.region ? (
                        <span className="text-slate-500"> · {row.region}</span>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-3 text-slate-300">{row.streamName}</td>
                    <td className="py-2.5 px-3 text-slate-300">
                      {row.matchedOwner ? (
                        <div>
                          <div className="text-slate-100 font-medium">
                            {row.matchedOwner}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {row.matchedVehicleModel}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-500">Not in registry</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 font-mono text-[10px] font-semibold rounded border ${STATUS_BADGE[row.status]}`}
                      >
                        {row.status === 'blocked' ? (
                          <ShieldAlert className="w-3 h-3" />
                        ) : row.status === 'unknown' ? (
                          <AlertTriangle className="w-3 h-3" />
                        ) : (
                          <CheckCircle2 className="w-3 h-3" />
                        )}
                        {row.status.toUpperCase()}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-300 text-right tabular-nums">
                      {Math.round(row.confidence * 100)}%
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {row.status === 'unknown' ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleQuickRegister(row, 'authorized')}
                            className="px-2 py-1 text-[11px] font-medium text-emerald-200 bg-emerald-950/60 border border-emerald-700/60 hover:bg-emerald-900/60 rounded cursor-pointer"
                          >
                            Whitelist
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleQuickRegister(row, 'blocked')}
                            className="px-2 py-1 text-[11px] font-medium text-red-200 bg-red-950/60 border border-red-700/60 hover:bg-red-900/60 rounded cursor-pointer"
                          >
                            Block
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-500">Matched</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

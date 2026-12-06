import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Camera,
  Download,
  FileText,
  Flame,
  HardHat,
  Mail,
  ShieldAlert,
  Users,
} from 'lucide-react';
import type { AttendanceRecord, CameraStream, DetectionEvent, EventCategory } from '../types';
import { exportIncidentAnalyticsPdf } from '../utils/pdfReport';

interface AnalyticsViewProps {
  events: DetectionEvent[];
  streams: CameraStream[];
  attendance: AttendanceRecord[];
  onOpenSystemReportModal?: () => void;
}

type RangeFilter = 'today' | '7d' | '30d';

const CATEGORY_META: Record<
  EventCategory,
  { label: string; color: string; barClass: string }
> = {
  fire_smoke: { label: 'Fire & Smoke', color: '#EA580C', barClass: 'bg-orange-600' },
  hse_ppe: { label: 'HSE PPE', color: '#F59E0B', barClass: 'bg-amber-500' },
  smoking: { label: 'Smoking', color: '#EF4444', barClass: 'bg-red-500' },
  intrusion: { label: 'Zone Intrusion', color: '#DC2626', barClass: 'bg-rose-600' },
  motion: { label: 'Motion', color: '#0EA5E9', barClass: 'bg-sky-500' },
  face_attendance: { label: 'Face Attendance', color: '#10B981', barClass: 'bg-emerald-500' },
  anpr: { label: 'Plate Reader', color: '#8B5CF6', barClass: 'bg-violet-500' },
  accident: { label: 'Accident Alert', color: '#F43F5E', barClass: 'bg-rose-500' },
};

export function AnalyticsView({
  events,
  streams,
  attendance,
  onOpenSystemReportModal,
}: AnalyticsViewProps) {
  const [range, setRange] = useState<RangeFilter>('today');
  const [cameraFilter, setCameraFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | EventCategory>('all');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const filteredEvents = useMemo(() => {
    const now = Date.now();
    const maxAgeMs =
      range === 'today'
        ? 24 * 60 * 60 * 1000
        : range === '7d'
        ? 7 * 24 * 60 * 60 * 1000
        : 30 * 24 * 60 * 60 * 1000;

    return events.filter((e) => {
      const ts = new Date(e.timestamp).getTime();
      if (Number.isFinite(ts) && now - ts > maxAgeMs) return false;
      if (cameraFilter !== 'all' && e.streamId !== cameraFilter) return false;
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
      return true;
    });
  }, [events, range, cameraFilter, categoryFilter]);

  const metrics = useMemo(() => {
    const criticalCount = filteredEvents.filter((e) => e.severity === 'alert').length;
    const warningCount = filteredEvents.filter((e) => e.severity === 'warning').length;
    const activeCameras = streams.filter((s) => s.enabled).length;

    const labelCounts = new Map<string, number>();
    for (const evt of filteredEvents) {
      labelCounts.set(evt.label, (labelCounts.get(evt.label) ?? 0) + 1);
    }
    let topDetection = 'None';
    let topCount = 0;
    for (const [label, cnt] of labelCounts.entries()) {
      if (cnt > topCount) {
        topDetection = label;
        topCount = cnt;
      }
    }

    const uniquePeople = new Set(attendance.map((a) => a.employeeId)).size;
    return {
      total: filteredEvents.length,
      criticalCount,
      warningCount,
      activeCameras,
      topDetection,
      topCount,
      uniquePeople,
    };
  }, [filteredEvents, streams, attendance]);

  // Bucket events into 12 chronological slots for the Events Over Time chart
  const timeSeries = useMemo(() => {
    const buckets = 12;
    const now = Date.now();
    const spanMs =
      range === 'today'
        ? 60 * 60 * 1000 * 6 // last 6 hours in 30-min buckets
        : range === '7d'
        ? 7 * 24 * 60 * 60 * 1000
        : 30 * 24 * 60 * 60 * 1000;
    const start = now - spanMs;
    const step = spanMs / buckets;

    const data = Array.from({ length: buckets }, (_, idx) => {
      const bStart = start + idx * step;
      const d = new Date(bStart);
      const label =
        range === 'today'
          ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
          : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
      return { label, total: 0, alerts: 0 };
    });

    for (const evt of filteredEvents) {
      const ts = new Date(evt.timestamp).getTime();
      if (!Number.isFinite(ts)) continue;
      const rawIdx = Math.floor((ts - start) / step);
      const clampedIdx = Math.max(0, Math.min(buckets - 1, rawIdx));
      data[clampedIdx].total += 1;
      if (evt.severity === 'alert' || evt.severity === 'warning') {
        data[clampedIdx].alerts += 1;
      }
    }
    return data;
  }, [filteredEvents, range]);

  const categoryBreakdown = useMemo(() => {
    const map = new Map<EventCategory, number>([
      ['fire_smoke', 0],
      ['hse_ppe', 0],
      ['smoking', 0],
      ['intrusion', 0],
      ['motion', 0],
      ['face_attendance', 0],
      ['anpr', 0],
      ['accident', 0],
    ]);
    for (const evt of filteredEvents) {
      map.set(evt.category, (map.get(evt.category) ?? 0) + 1);
    }
    const maxVal = Math.max(1, ...Array.from(map.values()));
    return (Object.keys(CATEGORY_META) as EventCategory[]).map((cat) => {
      const count = map.get(cat) ?? 0;
      return {
        category: cat,
        count,
        pct: Math.round((count / maxVal) * 100),
        ...CATEGORY_META[cat],
      };
    });
  }, [filteredEvents]);

  const cameraBreakdown = useMemo(() => {
    const map = new Map<string, { name: string; total: number; violations: number }>();
    for (const s of streams) {
      map.set(s.id, { name: s.name, total: 0, violations: 0 });
    }
    for (const evt of filteredEvents) {
      const cur = map.get(evt.streamId) ?? { name: evt.streamName, total: 0, violations: 0 };
      cur.total += 1;
      if (evt.severity !== 'nominal') cur.violations += 1;
      map.set(evt.streamId, cur);
    }
    return Array.from(map.entries())
      .map(([id, item]) => ({ id, ...item }))
      .sort((a, b) => b.total - a.total);
  }, [filteredEvents, streams]);

  const handleExportCsv = () => {
    const headers = ['id', 'timestamp', 'camera', 'category', 'label', 'severity', 'confidence', 'zone'];
    const rows = filteredEvents.map((e) => [
      e.id,
      e.timestamp,
      `"${e.streamName.replace(/"/g, '""')}"`,
      e.category,
      e.label,
      e.severity,
      e.confidence.toFixed(2),
      `"${(e.zoneName ?? '').replace(/"/g, '""')}"`,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sentinelvision-analytics-${range}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportPdf = () => {
    const camLabel =
      cameraFilter === 'all'
        ? `All Cameras (${streams.length})`
        : streams.find((s) => s.id === cameraFilter)?.name ?? cameraFilter;
    const catLabel =
      categoryFilter === 'all'
        ? 'All AI Modules'
        : CATEGORY_META[categoryFilter]?.label ?? categoryFilter;
    const rangeLabel =
      range === 'today' ? 'Last 24 Hours' : range === '7d' ? 'Last 7 Days' : 'Last 30 Days';

    exportIncidentAnalyticsPdf({
      title: 'SentinelVision Analytics & Incident Report',
      scopeLabel: `${rangeLabel} · ${camLabel} · ${catLabel}`,
      events: filteredEvents,
      allEventsCount: events.length,
      streams,
      attendance,
      filename: `sentinelvision-analytics-${range}-${new Date().toISOString().slice(0, 10)}.pdf`,
    });
  };

  // SVG chart dimensions
  const W = 820;
  const H = 220;
  const padL = 36;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxY = Math.max(4, ...timeSeries.map((d) => d.total));

  const pointsTotal = timeSeries.map((d, idx) => {
    const x = padL + (idx / Math.max(1, timeSeries.length - 1)) * plotW;
    const y = padT + plotH - (d.total / maxY) * plotH;
    return { x, y, ...d };
  });

  const pointsAlerts = timeSeries.map((d, idx) => {
    const x = padL + (idx / Math.max(1, timeSeries.length - 1)) * plotW;
    const y = padT + plotH - (d.alerts / maxY) * plotH;
    return { x, y };
  });

  const linePath = pointsTotal.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${pointsTotal[pointsTotal.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)} L${pointsTotal[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} Z`;
  const alertLinePath = pointsAlerts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <div className="space-y-5">
      {/* Toolbar & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800/90">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex p-1 bg-[#111827] border border-slate-800 rounded-md">
            {(
              [
                { id: 'today', label: 'Today' },
                { id: '7d', label: '7 Days' },
                { id: '30d', label: '30 Days' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                  range === opt.id
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter analytics by camera"
            value={cameraFilter}
            onChange={(e) => setCameraFilter(e.target.value)}
            className="bg-[#111827] border border-slate-800 text-slate-200 text-xs rounded-md px-3 py-2 focus:outline-none"
          >
            <option value="all">All Cameras ({streams.length})</option>
            {streams.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter analytics by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | EventCategory)}
            className="bg-[#111827] border border-slate-800 text-slate-200 text-xs rounded-md px-3 py-2 focus:outline-none"
          >
            <option value="all">All AI Modules</option>
            <option value="fire_smoke">Fire &amp; Smoke</option>
            <option value="hse_ppe">HSE PPE</option>
            <option value="smoking">Smoking</option>
            <option value="intrusion">Zone Intrusion</option>
            <option value="motion">AI Motion</option>
            <option value="face_attendance">Face Attendance</option>
            <option value="anpr">Plate Reader (ANPR)</option>
            <option value="accident">Accident Alert</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredEvents.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#111827] border border-slate-800 hover:bg-slate-800 rounded-md cursor-pointer disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md cursor-pointer whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            Export Report
          </button>
          {onOpenSystemReportModal && (
            <button
              type="button"
              onClick={onOpenSystemReportModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-md cursor-pointer whitespace-nowrap"
            >
              <Mail className="w-3.5 h-3.5" />
              Email Report (Pic + DB)
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 bg-[#111827] border border-slate-800 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-800">
        <div className="px-5 py-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Events</span>
            <Activity className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-100 mt-1">
            {metrics.total}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Across filtered window</div>
        </div>

        <div className="px-5 py-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Critical / High</span>
            <ShieldAlert className="w-3.5 h-3.5 text-red-400" />
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-red-400 mt-1">
            {metrics.criticalCount}/{metrics.warningCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Alerts / PPE Warnings</div>
        </div>

        <div className="px-5 py-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Active Cameras</span>
            <Camera className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-100 mt-1">
            {metrics.activeCameras}/{streams.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Streaming &amp; NVR channels</div>
        </div>

        <div className="px-5 py-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Top Detection</span>
            <HardHat className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="text-base font-semibold font-mono text-slate-100 mt-1.5 truncate">
            {metrics.topDetection}
          </div>
          <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
            {metrics.topCount} occurrences
          </div>
        </div>

        <div className="px-5 py-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>People Checked In</span>
            <Users className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-emerald-400 mt-1">
            {metrics.uniquePeople}
          </div>
          <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
            {attendance.length} attendance logs
          </div>
        </div>
      </div>

      {/* Events Over Time SVG Chart */}
      <div className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">Events Over Time</h2>
            <p className="text-xs text-slate-400">
              All detected incidents vs. HSE PPE, smoking, and intrusion violations
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-sky-400 inline-block" /> Total Detections
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-red-400 inline-block" /> Violations
            </span>
          </div>
        </div>

        <div className="relative">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-56 overflow-visible select-none"
          >
            <defs>
              <linearGradient id="svEventsArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0EA5E9" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Horizontal grid lines */}
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const y = padT + plotH * (1 - t);
              const val = Math.round(maxY * t);
              return (
                <g key={t}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={W - padR}
                    y2={y}
                    stroke="#1E293B"
                    strokeDasharray={t === 0 ? undefined : '4 4'}
                  />
                  <text
                    x={padL - 8}
                    y={y + 4}
                    textAnchor="end"
                    className="fill-slate-500 text-[10px] font-mono"
                  >
                    {val}
                  </text>
                </g>
              );
            })}

            <path d={areaPath} fill="url(#svEventsArea)" />
            <path d={linePath} fill="none" stroke="#38BDF8" strokeWidth="2" />
            <path d={alertLinePath} fill="none" stroke="#F87171" strokeWidth="1.75" strokeDasharray="5 3" />

            {pointsTotal.map((pt, idx) => (
              <g key={pt.label + idx}>
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={hoverIdx === idx ? 5 : 3}
                  fill="#38BDF8"
                  className="transition-all"
                />
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={14}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoverIdx(idx)}
                  onMouseLeave={() => setHoverIdx(null)}
                />
                {(idx % 2 === 0 || idx === pointsTotal.length - 1) && (
                  <text
                    x={pt.x}
                    y={H - 6}
                    textAnchor="middle"
                    className="fill-slate-500 text-[10px] font-mono"
                  >
                    {pt.label}
                  </text>
                )}
              </g>
            ))}
          </svg>

          {hoverIdx !== null && pointsTotal[hoverIdx] && (
            <div className="mt-1 flex items-center justify-end gap-4 text-xs font-mono text-slate-300">
              <span>{pointsTotal[hoverIdx].label}</span>
              <span className="text-sky-400">{pointsTotal[hoverIdx].total} total</span>
              <span className="text-red-400">{pointsTotal[hoverIdx].alerts} violations</span>
            </div>
          )}
        </div>
      </div>

      {/* Category Breakdown & Per-Camera Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">Detection Module Breakdown</h3>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              {filteredEvents.length} events
            </span>
          </div>
          <div className="space-y-3">
            {categoryBreakdown.map((item) => (
              <div key={item.category} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-200 font-medium">{item.label}</span>
                  <span className="font-mono tabular-nums text-slate-300">{item.count}</span>
                </div>
                <div className="h-2 bg-[#0B0F17] rounded overflow-hidden">
                  <div
                    className={`h-full ${item.barClass} transition-all`}
                    style={{ width: `${item.count === 0 ? 0 : Math.max(4, item.pct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">Camera &amp; NVR Channel Activity</h3>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              {cameraBreakdown.length} channels
            </span>
          </div>
          <div className="divide-y divide-slate-800/70">
            {cameraBreakdown.map((cam) => (
              <div key={cam.id} className="py-2.5 flex items-center justify-between gap-4 text-xs">
                <div className="min-w-0">
                  <div className="font-medium text-slate-100 truncate">{cam.name}</div>
                  <div className="text-slate-500 font-mono">{cam.id}</div>
                </div>
                <div className="flex items-center gap-4 font-mono tabular-nums shrink-0">
                  <span className="text-slate-300">{cam.total} events</span>
                  <span
                    className={
                      cam.violations > 0
                        ? 'inline-flex items-center gap-1 text-red-400'
                        : 'text-emerald-400'
                    }
                  >
                    {cam.violations > 0 ? (
                      <>
                        <AlertTriangle className="w-3 h-3" /> {cam.violations} alerts
                      </>
                    ) : (
                      '0 alerts'
                    )}
                  </span>
                </div>
              </div>
            ))}
          </div>
          {metrics.criticalCount > 0 && (
            <div className="pt-2 border-t border-slate-800 flex items-center gap-2 text-xs text-amber-300">
              <Flame className="w-3.5 h-3.5 shrink-0" />
              <span>
                HSE PPE &amp; No-Smoking enforcement logged {metrics.criticalCount} critical safety alerts.
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

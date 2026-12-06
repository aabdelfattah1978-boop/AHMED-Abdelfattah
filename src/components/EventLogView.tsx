import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  Download,
  FileText,
  Pencil,
  Search,
  ShieldAlert,
  ThumbsDown,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import type {
  AttendanceRecord,
  CameraStream,
  DetectionEvent,
  EventCategory,
  EventSeverity,
} from '../types';
import { exportIncidentAnalyticsPdf } from '../utils/pdfReport';

interface EventLogViewProps {
  events: DetectionEvent[];
  streams: CameraStream[];
  attendance?: AttendanceRecord[];
  onClearEvents: () => Promise<void>;
  onAcknowledgeEvent?: (eventId: string) => Promise<void>;
  onUpdateEvent?: (
    eventId: string,
    patch: {
      label: string;
      severity: EventSeverity;
      category: EventCategory;
      zoneName: string;
      summary: string;
    },
  ) => Promise<DetectionEvent | void>;
  onEventFeedback?: (
    eventId: string,
    verdict: 'confirmed' | 'false_positive',
    note?: string,
  ) => Promise<void>;
}

const CATEGORY_LABEL: Record<EventCategory, string> = {
  fire_smoke: 'Fire & Smoke',
  hse_ppe: 'HSE PPE',
  smoking: 'Smoking',
  intrusion: 'Zone Intrusion',
  motion: 'AI Motion',
  face_attendance: 'Face Attendance',
  anpr: 'Plate Reader (ANPR)',
  accident: 'Accident Alert',
};

export function EventLogView({
  events,
  streams,
  attendance = [],
  onClearEvents,
  onAcknowledgeEvent,
  onUpdateEvent,
  onEventFeedback,
}: EventLogViewProps) {
  const [severityFilter, setSeverityFilter] = useState<'all' | EventSeverity>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | EventCategory>('all');
  const [streamFilter, setStreamFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [selectedEvent, setSelectedEvent] = useState<DetectionEvent | null>(null);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editSeverity, setEditSeverity] = useState<EventSeverity>('warning');
  const [editCategory, setEditCategory] = useState<EventCategory>('motion');
  const [editZoneName, setEditZoneName] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [feedbackNote, setFeedbackNote] = useState('');
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const handleFeedback = async (verdict: 'confirmed' | 'false_positive') => {
    if (!selectedEvent || !onEventFeedback) return;
    setFeedbackBusy(true);
    setFeedbackMsg(null);
    try {
      await onEventFeedback(selectedEvent.id, verdict, feedbackNote.trim() || undefined);
      setFeedbackNote('');
      setFeedbackMsg(
        verdict === 'false_positive'
          ? 'Saved false-positive suppression rule to sentinelvision.db.'
          : 'Confirmed pattern saved to SQLite site memory.',
      );
    } catch (err: unknown) {
      setFeedbackMsg(err instanceof Error ? err.message : 'Unable to save AI feedback.');
    } finally {
      setFeedbackBusy(false);
    }
  };

  const handleStartEditEvent = (evt: DetectionEvent) => {
    setSelectedEvent(evt);
    setEditingEventId(evt.id);
    setEditLabel(evt.label);
    setEditSeverity(evt.severity);
    setEditCategory(evt.category);
    setEditZoneName(evt.zoneName ?? '');
    setEditSummary(evt.summary ?? '');
    setEditError(null);
  };

  const handleSaveEditEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEventId || !onUpdateEvent) return;
    if (!editLabel.trim()) {
      setEditError('Detection label is required.');
      return;
    }
    setEditSaving(true);
    setEditError(null);
    try {
      const updated = await onUpdateEvent(editingEventId, {
        label: editLabel.trim(),
        severity: editSeverity,
        category: editCategory,
        zoneName: editZoneName.trim(),
        summary: editSummary.trim(),
      });
      if (updated) {
        setSelectedEvent(updated);
      } else {
        setSelectedEvent((prev) =>
          prev && prev.id === editingEventId
            ? {
                ...prev,
                label: editLabel.trim(),
                severity: editSeverity,
                category: editCategory,
                zoneName: editZoneName.trim() || undefined,
                summary: editSummary.trim() || undefined,
              }
            : prev,
        );
      }
      setEditingEventId(null);
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : 'Failed to update incident.');
    } finally {
      setEditSaving(false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return events.filter((evt) => {
      if (severityFilter !== 'all' && evt.severity !== severityFilter) return false;
      if (categoryFilter !== 'all' && evt.category !== categoryFilter) return false;
      if (streamFilter !== 'all' && evt.streamId !== streamFilter) return false;
      if (!q) return true;
      return (
        evt.label.toLowerCase().includes(q) ||
        evt.streamName.toLowerCase().includes(q) ||
        evt.category.toLowerCase().includes(q) ||
        (evt.zoneName ?? '').toLowerCase().includes(q) ||
        (evt.summary ?? '').toLowerCase().includes(q)
      );
    });
  }, [events, severityFilter, categoryFilter, streamFilter, query]);

  const counts = useMemo(() => {
    return {
      total: events.length,
      alerts: events.filter((e) => e.severity === 'alert').length,
      warnings: events.filter((e) => e.severity === 'warning').length,
      ppeSmoking: events.filter(
        (e) => e.category === 'hse_ppe' || e.category === 'smoking',
      ).length,
    };
  }, [events]);

  const handleExportCsv = () => {
    const headers = [
      'id',
      'timestamp',
      'stream_id',
      'stream_name',
      'category',
      'label',
      'confidence',
      'severity',
      'zone_name',
      'source',
      'bbox',
    ];
    const rows = filtered.map((e) => [
      e.id,
      e.timestamp,
      e.streamId,
      `"${e.streamName.replace(/"/g, '""')}"`,
      e.category,
      `"${e.label.replace(/"/g, '""')}"`,
      e.confidence.toFixed(3),
      e.severity,
      `"${(e.zoneName ?? '').replace(/"/g, '""')}"`,
      e.source,
      `"${(Array.isArray(e.bbox) ? e.bbox : []).map((v) => Number(v).toFixed(3)).join(',')}"`,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sentinelvision-incidents-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportPdf = () => {
    const sevLabel = severityFilter === 'all' ? 'All Severities' : severityFilter.toUpperCase();
    const catLabel =
      categoryFilter === 'all'
        ? 'All Categories'
        : CATEGORY_LABEL[categoryFilter] ?? categoryFilter;
    const camLabel =
      streamFilter === 'all'
        ? `All Cameras (${streams.length})`
        : streams.find((s) => s.id === streamFilter)?.name ?? streamFilter;

    exportIncidentAnalyticsPdf({
      title: 'SentinelVision Incident Log & Analytics Report',
      scopeLabel: `${sevLabel} · ${catLabel} · ${camLabel}${query.trim() ? ` · Search: "${query.trim()}"` : ''}`,
      events: filtered,
      allEventsCount: events.length,
      streams,
      attendance,
      filename: `sentinelvision-incidents-report-${new Date().toISOString().slice(0, 10)}.pdf`,
    });
  };

  return (
    <div className="space-y-5">
      {/* Unboxed Summary Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 bg-[#111827] border border-slate-800 rounded-lg divide-y md:divide-y-0 md:divide-x divide-slate-800">
        <div className="px-5 py-3.5">
          <div className="text-xs text-slate-400">Logged Incidents</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-100 mt-0.5">
            {counts.total}
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-xs text-slate-400">Critical Alerts</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-red-400 mt-0.5">
            {counts.alerts}
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-xs text-slate-400">Warnings</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-amber-400 mt-0.5">
            {counts.warnings}
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-xs text-slate-400">HSE PPE &amp; Smoking</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-sky-400 mt-0.5">
            {counts.ppeSmoking}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Filter incident, camera, zone..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-xs bg-[#111827] border border-slate-800 rounded-md text-slate-100 w-52 focus:outline-none focus:border-sky-500"
            />
          </div>

          <div className="inline-flex p-1 bg-[#111827] border border-slate-800 rounded-md">
            {(['all', 'alert', 'warning', 'nominal'] as const).map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverityFilter(sev)}
                className={`px-2.5 py-1 text-xs font-medium capitalize rounded transition-colors cursor-pointer ${
                  severityFilter === sev
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {sev}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by AI category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | EventCategory)}
            className="bg-[#111827] border border-slate-800 text-slate-200 text-xs rounded-md px-3 py-1.5 focus:outline-none"
          >
            <option value="all">All Categories</option>
            <option value="fire_smoke">Fire &amp; Smoke</option>
            <option value="hse_ppe">HSE PPE</option>
            <option value="smoking">Smoking</option>
            <option value="intrusion">Zone Intrusion</option>
            <option value="motion">AI Motion</option>
            <option value="face_attendance">Face Attendance</option>
            <option value="anpr">Plate Reader (ANPR)</option>
            <option value="accident">Accident Alert</option>
          </select>

          <select
            aria-label="Filter by camera"
            value={streamFilter}
            onChange={(e) => setStreamFilter(e.target.value)}
            className="bg-[#111827] border border-slate-800 text-slate-200 text-xs rounded-md px-3 py-1.5 focus:outline-none"
          >
            <option value="all">All Cameras</option>
            {streams.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#111827] border border-slate-800 hover:bg-slate-800 rounded-md cursor-pointer disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md cursor-pointer whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            Export Report
          </button>
          <button
            type="button"
            disabled={events.length === 0}
            onClick={onClearEvents}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 bg-[#111827] border border-slate-800 hover:text-red-300 rounded-md cursor-pointer disabled:opacity-40"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Log
          </button>
        </div>
      </div>

      {/* High-Density Event Table + Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div
          className={`${
            selectedEvent ? 'xl:col-span-8' : 'xl:col-span-12'
          } bg-[#111827] border border-slate-800 rounded-lg overflow-x-auto`}
        >
          {filtered.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              No detection incidents match your current filters.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2.5 px-4 font-medium">Timestamp</th>
                  <th className="py-2.5 px-4 font-medium">Camera</th>
                  <th className="py-2.5 px-4 font-medium">Module</th>
                  <th className="py-2.5 px-4 font-medium">Detection</th>
                  <th className="py-2.5 px-4 font-medium">Severity</th>
                  <th className="py-2.5 px-4 font-medium">Zone</th>
                  <th className="py-2.5 px-4 font-medium text-right">Conf</th>
                  {onAcknowledgeEvent && (
                    <th className="py-2.5 px-4 font-medium text-right">Alarm Status</th>
                  )}
                  {onUpdateEvent && (
                    <th className="py-2.5 px-4 font-medium text-right">Edit</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filtered.map((evt) => {
                  const isSelected = selectedEvent?.id === evt.id;
                  const isAlarm =
                    evt.category === 'fire_smoke' ||
                    evt.category === 'accident' ||
                    evt.severity === 'alert' ||
                    evt.severity === 'warning';
                  return (
                    <tr
                      key={evt.id}
                      onClick={() => {
                        setSelectedEvent(isSelected ? null : evt);
                        if (isSelected) setEditingEventId(null);
                      }}
                      className={`h-10 cursor-pointer transition-colors ${
                        isSelected ? 'bg-sky-950/30' : 'hover:bg-slate-800/35'
                      }`}
                    >
                      <td className="py-2 px-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                        {new Date(evt.timestamp).toLocaleTimeString([], {
                          hour12: false,
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </td>
                      <td className="py-2 px-4 text-slate-200 whitespace-nowrap">
                        {evt.streamName}
                      </td>
                      <td className="py-2 px-4 text-slate-400 whitespace-nowrap">
                        {CATEGORY_LABEL[evt.category] ?? evt.category}
                      </td>
                      <td className="py-2 px-4 font-mono text-slate-100">{evt.label}</td>
                      <td className="py-2 px-4 whitespace-nowrap">
                        {evt.severity === 'alert' ? (
                          <span className="inline-flex items-center gap-1.5 text-red-400 font-medium">
                            <ShieldAlert className="w-3.5 h-3.5" /> Alert
                          </span>
                        ) : evt.severity === 'warning' ? (
                          <span className="inline-flex items-center gap-1.5 text-amber-400 font-medium">
                            <AlertTriangle className="w-3.5 h-3.5" /> Warning
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Nominal
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-4 text-slate-300">
                        {evt.zoneName || 'Perimeter Sweep'}
                      </td>
                      <td className="py-2 px-4 font-mono tabular-nums text-right text-slate-200">
                        {(evt.confidence * 100).toFixed(0)}%
                      </td>
                      {onAcknowledgeEvent && (
                        <td
                          className="py-2 px-4 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {!isAlarm ? (
                            <span className="text-[11px] text-slate-500">—</span>
                          ) : evt.acknowledged ? (
                            <span className="font-mono text-[11px] text-emerald-400">
                              ACK
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void onAcknowledgeEvent(evt.id)}
                              className="px-2 py-0.5 text-[11px] font-medium text-amber-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded cursor-pointer"
                            >
                              Acknowledge
                            </button>
                          )}
                        </td>
                      )}
                      {onUpdateEvent && (
                        <td
                          className="py-2 px-4 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            aria-label={`Edit incident ${evt.id}`}
                            onClick={() => handleStartEditEvent(evt)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-sky-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            Edit
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {selectedEvent && (
          <div className="xl:col-span-4 bg-[#111827] border border-slate-800 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-100 truncate">
                Incident Payload ({selectedEvent.id})
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {onUpdateEvent && editingEventId !== selectedEvent.id && (
                  <button
                    type="button"
                    onClick={() => handleStartEditEvent(selectedEvent)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-sky-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    Edit
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedEvent(null);
                    setEditingEventId(null);
                  }}
                  className="text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
            {editingEventId === selectedEvent.id ? (
              <form
                onSubmit={handleSaveEditEvent}
                className="p-3 bg-[#0B0F17] border border-sky-500/40 rounded space-y-2.5 text-xs"
              >
                <div className="font-semibold text-sky-300">Edit Incident Log</div>
                {editError && <div className="text-red-400">{editError}</div>}
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Detection Label
                  </label>
                  <input
                    type="text"
                    required
                    value={editLabel}
                    onChange={(e) => setEditLabel(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#111827] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Category
                    </label>
                    <select
                      value={editCategory}
                      onChange={(e) => setEditCategory(e.target.value as EventCategory)}
                      className="w-full px-2 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                    >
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
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Severity
                    </label>
                    <select
                      value={editSeverity}
                      onChange={(e) => setEditSeverity(e.target.value as EventSeverity)}
                      className="w-full px-2 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                    >
                      <option value="alert">Alert</option>
                      <option value="warning">Warning</option>
                      <option value="nominal">Nominal</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Zone Name
                  </label>
                  <input
                    type="text"
                    placeholder="Perimeter Sweep"
                    value={editZoneName}
                    onChange={(e) => setEditZoneName(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Incident Summary
                  </label>
                  <textarea
                    rows={2}
                    value={editSummary}
                    onChange={(e) => setEditSummary(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setEditingEventId(null)}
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
              selectedEvent.summary && (
                <p className="text-xs text-slate-300 leading-relaxed">
                  {selectedEvent.summary}
                </p>
              )
            )}
            {onEventFeedback && editingEventId !== selectedEvent.id && (
              <div className="p-3 bg-[#0B0F17] border border-slate-800 rounded space-y-2 text-xs">
                <div className="font-semibold text-slate-200 inline-flex items-center gap-1.5">
                  <Brain className="w-3.5 h-3.5 text-sky-400" />
                  Teach SentinelVision AI Memory
                </div>
                <input
                  type="text"
                  placeholder="Optional visual cue (e.g. Orange forklift beacon reflection)"
                  value={feedbackNote}
                  onChange={(e) => setFeedbackNote(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-[11px] bg-[#111827] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={feedbackBusy}
                    onClick={() => void handleFeedback('confirmed')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-emerald-200 bg-emerald-950/60 hover:bg-emerald-900/60 border border-emerald-700/60 rounded cursor-pointer disabled:opacity-50"
                  >
                    <ThumbsUp className="w-3 h-3" />
                    Confirm Detection
                  </button>
                  <button
                    type="button"
                    disabled={feedbackBusy}
                    onClick={() => void handleFeedback('false_positive')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-amber-200 bg-amber-950/60 hover:bg-amber-900/60 border border-amber-700/60 rounded cursor-pointer disabled:opacity-50"
                  >
                    <ThumbsDown className="w-3 h-3" />
                    False Positive · Teach AI
                  </button>
                </div>
                {feedbackMsg && (
                  <div className="text-[11px] text-sky-300">{feedbackMsg}</div>
                )}
              </div>
            )}
            <pre className="p-3 bg-[#0B0F17] border border-slate-800 rounded text-[11px] font-mono text-slate-300 overflow-x-auto">
              {JSON.stringify(selectedEvent, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}

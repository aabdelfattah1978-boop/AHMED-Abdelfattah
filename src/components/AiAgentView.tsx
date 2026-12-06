import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ChevronRight,
  Cpu,
  Database,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Wrench,
  XCircle,
} from 'lucide-react';
import type {
  AgentEnhancementAction,
  AgentIncidentAudit,
  AgentRunResponse,
  AgentVerificationReport,
  CameraStream,
  DetectionEvent,
} from '../types';
import { fetchJson } from '../utils/api';

interface AiAgentViewProps {
  streams: CameraStream[];
  events: DetectionEvent[];
  onStateChanged: () => Promise<void>;
}

const QUICK_PROMPTS = [
  {
    id: 'full-inspect',
    label: 'Inspect full system & verify SQLite database',
    prompt:
      'Inspect the entire SentinelVision system state and verify SQLite database integrity, camera coverage, and accident alert readiness.',
  },
  {
    id: 'accident-audit',
    label: 'Audit unacknowledged accidents & safety policy',
    prompt:
      'Inspect unacknowledged accident alerts, verify whether Accident Moving Alerts and Master Audio are enabled in AI Policy, and report recommended operator actions.',
  },
  {
    id: 'rtsp-probe',
    label: 'Probe RTSP cameras & check modules',
    prompt:
      'Inspect configured cameras, run live TCP/RTSP connectivity diagnostics on registered NVR/RTSP cameras, and summarize reachability and active AI modules.',
  },
  {
    id: 'enable-modules',
    label: 'Enable accident & ANPR modules across cameras',
    prompt:
      'Inspect camera AI modules and enable accident, hse_ppe, and anpr modules across all active cameras, then confirm updated policy and database state.',
  },
];

const IMPACT_STYLES: Record<AgentEnhancementAction['impact'], string> = {
  high: 'text-red-300 border-red-700/60 bg-red-950/40',
  medium: 'text-amber-300 border-amber-700/60 bg-amber-950/40',
  low: 'text-sky-300 border-sky-700/60 bg-sky-950/40',
};

async function runAgentRequest<T extends Record<string, unknown>>(
  url: string,
  init: RequestInit,
  fallbackError: string,
): Promise<T> {
  const data = await fetchJson<T | null>(url, init);
  if (!data || typeof data !== 'object') {
    throw new Error(`${fallbackError} (empty response from server)`);
  }
  const maybeError = (data as { error?: unknown }).error;
  if (typeof maybeError === 'string' && maybeError) {
    throw new Error(maybeError);
  }
  return data;
}

export const AiAgentView: React.FC<AiAgentViewProps> = ({
  streams,
  events,
  onStateChanged,
}) => {
  const safeStreams = useMemo(() => (Array.isArray(streams) ? streams : []), [streams]);
  const safeEvents = useMemo(() => (Array.isArray(events) ? events : []), [events]);

  // System Verification state
  const [includeRtspProbe, setIncludeRtspProbe] = useState(false);
  const [verifyingSystem, setVerifyingSystem] = useState(false);
  const [verificationReport, setVerificationReport] =
    useState<AgentVerificationReport | null>(null);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [applyingActionId, setApplyingActionId] = useState<string | null>(null);
  const [appliedActionIds, setAppliedActionIds] = useState<Record<string, boolean>>({});
  const [enhancementBanner, setEnhancementBanner] = useState<string | null>(null);

  // Interactive Tool-Calling Agent state
  const [agentPrompt, setAgentPrompt] = useState(QUICK_PROMPTS[0].prompt);
  const [runningAgent, setRunningAgent] = useState(false);
  const [agentResponse, setAgentResponse] = useState<AgentRunResponse | null>(null);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [expandedSteps, setExpandedSteps] = useState<Record<number, boolean>>({});

  // Incident Verifier state
  const recentEvents = useMemo(() => safeEvents.slice(0, 25), [safeEvents]);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string>(
    recentEvents[0]?.id ?? '',
  );
  const [auditingIncident, setAuditingIncident] = useState(false);
  const [incidentAudit, setIncidentAudit] = useState<AgentIncidentAudit | null>(null);
  const [incidentAuditError, setIncidentAuditError] = useState<string | null>(null);

  const effectiveSelectedIncidentId =
    recentEvents.some((e) => e.id === selectedIncidentId)
      ? selectedIncidentId
      : (recentEvents[0]?.id ?? '');

  const handleRunVerification = async () => {
    setVerifyingSystem(true);
    setVerificationError(null);
    setEnhancementBanner(null);
    try {
      const data = await runAgentRequest<Partial<AgentVerificationReport>>(
        '/api/v1/agent/verify',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ includeRtspProbe }),
        },
        'Unable to run AI verification',
      );
      if (!Array.isArray(data.checks)) {
        throw new Error('Verification report payload was incomplete. Please try again.');
      }
      setVerificationReport({
        checkedAt: data.checkedAt || new Date().toISOString(),
        model: data.model || 'gemini-4-hydrogen',
        durationMs: typeof data.durationMs === 'number' ? data.durationMs : 0,
        overallStatus:
          data.overallStatus === 'verified' || data.overallStatus === 'critical'
            ? data.overallStatus
            : 'attention',
        readinessScore: typeof data.readinessScore === 'number' ? data.readinessScore : 0,
        executiveSummary: data.executiveSummary || 'Verification completed.',
        checks: data.checks,
        enhancements: Array.isArray(data.enhancements) ? data.enhancements : [],
      });
      setAppliedActionIds({});
    } catch (err: unknown) {
      setVerificationError(
        err instanceof Error ? err.message : 'Unable to run AI verification.',
      );
    } finally {
      setVerifyingSystem(false);
    }
  };

  const handleApplyEnhancement = async (enh: AgentEnhancementAction) => {
    setApplyingActionId(enh.id);
    setVerificationError(null);
    try {
      const data = await runAgentRequest<{ summary?: string }>(
        '/api/v1/agent/apply-enhancement',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ actionType: enh.actionType }),
        },
        'Failed to apply enhancement',
      );
      setAppliedActionIds((prev) => ({ ...prev, [enh.id]: true }));
      setEnhancementBanner(data.summary || `Applied "${enh.title}".`);
      await onStateChanged();
    } catch (err: unknown) {
      setVerificationError(
        err instanceof Error ? err.message : 'Enhancement execution failed.',
      );
    } finally {
      setApplyingActionId(null);
    }
  };

  const handleQuickEnhancement = async (
    actionType: AgentEnhancementAction['actionType'],
  ) => {
    setApplyingActionId(actionType);
    setVerificationError(null);
    try {
      const data = await runAgentRequest<{ summary?: string }>(
        '/api/v1/agent/apply-enhancement',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ actionType }),
        },
        'Failed to execute action',
      );
      setEnhancementBanner(data.summary || 'Enhancement applied.');
      await onStateChanged();
    } catch (err: unknown) {
      setVerificationError(
        err instanceof Error ? err.message : 'Enhancement execution failed.',
      );
    } finally {
      setApplyingActionId(null);
    }
  };

  const handleRunAgentPrompt = async (overridePrompt?: string) => {
    const promptToSend = (overridePrompt ?? agentPrompt).trim();
    if (!promptToSend) return;
    if (overridePrompt) setAgentPrompt(overridePrompt);

    setRunningAgent(true);
    setAgentError(null);
    try {
      const data = await runAgentRequest<Partial<AgentRunResponse>>(
        '/api/v1/agent/run',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: promptToSend }),
        },
        'Failed to execute AI agent',
      );
      const normalized: AgentRunResponse = {
        ranAt: data.ranAt || new Date().toISOString(),
        model: data.model || 'gemini-4-hydrogen',
        durationMs: typeof data.durationMs === 'number' ? data.durationMs : 0,
        answer: typeof data.answer === 'string' ? data.answer : 'Agent execution completed.',
        steps: Array.isArray(data.steps) ? data.steps : [],
        mutatedState: Boolean(data.mutatedState),
      };
      setAgentResponse(normalized);
      setExpandedSteps({});
      if (normalized.mutatedState) {
        await onStateChanged();
      }
    } catch (err: unknown) {
      setAgentError(
        err instanceof Error ? err.message : 'Failed to execute AI agent.',
      );
    } finally {
      setRunningAgent(false);
    }
  };

  const handleAuditIncident = async () => {
    if (!effectiveSelectedIncidentId) return;
    setAuditingIncident(true);
    setIncidentAuditError(null);
    try {
      const data = await runAgentRequest<Partial<AgentIncidentAudit>>(
        `/api/v1/agent/verify-incident/${encodeURIComponent(effectiveSelectedIncidentId)}`,
        { method: 'POST' },
        'Incident audit failed',
      );
      setIncidentAudit({
        incidentId: data.incidentId || effectiveSelectedIncidentId,
        auditedAt: data.auditedAt || new Date().toISOString(),
        model: data.model || 'gemini-4-hydrogen',
        verdict:
          data.verdict === 'confirmed_alert' || data.verdict === 'resolved_or_low_risk'
            ? data.verdict
            : 'needs_operator_review',
        confidenceAssessment: data.confidenceAssessment || 'Reviewed against threshold.',
        rationale: data.rationale || 'Incident audited against active safety rules.',
        recommendedAction: data.recommendedAction || 'Review and acknowledge once resolved.',
      });
    } catch (err: unknown) {
      setIncidentAuditError(
        err instanceof Error ? err.message : 'Incident audit failed.',
      );
    } finally {
      setAuditingIncident(false);
    }
  };

  const unackedAccidentsCount = safeEvents.filter(
    (e) => e.category === 'accident' && !e.acknowledged,
  ).length;
  const activeStreamsCount = safeStreams.filter(
    (s) => s.enabled && s.status === 'active',
  ).length;
  const verificationChecks = Array.isArray(verificationReport?.checks)
    ? verificationReport.checks
    : [];
  const verificationEnhancements = Array.isArray(verificationReport?.enhancements)
    ? verificationReport.enhancements
    : [];
  const agentSteps = Array.isArray(agentResponse?.steps) ? agentResponse.steps : [];

  return (
    <div className="space-y-6">
      {/* Top Overview Bar */}
      <section className="sv-panel rounded-lg p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
        <div className="space-y-1.5 max-w-2xl">
          <div className="flex items-center gap-2.5">
            <Bot className="w-5 h-5 text-sky-400 shrink-0" />
            <h2 className="text-base font-semibold text-white">
              AI Verification &amp; Operations Agent
            </h2>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Runs server-side Gemini function-calling audits across camera streams, RTSP
            reachability, accident moving alerts, AI safety policies, ANPR records, and portable
            SQLite database integrity, with one-click operational enhancements.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3 shrink-0">
          <div className="bg-slate-950/70 border border-slate-800/90 rounded-md px-3.5 py-2.5">
            <div className="text-[11px] text-slate-400">Active Streams</div>
            <div className="text-base font-mono font-semibold text-white tabular-nums mt-0.5">
              {activeStreamsCount}/{safeStreams.length}
            </div>
          </div>
          <div className="bg-slate-950/70 border border-slate-800/90 rounded-md px-3.5 py-2.5">
            <div className="text-[11px] text-slate-400">Open Accidents</div>
            <div
              className={`text-base font-mono font-semibold tabular-nums mt-0.5 ${
                unackedAccidentsCount > 0 ? 'text-red-400' : 'text-emerald-400'
              }`}
            >
              {unackedAccidentsCount}
            </div>
          </div>
          <div className="bg-slate-950/70 border border-slate-800/90 rounded-md px-3.5 py-2.5">
            <div className="text-[11px] text-slate-400">Readiness Score</div>
            <div className="text-base font-mono font-semibold text-sky-400 tabular-nums mt-0.5">
              {verificationReport ? `${verificationReport.readinessScore}%` : '—'}
            </div>
          </div>
        </div>
      </section>

      {/* Section 1: System Verification & Readiness Panel */}
      <section className="sv-panel rounded-lg p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-800/80">
          <div>
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-sky-400" />
              System Verification &amp; Readiness Audit
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              Validates cameras, safety &amp; accident policies, ANPR/attendance logs, and actual
              SQLite 3 export bytes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeRtspProbe}
                onChange={(e) => setIncludeRtspProbe(e.target.checked)}
                className="rounded border-slate-700 bg-slate-900 text-sky-500 focus:ring-sky-500"
              />
              <span>Include Live RTSP/NVR Network Probe</span>
            </label>

            <button
              type="button"
              onClick={handleRunVerification}
              disabled={verifyingSystem}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 disabled:opacity-60 disabled:cursor-not-allowed rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${verifyingSystem ? 'animate-spin' : ''}`}
              />
              {verifyingSystem ? 'Verifying System...' : 'Run System Verification'}
            </button>
          </div>
        </div>

        {verificationError && (
          <div className="bg-red-950/50 border border-red-800/80 rounded-md p-3.5 flex items-start gap-3 text-xs text-red-200">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-red-100">Verification Error</div>
              <div className="mt-0.5">{verificationError}</div>
            </div>
          </div>
        )}

        {enhancementBanner && (
          <div className="bg-emerald-950/40 border border-emerald-800/70 rounded-md px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs text-emerald-200">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{enhancementBanner}</span>
            </div>
            <button
              type="button"
              onClick={handleRunVerification}
              disabled={verifyingSystem}
              className="text-emerald-300 hover:text-white underline font-medium cursor-pointer whitespace-nowrap"
            >
              Re-verify Now
            </button>
          </div>
        )}

        {!verificationReport && !verificationError && (
          <div className="bg-slate-950/50 border border-slate-800/80 rounded-md p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="text-xs text-slate-400">
              Click <span className="text-slate-200 font-medium">Run System Verification</span>{' '}
              to inspect all subsystems and generate Gemini-verified operational checks and
              one-click application enhancements.
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleQuickEnhancement('compact_database')}
                disabled={applyingActionId !== null}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded cursor-pointer"
              >
                <Database className="w-3.5 h-3.5 text-sky-400" />
                Compact &amp; Verify Snapshot
              </button>
            </div>
          </div>
        )}

        {verificationReport && (
          <div className="space-y-5">
            {/* Verdict Summary Header */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-md p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div className="flex items-start gap-3">
                {verificationReport.overallStatus === 'verified' ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                ) : verificationReport.overallStatus === 'critical' ? (
                  <XCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                )}
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span
                      className={`font-semibold uppercase tracking-wide ${
                        verificationReport.overallStatus === 'verified'
                          ? 'text-emerald-400'
                          : verificationReport.overallStatus === 'critical'
                          ? 'text-red-400'
                          : 'text-amber-400'
                      }`}
                    >
                      {verificationReport.overallStatus === 'verified'
                        ? 'Verified'
                        : verificationReport.overallStatus === 'critical'
                        ? 'Critical Attention Required'
                        : 'Attention Recommended'}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="font-mono text-slate-400 tabular-nums">
                      Model: {verificationReport.model}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="font-mono text-slate-400 tabular-nums">
                      {verificationReport.durationMs} ms
                    </span>
                  </div>
                  <p className="text-xs text-slate-200 leading-relaxed">
                    {verificationReport.executiveSummary}
                  </p>
                </div>
              </div>

              <div className="shrink-0 flex items-center gap-3 pl-8 md:pl-0">
                <div className="text-right">
                  <div className="text-[11px] text-slate-400">Readiness</div>
                  <div className="text-2xl font-mono font-bold text-white tabular-nums">
                    {verificationReport.readinessScore}%
                  </div>
                </div>
              </div>
            </div>

            {/* Subsystem Check Matrix */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {verificationChecks.map((chk) => {
                const statusColor =
                  chk.status === 'pass'
                    ? 'text-emerald-400'
                    : chk.status === 'fail'
                    ? 'text-red-400'
                    : 'text-amber-400';
                const borderAccent =
                  chk.status === 'fail'
                    ? 'border-red-900/70'
                    : chk.status === 'warn'
                    ? 'border-amber-900/60'
                    : 'border-slate-800';
                return (
                  <div
                    key={chk.id}
                    className={`bg-slate-950/60 border ${borderAccent} rounded-md p-3.5 space-y-2`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-100 leading-snug">
                        {chk.title}
                      </div>
                      <span
                        className={`font-mono text-[11px] font-bold uppercase shrink-0 ${statusColor}`}
                      >
                        {chk.status}
                      </span>
                    </div>
                    <div className="font-mono text-xs text-sky-300 tabular-nums">
                      {chk.metric}
                    </div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">{chk.detail}</p>
                  </div>
                );
              })}
            </div>

            {/* Recommended Application Enhancements */}
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                  <Wrench className="w-3.5 h-3.5 text-sky-400" />
                  Recommended Application Enhancements
                </h4>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {verificationEnhancements.length} action(s)
                </span>
              </div>

              {verificationEnhancements.length === 0 ? (
                <div className="bg-slate-950/50 border border-slate-800 rounded-md p-3.5 text-xs text-slate-400">
                  No urgent configuration changes required. All monitored verification domains
                  meet readiness targets.
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {verificationEnhancements.map((enh) => {
                    const isApplied = Boolean(appliedActionIds[enh.id] || enh.applied);
                    const isApplying = applyingActionId === enh.id;
                    return (
                      <div
                        key={enh.id}
                        className="bg-slate-950/60 border border-slate-800 rounded-md p-3.5 flex items-start justify-between gap-4"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-white">
                              {enh.title}
                            </span>
                            <span
                              className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border ${
                                IMPACT_STYLES[enh.impact] ?? IMPACT_STYLES.medium
                              }`}
                            >
                              {enh.impact}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400 leading-relaxed">
                            {enh.rationale}
                          </p>
                          <div className="text-[11px] font-mono text-slate-500">
                            action: {enh.actionType}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleApplyEnhancement(enh)}
                          disabled={isApplied || applyingActionId !== null}
                          className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                            isApplied
                              ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-700/60 cursor-default'
                              : 'bg-sky-600 hover:bg-sky-500 text-white disabled:opacity-60'
                          }`}
                        >
                          {isApplied ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              Applied
                            </>
                          ) : (
                            <>
                              <Wrench className="w-3.5 h-3.5" />
                              {isApplying ? 'Applying...' : 'Apply Enhancement'}
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Section 2 & 3 Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Section 2: Interactive AI Agent Console */}
        <section className="xl:col-span-7 sv-panel rounded-lg p-5 space-y-4 flex flex-col">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
            <div>
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <Terminal className="w-4 h-4 text-sky-400" />
                Interactive AI Agent Console
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Multi-turn Gemini function-calling agent with direct read/write tools for
                cameras, RTSP probes, AI policy, accidents, and SQLite verification.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp.id}
                type="button"
                disabled={runningAgent}
                onClick={() => handleRunAgentPrompt(qp.prompt)}
                className="text-left px-2.5 py-1.5 text-[11px] font-medium text-slate-300 bg-slate-900 hover:bg-slate-800 hover:text-white border border-slate-800 rounded transition-colors cursor-pointer disabled:opacity-50"
              >
                {qp.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleRunAgentPrompt();
            }}
            className="space-y-2.5"
          >
            <textarea
              value={agentPrompt}
              onChange={(e) => setAgentPrompt(e.target.value)}
              rows={3}
              placeholder="Ask the AI Agent to inspect cameras, verify RTSP reachability, check SQLite integrity, audit accidents, or update AI safety policy..."
              className="w-full rounded-md bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] text-slate-500">
                Up to 5 autonomous tool-calling turns per request
              </span>
              <button
                type="submit"
                disabled={runningAgent || !agentPrompt.trim()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 disabled:opacity-60 disabled:cursor-not-allowed rounded-md transition-colors cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                {runningAgent ? 'Executing Agent...' : 'Run Agent'}
              </button>
            </div>
          </form>

          {agentError && (
            <div className="bg-red-950/50 border border-red-800/80 rounded-md p-3.5 flex items-start gap-2.5 text-xs text-red-200">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{agentError}</span>
            </div>
          )}

          {agentResponse && (
            <div className="space-y-4 pt-2 border-t border-slate-800/80">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400 tabular-nums">
                <div className="flex items-center gap-2">
                  <Cpu className="w-3.5 h-3.5 text-sky-400" />
                  <span>{agentResponse.model}</span>
                  <span>·</span>
                  <span>{agentResponse.durationMs} ms</span>
                  <span>·</span>
                  <span>{agentSteps.length} tool call(s)</span>
                </div>
                {agentResponse.mutatedState && (
                  <span className="text-emerald-400 font-semibold">
                    App state updated &amp; synced
                  </span>
                )}
              </div>

              {agentSteps.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Tool Execution Trace
                  </div>
                  <div className="space-y-1.5">
                    {agentSteps.map((st) => {
                      const isExpanded = Boolean(expandedSteps[st.step]);
                      return (
                        <div
                          key={`${st.step}-${st.toolName}`}
                          className="bg-slate-950/75 border border-slate-800/90 rounded px-3 py-2 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedSteps((prev) => ({
                                ...prev,
                                [st.step]: !prev[st.step],
                              }))
                            }
                            className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <ChevronRight
                                className={`w-3.5 h-3.5 text-slate-500 transition-transform shrink-0 ${
                                  isExpanded ? 'rotate-90' : ''
                                }`}
                              />
                              <span className="font-mono text-slate-500 tabular-nums">
                                #{st.step}
                              </span>
                              <span className="font-mono font-semibold text-sky-300 truncate">
                                {st.toolName}
                              </span>
                            </div>
                            <div className="flex items-center gap-2.5 shrink-0 font-mono text-[11px] tabular-nums">
                              <span className="text-slate-400">{st.durationMs} ms</span>
                              <span
                                className={
                                  st.status === 'ok'
                                    ? 'text-emerald-400 uppercase font-semibold'
                                    : 'text-red-400 uppercase font-semibold'
                                }
                              >
                                {st.status}
                              </span>
                            </div>
                          </button>
                          <div className="pl-5 mt-1 text-[11px] text-slate-300">
                            {st.summary}
                          </div>
                          {isExpanded && (
                            <pre className="mt-2 ml-5 p-2 rounded bg-slate-900/90 border border-slate-800 text-[11px] font-mono text-slate-300 overflow-x-auto">
                              {JSON.stringify(st.args ?? {}, null, 2)}
                            </pre>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="bg-slate-950/80 border border-slate-800 rounded-md p-4 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Agent Report
                </div>
                <div className="text-xs text-slate-100 whitespace-pre-wrap leading-relaxed">
                  {agentResponse.answer}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Section 3: Incident & Accident AI Verifier */}
        <section className="xl:col-span-5 sv-panel rounded-lg p-5 space-y-4 flex flex-col">
          <div className="pb-3 border-b border-slate-800/80">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-400" />
              Incident &amp; Accident AI Verifier
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Audits a logged detection event against camera thresholds, active ROI polygons,
              and global safety policies.
            </p>
          </div>

          {recentEvents.length === 0 ? (
            <div className="bg-slate-950/50 border border-slate-800 rounded-md p-4 text-xs text-slate-400">
              No incidents or accident alerts recorded yet. Trigger a detection or accident
              alert to audit it with Gemini.
            </div>
          ) : (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="agent-incident-select"
                  className="block text-[11px] font-medium text-slate-400"
                >
                  Select Recent Incident / Accident ({recentEvents.length})
                </label>
                <select
                  id="agent-incident-select"
                  value={effectiveSelectedIncidentId}
                  onChange={(e) => setSelectedIncidentId(e.target.value)}
                  className="w-full rounded-md bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                >
                  {recentEvents.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      [{(ev.severity ?? 'nominal').toUpperCase()}] {(ev.label ?? '').replace(/_/g, ' ')} —{' '}
                      {ev.streamName} ({Math.round((ev.confidence ?? 0) * 100)}%)
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={handleAuditIncident}
                disabled={auditingIncident || !effectiveSelectedIncidentId}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 disabled:opacity-60 rounded-md transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-sky-400" />
                {auditingIncident ? 'Auditing Incident...' : 'Audit Selected Incident'}
              </button>
            </div>
          )}

          {incidentAuditError && (
            <div className="bg-red-950/50 border border-red-800/80 rounded-md p-3 flex items-start gap-2.5 text-xs text-red-200">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{incidentAuditError}</span>
            </div>
          )}

          {incidentAudit && (
            <div className="bg-slate-950/75 border border-slate-800 rounded-md p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
                <span className="font-mono text-[11px] text-slate-400">
                  ID: {incidentAudit.incidentId}
                </span>
                <span
                  className={`font-mono text-[11px] font-bold uppercase ${
                    incidentAudit.verdict === 'confirmed_alert'
                      ? 'text-red-400'
                      : incidentAudit.verdict === 'resolved_or_low_risk'
                      ? 'text-emerald-400'
                      : 'text-amber-400'
                  }`}
                >
                  {incidentAudit.verdict.replace(/_/g, ' ')}
                </span>
              </div>

              <div>
                <div className="text-[11px] text-slate-400">Confidence Assessment</div>
                <div className="text-slate-100 mt-0.5">
                  {incidentAudit.confidenceAssessment}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-400">Verification Rationale</div>
                <div className="text-slate-200 mt-0.5 leading-relaxed">
                  {incidentAudit.rationale}
                </div>
              </div>

              <div className="bg-slate-900/80 border border-slate-800 rounded p-2.5">
                <div className="text-[11px] font-semibold text-sky-300">
                  Recommended Operator Action
                </div>
                <div className="text-slate-200 mt-0.5">{incidentAudit.recommendedAction}</div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

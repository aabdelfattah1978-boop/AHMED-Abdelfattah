import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Car,
  CheckCircle2,
  Clock,
  Flame,
  HardHat,
  LogOut,
  Mail,
  Play,
  Save,
  ScanFace,
  ShieldAlert,
  ShieldCheck,
  Siren,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { GoogleSignInButton } from './GoogleSignInButton';
import type {
  AiPolicyConfig,
  AudioAlertPreset,
  AudioAlertsConfig,
  EventSeverity,
  SeverityAudioRule,
} from '../types';
import {
  normalizeAudioAlerts,
  playSeverityAlertAudio,
  validateAndReadAudioFile,
} from '../utils/audioAlerts';
import {
  getMissionById,
  OSHA_PPE_CATALOG,
  OSHA_WORK_MISSIONS,
  type OshaWorkCategory,
} from '../utils/oshaPpeStandards';

interface AiPolicyViewProps {
  policy: AiPolicyConfig;
  onSavePolicy: (next: AiPolicyConfig) => Promise<void>;
  googleUser?: User | null;
  gmailToken?: string | null;
  onGoogleSignIn?: () => Promise<string | null>;
  onGoogleSignOut?: () => Promise<void>;
}

const SEVERITY_META: Array<{
  id: EventSeverity;
  title: string;
  description: string;
  badgeText: string;
  badgeClass: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'alert',
    title: 'Critical Alerts',
    description:
      'Fire & smoke hazards, smoking/vaping detections, missing PPE violations, and restricted zone intrusions.',
    badgeText: 'ALERT',
    badgeClass: 'bg-red-950/50 border-red-700/60 text-red-300',
    icon: ShieldAlert,
  },
  {
    id: 'warning',
    title: 'Warnings & Caution',
    description:
      'Perimeter crossing warnings, caution advisories, and unverified face alerts.',
    badgeText: 'WARNING',
    badgeClass: 'bg-amber-950/50 border-amber-700/60 text-amber-300',
    icon: AlertTriangle,
  },
  {
    id: 'nominal',
    title: 'Nominal & Check-In Events',
    description:
      'Authorized face attendance check-ins and routine motion telemetry.',
    badgeText: 'NOMINAL',
    badgeClass: 'bg-emerald-950/50 border-emerald-700/60 text-emerald-300',
    icon: CheckCircle2,
  },
];

type BooleanPolicyKey =
  | 'requireHardhat'
  | 'requireVest'
  | 'requireMask'
  | 'requireGloves'
  | 'requireSafetyShoes'
  | 'requireEarProtection'
  | 'requireSafetyGlasses'
  | 'smokingAlertEnabled'
  | 'fireSmokeAlertEnabled'
  | 'faceAttendanceEnabled'
  | 'voiceGreetingEnabled'
  | 'plateReaderEnabled'
  | 'accidentAlertEnabled'
  | 'autoLogViolations'
  | 'autoSystemReportEnabled';

export function AiPolicyView({
  policy,
  onSavePolicy,
  googleUser,
  gmailToken,
  onGoogleSignIn,
  onGoogleSignOut,
}: AiPolicyViewProps) {
  const [draft, setDraft] = useState<AiPolicyConfig>(() => ({
    ...policy,
    audioAlerts: normalizeAudioAlerts(policy.audioAlerts),
  }));
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [signingInGmail, setSigningInGmail] = useState(false);
  const [gmailError, setGmailError] = useState<string | null>(null);
  const fileInputRefs = useRef<Record<EventSeverity, HTMLInputElement | null>>({
    alert: null,
    warning: null,
    nominal: null,
  });

  useEffect(() => {
    setDraft({
      ...policy,
      audioAlerts: normalizeAudioAlerts(policy.audioAlerts),
    });
  }, [policy]);

  const audioConfig: AudioAlertsConfig = normalizeAudioAlerts(draft.audioAlerts);

  const handleToggle = (key: BooleanPolicyKey) => {
    setDraft((prev) => ({ ...prev, [key]: !prev[key] }));
    setSavedNotice(false);
  };

  const updateAudioConfig = (
    updater: (prev: AudioAlertsConfig) => AudioAlertsConfig,
  ) => {
    setDraft((prev) => ({
      ...prev,
      audioAlerts: updater(normalizeAudioAlerts(prev.audioAlerts)),
    }));
    setSavedNotice(false);
  };

  const updateSeverityRule = (
    severity: EventSeverity,
    patch: Partial<SeverityAudioRule>,
  ) => {
    updateAudioConfig((prev) => ({
      ...prev,
      severities: {
        ...prev.severities,
        [severity]: {
          ...prev.severities[severity],
          ...patch,
        },
      },
    }));
  };

  const handleUploadAudio = async (
    severity: EventSeverity,
    file: File | undefined,
  ) => {
    if (!file) return;
    setAudioError(null);
    try {
      const { customFileName, customAudioDataUrl } =
        await validateAndReadAudioFile(file);
      updateSeverityRule(severity, {
        enabled: true,
        preset: 'custom',
        customFileName,
        customAudioDataUrl,
      });
    } catch (err: unknown) {
      setAudioError(
        err instanceof Error ? err.message : 'Unable to load audio file.',
      );
    }
  };

  const handleClearCustomAudio = (severity: EventSeverity) => {
    const fallbackPreset: AudioAlertPreset =
      severity === 'alert' ? 'siren' : severity === 'warning' ? 'chime' : 'beep';
    updateSeverityRule(severity, {
      preset: fallbackPreset,
      customFileName: undefined,
      customAudioDataUrl: undefined,
    });
    const input = fileInputRefs.current[severity];
    if (input) input.value = '';
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await onSavePolicy({
        ...draft,
        audioAlerts: normalizeAudioAlerts(draft.audioAlerts),
      });
      setSavedNotice(true);
    } catch (err: unknown) {
      setSavedNotice(false);
      setSaveError(err instanceof Error ? err.message : 'Unable to save AI policy.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800/90">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            Global AI Detection &amp; HSE Policy
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Configure mandatory PPE rules, smoking &amp; vaping alerts, motion sensitivity, face attendance logging, and severity-based audio alerts.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {savedNotice && (
            <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" /> Policy Updated
            </span>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md cursor-pointer disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving Policy...' : 'Save AI Policy'}
          </button>
        </div>
      </div>

      {saveError && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 text-xs text-red-200 bg-red-950/40 border border-red-800/60 rounded-md">
          <span>{saveError}</span>
          <button
            type="button"
            onClick={() => setSaveError(null)}
            className="text-red-300 hover:text-white underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* HSE PPE Enforcement & OSHA Cold/Hot Work Standards */}
        <div className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <HardHat className="w-4 h-4 text-amber-400" />
              HSE PPE Compliance Rules (OSHA Cold &amp; Hot Work)
            </div>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-950/50 border border-amber-700/50 text-amber-300">
              29 CFR 1910 / 1926
            </span>
          </div>

          {(() => {
            const activeCategory: OshaWorkCategory =
              draft.workPermitCategory === 'hot_work' ? 'hot_work' : 'cold_work';
            const categoryMissions = OSHA_WORK_MISSIONS.filter(
              (m) => m.workCategory === activeCategory,
            );
            const selectedMission =
              categoryMissions.find((m) => m.id === draft.activeMissionId) ??
              categoryMissions[0] ??
              getMissionById(draft.activeMissionId);

            const handleSelectWorkCategory = (cat: OshaWorkCategory) => {
              const firstMission =
                OSHA_WORK_MISSIONS.find((m) => m.workCategory === cat) ?? selectedMission;
              setDraft((prev) => ({
                ...prev,
                workPermitCategory: cat,
                activeMissionId: firstMission.id,
              }));
              setSavedNotice(false);
            };

            const handleSelectMission = (missionId: string) => {
              const found = getMissionById(missionId);
              setDraft((prev) => ({
                ...prev,
                workPermitCategory: found.workCategory,
                activeMissionId: found.id,
              }));
              setSavedNotice(false);
            };

            const handleApplyMissionRequirements = () => {
              const reqSet = new Set(selectedMission.requiredPpe);
              setDraft((prev) => ({
                ...prev,
                workPermitCategory: selectedMission.workCategory,
                activeMissionId: selectedMission.id,
                requireHardhat: reqSet.has('hardhat'),
                requireVest: reqSet.has('safety_vest'),
                requireGloves: reqSet.has('gloves'),
                requireSafetyShoes: reqSet.has('safety_shoes'),
                requireMask: reqSet.has('mask'),
                requireEarProtection: reqSet.has('ear_protection'),
                requireSafetyGlasses: reqSet.has('safety_glasses'),
              }));
              setSavedNotice(false);
            };

            return (
              <>
                <div className="p-3.5 rounded-md bg-[#0B0F17] border border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                      Mission Equipment Categorization (OSHA Work Permit)
                    </div>
                    <div className="inline-flex rounded-md bg-[#111827] border border-slate-800 p-0.5">
                      <button
                        type="button"
                        onClick={() => handleSelectWorkCategory('cold_work')}
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer transition-colors ${
                          activeCategory === 'cold_work'
                            ? 'bg-sky-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        OSHA Cold Work
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectWorkCategory('hot_work')}
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer transition-colors ${
                          activeCategory === 'hot_work'
                            ? 'bg-orange-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        OSHA Hot Work
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="OSHA work mission category"
                      value={selectedMission.id}
                      onChange={(e) => handleSelectMission(e.target.value)}
                      className="flex-1 min-w-[200px] px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                    >
                      {categoryMissions.map((mission) => (
                        <option key={mission.id} value={mission.id}>
                          {mission.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleApplyMissionRequirements}
                      className="px-3 py-1.5 text-[11px] font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded cursor-pointer whitespace-nowrap"
                    >
                      Apply Mission PPE Rules
                    </button>
                  </div>

                  <div className="text-[11px] text-slate-300 space-y-1">
                    <div>
                      <span className="text-slate-500">Equipment Used:</span>{' '}
                      <span className="text-slate-200 font-medium">
                        {selectedMission.equipmentUsed}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">OSHA Reference:</span>{' '}
                      <span className="font-mono text-amber-300">
                        {selectedMission.oshaReference}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {selectedMission.preWorkChecklistNote}
                    </div>
                  </div>
                </div>

                <div className="divide-y divide-slate-800/70">
                  {OSHA_PPE_CATALOG.map((rule) => {
                    const checked = Boolean(draft[rule.policyKey]);
                    const requiredByMission = selectedMission.requiredPpe.includes(rule.id);
                    const workNote =
                      activeCategory === 'hot_work' ? rule.hotWorkNote : rule.coldWorkNote;
                    return (
                      <div
                        key={rule.id}
                        className="py-3 flex items-start justify-between gap-4"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-medium text-slate-100">
                              {rule.label}
                            </span>
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-sky-300">
                              {rule.oshaStandard}
                            </span>
                            {requiredByMission && (
                              <span
                                className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                                  activeCategory === 'hot_work'
                                    ? 'bg-orange-950/50 border-orange-700/60 text-orange-300'
                                    : 'bg-sky-950/50 border-sky-700/60 text-sky-300'
                                }`}
                              >
                                {activeCategory === 'hot_work'
                                  ? 'HOT WORK REQ'
                                  : 'COLD WORK REQ'}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400">{workNote}</div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={checked}
                          aria-label={`Toggle ${rule.label}`}
                          onClick={() => handleToggle(rule.policyKey)}
                          className={`mt-0.5 w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                            checked ? 'bg-sky-600' : 'bg-slate-700'
                          }`}
                        >
                          <span
                            className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                              checked ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </>
            );
          })()}
        </div>

        {/* Smoking, Motion & Face Attendance */}
        <div className="space-y-5">
          <div className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Flame className="w-4 h-4 text-red-400" />
              Smoking &amp; Attendance Modules
            </div>

            <div className="divide-y divide-slate-800/70">
              <div className="py-3 space-y-2.5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-xs font-medium text-slate-100 flex items-center gap-1.5">
                      <Flame className="w-3.5 h-3.5 text-orange-400" />
                      Fire &amp; Smoke Detection + Picture Stamp
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      Detect fire or smoke in camera frames, write &quot;FIRE&quot; or &quot;SMOKE&quot; on the snapshot, trigger siren alarm, and notify by Gmail.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draft.fireSmokeAlertEnabled !== false}
                    onClick={() => handleToggle('fireSmokeAlertEnabled')}
                    className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                      draft.fireSmokeAlertEnabled !== false ? 'bg-red-600' : 'bg-slate-700'
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                        draft.fireSmokeAlertEnabled !== false ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div>
                  <label
                    htmlFor="fire-alert-recipient-input"
                    className="block text-[11px] text-slate-400 mb-1"
                  >
                    Fire &amp; Smoke Email Alert Recipient
                  </label>
                  <input
                    id="fire-alert-recipient-input"
                    type="email"
                    value={draft.fireAlertRecipientEmail ?? 'aabdelfattah@asec-engineering.com'}
                    onChange={(e) => {
                      setDraft((prev) => ({
                        ...prev,
                        fireAlertRecipientEmail: e.target.value,
                      }));
                      setSavedNotice(false);
                    }}
                    placeholder="aabdelfattah@asec-engineering.com"
                    className="w-full px-3 py-1.5 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </div>

                {onGoogleSignIn && (
                  <div className="p-2.5 bg-[#0B0F17] border border-slate-800 rounded flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[11px] min-w-0">
                      <Mail className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      {gmailToken ? (
                        <span className="text-emerald-300 truncate">
                          Gmail ready{googleUser?.email ? ` (${googleUser.email})` : ''}
                        </span>
                      ) : (
                        <span className="text-slate-400">
                          Connect Google Gmail to authorize sending fire/smoke alert emails.
                        </span>
                      )}
                    </div>
                    {gmailToken ? (
                      onGoogleSignOut && (
                        <button
                          type="button"
                          onClick={() => void onGoogleSignOut()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] text-slate-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                        >
                          <LogOut className="w-3 h-3" />
                          Disconnect
                        </button>
                      )
                    ) : (
                      <GoogleSignInButton
                        loading={signingInGmail}
                        onClick={async () => {
                          setSigningInGmail(true);
                          setGmailError(null);
                          try {
                            await onGoogleSignIn();
                          } catch (err: unknown) {
                            setGmailError(
                              err instanceof Error ? err.message : 'Google sign-in failed.',
                            );
                          } finally {
                            setSigningInGmail(false);
                          }
                        }}
                      />
                    )}
                    {gmailError && (
                      <div className="w-full text-[11px] text-red-400">{gmailError}</div>
                    )}
                  </div>
                )}

                <div className="pt-2 border-t border-slate-800/70 space-y-2.5">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-medium text-slate-100 flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5 text-sky-400" />
                        Automatic System Report (Details + Picture + DB)
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Automatically email full PDF report, annotated camera snapshot, and JSON/SQL database export.
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={draft.autoSystemReportEnabled !== false}
                      onClick={() => handleToggle('autoSystemReportEnabled')}
                      className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                        draft.autoSystemReportEnabled !== false ? 'bg-emerald-600' : 'bg-slate-700'
                      }`}
                    >
                      <span
                        className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                          draft.autoSystemReportEnabled !== false ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="sys-report-email-policy"
                        className="block text-[11px] text-slate-400 mb-1"
                      >
                        System Report Recipient
                      </label>
                      <input
                        id="sys-report-email-policy"
                        type="email"
                        value={
                          draft.systemReportRecipientEmail ??
                          'aabdelfattah@asec-engineering.com'
                        }
                        onChange={(e) => {
                          setDraft((prev) => ({
                            ...prev,
                            systemReportRecipientEmail: e.target.value,
                          }));
                          setSavedNotice(false);
                        }}
                        className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="sys-report-interval-policy"
                        className="block text-[11px] text-slate-400 mb-1"
                      >
                        Auto-Send Interval
                      </label>
                      <select
                        id="sys-report-interval-policy"
                        value={draft.autoSystemReportIntervalMinutes ?? 30}
                        onChange={(e) => {
                          setDraft((prev) => ({
                            ...prev,
                            autoSystemReportIntervalMinutes: Number(e.target.value),
                          }));
                          setSavedNotice(false);
                        }}
                        className="w-full px-2.5 py-1.5 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                      >
                        <option value={5}>Every 5 min</option>
                        <option value={15}>Every 15 min</option>
                        <option value={30}>Every 30 min</option>
                        <option value={60}>Every 1 hour</option>
                        <option value={360}>Every 6 hours</option>
                        <option value={1440}>Every 24 hours</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-medium text-slate-100">
                    Smoking &amp; Vaping Detection
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Raise critical fire &amp; HSE alerts for cigarettes, cigars, or vapes.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.smokingAlertEnabled}
                  onClick={() => handleToggle('smokingAlertEnabled')}
                  className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                    draft.smokingAlertEnabled ? 'bg-red-600' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                      draft.smokingAlertEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-medium text-slate-100 flex items-center gap-1.5">
                    <ScanFace className="w-3.5 h-3.5 text-emerald-400" />
                    Face Attendance Recognition
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Match detected faces against enrolled employee portraits and log check-ins.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.faceAttendanceEnabled}
                  onClick={() => handleToggle('faceAttendanceEnabled')}
                  className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                    draft.faceAttendanceEnabled ? 'bg-emerald-600' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                      draft.faceAttendanceEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-medium text-slate-100 flex items-center gap-1.5">
                    <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                    Automatic Human Voice Greeting
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Say recognized people&apos;s names aloud in a natural human voice when detected on camera.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.voiceGreetingEnabled !== false}
                  onClick={() => handleToggle('voiceGreetingEnabled')}
                  className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                    draft.voiceGreetingEnabled !== false ? 'bg-emerald-600' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                      draft.voiceGreetingEnabled !== false ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-medium text-slate-100 flex items-center gap-1.5">
                    <Car className="w-3.5 h-3.5 text-sky-400" />
                    Car License Plate Reader (ANPR)
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Extract vehicle plates in camera frames and check against the vehicle plate registry.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.plateReaderEnabled !== false}
                  onClick={() => handleToggle('plateReaderEnabled')}
                  className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                    draft.plateReaderEnabled !== false ? 'bg-sky-600' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                      draft.plateReaderEnabled !== false ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-medium text-slate-100 flex items-center gap-1.5">
                    <Siren className="w-3.5 h-3.5 text-rose-400" />
                    Accident &amp; Collision Moving Alerts
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Detect collisions, slip/falls, and workplace accidents with live moving dashboard alerts.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.accidentAlertEnabled !== false}
                  onClick={() => handleToggle('accidentAlertEnabled')}
                  className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                    draft.accidentAlertEnabled !== false ? 'bg-rose-600' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                      draft.accidentAlertEnabled !== false ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-medium text-slate-100 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-sky-400" />
                    Auto-Log Frame Violations
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Automatically append AI vision detections to the Incidents audit stream.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.autoLogViolations}
                  onClick={() => handleToggle('autoLogViolations')}
                  className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                    draft.autoLogViolations ? 'bg-sky-600' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                      draft.autoLogViolations ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>

          <div className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                <Activity className="w-4 h-4 text-sky-400" />
                AI Motion Detection Sensitivity
              </div>
              <span className="text-xs font-mono tabular-nums text-sky-400">
                {(draft.motionSensitivity * 100).toFixed(0)}%
              </span>
            </div>
            <input
              type="range"
              min={0.15}
              max={0.95}
              step={0.05}
              value={draft.motionSensitivity}
              onChange={(e) => {
                setDraft((prev) => ({
                  ...prev,
                  motionSensitivity: Number(e.target.value),
                }));
                setSavedNotice(false);
              }}
              className="w-full accent-sky-500 cursor-pointer"
            />
            <div className="flex justify-between text-[11px] text-slate-500">
              <span>Low (Ignore Wind/Shadows)</span>
              <span>High (Micro-Movement)</span>
            </div>
          </div>

          <div className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
              <Clock className="w-4 h-4 text-sky-400" />
              Camera Capture &amp; Flagging Pacing
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Give cameras time to focus and stabilize before taking photos/videos and prevent rapid-fire duplicate alerts.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="capture-delay-select"
                  className="block text-[11px] text-slate-400 mb-1"
                >
                  Capture Countdown / Warm-Up
                </label>
                <select
                  id="capture-delay-select"
                  value={draft.captureDelaySeconds ?? 3}
                  onChange={(e) => {
                    setDraft((prev) => ({
                      ...prev,
                      captureDelaySeconds: Number(e.target.value),
                    }));
                    setSavedNotice(false);
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded text-slate-100"
                >
                  <option value={0}>0s (Instant)</option>
                  <option value={2}>2s (Quick Settle)</option>
                  <option value={3}>3s (Recommended)</option>
                  <option value={5}>5s (Steady Pose)</option>
                  <option value={10}>10s (Extended)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="flag-cooldown-select"
                  className="block text-[11px] text-slate-400 mb-1"
                >
                  Re-Flagging Cooldown Window
                </label>
                <select
                  id="flag-cooldown-select"
                  value={draft.flagCooldownSeconds ?? 8}
                  onChange={(e) => {
                    setDraft((prev) => ({
                      ...prev,
                      flagCooldownSeconds: Number(e.target.value),
                    }));
                    setSavedNotice(false);
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded text-slate-100"
                >
                  <option value={0}>0s (No Cooldown)</option>
                  <option value={5}>5s</option>
                  <option value={8}>8s (Recommended)</option>
                  <option value={15}>15s</option>
                  <option value={30}>30s</option>
                  <option value={60}>60s</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Severity Audio Alert Settings Panel */}
      <section className="bg-[#111827] border border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              {audioConfig.masterEnabled ? (
                <Volume2 className="w-4 h-4 text-sky-400" />
              ) : (
                <VolumeX className="w-4 h-4 text-slate-500" />
              )}
              Audio Alert Notifications by Severity
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Toggle audible alerts per detection severity and select built-in tones or upload custom audio files (.mp3, .wav, .ogg, max 2 MB).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <label
                htmlFor="audio-cooldown-select"
                className="text-[11px] text-slate-400"
              >
                Cooldown
              </label>
              <select
                id="audio-cooldown-select"
                value={audioConfig.cooldownSeconds}
                onChange={(e) =>
                  updateAudioConfig((prev) => ({
                    ...prev,
                    cooldownSeconds: Number(e.target.value),
                  }))
                }
                className="px-2.5 py-1 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded text-slate-100"
              >
                <option value={0}>0s (Every event)</option>
                <option value={3}>3s</option>
                <option value={5}>5s</option>
                <option value={10}>10s</option>
                <option value={30}>30s</option>
              </select>
            </div>

            <div className="flex items-center gap-2.5">
              <span className="text-xs font-medium text-slate-200">
                Master Audio
              </span>
              <button
                type="button"
                role="switch"
                aria-label="Master audio alerts toggle"
                aria-checked={audioConfig.masterEnabled}
                onClick={() =>
                  updateAudioConfig((prev) => ({
                    ...prev,
                    masterEnabled: !prev.masterEnabled,
                  }))
                }
                className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                  audioConfig.masterEnabled ? 'bg-sky-600' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                    audioConfig.masterEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        {audioError && (
          <div className="px-3.5 py-2.5 bg-red-950/35 border border-red-800/60 rounded text-xs text-red-200">
            {audioError}
          </div>
        )}

        <div className="space-y-3">
          {SEVERITY_META.map((meta) => {
            const rule = audioConfig.severities[meta.id];
            const Icon = meta.icon;
            const hasCustomAudio = Boolean(rule.customAudioDataUrl);
            const activeRow = audioConfig.masterEnabled && rule.enabled;

            return (
              <div
                key={meta.id}
                className={`p-4 bg-[#0B0F17] border rounded-md transition-colors space-y-3 ${
                  activeRow
                    ? 'border-slate-700/90'
                    : 'border-slate-800/80 opacity-80'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 text-slate-300 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2 py-0.5 font-mono text-[10px] font-semibold rounded border ${meta.badgeClass}`}
                        >
                          {meta.badgeText}
                        </span>
                        <span className="text-xs font-semibold text-slate-100">
                          {meta.title}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">
                        {meta.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => void playSeverityAlertAudio(audioConfig, meta.id, true)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-sky-200 bg-sky-950/60 border border-sky-700/60 hover:bg-sky-900/60 rounded cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                      Test Sound
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-label={`Toggle ${meta.title} audio alert`}
                      aria-checked={rule.enabled}
                      onClick={() =>
                        updateSeverityRule(meta.id, { enabled: !rule.enabled })
                      }
                      className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                        rule.enabled ? 'bg-sky-600' : 'bg-slate-700'
                      }`}
                    >
                      <span
                        className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                          rule.enabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center pt-2 border-t border-slate-800/70">
                  <div className="md:col-span-4">
                    <label
                      htmlFor={`sound-select-${meta.id}`}
                      className="block text-[11px] text-slate-400 mb-1"
                    >
                      Alert Tone / Audio Source
                    </label>
                    <select
                      id={`sound-select-${meta.id}`}
                      value={rule.preset}
                      onChange={(e) =>
                        updateSeverityRule(meta.id, {
                          preset: e.target.value as AudioAlertPreset,
                        })
                      }
                      className="w-full px-2.5 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                    >
                      <option value="siren">Built-in Dual Siren</option>
                      <option value="chime">Built-in Warning Chime</option>
                      <option value="beep">Built-in Confirmation Beep</option>
                      {hasCustomAudio && (
                        <option value="custom">
                          Custom Audio ({rule.customFileName || 'Uploaded Clip'})
                        </option>
                      )}
                    </select>
                  </div>

                  <div className="md:col-span-5">
                    <span className="block text-[11px] text-slate-400 mb-1">
                      Custom Audio File
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        ref={(el) => {
                          fileInputRefs.current[meta.id] = el;
                        }}
                        type="file"
                        accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac,.webm,.flac"
                        className="hidden"
                        onChange={(e) =>
                          void handleUploadAudio(meta.id, e.target.files?.[0])
                        }
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRefs.current[meta.id]?.click()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-[#111827] border border-slate-700 hover:bg-slate-800 rounded cursor-pointer shrink-0"
                      >
                        <Upload className="w-3.5 h-3.5 text-sky-400" />
                        {hasCustomAudio ? 'Replace Audio' : 'Upload Audio'}
                      </button>

                      {hasCustomAudio ? (
                        <div className="flex items-center gap-1.5 min-w-0 flex-1 px-2 py-1 bg-[#111827] border border-slate-800 rounded text-[11px]">
                          <span className="font-mono text-emerald-300 truncate">
                            {rule.customFileName || 'custom-alert.audio'}
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove custom audio for ${meta.title}`}
                            onClick={() => handleClearCustomAudio(meta.id)}
                            className="p-0.5 text-slate-400 hover:text-red-400 cursor-pointer shrink-0 ml-auto"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-500 truncate">
                          No custom clip uploaded (using built-in tone)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="md:col-span-3">
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="text-slate-400">Volume</span>
                      <span className="font-mono tabular-nums text-slate-200">
                        {Math.round(rule.volume * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={rule.volume}
                      onChange={(e) =>
                        updateSeverityRule(meta.id, {
                          volume: Number(e.target.value),
                        })
                      }
                      className="w-full accent-sky-500 cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

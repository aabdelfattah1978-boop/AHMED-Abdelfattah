import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Database,
  Download,
  FileText,
  FlaskConical,
  Mail,
  Send,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AiPolicyConfig, SystemReportPackage } from '../types';
import { GoogleSignInButton } from './GoogleSignInButton';
import { buildIncidentAnalyticsPdfBase64 } from '../utils/pdfReport';
import {
  buildSystemSnapshotPictureDataUrl,
  dispatchFullSystemReportEmail,
} from '../utils/systemReportDispatch';

interface SystemReportModalProps {
  open: boolean;
  policy: AiPolicyConfig;
  googleUser: User | null;
  gmailToken: string | null;
  onGoogleSignIn: () => Promise<string | null>;
  onSaveReportSettings: (patch: Partial<AiPolicyConfig>) => Promise<void>;
  onClose: () => void;
  onSentSuccess: (recipient: string, messageId: string, sentAt: string) => void;
}

export function SystemReportModal({
  open,
  policy,
  googleUser,
  gmailToken,
  onGoogleSignIn,
  onSaveReportSettings,
  onClose,
  onSentSuccess,
}: SystemReportModalProps) {
  const [recipient, setRecipient] = useState(
    policy.systemReportRecipientEmail ||
      policy.fireAlertRecipientEmail ||
      'aabdelfattah@asec-engineering.com',
  );
  const [autoEnabled, setAutoEnabled] = useState(
    policy.autoSystemReportEnabled !== false,
  );
  const [intervalMinutes, setIntervalMinutes] = useState(
    policy.autoSystemReportIntervalMinutes ?? 30,
  );
  const [pkg, setPkg] = useState<SystemReportPackage | null>(null);
  const [previewPictureUrl, setPreviewPictureUrl] = useState<string | null>(null);
  const [loadingPkg, setLoadingPkg] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [sending, setSending] = useState(false);
  const [testingBundle, setTestingBundle] = useState(false);
  const [testSummary, setTestSummary] = useState<{
    pdfKb: number;
    pictureKb: number;
    dbJsonKb: number;
    dbSqlKb: number;
    pdfDataUri: string;
    pictureDataUrl: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sentInfo, setSentInfo] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setRecipient(
      policy.systemReportRecipientEmail ||
        policy.fireAlertRecipientEmail ||
        'aabdelfattah@asec-engineering.com',
    );
    setAutoEnabled(policy.autoSystemReportEnabled !== false);
    setIntervalMinutes(policy.autoSystemReportIntervalMinutes ?? 30);
    setErrorMsg(null);
    setSentInfo(null);
    setTestSummary(null);

    let cancelled = false;
    setLoadingPkg(true);
    fetch('/api/v1/system-report/package')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then(async (data: SystemReportPackage) => {
        if (cancelled) return;
        setPkg(data);
        const pic = await buildSystemSnapshotPictureDataUrl(data);
        if (!cancelled) setPreviewPictureUrl(pic);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Unable to load system report package.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPkg(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    open,
    policy.systemReportRecipientEmail,
    policy.fireAlertRecipientEmail,
    policy.autoSystemReportEnabled,
    policy.autoSystemReportIntervalMinutes,
  ]);

  if (!open) return null;

  const handleSendNow = async (overrideToken?: string) => {
    setErrorMsg(null);
    setSentInfo(null);
    const tokenToUse = overrideToken || gmailToken;
    if (!tokenToUse) {
      setErrorMsg('Sign in with Google first to authorize automatic sending via Gmail.');
      return;
    }

    setSending(true);
    try {
      await onSaveReportSettings({
        autoSystemReportEnabled: autoEnabled,
        autoSystemReportIntervalMinutes: intervalMinutes,
        systemReportRecipientEmail: recipient.trim(),
      });
      const result = await dispatchFullSystemReportEmail({
        accessToken: tokenToUse,
        recipientEmail: recipient.trim(),
        triggerReason: 'manual',
        liveCameraPictureDataUrl: previewPictureUrl,
      });
      setSentInfo(
        `Complete System Report (PDF Details + Camera Picture + Database JSON/SQL) sent to ${result.recipient} (Gmail ID: ${result.messageId}).`,
      );
      onSentSuccess(result.recipient, result.messageId, result.sentAt);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to dispatch full system report.',
      );
    } finally {
      setSending(false);
    }
  };

  const handleSignInAndSend = async () => {
    setSigningIn(true);
    setErrorMsg(null);
    try {
      const token = await onGoogleSignIn();
      if (token) {
        await handleSendNow(token);
      }
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.',
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleTestReportBundle = async () => {
    setTestingBundle(true);
    setErrorMsg(null);
    setSentInfo(null);
    try {
      const pkgRes = await fetch('/api/v1/system-report/package');
      if (!pkgRes.ok) {
        throw new Error(`System report API returned HTTP ${pkgRes.status}.`);
      }
      const freshPkg = (await pkgRes.json()) as SystemReportPackage;
      setPkg(freshPkg);

      const pictureDataUrl = await buildSystemSnapshotPictureDataUrl(freshPkg);
      setPreviewPictureUrl(pictureDataUrl);

      const pdfB64 = buildIncidentAnalyticsPdfBase64({
        title: 'SentinelVision Complete System Report',
        scopeLabel: `All Cameras (${freshPkg.streams.length}) · DB Inventory & Incident Audit`,
        events: freshPkg.events,
        allEventsCount: freshPkg.counts.events ?? freshPkg.events.length,
        streams: freshPkg.streams,
        attendance: freshPkg.attendance,
      });

      const pdfKb = Math.max(1, Math.round((pdfB64.length * 0.75) / 1024));
      const pictureKb = Math.max(1, Math.round((pictureDataUrl.length * 0.75) / 1024));
      const dbJsonKb = freshPkg.databaseJsonText
        ? Math.max(1, Math.round(freshPkg.databaseJsonText.length / 1024))
        : 0;
      const dbSqlKb = freshPkg.databaseSqlText
        ? Math.max(1, Math.round(freshPkg.databaseSqlText.length / 1024))
        : 0;

      setTestSummary({
        pdfKb,
        pictureKb,
        dbJsonKb,
        dbSqlKb,
        pdfDataUri: `data:application/pdf;base64,${pdfB64}`,
        pictureDataUrl,
      });

      if (gmailToken) {
        await handleSendNow(gmailToken);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Report test failed.');
    } finally {
      setTestingBundle(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="system-report-modal-title"
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="w-full max-w-3xl bg-[#111827] border border-sky-700/60 rounded-lg shadow-2xl overflow-hidden my-auto">
        <div className="px-5 py-3.5 bg-sky-950/50 border-b border-sky-800/60 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Mail className="w-5 h-5 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <h2
                id="system-report-modal-title"
                className="text-sm font-bold text-white truncate"
              >
                Automatic System Report (Details + Picture + Database)
              </h2>
              <p className="text-[11px] text-sky-200/80 truncate">
                Sends executive PDF analytics, live annotated camera snapshot, and full SQLite database backup
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close system report dialog"
            onClick={onClose}
            className="p-1 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* Recipient & Schedule */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-6">
              <label
                htmlFor="sys-report-recipient"
                className="block text-[11px] text-slate-400 mb-1"
              >
                Report Recipient Email
              </label>
              <input
                id="sys-report-recipient"
                type="email"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>

            <div className="sm:col-span-3">
              <label
                htmlFor="sys-report-interval"
                className="block text-[11px] text-slate-400 mb-1"
              >
                Auto-Send Interval
              </label>
              <select
                id="sys-report-interval"
                value={intervalMinutes}
                onChange={(e) => setIntervalMinutes(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
              >
                <option value={5}>Every 5 min</option>
                <option value={15}>Every 15 min</option>
                <option value={30}>Every 30 min</option>
                <option value={60}>Every 1 hour</option>
                <option value={360}>Every 6 hours</option>
                <option value={1440}>Every 24 hours</option>
              </select>
            </div>

            <div className="sm:col-span-3 flex items-center justify-between px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded">
              <span className="text-[11px] text-slate-300 font-medium">Auto Schedule</span>
              <button
                type="button"
                role="switch"
                aria-checked={autoEnabled}
                onClick={() => setAutoEnabled((v) => !v)}
                className={`w-9 h-5 rounded-full transition-colors p-0.5 cursor-pointer ${
                  autoEnabled ? 'bg-emerald-600' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                    autoEnabled ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* 3-Part Package Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3 bg-[#0B0F17] border border-slate-800 rounded-md space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-sky-300">
                <FileText className="w-3.5 h-3.5" />
                1. Detailed Report (PDF)
              </div>
              <p className="text-[11px] text-slate-400">
                {pkg
                  ? `${pkg.streams.length} cameras, ${pkg.events.length} recent logs, health & AI module breakdown.`
                  : 'Loading analytics summary...'}
              </p>
            </div>
            <div className="p-3 bg-[#0B0F17] border border-slate-800 rounded-md space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
                <Camera className="w-3.5 h-3.5" />
                2. System Picture (JPG)
              </div>
              <p className="text-[11px] text-slate-400">
                {pkg
                  ? `Live annotated frame from ${pkg.cameraPreviewName} with alarms & DB stats.`
                  : 'Generating annotated snapshot...'}
              </p>
            </div>
            <div className="p-3 bg-[#0B0F17] border border-slate-800 rounded-md space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                <Database className="w-3.5 h-3.5" />
                3. Database (JSON + SQL)
              </div>
              <p className="text-[11px] text-slate-400">
                {pkg
                  ? pkg.databaseLocked
                    ? 'Export locked by DB admin.'
                    : `${pkg.counts.events ?? 0} events, ${pkg.counts.roster ?? 0} roster, ${pkg.counts.registeredPlates ?? 0} plates.`
                  : 'Packaging SQLite database...'}
              </p>
            </div>
          </div>

          {/* Annotated Camera Picture Preview */}
          {previewPictureUrl && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span className="font-semibold uppercase tracking-wider">
                  Attached System Picture Preview
                </span>
                {policy.lastSystemReportSentAt && (
                  <span className="inline-flex items-center gap-1 font-mono text-emerald-300">
                    <Clock className="w-3 h-3" />
                    Last sent: {new Date(policy.lastSystemReportSentAt).toLocaleTimeString()}
                  </span>
                )}
              </div>
              <img
                src={previewPictureUrl}
                alt="Annotated system snapshot"
                className="w-full max-h-56 object-contain bg-black rounded border border-slate-800"
              />
            </div>
          )}

          {/* Gmail Auth Status */}
          <div className="p-3 bg-[#0B0F17] border border-slate-800 rounded-md flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs">
              <Mail className="w-4 h-4 text-sky-400 shrink-0" />
              {gmailToken ? (
                <span className="text-emerald-300">
                  Gmail authorized{googleUser?.email ? ` (${googleUser.email})` : ''} — automatic reports active
                </span>
              ) : (
                <span className="text-slate-300">
                  Sign in with Google once to send immediately and enable automatic scheduled delivery.
                </span>
              )}
            </div>
            {!gmailToken && (
              <GoogleSignInButton
                onClick={() => void handleSignInAndSend()}
                loading={signingIn || sending}
                label="Sign in & Send Report"
              />
            )}
          </div>

          {testSummary && (
            <div className="p-3 bg-sky-950/40 border border-sky-700/60 rounded text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-sky-200">
                  Report Test Verified · All Attachments Generated Successfully
                </span>
                <div className="flex items-center gap-2">
                  <a
                    href={testSummary.pdfDataUri}
                    download="sentinelvision-system-report-test.pdf"
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] bg-sky-700/60 hover:bg-sky-600/80 text-white rounded"
                  >
                    <Download className="w-3 h-3" />
                    PDF ({testSummary.pdfKb} KB)
                  </a>
                  <a
                    href={testSummary.pictureDataUrl}
                    download="sentinelvision-picture-test.jpg"
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] bg-emerald-700/60 hover:bg-emerald-600/80 text-white rounded"
                  >
                    <Download className="w-3 h-3" />
                    Picture ({testSummary.pictureKb} KB)
                  </a>
                </div>
              </div>
              <div className="text-[11px] text-slate-300 font-mono">
                Details PDF: {testSummary.pdfKb} KB · Camera Picture JPG: {testSummary.pictureKb} KB · DB JSON: {testSummary.dbJsonKb} KB · DB SQL: {testSummary.dbSqlKb} KB
                {!gmailToken && ' · Click "Sign in & Send Report" above to email this test package to ' + recipient}
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 px-3 py-2.5 bg-red-950/50 border border-red-700/70 rounded text-xs text-red-200">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {sentInfo && (
            <div className="flex items-center gap-2 px-3 py-2.5 bg-emerald-950/50 border border-emerald-700/70 rounded text-xs text-emerald-200">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{sentInfo}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
            <span className="text-[11px] text-slate-400">
              {loadingPkg ? 'Preparing system snapshot & database...' : 'Includes PDF report, annotated JPEG picture & JSON/SQL database'}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={testingBundle || sending || loadingPkg}
                onClick={() => void handleTestReportBundle()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-sky-200 bg-sky-950/70 hover:bg-sky-900/70 border border-sky-600/60 rounded cursor-pointer disabled:opacity-50"
              >
                <FlaskConical className="w-3.5 h-3.5" />
                {testingBundle ? 'Testing...' : 'Test Report Now'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onSaveReportSettings({
                    autoSystemReportEnabled: autoEnabled,
                    autoSystemReportIntervalMinutes: intervalMinutes,
                    systemReportRecipientEmail: recipient.trim(),
                  });
                  onClose();
                }}
                className="px-3.5 py-2 text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
              >
                Save Schedule &amp; Close
              </button>
              {gmailToken && (
                <button
                  type="button"
                  disabled={sending || loadingPkg}
                  onClick={() => void handleSendNow()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  {sending ? 'Sending Package...' : 'Send Full Report Now'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

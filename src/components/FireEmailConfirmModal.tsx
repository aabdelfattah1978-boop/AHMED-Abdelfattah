import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Download,
  Flame,
  Mail,
  Send,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { GoogleSignInButton } from './GoogleSignInButton';
import { sendFireSmokeEmailViaGmail } from '../utils/gmailAuth';

export interface PendingFireEmailAlert {
  id: string;
  detectionType: 'FIRE' | 'SMOKE' | 'FIRE & SMOKE' | 'CIGARETTE' | 'SMOKING' | 'SMOKE & CIGARETTE';
  cameraName: string;
  streamId: string;
  timestamp: string;
  summary: string;
  recipientEmail: string;
  annotatedImageUrl?: string | null;
}

interface FireEmailConfirmModalProps {
  alert: PendingFireEmailAlert | null;
  googleUser: User | null;
  gmailToken: string | null;
  onGoogleSignIn: () => Promise<string | null>;
  onClose: () => void;
  onSentSuccess?: (recipient: string, messageId: string) => void;
}

export function FireEmailConfirmModal({
  alert,
  googleUser,
  gmailToken,
  onGoogleSignIn,
  onClose,
  onSentSuccess,
}: FireEmailConfirmModalProps) {
  const [recipient, setRecipient] = useState('aabdelfattah@asec-engineering.com');
  const [subject, setSubject] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sentInfo, setSentInfo] = useState<string | null>(null);

  useEffect(() => {
    if (!alert) return;
    setRecipient(alert.recipientEmail || 'aabdelfattah@asec-engineering.com');
    setSubject(
      `[SentinelVision ALARM] ${alert.detectionType} Detected on ${alert.cameraName}`,
    );
    setBodyText(
      [
        `CRITICAL SAFETY ALARM: ${alert.detectionType} DETECTED`,
        '',
        `Camera: ${alert.cameraName} (${alert.streamId})`,
        `Time: ${new Date(alert.timestamp).toLocaleString()}`,
        `Summary: ${alert.summary}`,
        '',
        `The annotated camera snapshot with the ${alert.detectionType} stamp is attached.`,
        'Please dispatch safety inspection and review the camera feed immediately.',
      ].join('\n'),
    );
    setErrorMsg(null);
    setSentInfo(null);
  }, [alert]);

  if (!alert) return null;

  const handleSignIn = async () => {
    setSigningIn(true);
    setErrorMsg(null);
    try {
      await onGoogleSignIn();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.',
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleConfirmSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    let tokenToUse = gmailToken;
    if (!tokenToUse) {
      setErrorMsg('Please sign in with Google first to authorize sending via Gmail.');
      return;
    }

    setSending(true);
    try {
      const result = await sendFireSmokeEmailViaGmail({
        accessToken: tokenToUse,
        to: recipient,
        subject,
        bodyText,
        attachmentDataUrl: alert.annotatedImageUrl,
        attachmentFilename: `sentinelvision-${alert.detectionType.toLowerCase().replace(/[^a-z]+/g, '-')}-${alert.streamId}.jpg`,
      });
      setSentInfo(`Email sent to ${recipient} (Gmail ID: ${result.id}).`);
      onSentSuccess?.(recipient, result.id);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to send alert email via Gmail.',
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="fire-email-confirm-title"
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="w-full max-w-2xl bg-[#111827] border border-red-700/70 rounded-lg shadow-2xl overflow-hidden my-auto">
        <div className="px-5 py-3.5 bg-red-950/60 border-b border-red-800/70 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Flame className="w-5 h-5 text-red-400 shrink-0" />
            <div className="min-w-0">
              <h2
                id="fire-email-confirm-title"
                className="text-sm font-bold text-white truncate"
              >
                Confirm Sending {alert.detectionType} Alert Email
              </h2>
              <p className="text-[11px] text-red-200 truncate">
                {alert.cameraName} · {new Date(alert.timestamp).toLocaleTimeString()}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close email confirmation"
            onClick={onClose}
            className="p-1 text-red-200 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleConfirmSend} className="p-5 space-y-4 text-xs">
          {alert.annotatedImageUrl && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Annotated Camera Picture (Attached)
                </span>
                <a
                  href={alert.annotatedImageUrl}
                  download={`sentinelvision-${alert.detectionType.toLowerCase()}-${alert.streamId}.jpg`}
                  className="inline-flex items-center gap-1 text-[11px] text-sky-400 hover:text-sky-300"
                >
                  <Download className="w-3 h-3" />
                  Save Picture
                </a>
              </div>
              <img
                src={alert.annotatedImageUrl}
                alt={`${alert.detectionType} alert frame`}
                className="w-full max-h-60 object-contain bg-black rounded border border-slate-800"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="fire-email-recipient"
                className="block text-[11px] text-slate-400 mb-1"
              >
                Recipient Email
              </label>
              <input
                id="fire-email-recipient"
                type="email"
                required
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label
                htmlFor="fire-email-subject"
                className="block text-[11px] text-slate-400 mb-1"
              >
                Email Subject
              </label>
              <input
                id="fire-email-subject"
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="fire-email-body"
              className="block text-[11px] text-slate-400 mb-1"
            >
              Alert Notification Message
            </label>
            <textarea
              id="fire-email-body"
              rows={4}
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
            />
          </div>

          {/* Gmail Authentication Check */}
          <div className="p-3 bg-[#0B0F17] border border-slate-800 rounded-md flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs">
              <Mail className="w-4 h-4 text-sky-400 shrink-0" />
              {gmailToken ? (
                <span className="text-emerald-300">
                  Gmail connected{googleUser?.email ? ` (${googleUser.email})` : ''} — ready to send to{' '}
                  <strong className="font-mono">{recipient}</strong>
                </span>
              ) : (
                <span className="text-slate-300">
                  Sign in with Google to send this alert email from your Gmail account.
                </span>
              )}
            </div>
            {!gmailToken && (
              <GoogleSignInButton
                onClick={() => void handleSignIn()}
                loading={signingIn}
                label="Sign in with Google"
              />
            )}
          </div>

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
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
              <Bell className="w-3.5 h-3.5 text-amber-400" />
              Email is only dispatched when you click Confirm &amp; Send Email.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={sending || !gmailToken}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-500 rounded cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                {sending ? 'Sending Email...' : 'Confirm & Send Email'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

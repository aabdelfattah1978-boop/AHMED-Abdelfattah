import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const GMAIL_SCOPES = ['https://www.googleapis.com/auth/gmail.send'];

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of GMAIL_SCOPES) {
  provider.addScope(scope);
}

// In-memory token cache only (never store OAuth access tokens in localStorage or sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export function initGmailAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthSignedOut?: (user: User | null) => void,
): () => void {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user && cachedAccessToken) {
      onAuthSuccess?.(user, cachedAccessToken);
    } else {
      if (!isSigningIn && !user) {
        cachedAccessToken = null;
      }
      onAuthSignedOut?.(user);
    }
  });
}

export async function googleSignInForGmail(): Promise<{
  user: User;
  accessToken: string;
} | null> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to obtain Gmail access token from Google sign-in.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getGmailAccessToken(): string | null {
  return cachedAccessToken;
}

export function getCurrentGoogleUser(): User | null {
  return auth.currentUser;
}

export async function logoutGmail(): Promise<void> {
  await auth.signOut();
  cachedAccessToken = null;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function encodeBase64UrlUtf8(raw: string): string {
  const bytes = new TextEncoder().encode(raw);
  return bytesToBase64(bytes)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function wrapBase6476(b64: string): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 76) {
    lines.push(b64.slice(i, i + 76));
  }
  return lines.join('\r\n');
}

export interface GmailAttachment {
  filename: string;
  mimeType: string;
  base64Content: string;
}

export interface SendGmailMultiAttachmentParams {
  accessToken: string;
  to: string;
  subject: string;
  bodyText: string;
  attachments?: GmailAttachment[];
}

export function utf8ToBase64(raw: string): string {
  return bytesToBase64(new TextEncoder().encode(raw));
}

export async function sendEmailWithAttachmentsViaGmail({
  accessToken,
  to,
  subject,
  bodyText,
  attachments = [],
}: SendGmailMultiAttachmentParams): Promise<{ id: string; threadId?: string }> {
  const recipient = to.trim();
  if (!recipient || !recipient.includes('@')) {
    throw new Error('A valid recipient email address is required.');
  }

  const boundary = `sv_boundary_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const validAttachments = attachments.filter(
    (att) => att && typeof att.base64Content === 'string' && att.base64Content.length > 0,
  );

  const mimeParts: string[] = [
    `To: ${recipient}`,
    `Subject: ${subject.replace(/[\r\n]+/g, ' ')}`,
    'MIME-Version: 1.0',
  ];

  if (validAttachments.length > 0) {
    mimeParts.push(
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      wrapBase6476(utf8ToBase64(bodyText)),
    );

    for (const att of validAttachments) {
      const safeName = att.filename.replace(/["\r\n]/g, '_');
      const cleanB64 = att.base64Content.replace(/^data:[^;]+;base64,/, '');
      mimeParts.push(
        '',
        `--${boundary}`,
        `Content-Type: ${att.mimeType}; name="${safeName}"`,
        'Content-Transfer-Encoding: base64',
        `Content-Disposition: attachment; filename="${safeName}"`,
        '',
        wrapBase6476(cleanB64),
      );
    }

    mimeParts.push('', `--${boundary}--`);
  } else {
    mimeParts.push(
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      wrapBase6476(utf8ToBase64(bodyText)),
    );
  }

  const rawMimeString = mimeParts.join('\r\n');
  const useMediaUpload = rawMimeString.length > 2_500_000;

  const res = useMediaUpload
    ? await fetch(
        'https://www.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'message/rfc822',
          },
          body: rawMimeString,
        },
      )
    : await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ raw: encodeBase64UrlUtf8(rawMimeString) }),
      });

  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    threadId?: string;
    error?: { message?: string; code?: number };
  };

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      cachedAccessToken = null;
    }
    throw new Error(
      data?.error?.message ||
        `Gmail API send failed (HTTP ${res.status}). Sign in with Google again and retry.`,
    );
  }

  return { id: data.id || 'sent', threadId: data.threadId };
}

export interface SendGmailAlertParams {
  accessToken: string;
  to: string;
  subject: string;
  bodyText: string;
  attachmentDataUrl?: string | null;
  attachmentFilename?: string;
}

export async function sendFireSmokeEmailViaGmail({
  accessToken,
  to,
  subject,
  bodyText,
  attachmentDataUrl,
  attachmentFilename = 'sentinelvision-fire-smoke-alert.jpg',
}: SendGmailAlertParams): Promise<{ id: string; threadId?: string }> {
  const attachments: GmailAttachment[] = attachmentDataUrl
    ? [
        {
          filename: attachmentFilename,
          mimeType: 'image/jpeg',
          base64Content: attachmentDataUrl.replace(/^data:image\/\w+;base64,/, ''),
        },
      ]
    : [];

  return sendEmailWithAttachmentsViaGmail({
    accessToken,
    to,
    subject,
    bodyText,
    attachments,
  });
}

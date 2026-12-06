import type { SystemReportPackage } from '../types';
import {
  sendEmailWithAttachmentsViaGmail,
  utf8ToBase64,
  type GmailAttachment,
} from './gmailAuth';
import { buildIncidentAnalyticsPdfBase64 } from './pdfReport';

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Generates an annotated 1280x720 JPEG picture combining the active camera snapshot
 * with live system health, alarm counts, and SQLite database inventory overlays.
 */
export async function buildSystemSnapshotPictureDataUrl(
  pkg: SystemReportPackage,
  overrideCameraDataUrl?: string | null,
): Promise<string> {
  const width = 1280;
  const height = 720;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Dark command center backdrop
  ctx.fillStyle = '#0B0F17';
  ctx.fillRect(0, 0, width, height);

  const imgSrc = overrideCameraDataUrl || pkg.cameraPreviewUrl;
  const img = imgSrc ? await loadImageElement(imgSrc) : null;

  const headerH = 74;
  const footerH = 92;
  const viewportY = headerH;
  const viewportH = height - headerH - footerH;

  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const scale = Math.max(width / img.naturalWidth, viewportH / img.naturalHeight);
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    const dx = (width - drawW) / 2;
    const dy = viewportY + (viewportH - drawH) / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, viewportY, width, viewportH);
    ctx.clip();
    ctx.drawImage(img, dx, dy, drawW, drawH);
    ctx.restore();
  } else {
    // Clean grid fallback when no static frame is reachable
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= width; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, viewportY);
      ctx.lineTo(x, viewportY + viewportH);
      ctx.stroke();
    }
    for (let y = viewportY; y <= viewportY + viewportH; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    ctx.fillStyle = '#94A3B8';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(`SentinelVision Live System Snapshot · ${pkg.cameraPreviewName}`, 48, viewportY + 120);
  }

  // Draw latest active camera detections onto the camera viewport
  const topDetections = pkg.events
    .filter((e) => !e.acknowledged)
    .slice(0, 4);
  topDetections.forEach((ev, idx) => {
    const isCrit =
      ev.category === 'fire_smoke' || ev.category === 'accident' || ev.severity === 'alert';
    if (ev.bbox && Array.isArray(ev.bbox) && ev.bbox.length === 4) {
      const [ymin, xmin, ymax, xmax] = ev.bbox;
      const bx = xmin * width;
      const by = viewportY + ymin * viewportH;
      const bw = Math.max(40, (xmax - xmin) * width);
      const bh = Math.max(30, (ymax - ymin) * viewportH);
      ctx.strokeStyle = isCrit ? '#EF4444' : '#F59E0B';
      ctx.lineWidth = 3;
      ctx.strokeRect(bx, by, bw, bh);

      const tag = `${ev.label.replace(/_/g, ' ').toUpperCase()} ${Math.round(ev.confidence * 100)}%`;
      ctx.font = 'bold 14px monospace';
      const tw = ctx.measureText(tag).width + 16;
      ctx.fillStyle = isCrit ? 'rgba(185, 28, 28, 0.92)' : 'rgba(180, 83, 9, 0.92)';
      ctx.fillRect(bx, Math.max(viewportY + 4, by - 24), tw, 22);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(tag, bx + 8, Math.max(viewportY + 20, by - 8));
    } else if (idx === 0) {
      const badge = `${ev.label.replace(/_/g, ' ').toUpperCase()} · ${ev.streamName}`;
      ctx.fillStyle = isCrit ? 'rgba(185, 28, 28, 0.9)' : 'rgba(180, 83, 9, 0.9)';
      ctx.fillRect(28, viewportY + 18, Math.min(540, ctx.measureText(badge).width + 120), 34);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 16px monospace';
      ctx.fillText(badge, 42, viewportY + 41);
    }
  });

  // Top Header Strip
  ctx.fillStyle = 'rgba(11, 15, 23, 0.95)';
  ctx.fillRect(0, 0, width, headerH);
  ctx.fillStyle = '#0EA5E9';
  ctx.fillRect(0, headerH - 3, width, 3);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('SENTINELVISION SYSTEM REPORT SNAPSHOT', 28, 33);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '14px monospace';
  ctx.fillText(
    `Camera: ${pkg.cameraPreviewName}  |  Generated: ${new Date(pkg.generatedAt).toLocaleString()}  |  Uptime: ${Math.floor(pkg.health.uptimeSeconds / 60)}m`,
    28,
    56,
  );

  // Active Alarms Pill in Header
  const unackedCount = pkg.events.filter((e) => !e.acknowledged).length;
  const pillText = unackedCount > 0 ? `ACTIVE ALARMS: ${unackedCount}` : 'SYSTEM NOMINAL';
  ctx.fillStyle = unackedCount > 0 ? '#DC2626' : '#059669';
  ctx.fillRect(width - 250, 18, 222, 36);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 14px monospace';
  ctx.fillText(pillText, width - 232, 41);

  // Bottom Database & Telemetry Strip
  const fy = height - footerH;
  ctx.fillStyle = 'rgba(11, 15, 23, 0.96)';
  ctx.fillRect(0, fy, width, footerH);
  ctx.fillStyle = 'rgba(51, 65, 85, 0.85)';
  ctx.fillRect(0, fy, width, 2);

  ctx.fillStyle = '#38BDF8';
  ctx.font = 'bold 14px monospace';
  ctx.fillText(
    `SQLITE DATABASE INVENTORY  |  Streams: ${pkg.counts.streams ?? pkg.streams.length}  |  Events: ${pkg.counts.events ?? pkg.events.length}  |  Roster: ${pkg.counts.roster ?? 0}  |  Attendance: ${pkg.counts.attendanceLog ?? pkg.attendance.length}  |  Plates: ${pkg.counts.registeredPlates ?? 0}`,
    28,
    fy + 32,
  );

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '13px monospace';
  ctx.fillText(
    `AI Models Active: ${pkg.installedModelsCount}  |  Learned Site Rules: ${pkg.learnedRulesCount}  |  LLM DB Insights: ${pkg.llmInsightsCount}  |  Recipient: ${pkg.recipientEmail}`,
    28,
    fy + 62,
  );

  return canvas.toDataURL('image/jpeg', 0.9);
}

export function buildSystemReportEmailBody(
  pkg: SystemReportPackage,
  triggerReason: 'automatic' | 'manual',
): string {
  const unacked = pkg.events.filter((e) => !e.acknowledged);
  const fireSmokeCount = pkg.events.filter(
    (e) => e.category === 'fire_smoke' || e.category === 'smoking',
  ).length;
  const criticalCount = pkg.events.filter((e) => e.severity === 'alert').length;
  const warningCount = pkg.events.filter((e) => e.severity === 'warning').length;

  const lines: string[] = [
    'SENTINELVISION AUTOMATED SYSTEM REPORT (DETAILS + PICTURE + DATABASE)',
    '========================================================================',
    `Dispatch Mode: ${triggerReason === 'automatic' ? 'Scheduled Automatic Dispatch' : 'Manual Operator Dispatch'}`,
    `Generated At: ${new Date(pkg.generatedAt).toLocaleString()}`,
    `Recipient: ${pkg.recipientEmail}`,
    '',
    '1. SYSTEM HEALTH & RUNTIME DETAILS',
    `   - Server Status: ${pkg.health.status.toUpperCase()} (${pkg.health.service})`,
    `   - Runtime Target: ${pkg.health.pythonRuntimeTarget}`,
    `   - Uptime: ${pkg.health.uptimeSeconds} seconds`,
    `   - Active Cameras: ${pkg.health.activeStreams} / ${pkg.health.totalStreams}`,
    `   - Vision AI Configured: ${pkg.health.visionInferenceConfigured ? 'Yes (Gemini Vision + TTS)' : 'Fallback Mode'}`,
    `   - Installed AI Models: ${pkg.installedModelsCount} | Learned Site Rules: ${pkg.learnedRulesCount} | LLM DB Insights: ${pkg.llmInsightsCount}`,
    '',
    '2. LIVE ALARMS & INCIDENT SUMMARY',
    `   - Total Logged Events: ${pkg.counts.events ?? pkg.events.length}`,
    `   - Unacknowledged Active Alarms: ${unacked.length}`,
    `   - Critical Alerts: ${criticalCount} | Warnings: ${warningCount} | Fire/Smoke/Smoking: ${fireSmokeCount}`,
    '',
    '   Recent Incidents:',
    ...(pkg.events.slice(0, 8).map(
      (ev, i) =>
        `   ${i + 1}. [${ev.severity.toUpperCase()}] ${ev.label.replace(/_/g, ' ')} on ${ev.streamName} (${Math.round(ev.confidence * 100)}%) - ${new Date(ev.timestamp).toLocaleTimeString()}${ev.acknowledged ? ' [ACK]' : ' [ACTIVE]'}`,
    ) || ['   No incidents recorded.']),
    '',
    '3. CAMERA CHANNELS',
    ...pkg.streams.map(
      (s) =>
        `   - ${s.name} (${s.id}) · ${s.sourceType.toUpperCase()} · ${s.enabled ? s.status.toUpperCase() : 'DISABLED'} · Modules: ${s.aiModules.join(', ')}`,
    ),
    '',
    '4. DATABASE TABLE INVENTORY (ATTACHED AS JSON & SQL)',
    ...Object.entries(pkg.counts).map(([tbl, count]) => `   - ${tbl}: ${count} record(s)`),
    '',
    '5. ATTACHMENTS INCLUDED WITH THIS EMAIL',
    '   - sentinelvision-system-report.pdf (Full executive analytics, cameras & incident log PDF)',
    '   - sentinelvision-camera-picture.jpg (Annotated live camera snapshot with telemetry & DB overlay)',
    pkg.databaseLocked
      ? '   - Note: Database JSON/SQL export files were omitted because administrator export lock is active.'
      : '   - sentinelvision-database.json & sentinelvision-schema.sql (Complete portable database backup)',
  ];

  return lines.join('\n');
}

export interface DispatchSystemReportResult {
  messageId: string;
  sentAt: string;
  recipient: string;
  pictureDataUrl: string;
  counts: Record<string, number>;
  databaseIncluded: boolean;
}

export async function dispatchFullSystemReportEmail(options: {
  accessToken: string;
  recipientEmail?: string;
  triggerReason?: 'automatic' | 'manual';
  liveCameraPictureDataUrl?: string | null;
}): Promise<DispatchSystemReportResult> {
  const pkgRes = await fetch('/api/v1/system-report/package');
  if (!pkgRes.ok) {
    throw new Error(`Unable to build system report package (HTTP ${pkgRes.status}).`);
  }
  const pkg = (await pkgRes.json()) as SystemReportPackage;

  const recipient = (
    options.recipientEmail ||
    pkg.recipientEmail ||
    'aabdelfattah@asec-engineering.com'
  ).trim();
  const triggerReason = options.triggerReason ?? 'manual';
  const dateStamp = new Date(pkg.generatedAt).toISOString().slice(0, 10);

  const [pictureDataUrl, pdfBase64] = await Promise.all([
    buildSystemSnapshotPictureDataUrl(pkg, options.liveCameraPictureDataUrl),
    Promise.resolve(
      buildIncidentAnalyticsPdfBase64({
        title: 'SentinelVision Complete System Report',
        scopeLabel: `All Cameras (${pkg.streams.length}) · DB Inventory & Incident Audit`,
        events: pkg.events,
        allEventsCount: pkg.counts.events ?? pkg.events.length,
        streams: pkg.streams,
        attendance: pkg.attendance,
      }),
    ),
  ]);

  const attachments: GmailAttachment[] = [];
  if (pdfBase64) {
    attachments.push({
      filename: `sentinelvision-system-report-${dateStamp}.pdf`,
      mimeType: 'application/pdf',
      base64Content: pdfBase64,
    });
  }
  if (pictureDataUrl) {
    attachments.push({
      filename: `sentinelvision-camera-picture-${dateStamp}.jpg`,
      mimeType: 'image/jpeg',
      base64Content: pictureDataUrl.replace(/^data:image\/\w+;base64,/, ''),
    });
  }
  if (pkg.databaseJsonText) {
    attachments.push({
      filename: `sentinelvision-database-${dateStamp}.json`,
      mimeType: 'application/json',
      base64Content: utf8ToBase64(pkg.databaseJsonText),
    });
  }
  if (pkg.databaseSqlText) {
    attachments.push({
      filename: `sentinelvision-schema-${dateStamp}.sql`,
      mimeType: 'application/sql',
      base64Content: utf8ToBase64(pkg.databaseSqlText),
    });
  }

  const unackedCount = pkg.events.filter((e) => !e.acknowledged).length;
  const subject = `[SentinelVision System Report] ${pkg.health.activeStreams}/${pkg.health.totalStreams} Cams · ${unackedCount} Active Alarms · DB (${pkg.counts.events ?? pkg.events.length} Events)`;
  const bodyText = buildSystemReportEmailBody(
    { ...pkg, recipientEmail: recipient },
    triggerReason,
  );

  const gmailResult = await sendEmailWithAttachmentsViaGmail({
    accessToken: options.accessToken,
    to: recipient,
    subject,
    bodyText,
    attachments,
  });

  const sentAt = new Date().toISOString();
  await fetch('/api/v1/system-report/mark-sent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sentAt }),
  }).catch(() => {});

  return {
    messageId: gmailResult.id,
    sentAt,
    recipient,
    pictureDataUrl,
    counts: pkg.counts,
    databaseIncluded: Boolean(pkg.databaseJsonText),
  };
}

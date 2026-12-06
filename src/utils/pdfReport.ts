import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  AttendanceRecord,
  CameraStream,
  DetectionEvent,
  EventCategory,
} from '../types';

export interface PdfReportOptions {
  title?: string;
  scopeLabel?: string;
  events: DetectionEvent[];
  allEventsCount?: number;
  streams: CameraStream[];
  attendance?: AttendanceRecord[];
  filename?: string;
}

const CATEGORY_LABELS: Record<EventCategory, string> = {
  fire_smoke: 'Fire & Smoke',
  hse_ppe: 'HSE PPE',
  smoking: 'Smoking',
  intrusion: 'Zone Intrusion',
  motion: 'AI Motion',
  face_attendance: 'Face Attendance',
  anpr: 'Plate Reader (ANPR)',
  accident: 'Accident Alert',
};

function getFinalY(doc: jsPDF, fallback: number): number {
  const internal = doc as unknown as { lastAutoTable?: { finalY?: number } };
  return typeof internal.lastAutoTable?.finalY === 'number'
    ? internal.lastAutoTable.finalY
    : fallback;
}

function createIncidentAnalyticsPdfDoc({
  title = 'SentinelVision Operations & Incident Report',
  scopeLabel = 'Current Dashboard Snapshot',
  events,
  allEventsCount,
  streams,
  attendance = [],
}: PdfReportOptions): { doc: jsPDF; dateStamp: string } {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 36;
  const contentW = pageWidth - marginX * 2;
  const generatedAt = new Date();
  const dateStamp = generatedAt.toISOString().slice(0, 10);

  // Header Banner
  doc.setFillColor(11, 15, 23);
  doc.rect(0, 0, pageWidth, 84, 'F');
  doc.setFillColor(14, 165, 233);
  doc.rect(0, 81, pageWidth, 3, 'F');

  doc.setTextColor(248, 250, 252);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(title, marginX, 34);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(148, 163, 184);
  doc.text(`Scope: ${scopeLabel}`, marginX, 52);
  doc.text(
    `Generated: ${generatedAt.toLocaleString([], {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })}`,
    marginX,
    67,
  );

  // Summary KPIs
  const criticalCount = events.filter((e) => e.severity === 'alert').length;
  const warningCount = events.filter((e) => e.severity === 'warning').length;
  const nominalCount = events.filter((e) => e.severity === 'nominal').length;
  const accidentEvents = events.filter((e) => e.category === 'accident');
  const unackedAccidents = accidentEvents.filter((e) => !e.acknowledged).length;
  const activeStreams = streams.filter((s) => s.enabled).length;
  const uniquePeople = new Set(attendance.map((a) => a.employeeId)).size;

  let cursorY = 104;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Executive Analytics Summary', marginX, cursorY);

  cursorY += 10;
  const cardGap = 10;
  const cardW = (contentW - cardGap * 3) / 4;
  const cardH = 54;

  const kpiCards = [
    {
      label: 'Logged Incidents',
      value: `${events.length}`,
      sub:
        typeof allEventsCount === 'number' && allEventsCount !== events.length
          ? `of ${allEventsCount} total`
          : `${nominalCount} nominal`,
      accent: [14, 165, 233] as [number, number, number],
    },
    {
      label: 'Alerts / Warnings',
      value: `${criticalCount} / ${warningCount}`,
      sub: 'Critical / PPE Warn',
      accent: [239, 68, 68] as [number, number, number],
    },
    {
      label: 'Accident Alerts',
      value: `${accidentEvents.length}`,
      sub: `${unackedAccidents} unacknowledged`,
      accent: [244, 63, 94] as [number, number, number],
    },
    {
      label: 'Cameras / Roster',
      value: `${activeStreams}/${streams.length} cam`,
      sub: `${uniquePeople} checked in`,
      accent: [16, 185, 129] as [number, number, number],
    },
  ];

  kpiCards.forEach((card, idx) => {
    const x = marginX + idx * (cardW + cardGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, cursorY, cardW, cardH, 4, 4, 'FD');

    doc.setFillColor(card.accent[0], card.accent[1], card.accent[2]);
    doc.rect(x, cursorY, 3, cardH, 'F');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(card.label, x + 10, cursorY + 15);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text(card.value, x + 10, cursorY + 34);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(card.sub, x + 10, cursorY + 46);
  });

  cursorY += cardH + 20;

  // Detection Module Breakdown Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('Detection Module Analytics', marginX, cursorY);

  const totalDenominator = Math.max(1, events.length);
  const categoryRows = (Object.keys(CATEGORY_LABELS) as EventCategory[]).map((cat) => {
    const matching = events.filter((e) => e.category === cat);
    const alerts = matching.filter((e) => e.severity === 'alert').length;
    const warnings = matching.filter((e) => e.severity === 'warning').length;
    const share = `${Math.round((matching.length / totalDenominator) * 100)}%`;
    return [
      CATEGORY_LABELS[cat],
      String(matching.length),
      String(alerts),
      String(warnings),
      share,
    ];
  });

  autoTable(doc, {
    startY: cursorY + 8,
    margin: { left: marginX, right: marginX },
    head: [['AI Module', 'Total Events', 'Critical Alerts', 'Warnings', 'Share']],
    body: categoryRows,
    theme: 'grid',
    styles: {
      fontSize: 8.5,
      cellPadding: 5,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.5,
    },
    headStyles: {
      fillColor: [17, 24, 39],
      textColor: [248, 250, 252],
      fontStyle: 'bold',
    },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
    },
  });

  cursorY = getFinalY(doc, cursorY + 120) + 18;

  // Camera & NVR Channel Activity Table
  if (cursorY > pageHeight - 150) {
    doc.addPage();
    cursorY = 42;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('Camera & NVR Channel Activity', marginX, cursorY);

  const cameraRows = streams.map((cam) => {
    const camEvents = events.filter((e) => e.streamId === cam.id);
    const camViolations = camEvents.filter((e) => e.severity !== 'nominal').length;
    return [
      cam.name,
      cam.sourceType.toUpperCase(),
      cam.enabled ? cam.status.toUpperCase() : 'DISABLED',
      cam.aiModules.join(', ') || 'none',
      String(camEvents.length),
      String(camViolations),
    ];
  });

  autoTable(doc, {
    startY: cursorY + 8,
    margin: { left: marginX, right: marginX },
    head: [['Camera / Channel', 'Source', 'Status', 'Enabled AI Modules', 'Events', 'Alerts/Warn']],
    body:
      cameraRows.length > 0
        ? cameraRows
        : [['No camera channels configured', '-', '-', '-', '0', '0']],
    theme: 'striped',
    styles: {
      fontSize: 8,
      cellPadding: 5,
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: [17, 24, 39],
      textColor: [248, 250, 252],
      fontStyle: 'bold',
    },
    columnStyles: {
      3: { cellWidth: 155 },
      4: { halign: 'right' },
      5: { halign: 'right' },
    },
  });

  cursorY = getFinalY(doc, cursorY + 120) + 20;

  // Incident Log Table
  if (cursorY > pageHeight - 140) {
    doc.addPage();
    cursorY = 42;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`Incident Log (${events.length} entries)`, marginX, cursorY);

  const incidentRows = events.map((evt) => {
    const ts = new Date(evt.timestamp);
    const timeStr = Number.isFinite(ts.getTime())
      ? ts.toLocaleString([], {
          month: 'short',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        })
      : evt.timestamp;
    const details = evt.acknowledged
      ? `${evt.zoneName || 'Perimeter'} [ACK]`
      : evt.zoneName || evt.summary || 'Perimeter Sweep';
    return [
      timeStr,
      evt.streamName,
      CATEGORY_LABELS[evt.category] ?? evt.category,
      evt.label.replace(/_/g, ' '),
      evt.severity.toUpperCase(),
      `${Math.round(evt.confidence * 100)}%`,
      details,
    ];
  });

  autoTable(doc, {
    startY: cursorY + 8,
    margin: { left: marginX, right: marginX, bottom: 40 },
    head: [['Timestamp', 'Camera', 'Module', 'Detection', 'Severity', 'Conf', 'Zone / Status']],
    body:
      incidentRows.length > 0
        ? incidentRows
        : [['-', '-', '-', 'No incident records in current scope', '-', '-', '-']],
    theme: 'grid',
    styles: {
      fontSize: 7.5,
      cellPadding: 4.5,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.5,
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [17, 24, 39],
      textColor: [248, 250, 252],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { cellWidth: 74 },
      1: { cellWidth: 82 },
      2: { cellWidth: 68 },
      3: { cellWidth: 78 },
      4: { cellWidth: 48, halign: 'center', fontStyle: 'bold' },
      5: { cellWidth: 34, halign: 'right' },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 4) {
        const val = String(data.cell.raw ?? '').toUpperCase();
        if (val === 'ALERT') {
          data.cell.styles.textColor = [220, 38, 38];
        } else if (val === 'WARNING') {
          data.cell.styles.textColor = [217, 119, 6];
        } else if (val === 'NOMINAL') {
          data.cell.styles.textColor = [5, 150, 105];
        }
      }
    },
  });

  // Footer across all pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(marginX, pageHeight - 28, pageWidth - marginX, pageHeight - 28);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `SentinelVision Security & HSE Analytics · ${dateStamp}`,
      marginX,
      pageHeight - 15,
    );
    doc.text(
      `Page ${p} of ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 15,
      { align: 'right' },
    );
  }

  return { doc, dateStamp };
}

export function exportIncidentAnalyticsPdf(options: PdfReportOptions): void {
  const { doc, dateStamp } = createIncidentAnalyticsPdfDoc(options);
  doc.save(options.filename || `sentinelvision-report-${dateStamp}.pdf`);
}

export function buildIncidentAnalyticsPdfBase64(options: PdfReportOptions): string {
  const { doc } = createIncidentAnalyticsPdfDoc(options);
  const dataUri = doc.output('datauristring');
  const commaIdx = dataUri.indexOf(',');
  return commaIdx >= 0 ? dataUri.slice(commaIdx + 1) : '';
}

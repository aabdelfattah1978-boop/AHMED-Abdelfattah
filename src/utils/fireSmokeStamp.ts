import type { DetectionBox } from '../types';

export type HazardStampTag = 'FIRE' | 'SMOKE' | 'CIGARETTE' | 'SMOKING';

export function isFireLabel(label: string): boolean {
  const l = label.trim().toLowerCase();
  return l === 'fire' || l.includes('fire') || l.includes('flame') || l.includes('blaze') || l.includes('ember');
}

export function isSmokingOrCigaretteLabel(label: string): boolean {
  const l = label.trim().toLowerCase();
  return (
    l.includes('cigarette') ||
    l.includes('cigar') ||
    l.includes('smoking') ||
    l.includes('vape') ||
    l.includes('e_cigarette') ||
    l.includes('e-cigarette')
  );
}

export function isSmokeLabel(label: string): boolean {
  const l = label.trim().toLowerCase();
  return (
    (l === 'smoke' || l.includes('smoke') || l.includes('fume') || l.includes('plume')) &&
    !isSmokingOrCigaretteLabel(l)
  );
}

export function formatFireSmokeTag(label: string): 'FIRE' | 'SMOKE' | null {
  if (isFireLabel(label)) return 'FIRE';
  if (isSmokeLabel(label)) return 'SMOKE';
  return null;
}

export function formatHazardTag(label: string): HazardStampTag | null {
  if (isFireLabel(label)) return 'FIRE';
  if (isSmokeLabel(label)) return 'SMOKE';
  const l = label.trim().toLowerCase();
  if (l.includes('cigarette') || l.includes('cigar')) return 'CIGARETTE';
  if (isSmokingOrCigaretteLabel(l)) return 'SMOKING';
  return null;
}

/**
 * Burns "FIRE" / "SMOKE" / "CIGARETTE" / "SMOKING" hazard stamps, bounding boxes, and
 * camera metadata directly into a JPEG image data URL so the alert picture displays the label clearly.
 */
export function stampFireSmokeOnImage(
  imageDataUrl: string,
  detections: DetectionBox[],
  streamName: string,
  timestampIso = new Date().toISOString(),
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const w = Math.max(1, img.naturalWidth || img.width);
      const h = Math.max(1, img.naturalHeight || img.height);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(imageDataUrl);
        return;
      }

      ctx.drawImage(img, 0, 0, w, h);

      const hazardDetections = detections.filter(
        (d) =>
          formatHazardTag(d.label) !== null ||
          d.category === 'fire_smoke' ||
          d.category === 'smoking',
      );
      const tags = hazardDetections.map(
        (d) =>
          formatHazardTag(d.label) ??
          (d.category === 'smoking' ? 'CIGARETTE' : 'FIRE'),
      );
      const hasFire = tags.includes('FIRE');
      const hasSmoke = tags.includes('SMOKE');
      const hasCigarette = tags.includes('CIGARETTE');
      const hasSmoking = tags.includes('SMOKING');

      const bannerWord =
        hasFire && hasSmoke
          ? 'FIRE & SMOKE'
          : hasFire
          ? 'FIRE'
          : hasSmoke && (hasCigarette || hasSmoking)
          ? 'SMOKE & CIGARETTE'
          : hasSmoke
          ? 'SMOKE'
          : hasCigarette
          ? 'CIGARETTE'
          : hasSmoking
          ? 'SMOKING'
          : 'FIRE / SMOKE';

      // Draw boxes and bold hazard labels over each detected region
      for (const det of hazardDetections) {
        if (!Array.isArray(det.bbox) || det.bbox.length !== 4) continue;
        const [ymin, xmin, ymax, xmax] = det.bbox;
        const x = Math.max(0, xmin * w);
        const y = Math.max(0, ymin * h);
        const bw = Math.max(24, (xmax - xmin) * w);
        const bh = Math.max(24, (ymax - ymin) * h);
        const tag =
          formatHazardTag(det.label) ??
          (det.category === 'smoking' ? 'CIGARETTE' : 'FIRE');
        const strokeColor =
          tag === 'FIRE'
            ? '#EF4444'
            : tag === 'SMOKE'
            ? '#F97316'
            : '#E11D48';
        const fillTint =
          tag === 'FIRE'
            ? 'rgba(239, 68, 68, 0.22)'
            : tag === 'SMOKE'
            ? 'rgba(249, 115, 22, 0.22)'
            : 'rgba(225, 29, 72, 0.22)';

        ctx.fillStyle = fillTint;
        ctx.fillRect(x, y, bw, bh);
        ctx.lineWidth = Math.max(3, Math.round(w * 0.005));
        ctx.strokeStyle = strokeColor;
        ctx.strokeRect(x, y, bw, bh);

        const fontSize = Math.max(18, Math.round(w * 0.032));
        ctx.font = `900 ${fontSize}px "JetBrains Mono", "Plus Jakarta Sans", sans-serif`;
        const text = `${tag} ${(Math.min(1, det.confidence) * 100).toFixed(0)}%`;
        const tw = ctx.measureText(text).width;
        const padX = Math.round(fontSize * 0.45);
        const boxH = Math.round(fontSize * 1.45);
        const labelY = y > boxH + 6 ? y - boxH : y;

        ctx.fillStyle = strokeColor;
        ctx.fillRect(x, labelY, tw + padX * 2, boxH);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(text, x + padX, labelY + boxH - Math.round(fontSize * 0.3));
      }

      // Write bold hazard stamp directly across the top of the picture
      const bannerFont = Math.max(24, Math.round(w * 0.052));
      const metaFont = Math.max(12, Math.round(w * 0.02));
      const bannerH = Math.round(bannerFont * 1.55 + metaFont * 1.6);

      ctx.fillStyle = hasFire
        ? 'rgba(185, 28, 28, 0.88)'
        : hasSmoke
        ? 'rgba(194, 65, 12, 0.88)'
        : 'rgba(190, 18, 60, 0.88)';
      ctx.fillRect(0, 0, w, bannerH);

      ctx.font = `900 ${bannerFont}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(bannerWord, Math.round(w * 0.03), Math.round(bannerFont * 1.15));

      ctx.font = `600 ${metaFont}px "JetBrains Mono", monospace`;
      ctx.fillStyle = '#FEF2F2';
      const timeLabel = new Date(timestampIso).toLocaleString();
      ctx.fillText(
        `${streamName} · ALARM TRIGGERED · ${timeLabel}`,
        Math.round(w * 0.03),
        bannerH - Math.round(metaFont * 0.55),
      );

      resolve(canvas.toDataURL('image/jpeg', 0.9));
    };
    img.onerror = () => resolve(imageDataUrl);
    img.src = imageDataUrl;
  });
}

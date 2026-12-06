import type { AiModule, DetectionBox, RoiZone, ZonePoint } from '../types';

export function pointInPolygon(px: number, py: number, polygon: ZonePoint[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + Number.EPSILON) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function findZoneViolation(
  bbox: [number, number, number, number],
  label: string,
  zones: RoiZone[],
): RoiZone | null {
  const [ymin, xmin, ymax, xmax] = bbox;
  const cx = (xmin + xmax) / 2;
  const cy = (ymin + ymax) / 2;
  const normalizedLabel = label.toLowerCase();

  for (const zone of zones) {
    if (!zone.enabled || zone.points.length < 3) continue;
    const classMatches =
      zone.classes.length === 0 ||
      zone.classes.some((c) => normalizedLabel.includes(c.toLowerCase()));
    if (!classMatches) continue;

    if (
      pointInPolygon(cx, cy, zone.points) ||
      pointInPolygon(cx, ymax, zone.points)
    ) {
      return zone;
    }
  }
  return null;
}

export function getSimulatedDetections(
  streamId: string,
  elapsedSec: number,
  zones: RoiZone[],
  aiModules: AiModule[] = ['motion', 'hse_ppe'],
): DetectionBox[] {
  const sway = Math.sin(elapsedSec * 1.4) * 0.012;
  const bob = Math.cos(elapsedSec * 1.1) * 0.008;

  let raw: Array<{
    id: string;
    label: string;
    conf: number;
    trackId: string;
    category: DetectionBox['category'];
    isViolation?: boolean;
    bbox: [number, number, number, number];
  }> = [];

  if (streamId === 'cam-dock-01') {
    raw = [
      {
        id: 'sim-dock-1',
        label: 'forklift',
        conf: 0.94,
        trackId: 'T-104',
        category: 'motion',
        bbox: [0.49 + bob * 0.4, 0.58 + sway * 1.6, 0.64 + bob * 0.4, 0.71 + sway * 1.6],
      },
      {
        id: 'sim-dock-2',
        label: 'vehicle',
        conf: 0.96,
        trackId: 'T-101',
        category: 'motion',
        bbox: [0.48, 0.29, 0.72, 0.47],
      },
      {
        id: 'sim-dock-3',
        label: aiModules.includes('hse_ppe') ? 'missing_hardhat' : 'person',
        conf: 0.89,
        trackId: 'T-108',
        category: aiModules.includes('hse_ppe') ? 'hse_ppe' : 'motion',
        isViolation: aiModules.includes('hse_ppe'),
        bbox: [0.51 + bob * 0.5, 0.47 - sway * 0.8, 0.64 + bob * 0.5, 0.51 - sway * 0.8],
      },
      {
        id: 'sim-dock-4',
        label: 'pallet',
        conf: 0.84,
        trackId: 'T-112',
        category: 'motion',
        bbox: [0.64, 0.72, 0.89, 0.86],
      },
    ];
  } else if (streamId === 'cam-lobby-02') {
    raw = [
      {
        id: 'sim-lobby-1',
        label: 'person',
        conf: 0.93,
        trackId: 'T-203',
        category: aiModules.includes('face_attendance') ? 'face_attendance' : 'motion',
        bbox: [0.74 + bob, 0.37 + sway, 0.98 + bob, 0.43 + sway],
      },
      {
        id: 'sim-lobby-2',
        label: 'person',
        conf: 0.91,
        trackId: 'T-205',
        category: aiModules.includes('face_attendance') ? 'face_attendance' : 'motion',
        bbox: [0.76 - bob * 0.6, 0.45 - sway * 0.7, 0.99 - bob * 0.6, 0.51 - sway * 0.7],
      },
      {
        id: 'sim-lobby-3',
        label: 'person',
        conf: 0.88,
        trackId: 'T-209',
        category: 'motion',
        bbox: [0.63 + bob * 0.5, 0.64 + sway, 0.83 + bob * 0.5, 0.70 + sway],
      },
      {
        id: 'sim-lobby-4',
        label: 'person',
        conf: 0.86,
        trackId: 'T-211',
        category: 'motion',
        bbox: [0.62, 0.47, 0.77, 0.51],
      },
    ];
  } else if (streamId === 'cam-dc-03') {
    const patrolPhase = (Math.sin(elapsedSec * 0.55) + 1) * 0.5;
    if (patrolPhase > 0.35) {
      const yShift = (patrolPhase - 0.35) * 0.08;
      raw = [
        {
          id: 'sim-dc-1',
          label: 'equipment',
          conf: 0.82,
          trackId: 'T-301',
          category: 'motion',
          bbox: [0.22, 0.01, 0.96, 0.42],
        },
        {
          id: 'sim-dc-2',
          label: 'equipment',
          conf: 0.81,
          trackId: 'T-302',
          category: 'motion',
          bbox: [0.20, 0.57, 0.96, 0.99],
        },
      ];
      if (patrolPhase > 0.68) {
        raw.push({
          id: 'sim-dc-3',
          label: aiModules.includes('hse_ppe') ? 'safety_vest' : 'person',
          conf: 0.79,
          trackId: 'T-309',
          category: aiModules.includes('hse_ppe') ? 'hse_ppe' : 'motion',
          bbox: [0.46 + yShift, 0.47, 0.64 + yShift, 0.53],
        });
      }
    }
  }

  return raw.map((item) => {
    const clamped: [number, number, number, number] = [
      Math.max(0, Math.min(1, item.bbox[0])),
      Math.max(0, Math.min(1, item.bbox[1])),
      Math.max(0, Math.min(1, item.bbox[2])),
      Math.max(0, Math.min(1, item.bbox[3])),
    ];
    const violated = findZoneViolation(clamped, item.label, zones);
    return {
      id: item.id,
      label: item.label,
      confidence: item.conf,
      bbox: clamped,
      trackId: item.trackId,
      category: violated ? 'intrusion' : item.category,
      isViolation: Boolean(violated) || Boolean(item.isViolation),
      zoneViolation: violated ? violated.name : null,
    };
  });
}

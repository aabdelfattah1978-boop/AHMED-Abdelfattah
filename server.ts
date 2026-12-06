import 'dotenv/config';
import express from 'express';
import crypto from 'crypto';
import dns from 'dns/promises';
import http from 'http';
import net from 'net';
import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionDeclaration,
} from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { PYTHON_SERVER_FILES } from './src/data/pythonServerFiles.ts';
import {
  buildPlatformReadme,
  buildSqlDump,
  buildSqliteDatabaseBuffer,
  SCHEMA_SQL,
  type DatabaseSnapshot,
} from './server-db-export.ts';
import {
  executeReadOnlySql,
  getLiveSqliteBinaryBuffer,
  getLiveSqliteMeta,
  initLiveSqliteEngine,
  queryTablePreview,
  syncSnapshotToSqlite,
} from './server-sqlite.ts';
import {
  buildEnsembleVisionContext,
  DEFAULT_AI_MODEL_PROFILES,
  DEFAULT_LEARNED_SITE_MEMORY,
  DEFAULT_SAFETY_PLAYBOOKS,
  evaluateSafetyPlaybooks,
} from './server-model-knowledge.ts';
import {
  getMissionById,
  OSHA_PPE_CATALOG,
  type OshaWorkCategory,
  type PpeItemKey,
} from './src/utils/oshaPpeStandards.ts';
import type {
  AgentEnhancementAction,
  AgentIncidentAudit,
  AgentToolStep,
  AgentVerificationCheck,
  AiModelProfile,
  AiModule,
  AiPolicyConfig,
  AttendanceRecord,
  AudioAlertPreset,
  AudioAlertsConfig,
  CameraStream,
  DatabaseLlmChatResult,
  DbAdminPermission,
  DbAdminRole,
  DbAdministrator,
  DbLearningInsight,
  DetectionBox,
  DetectionEvent,
  EventCategory,
  LearnedRuleType,
  LearnedSiteRule,
  MobilePairSession,
  ModelFamily,
  NvrVendor,
  PlateReadRecord,
  PreWorkPpeCheck,
  PreWorkPpeItemStatus,
  RegisteredPlate,
  RoiZone,
  RosterPerson,
  RtspBatchCameraResult,
  RtspBatchReport,
  RtspDiagnosticResult,
  RtspDiagnosticStep,
  SafetyPlaybook,
  SavedCameraView,
  SeverityAudioRule,
  ZonePoint,
} from './src/types.ts';

const PORT = 3000;
const STARTED_AT = Date.now();

// Dedicated v1beta Gemini client for speechMetadata / speechConfig TTS calls
const voiceTtsCache = new Map<string, string>();
let sharedTtsAi: GoogleGenAI | null = null;
function getTtsGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  if (!sharedTtsAi) {
    sharedTtsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedTtsAi;
}

// Private credential vault kept server-side only (never returned in plain text to browser)
const streamSecretRtspMap = new Map<string, string>();

const DEFAULT_AUDIO_ALERTS: AudioAlertsConfig = {
  masterEnabled: true,
  cooldownSeconds: 5,
  severities: {
    alert: { enabled: true, preset: 'siren', volume: 0.85 },
    warning: { enabled: true, preset: 'chime', volume: 0.7 },
    nominal: { enabled: false, preset: 'beep', volume: 0.45 },
  },
};

function sanitizeSeverityAudioRule(
  raw: unknown,
  fallback: SeverityAudioRule,
): SeverityAudioRule {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const allowedPresets: AudioAlertPreset[] = ['siren', 'chime', 'beep', 'custom'];
  const preset =
    typeof obj.preset === 'string' && allowedPresets.includes(obj.preset as AudioAlertPreset)
      ? (obj.preset as AudioAlertPreset)
      : fallback.preset;
  const volume =
    typeof obj.volume === 'number' && Number.isFinite(obj.volume)
      ? Math.max(0, Math.min(1, obj.volume))
      : fallback.volume;
  const rawDataUrl = typeof obj.customAudioDataUrl === 'string' ? obj.customAudioDataUrl.trim() : '';
  const validDataUrl =
    rawDataUrl.length <= 3_000_000 &&
    /^data:audio\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i.test(rawDataUrl)
      ? rawDataUrl
      : undefined;
  const customFileName =
    typeof obj.customFileName === 'string' && obj.customFileName.trim()
      ? obj.customFileName.trim().slice(0, 120)
      : undefined;

  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : fallback.enabled,
    preset: preset === 'custom' && !validDataUrl ? fallback.preset : preset,
    customFileName: validDataUrl ? customFileName : undefined,
    customAudioDataUrl: validDataUrl,
    volume,
  };
}

function sanitizeAudioAlerts(raw: unknown, current?: AudioAlertsConfig): AudioAlertsConfig {
  const base = current ?? DEFAULT_AUDIO_ALERTS;
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const sev = (obj.severities && typeof obj.severities === 'object'
    ? obj.severities
    : {}) as Record<string, unknown>;

  return {
    masterEnabled:
      typeof obj.masterEnabled === 'boolean' ? obj.masterEnabled : base.masterEnabled,
    cooldownSeconds:
      typeof obj.cooldownSeconds === 'number' && Number.isFinite(obj.cooldownSeconds)
        ? Math.max(0, Math.min(120, Math.round(obj.cooldownSeconds)))
        : base.cooldownSeconds,
    severities: {
      alert: sanitizeSeverityAudioRule(sev.alert, base.severities.alert),
      warning: sanitizeSeverityAudioRule(sev.warning, base.severities.warning),
      nominal: sanitizeSeverityAudioRule(sev.nominal, base.severities.nominal),
    },
  };
}

let aiPolicy: AiPolicyConfig = {
  motionSensitivity: 0.65,
  captureDelaySeconds: 3,
  flagCooldownSeconds: 8,
  requireHardhat: true,
  requireVest: true,
  requireMask: false,
  requireGloves: true,
  requireSafetyShoes: true,
  requireEarProtection: false,
  requireSafetyGlasses: true,
  workPermitCategory: 'cold_work',
  activeMissionId: 'cold-mechanical',
  smokingAlertEnabled: true,
  fireSmokeAlertEnabled: true,
  fireAlertRecipientEmail: 'aabdelfattah@asec-engineering.com',
  faceAttendanceEnabled: true,
  voiceGreetingEnabled: true,
  plateReaderEnabled: true,
  accidentAlertEnabled: true,
  autoLogViolations: true,
  autoSystemReportEnabled: true,
  autoSystemReportIntervalMinutes: 30,
  systemReportRecipientEmail: 'aabdelfattah@asec-engineering.com',
  lastSystemReportSentAt: undefined,
  audioAlerts: DEFAULT_AUDIO_ALERTS,
};

interface InternalDbAdmin extends DbAdministrator {
  passwordSalt: string;
  passwordHash: string;
}

const ADMIN_SESSION_SECRET =
  process.env.SV_ADMIN_SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const DEFAULT_ROLE_PERMISSIONS: Record<DbAdminRole, DbAdminPermission[]> = {
  super_admin: ['export_db', 'import_db', 'purge_tables', 'manage_admins'],
  db_admin: ['export_db', 'import_db', 'purge_tables'],
  auditor: ['export_db'],
};

let dbAdmins: InternalDbAdmin[] = [];
let requireAdminForExport = false;

function toPublicAdmin(adm: InternalDbAdmin): DbAdministrator {
  return {
    id: adm.id,
    name: adm.name,
    email: adm.email,
    role: adm.role,
    permissions: adm.permissions,
    active: adm.active,
    createdAt: adm.createdAt,
    lastLoginAt: adm.lastLoginAt ?? null,
  };
}

function hashAdminPasscode(passcode: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyAdminPasscode(passcode: string, salt: string, expectedHashHex: string): boolean {
  try {
    const derived = crypto.scryptSync(passcode, salt, 64);
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function verifyConstantTimeString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function signAdminToken(admin: InternalDbAdmin): { token: string; expiresAt: string } {
  const expMs = Date.now() + 4 * 60 * 60 * 1000;
  const payload = Buffer.from(
    JSON.stringify({
      sub: admin.id,
      email: admin.email,
      role: admin.role,
      exp: expMs,
    }),
    'utf8',
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', ADMIN_SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return {
    token: `${payload}.${sig}`,
    expiresAt: new Date(expMs).toISOString(),
  };
}

function authenticateAdminRequest(req: express.Request): InternalDbAdmin | null {
  const auth = req.headers.authorization;
  const bearer =
    typeof auth === 'string' && auth.startsWith('Bearer ')
      ? auth.slice(7).trim()
      : typeof req.query.adminToken === 'string'
      ? req.query.adminToken.trim()
      : '';
  if (!bearer || !bearer.includes('.')) return null;

  const [payload, sig] = bearer.split('.');
  if (!payload || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', ADMIN_SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  if (!verifyConstantTimeString(sig, expectedSig)) return null;

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    if (!decoded.sub || typeof decoded.exp !== 'number' || decoded.exp < Date.now()) {
      return null;
    }
    if (decoded.sub === 'master-env-admin') {
      return {
        id: 'master-env-admin',
        name: 'Environment Master Admin',
        email: 'master@sentinelvision.local',
        role: 'super_admin',
        permissions: ['export_db', 'import_db', 'purge_tables', 'manage_admins'],
        active: true,
        createdAt: new Date(STARTED_AT).toISOString(),
        lastLoginAt: new Date().toISOString(),
        passwordSalt: '',
        passwordHash: '',
      };
    }
    const found = dbAdmins.find((a) => a.id === decoded.sub && a.active);
    return found ?? null;
  } catch {
    return null;
  }
}

function normalizePlateText(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[\s\-_./\\·•]+/g, '');
}

let registeredPlates: RegisteredPlate[] = [
  {
    id: 'plt-01',
    plateNumber: 'د د و 877',
    normalizedPlate: normalizePlateText('د د و 877'),
    ownerName: 'Fleet Logistics Unit 04',
    vehicleModel: 'Toyota Corolla · White',
    department: 'Fleet & Dispatch',
    status: 'authorized',
    region: 'Egypt',
    createdAt: new Date(Date.now() - 1000 * 86400 * 14).toISOString(),
  },
  {
    id: 'plt-02',
    plateNumber: 'SV-8842',
    normalizedPlate: normalizePlateText('SV-8842'),
    ownerName: 'Sarah Chen',
    vehicleModel: 'Volvo XC60 · Silver',
    department: 'HSE Operations',
    status: 'vip',
    region: 'Corporate Fleet',
    createdAt: new Date(Date.now() - 1000 * 86400 * 9).toISOString(),
  },
  {
    id: 'plt-03',
    plateNumber: 'TRK-4091',
    normalizedPlate: normalizePlateText('TRK-4091'),
    ownerName: 'External Contractor (Expired Permit)',
    vehicleModel: 'Isuzu Box Truck · White',
    department: 'Vendor Watchlist',
    status: 'blocked',
    region: 'Commercial',
    createdAt: new Date(Date.now() - 1000 * 86400 * 3).toISOString(),
  },
];

let plateLog: PlateReadRecord[] = [
  {
    id: 'prd-01',
    plateNumber: 'د د و 877',
    normalizedPlate: normalizePlateText('د د و 877'),
    vehicleType: 'car',
    vehicleColor: 'White',
    region: 'Egypt',
    confidence: 0.96,
    streamId: 'cam-dock-01',
    streamName: 'Loading Bay Apron',
    timestamp: new Date(Date.now() - 1000 * 240).toISOString(),
    status: 'authorized',
    matchedOwner: 'Fleet Logistics Unit 04',
    matchedVehicleModel: 'Toyota Corolla · White',
    bbox: [0.54, 0.34, 0.61, 0.43],
  },
  {
    id: 'prd-02',
    plateNumber: 'SV-8842',
    normalizedPlate: normalizePlateText('SV-8842'),
    vehicleType: 'suv',
    vehicleColor: 'Silver',
    region: 'Corporate Fleet',
    confidence: 0.94,
    streamId: 'cam-lobby-02',
    streamName: 'Atrium Turnstiles',
    timestamp: new Date(Date.now() - 1000 * 520).toISOString(),
    status: 'vip',
    matchedOwner: 'Sarah Chen',
    matchedVehicleModel: 'Volvo XC60 · Silver',
    bbox: [0.58, 0.41, 0.65, 0.49],
  },
];

let streams: CameraStream[] = [
  {
    id: 'cam-dock-01',
    name: 'Loading Bay Apron',
    location: 'North Warehouse · Bays 10–13',
    rtspUrl: 'rtsp://10.24.8.101:554/Streaming/Channels/101',
    sourceType: 'facility',
    imageUrl: '/src/assets/images/cam_loading_dock_1795943420593.jpg',
    fps: 15,
    resolution: '1920x1080',
    modelProfile: 'yolov8s.onnx',
    confidenceThreshold: 0.3,
    enabled: true,
    targetClasses: ['person', 'forklift', 'vehicle', 'pallet', 'missing_hardhat', 'missing_vest', 'fire', 'smoke', 'cigarette', 'smoking', 'face'],
    aiModules: ['motion', 'hse_ppe', 'fire_smoke', 'smoking', 'face_attendance'],
    status: 'active',
    nvrVendor: 'hikvision',
    nvrHost: '10.24.8.101',
    nvrPort: 554,
    nvrChannel: 1,
  },
  {
    id: 'cam-lobby-02',
    name: 'Atrium Turnstiles',
    location: 'HQ Ground Floor · Main Entrance',
    rtspUrl: 'rtsp://10.24.8.104:554/Streaming/Channels/201',
    sourceType: 'facility',
    imageUrl: '/src/assets/images/cam_lobby_entrance_1795943423428.jpg',
    fps: 20,
    resolution: '1920x1080',
    modelProfile: 'yolov8n.onnx',
    confidenceThreshold: 0.25,
    enabled: true,
    targetClasses: ['person', 'fire', 'smoke', 'cigarette', 'smoking', 'face'],
    aiModules: ['motion', 'face_attendance', 'fire_smoke', 'smoking'],
    status: 'active',
    nvrVendor: 'hikvision',
    nvrHost: '10.24.8.104',
    nvrPort: 554,
    nvrChannel: 2,
  },
  {
    id: 'cam-dc-03',
    name: 'Data Hall Corridor B',
    location: 'Secure Annex · Racks B01–B18',
    rtspUrl: 'rtsp://10.24.8.119:554/cam/realmonitor?channel=1&subtype=0',
    sourceType: 'facility',
    imageUrl: '/src/assets/images/cam_server_corridor_1795943422858.jpg',
    fps: 10,
    resolution: '1280x720',
    modelProfile: 'rtdetr-l.pt',
    confidenceThreshold: 0.3,
    enabled: true,
    targetClasses: ['person', 'equipment', 'missing_vest', 'fire', 'smoke', 'cigarette', 'smoking', 'face'],
    aiModules: ['motion', 'hse_ppe', 'fire_smoke', 'smoking', 'face_attendance'],
    status: 'active',
    nvrVendor: 'dahua',
    nvrHost: '10.24.8.119',
    nvrPort: 554,
    nvrChannel: 1,
  },
  {
    id: 'cam-mob-01',
    name: 'Mobile Field Camera',
    location: 'Mobile Camera Uplink',
    rtspUrl: 'wss://mobile-uplink/cam-mob-01',
    sourceType: 'mobile',
    fps: 5,
    resolution: '1280x720',
    modelProfile: 'yolov8n.onnx',
    confidenceThreshold: 0.28,
    enabled: true,
    targetClasses: ['person', 'missing_hardhat', 'missing_vest', 'fire', 'smoke', 'cigarette', 'smoking', 'motion', 'face'],
    aiModules: ['motion', 'hse_ppe', 'fire_smoke', 'smoking', 'face_attendance'],
    status: 'paused',
  },
];

let zones: RoiZone[] = [
  {
    id: 'zone-dock-forklift',
    streamId: 'cam-dock-01',
    name: 'Dock Apron Exclusion',
    severity: 'alert',
    enabled: true,
    classes: ['person', 'forklift'],
    points: [
      { x: 0.52, y: 0.44 },
      { x: 0.76, y: 0.44 },
      { x: 0.78, y: 0.72 },
      { x: 0.50, y: 0.72 },
    ],
  },
  {
    id: 'zone-lobby-gate',
    streamId: 'cam-lobby-02',
    name: 'Turnstile Access Line',
    severity: 'warning',
    enabled: true,
    classes: ['person'],
    points: [
      { x: 0.44, y: 0.56 },
      { x: 0.73, y: 0.56 },
      { x: 0.75, y: 0.86 },
      { x: 0.42, y: 0.86 },
    ],
  },
  {
    id: 'zone-dc-aisle',
    streamId: 'cam-dc-03',
    name: 'Restricted Rack Aisle',
    severity: 'alert',
    enabled: true,
    classes: ['person'],
    points: [
      { x: 0.36, y: 0.34 },
      { x: 0.64, y: 0.34 },
      { x: 0.70, y: 0.94 },
      { x: 0.30, y: 0.94 },
    ],
  },
];

let roster: RosterPerson[] = [
  {
    id: 'emp-101',
    employeeId: 'SV-0412',
    name: 'Omar Hassan',
    department: 'Site Safety & HSE',
    role: 'HSE Lead Inspector',
    status: 'authorized',
    createdAt: new Date(Date.now() - 86400_000 * 14).toISOString(),
  },
  {
    id: 'emp-102',
    employeeId: 'SV-0519',
    name: 'Nadia Mansour',
    department: 'Warehouse Logistics',
    role: 'Shift Supervisor',
    status: 'authorized',
    createdAt: new Date(Date.now() - 86400_000 * 10).toISOString(),
  },
  {
    id: 'emp-103',
    employeeId: 'SV-0604',
    name: 'Tarek Adel',
    department: 'Infrastructure Ops',
    role: 'Data Center Engineer',
    status: 'vip',
    createdAt: new Date(Date.now() - 86400_000 * 6).toISOString(),
  },
];

let attendanceLog: AttendanceRecord[] = [
  {
    id: 'att-801',
    personId: 'emp-101',
    employeeId: 'SV-0412',
    name: 'Omar Hassan',
    department: 'Site Safety & HSE',
    streamId: 'cam-lobby-02',
    streamName: 'Atrium Turnstiles',
    timestamp: new Date(Date.now() - 1000 * 60 * 38).toISOString(),
    confidence: 0.96,
    status: 'checked_in',
  },
  {
    id: 'att-802',
    personId: 'emp-102',
    employeeId: 'SV-0519',
    name: 'Nadia Mansour',
    department: 'Warehouse Logistics',
    streamId: 'cam-dock-01',
    streamName: 'Loading Bay Apron',
    timestamp: new Date(Date.now() - 1000 * 60 * 22).toISOString(),
    confidence: 0.93,
    status: 'checked_in',
  },
];

let savedViews: SavedCameraView[] = [
  {
    id: 'view-all-2x2',
    name: 'Facility Overview (2x2)',
    layout: '2x2',
    streamIds: ['cam-dock-01', 'cam-lobby-02', 'cam-dc-03'],
  },
];

let events: DetectionEvent[] = [
  {
    id: 'evt-9045a',
    timestamp: new Date(Date.now() - 1000 * 35).toISOString(),
    streamId: 'cam-dock-01',
    streamName: 'Loading Bay Apron',
    label: 'missing_hardhat',
    confidence: 0.91,
    severity: 'alert',
    category: 'hse_ppe',
    zoneName: 'Bay 12 Loading Zone',
    summary: 'Worker near van rear doors detected without required safety hardhat.',
    source: 'stream-tracker',
    bbox: [0.51, 0.47, 0.64, 0.51],
  },
  {
    id: 'evt-9044b',
    timestamp: new Date(Date.now() - 1000 * 95).toISOString(),
    streamId: 'cam-dock-01',
    streamName: 'Loading Bay Apron',
    label: 'forklift',
    confidence: 0.94,
    severity: 'alert',
    category: 'intrusion',
    zoneName: 'Dock Apron Exclusion',
    summary: 'Forklift operating inside Dock Apron Exclusion boundary near Bay 13.',
    source: 'stream-tracker',
    bbox: [0.49, 0.58, 0.64, 0.71],
  },
  {
    id: 'evt-9043c',
    timestamp: new Date(Date.now() - 1000 * 210).toISOString(),
    streamId: 'cam-lobby-02',
    streamName: 'Atrium Turnstiles',
    label: 'smoking',
    confidence: 0.87,
    severity: 'alert',
    category: 'smoking',
    zoneName: 'No-Smoking Atrium Buffer',
    summary: 'Potential cigarette / smoking posture detected near exterior entrance doors.',
    source: 'stream-tracker',
    bbox: [0.58, 0.43, 0.75, 0.49],
  },
  {
    id: 'evt-9042d',
    timestamp: new Date(Date.now() - 1000 * 380).toISOString(),
    streamId: 'cam-lobby-02',
    streamName: 'Atrium Turnstiles',
    label: 'Omar Hassan (SV-0412)',
    confidence: 0.96,
    severity: 'nominal',
    category: 'face_attendance',
    zoneName: 'Turnstile Access Line',
    summary: 'Face attendance check-in recorded for Omar Hassan.',
    source: 'stream-tracker',
    bbox: [0.62, 0.64, 0.78, 0.70],
  },
  {
    id: 'evt-9041e',
    timestamp: new Date(Date.now() - 1000 * 640).toISOString(),
    streamId: 'cam-dock-01',
    streamName: 'Loading Bay Apron',
    label: 'missing_vest',
    confidence: 0.88,
    severity: 'warning',
    category: 'hse_ppe',
    zoneName: 'Loading Bay Apron',
    summary: 'Personnel near pallet stack without high-visibility safety vest.',
    source: 'stream-tracker',
    bbox: [0.53, 0.49, 0.65, 0.53],
  },
  {
    id: 'evt-9040f',
    timestamp: new Date(Date.now() - 1000 * 920).toISOString(),
    streamId: 'cam-dc-03',
    streamName: 'Data Hall Corridor B',
    label: 'motion',
    confidence: 0.93,
    severity: 'nominal',
    category: 'motion',
    zoneName: null,
    summary: 'Scheduled perimeter motion sweep completed. Aisle nominal.',
    source: 'stream-tracker',
    bbox: [0.35, 0.38, 0.85, 0.62],
  },
];

let aiModelProfiles: AiModelProfile[] = [...DEFAULT_AI_MODEL_PROFILES];
let learnedSiteMemory: LearnedSiteRule[] = [...DEFAULT_LEARNED_SITE_MEMORY];
let safetyPlaybooks: SafetyPlaybook[] = [...DEFAULT_SAFETY_PLAYBOOKS];
let dbLearningInsights: DbLearningInsight[] = [];

// Mobile camera pairing sessions & live frame buffers
interface InternalMobileState {
  session: MobilePairSession;
  latestFrameBase64: string | null;
  frameTimestamps: number[];
  senders: Set<WebSocket>;
  viewers: Set<WebSocket>;
}

const mobileSessions = new Map<string, InternalMobileState>();

// Edge Worker Relay for local LAN NVR / RTSP cameras (192.168.x.x -> Cloud HTTPS uplink)
const STATE_FILE = path.resolve(process.cwd(), '.sentinelvision-state.json');
let EDGE_RELAY_TOKEN = generateToken();

interface InternalEdgeStreamState {
  latestFrameBase64: string | null;
  frameTimestamps: number[];
  fpsActual: number;
  resolution: string;
  lastFrameAt: string | null;
  framesReceived: number;
  viewers: Set<WebSocket>;
}

const edgeStreamStates = new Map<string, InternalEdgeStreamState>();

function getOrCreateEdgeState(streamId: string): InternalEdgeStreamState {
  let st = edgeStreamStates.get(streamId);
  if (!st) {
    st = {
      latestFrameBase64: null,
      frameTimestamps: [],
      fpsActual: 0,
      resolution: '1280x720',
      lastFrameAt: null,
      framesReceived: 0,
      viewers: new Set(),
    };
    edgeStreamStates.set(streamId, st);
  }
  return st;
}

function isPrivateLanHost(host: string): boolean {
  const h = host.trim().toLowerCase();
  if (h.endsWith('.local')) return true;
  if (/^10\./.test(h)) return true;
  if (/^192\.168\./.test(h)) return true;
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172) {
    const oct = Number(m172[1]);
    if (oct >= 16 && oct <= 31) return true;
  }
  return false;
}

// Pre-seed a ready-to-pair mobile uplink session so phone links & QR codes work immediately on launch
mobileSessions.set('cam-mob-01', {
  session: {
    streamId: 'cam-mob-01',
    pairingCode: generatePairingCode(),
    token: generateToken(),
    deviceName: 'Mobile Field Camera',
    connected: false,
    lastFrameAt: null,
    fpsActual: 0,
    resolution: '1280x720',
    framesReceived: 0,
  },
  latestFrameBase64: null,
  frameTimestamps: [],
  senders: new Set(),
  viewers: new Set(),
});

interface PersistedState {
  edgeToken?: string;
  aiPolicy?: AiPolicyConfig;
  streams?: CameraStream[];
  secretRtsp?: Array<[string, string]>;
  zones?: RoiZone[];
  roster?: RosterPerson[];
  attendanceLog?: AttendanceRecord[];
  registeredPlates?: RegisteredPlate[];
  plateLog?: PlateReadRecord[];
  savedViews?: SavedCameraView[];
  events?: DetectionEvent[];
  dbAdmins?: InternalDbAdmin[];
  requireAdminForExport?: boolean;
  mobilePairings?: MobilePairSession[];
  aiModelProfiles?: AiModelProfile[];
  learnedSiteMemory?: LearnedSiteRule[];
  safetyPlaybooks?: SafetyPlaybook[];
  dbLearningInsights?: DbLearningInsight[];
}

function sanitizeImportedStreams(list: unknown[]): CameraStream[] {
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((s, idx) => {
      const id = typeof s.id === 'string' && s.id.trim() ? s.id.trim() : `cam-imp-${idx + 1}`;
      const rawRtsp = typeof s.rtspUrl === 'string' ? s.rtspUrl : '';
      return {
        ...(s as unknown as CameraStream),
        id,
        name: typeof s.name === 'string' && s.name.trim() ? s.name.trim() : `Camera ${idx + 1}`,
        location: typeof s.location === 'string' ? s.location : 'Facility Sector',
        rtspUrl: maskRtspUrl(rawRtsp),
        sourceType:
          s.sourceType === 'webcam' ||
          s.sourceType === 'upload' ||
          s.sourceType === 'facility' ||
          s.sourceType === 'mobile' ||
          s.sourceType === 'nvr'
            ? s.sourceType
            : 'rtsp',
        fps: Number.isFinite(Number(s.fps)) ? Math.max(1, Math.min(60, Number(s.fps))) : 15,
        resolution: typeof s.resolution === 'string' ? s.resolution : '1920x1080',
        modelProfile:
          s.modelProfile === 'yolov8s.onnx' || s.modelProfile === 'rtdetr-l.pt'
            ? s.modelProfile
            : 'yolov8n.onnx',
        confidenceThreshold: Number.isFinite(Number(s.confidenceThreshold))
          ? Math.max(0.1, Math.min(0.95, Number(s.confidenceThreshold)))
          : 0.3,
        enabled: s.enabled !== false,
        targetClasses: Array.isArray(s.targetClasses)
          ? Array.from(new Set([...s.targetClasses.map(String), 'person', 'face']))
          : ['person', 'face', 'vehicle', 'missing_hardhat', 'missing_vest', 'smoking'],
        aiModules:
          Array.isArray(s.aiModules) && s.aiModules.length > 0
            ? (Array.from(new Set([...(s.aiModules as AiModule[]), 'face_attendance'])) as AiModule[])
            : ['motion', 'hse_ppe', 'smoking', 'fire_smoke', 'face_attendance'],
        status: s.status === 'paused' || s.status === 'error' ? s.status : 'active',
      };
    });
}

function sanitizeImportedZones(list: unknown[]): RoiZone[] {
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((z, idx): RoiZone => {
      const severity: RoiZone['severity'] = z.severity === 'warning' ? 'warning' : 'alert';
      return {
        id: typeof z.id === 'string' && z.id.trim() ? z.id.trim() : `zone-imp-${idx + 1}`,
        streamId: typeof z.streamId === 'string' ? z.streamId : '',
        name: typeof z.name === 'string' && z.name.trim() ? z.name.trim() : `Zone ${idx + 1}`,
        severity,
        enabled: z.enabled !== false,
        points: Array.isArray(z.points)
          ? z.points
              .filter(
                (p): p is { x: number; y: number } =>
                  Boolean(p && typeof p === 'object' && Number.isFinite(Number((p as { x?: unknown }).x)) && Number.isFinite(Number((p as { y?: unknown }).y))),
              )
              .map((p) => ({
                x: Math.max(0, Math.min(1, Number(p.x))),
                y: Math.max(0, Math.min(1, Number(p.y))),
              }))
          : [],
        classes: Array.isArray(z.classes) ? z.classes.map(String) : ['person'],
      };
    })
    .filter((z) => z.streamId && z.points.length >= 3);
}

function sanitizeImportedEvents(list: unknown[]): DetectionEvent[] {
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .slice(0, 500)
    .map((e, idx): DetectionEvent => {
      const rawBox = Array.isArray(e.bbox) && e.bbox.length === 4 ? e.bbox.map(Number) : [0.2, 0.2, 0.5, 0.5];
      const safeBox: [number, number, number, number] = [
        Number.isFinite(rawBox[0]) ? rawBox[0] : 0.2,
        Number.isFinite(rawBox[1]) ? rawBox[1] : 0.2,
        Number.isFinite(rawBox[2]) ? rawBox[2] : 0.5,
        Number.isFinite(rawBox[3]) ? rawBox[3] : 0.5,
      ];
      const sev: DetectionEvent['severity'] =
        e.severity === 'alert' || e.severity === 'warning' ? e.severity : 'nominal';
      const cat: EventCategory =
        e.category === 'hse_ppe' ||
        e.category === 'smoking' ||
        e.category === 'fire_smoke' ||
        e.category === 'intrusion' ||
        e.category === 'face_attendance' ||
        e.category === 'anpr' ||
        e.category === 'accident'
          ? e.category
          : 'motion';
      const source: DetectionEvent['source'] =
        e.source === 'vision-inference' ? 'vision-inference' : 'stream-tracker';
      return {
        id: typeof e.id === 'string' && e.id.trim() ? e.id.trim() : `evt-imp-${idx + 1}`,
        timestamp: typeof e.timestamp === 'string' && e.timestamp ? e.timestamp : new Date().toISOString(),
        streamId: typeof e.streamId === 'string' ? e.streamId : 'cam-01',
        streamName: typeof e.streamName === 'string' ? e.streamName : 'Camera',
        label: typeof e.label === 'string' && e.label ? e.label : 'detection',
        confidence: Number.isFinite(Number(e.confidence)) ? Math.max(0, Math.min(1, Number(e.confidence))) : 0.5,
        severity: sev,
        category: cat,
        zoneName: typeof e.zoneName === 'string' ? e.zoneName : undefined,
        summary: typeof e.summary === 'string' ? e.summary : undefined,
        source,
        bbox: safeBox,
        acknowledged: Boolean(e.acknowledged),
        acknowledgedBy: typeof e.acknowledgedBy === 'string' ? e.acknowledgedBy : undefined,
        acknowledgedAt: typeof e.acknowledgedAt === 'string' ? e.acknowledgedAt : undefined,
      };
    });
}

function loadPersistedState() {
  try {
    if (!fs.existsSync(STATE_FILE)) return;
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    const data = JSON.parse(raw) as PersistedState;
    if (typeof data.edgeToken === 'string' && data.edgeToken.length >= 6) {
      EDGE_RELAY_TOKEN = data.edgeToken;
    }
    if (data.aiPolicy) {
      aiPolicy = {
        ...aiPolicy,
        ...data.aiPolicy,
        captureDelaySeconds: Number.isFinite(Number(data.aiPolicy.captureDelaySeconds))
          ? Math.max(0, Math.min(30, Math.round(Number(data.aiPolicy.captureDelaySeconds))))
          : aiPolicy.captureDelaySeconds,
        flagCooldownSeconds: Number.isFinite(Number(data.aiPolicy.flagCooldownSeconds))
          ? Math.max(0, Math.min(300, Math.round(Number(data.aiPolicy.flagCooldownSeconds))))
          : aiPolicy.flagCooldownSeconds,
        plateReaderEnabled:
          typeof data.aiPolicy.plateReaderEnabled === 'boolean'
            ? data.aiPolicy.plateReaderEnabled
            : true,
        fireSmokeAlertEnabled:
          typeof data.aiPolicy.fireSmokeAlertEnabled === 'boolean'
            ? data.aiPolicy.fireSmokeAlertEnabled
            : true,
        fireAlertRecipientEmail:
          typeof data.aiPolicy.fireAlertRecipientEmail === 'string' &&
          data.aiPolicy.fireAlertRecipientEmail.includes('@')
            ? data.aiPolicy.fireAlertRecipientEmail.trim()
            : 'aabdelfattah@asec-engineering.com',
        accidentAlertEnabled:
          typeof data.aiPolicy.accidentAlertEnabled === 'boolean'
            ? data.aiPolicy.accidentAlertEnabled
            : true,
        voiceGreetingEnabled:
          typeof data.aiPolicy.voiceGreetingEnabled === 'boolean'
            ? data.aiPolicy.voiceGreetingEnabled
            : true,
        autoSystemReportEnabled:
          typeof data.aiPolicy.autoSystemReportEnabled === 'boolean'
            ? data.aiPolicy.autoSystemReportEnabled
            : true,
        autoSystemReportIntervalMinutes: Number.isFinite(
          Number(data.aiPolicy.autoSystemReportIntervalMinutes),
        )
          ? Math.max(
              5,
              Math.min(1440, Math.round(Number(data.aiPolicy.autoSystemReportIntervalMinutes))),
            )
          : 30,
        systemReportRecipientEmail:
          typeof data.aiPolicy.systemReportRecipientEmail === 'string' &&
          data.aiPolicy.systemReportRecipientEmail.includes('@')
            ? data.aiPolicy.systemReportRecipientEmail.trim()
            : 'aabdelfattah@asec-engineering.com',
        lastSystemReportSentAt:
          typeof data.aiPolicy.lastSystemReportSentAt === 'string'
            ? data.aiPolicy.lastSystemReportSentAt
            : undefined,
        requireSafetyShoes:
          typeof data.aiPolicy.requireSafetyShoes === 'boolean'
            ? data.aiPolicy.requireSafetyShoes
            : true,
        requireEarProtection:
          typeof data.aiPolicy.requireEarProtection === 'boolean'
            ? data.aiPolicy.requireEarProtection
            : false,
        requireSafetyGlasses:
          typeof data.aiPolicy.requireSafetyGlasses === 'boolean'
            ? data.aiPolicy.requireSafetyGlasses
            : true,
        workPermitCategory:
          data.aiPolicy.workPermitCategory === 'hot_work' ? 'hot_work' : 'cold_work',
        activeMissionId:
          typeof data.aiPolicy.activeMissionId === 'string' && data.aiPolicy.activeMissionId.trim()
            ? data.aiPolicy.activeMissionId.trim()
            : 'cold-mechanical',
        audioAlerts: sanitizeAudioAlerts(data.aiPolicy.audioAlerts, DEFAULT_AUDIO_ALERTS),
      };
    }
    if (Array.isArray(data.streams) && data.streams.length > 0) {
      streams = sanitizeImportedStreams(data.streams).map((s) => {
        // Ensure automatic fire, smoke, cigarette/smoking, and high-sensitivity face recognition stay armed across all cameras
        const nextMods = Array.from(
          new Set([...s.aiModules, 'fire_smoke', 'smoking', 'face_attendance']),
        ) as AiModule[];
        const nextClasses = Array.from(
          new Set([...s.targetClasses, 'person', 'fire', 'smoke', 'cigarette', 'smoking', 'face']),
        );
        return {
          ...s,
          confidenceThreshold: Math.min(s.confidenceThreshold, 0.3),
          aiModules: nextMods,
          targetClasses: nextClasses,
        };
      });
    }
    if (Array.isArray(data.secretRtsp)) {
      for (const [k, v] of data.secretRtsp) {
        if (typeof k === 'string' && typeof v === 'string') streamSecretRtspMap.set(k, v);
      }
    }
    if (Array.isArray(data.zones)) zones = sanitizeImportedZones(data.zones);
    if (Array.isArray(data.roster)) roster = data.roster;
    if (Array.isArray(data.attendanceLog)) attendanceLog = data.attendanceLog;
    if (Array.isArray(data.registeredPlates)) registeredPlates = data.registeredPlates;
    if (Array.isArray(data.plateLog)) plateLog = data.plateLog;
    if (Array.isArray(data.savedViews)) savedViews = data.savedViews;
    if (Array.isArray(data.events)) events = sanitizeImportedEvents(data.events);
    if (Array.isArray(data.dbAdmins)) dbAdmins = data.dbAdmins;
    if (Array.isArray(data.aiModelProfiles) && data.aiModelProfiles.length > 0) {
      aiModelProfiles = (data.aiModelProfiles as AiModelProfile[]).map((m) => {
        if (m.id === 'mod-smoke-vape-micro' && !m.installedAt) {
          const updatedDefault = DEFAULT_AI_MODEL_PROFILES.find((d) => d.id === 'mod-smoke-vape-micro');
          return updatedDefault ?? { ...m, installed: true, activeInEnsemble: true, installedAt: new Date().toISOString() };
        }
        return m;
      });
    }
    if (Array.isArray(data.learnedSiteMemory)) {
      learnedSiteMemory = data.learnedSiteMemory;
    }
    if (Array.isArray(data.safetyPlaybooks) && data.safetyPlaybooks.length > 0) {
      const existingIds = new Set((data.safetyPlaybooks as SafetyPlaybook[]).map((p) => p.id));
      const missingDefaults = DEFAULT_SAFETY_PLAYBOOKS.filter((d) => !existingIds.has(d.id));
      safetyPlaybooks = [...(data.safetyPlaybooks as SafetyPlaybook[]), ...missingDefaults];
    }
    if (Array.isArray(data.dbLearningInsights)) {
      dbLearningInsights = data.dbLearningInsights;
    }
    if (typeof data.requireAdminForExport === 'boolean') {
      requireAdminForExport = data.requireAdminForExport;
    }
    if (Array.isArray(data.mobilePairings)) {
      for (const item of data.mobilePairings) {
        if (item && typeof item.streamId === 'string' && typeof item.token === 'string') {
          mobileSessions.set(item.streamId, {
            session: {
              ...item,
              connected: false,
              fpsActual: 0,
            },
            latestFrameBase64: null,
            frameTimestamps: [],
            senders: new Set(),
            viewers: new Set(),
          });
        }
      }
    }
    // Ensure every persisted mobile stream has an active session entry
    for (const s of streams) {
      if (s.sourceType === 'mobile' && !mobileSessions.has(s.id)) {
        mobileSessions.set(s.id, {
          session: {
            streamId: s.id,
            pairingCode: generatePairingCode(),
            token: generateToken(),
            deviceName: s.name,
            connected: false,
            lastFrameAt: null,
            fpsActual: 0,
            resolution: s.resolution || '1280x720',
            framesReceived: 0,
          },
          latestFrameBase64: null,
          frameTimestamps: [],
          senders: new Set(),
          viewers: new Set(),
        });
      }
    }
  } catch (err) {
    console.warn('Unable to load persisted SentinelVision state:', err);
  }
}

function buildDatabaseSnapshot(): DatabaseSnapshot {
  return {
    schemaVersion: '1.2.0',
    application: 'SentinelVision',
    exportedAt: new Date().toISOString(),
    platforms: [
      'Server (Linux / Docker / Python / Node / PostgreSQL)',
      'Laptop (Windows / macOS / Linux)',
      'iOS (Swift / SQLite3 / GRDB)',
      'Android (Kotlin / SQLiteDatabase / Room)',
    ],
    counts: {
      streams: streams.length,
      zones: zones.length,
      events: events.length,
      roster: roster.length,
      attendanceLog: attendanceLog.length,
      registeredPlates: registeredPlates.length,
      plateLog: plateLog.length,
      savedViews: savedViews.length,
      administrators: dbAdmins.length,
      aiModelProfiles: aiModelProfiles.length,
      learnedSiteMemory: learnedSiteMemory.length,
      safetyPlaybooks: safetyPlaybooks.length,
      dbLearningInsights: dbLearningInsights.length,
    },
    data: {
      aiPolicy,
      streams,
      zones,
      events,
      roster,
      attendanceLog,
      registeredPlates,
      plateLog,
      savedViews,
      administrators: dbAdmins.map(toPublicAdmin),
      aiModelProfiles,
      learnedSiteMemory,
      safetyPlaybooks,
      dbLearningInsights,
    },
  };
}

function savePersistedState() {
  try {
    const payload: PersistedState = {
      edgeToken: EDGE_RELAY_TOKEN,
      aiPolicy,
      streams,
      secretRtsp: Array.from(streamSecretRtspMap.entries()),
      zones,
      roster,
      attendanceLog,
      registeredPlates,
      plateLog,
      savedViews,
      events,
      dbAdmins,
      requireAdminForExport,
      mobilePairings: Array.from(mobileSessions.values()).map((m) => m.session),
      aiModelProfiles,
      learnedSiteMemory,
      safetyPlaybooks,
      dbLearningInsights,
    };
    fs.writeFileSync(STATE_FILE, JSON.stringify(payload), 'utf8');
    void syncSnapshotToSqlite(buildDatabaseSnapshot());
  } catch (err) {
    console.warn('Unable to save persisted SentinelVision state:', err);
  }
}

loadPersistedState();
savePersistedState();

function buildNvrRtspUrl(params: {
  vendor: NvrVendor;
  host: string;
  port: number;
  username?: string;
  password?: string;
  channel: number;
  subtype: 'main' | 'sub';
  customPath?: string;
}): string {
  const auth =
    params.username && params.password
      ? `${encodeURIComponent(params.username)}:${encodeURIComponent(params.password)}@`
      : params.username
      ? `${encodeURIComponent(params.username)}@`
      : '';
  const ch = Math.max(1, params.channel || 1);
  const subCode = params.subtype === 'sub' ? 1 : 0;

  switch (params.vendor) {
    case 'hikvision':
      return `rtsp://${auth}${params.host}:${params.port}/Streaming/Channels/${ch}0${
        params.subtype === 'sub' ? 2 : 1
      }`;
    case 'dahua':
      return `rtsp://${auth}${params.host}:${params.port}/cam/realmonitor?channel=${ch}&subtype=${subCode}`;
    case 'uniview':
      return `rtsp://${auth}${params.host}:${params.port}/unicast/c${ch}/s${subCode}/live`;
    case 'axis':
      return `rtsp://${auth}${params.host}:${params.port}/axis-media/media.amp?camera=${ch}`;
    case 'reolink':
      return `rtsp://${auth}${params.host}:${params.port}/h264Preview_${String(ch).padStart(
        2,
        '0',
      )}_${params.subtype}`;
    case 'onvif':
      return `rtsp://${auth}${params.host}:${params.port}/onvif1`;
    default: {
      const p = (params.customPath || '/live').startsWith('/')
        ? params.customPath || '/live'
        : `/${params.customPath}`;
      return `rtsp://${auth}${params.host}:${params.port}${p}`;
    }
  }
}

function maskRtspUrl(url: string): string {
  return url.replace(/(rtsp:\/\/[^:/@]+):([^@]+)@/i, '$1:••••••@');
}

function generatePairingCode(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function generateToken(): string {
  return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
}

function broadcastMobileStatus(state: InternalMobileState) {
  const msg = JSON.stringify({
    type: 'status',
    streamId: state.session.streamId,
    connected: state.session.connected,
    fpsActual: state.session.fpsActual,
    resolution: state.session.resolution,
    framesReceived: state.session.framesReceived,
  });
  for (const viewer of state.viewers) {
    if (viewer.readyState === WebSocket.OPEN) {
      viewer.send(msg);
    }
  }
}

function ingestMobileFrame(
  state: InternalMobileState,
  imageBase64: string,
  width?: number,
  height?: number,
) {
  const now = Date.now();
  state.latestFrameBase64 = imageBase64;
  state.frameTimestamps.push(now);
  state.frameTimestamps = state.frameTimestamps.filter((ts) => now - ts <= 2000);
  const fpsActual = Number((state.frameTimestamps.length / 2).toFixed(1));

  state.session.connected = true;
  state.session.lastFrameAt = new Date(now).toISOString();
  state.session.fpsActual = fpsActual;
  state.session.framesReceived += 1;
  if (width && height) {
    state.session.resolution = `${width}x${height}`;
  }

  const stream = streams.find((s) => s.id === state.session.streamId);
  if (stream) {
    stream.status = 'active';
    stream.enabled = true;
    if (width && height) {
      stream.resolution = `${width}x${height}`;
    }
  }

  const payload = JSON.stringify({
    type: 'frame',
    streamId: state.session.streamId,
    imageBase64,
    fpsActual,
    resolution: state.session.resolution,
    ts: now,
  });

  for (const viewer of state.viewers) {
    if (viewer.readyState === WebSocket.OPEN) {
      viewer.send(payload);
    }
  }
}

function pointInPolygon(px: number, py: number, polygon: ZonePoint[]): boolean {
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

function findZoneViolation(
  bbox: [number, number, number, number],
  label: string,
  streamZones: RoiZone[],
): RoiZone | null {
  const [ymin, xmin, ymax, xmax] = bbox;
  const cx = (xmin + xmax) / 2;
  const cy = (ymin + ymax) / 2;
  const normalizedLabel = label.toLowerCase();

  for (const zone of streamZones) {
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

function classifyDetection(label: string): { category: EventCategory; isViolation: boolean } {
  const l = label.toLowerCase();
  const isFireWord =
    l === 'fire' ||
    l.includes('fire') ||
    l.includes('flame') ||
    l.includes('blaze') ||
    l.includes('ember');
  const isSmokingWord =
    l.includes('smoking') ||
    l.includes('cigarette') ||
    l.includes('cigar') ||
    l.includes('vape') ||
    l.includes('e_cigarette') ||
    l.includes('e-cigarette');
  const isHazardSmokeWord =
    (l === 'smoke' || l.includes('smoke') || l.includes('fume') || l.includes('plume')) &&
    !isSmokingWord;
  if (isFireWord || isHazardSmokeWord) {
    return { category: 'fire_smoke', isViolation: true };
  }
  if (
    l.includes('accident') ||
    l.includes('collision') ||
    l.includes('crash') ||
    l.includes('slip_fall') ||
    l.includes('worker_fall') ||
    l.includes('injured') ||
    l.includes('emergency')
  ) {
    return { category: 'accident', isViolation: true };
  }
  if (isSmokingWord) {
    return { category: 'smoking', isViolation: true };
  }
  if (
    l.startsWith('missing_') ||
    l.includes('no_hardhat') ||
    l.includes('no_vest') ||
    l.includes('no_mask') ||
    l.includes('no_gloves') ||
    l.includes('no_safety_shoes') ||
    l.includes('no_shoes') ||
    l.includes('no_ear') ||
    l.includes('no_safety_glasses') ||
    l.includes('no_glasses')
  ) {
    return { category: 'hse_ppe', isViolation: true };
  }
  if (
    l.includes('hardhat') ||
    l.includes('helmet') ||
    l.includes('vest') ||
    l.includes('mask') ||
    l.includes('respirator') ||
    l.includes('gloves') ||
    l.includes('safety_shoes') ||
    l.includes('safety_boot') ||
    l.includes('footwear') ||
    l.includes('boot') ||
    l.includes('ear_protection') ||
    l.includes('earmuff') ||
    l.includes('earplug') ||
    l.includes('hearing') ||
    l.includes('safety_glasses') ||
    l.includes('goggles') ||
    l.includes('eyewear')
  ) {
    return { category: 'hse_ppe', isViolation: false };
  }
  if (l.includes('face') || l.includes('attendance')) {
    return { category: 'face_attendance', isViolation: false };
  }
  if (l.includes('plate') || l.includes('anpr')) {
    return { category: 'anpr', isViolation: false };
  }
  return { category: 'motion', isViolation: false };
}

function clampNorm(n: number): number {
  if (!Number.isFinite(n)) return 0;
  if (n > 1.5) return Math.max(0, Math.min(1, n / 1000));
  return Math.max(0, Math.min(1, n));
}

function extractGeminiError(err: unknown): { status: number; message: string } {
  const clampHttpError = (n: number) => (n >= 400 && n <= 599 ? n : 502);
  const raw = err instanceof Error ? err.message : String(err || 'Vision inference failed');
  try {
    const parsed = JSON.parse(raw) as { error?: { code?: number; message?: string; status?: string } };
    if (parsed?.error?.message) {
      const code = clampHttpError(Number(parsed.error.code) || 502);
      return { status: code, message: parsed.error.message };
    }
  } catch {
    // Not JSON-wrapped
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE')) {
    return { status: 503, message: raw };
  }
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
    return { status: 429, message: raw };
  }
  return { status: 502, message: raw };
}

async function sleepMs(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeParseModelJson<T>(rawText: string | undefined, fallback: T): T {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) return fallback;
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return fallback;
  }
}

type GenerateContentParams = Parameters<GoogleGenAI['models']['generateContent']>[0];
type GenerateContentResult = Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>;

async function generateContentWithRetry(
  ai: GoogleGenAI,
  buildRequest: (candidateModel: string) => Omit<GenerateContentParams, 'model'>,
): Promise<{ response: GenerateContentResult; usedModel: string }> {
  const modelsToTry = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  let lastError: unknown = null;

  for (let attempt = 0; attempt < modelsToTry.length; attempt++) {
    const candidateModel = modelsToTry[attempt];
    try {
      const requestParams = buildRequest(candidateModel);
      const response = await ai.models.generateContent({
        model: candidateModel,
        ...requestParams,
      });
      return { response, usedModel: candidateModel };
    } catch (err: unknown) {
      lastError = err;
      const info = extractGeminiError(err);
      const isTransient = info.status === 503 || info.status === 500 || info.status === 429;
      if (!isTransient || attempt === modelsToTry.length - 1) {
        throw err;
      }
      await sleepMs(600 * (attempt + 1));
    }
  }

  throw lastError ?? new Error('Gemini inference did not return a response.');
}

function probeTcpPort(host: string, port: number, timeoutMs = 2500): Promise<{ reachable: boolean; latencyMs: number; error?: string }> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const socket = new net.Socket();
    let settled = false;

    const finish = (reachable: boolean, error?: string) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ reachable, latencyMs: Date.now() - t0, error });
    };

    socket.setTimeout(timeoutMs);
    socket.on('connect', () => finish(true));
    socket.on('timeout', () => finish(false, `TCP timeout after ${timeoutMs}ms`));
    socket.on('error', (err) => finish(false, err.message));
    socket.connect(port, host);
  });
}

function isBlockedInternalAddress(hostOrIp: string): boolean {
  const v = hostOrIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!v || v === 'localhost' || v.endsWith('.localhost')) return true;
  if (v === '0.0.0.0' || v === '::' || v === '::1') return true;
  if (/^127\./.test(v)) return true;
  if (/^169\.254\./.test(v)) return true;
  if (/^fe80:/i.test(v)) return true;
  return false;
}

interface RtspRawResponse {
  statusCode: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  latencyMs: number;
}

function parseDigestChallenge(headerValue: string): Record<string, string> {
  const params: Record<string, string> = {};
  const regex = /(\w+)=(?:"([^"]*)"|([^,\s]+))/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(headerValue)) !== null) {
    params[m[1].toLowerCase()] = m[2] ?? m[3] ?? '';
  }
  return params;
}

function buildDigestAuthHeader(params: {
  username: string;
  password: string;
  method: string;
  uri: string;
  challenge: Record<string, string>;
}): string {
  const cleanField = (v: string) => v.replace(/["\r\n]/g, '');
  const realm = cleanField(params.challenge.realm || '');
  const nonce = cleanField(params.challenge.nonce || '');
  const qopRaw = params.challenge.qop || '';
  const qop = qopRaw.split(',').map((s) => s.trim()).includes('auth') ? 'auth' : '';
  const opaque = params.challenge.opaque ? cleanField(params.challenge.opaque) : undefined;
  const md5 = (s: string) => crypto.createHash('md5').update(s).digest('hex');

  const ha1 = md5(`${params.username}:${realm}:${params.password}`);
  const ha2 = md5(`${params.method}:${params.uri}`);
  const nc = '00000001';
  const cnonce = crypto.randomBytes(8).toString('hex');

  const response = qop
    ? md5(`${ha1}:${nonce}:${nc}:${cnonce}:${qop}:${ha2}`)
    : md5(`${ha1}:${nonce}:${ha2}`);

  const parts = [
    `username="${cleanField(params.username)}"`,
    `realm="${realm}"`,
    `nonce="${nonce}"`,
    `uri="${params.uri}"`,
    `response="${response}"`,
  ];
  if (qop) {
    parts.push(`qop=${qop}`, `nc=${nc}`, `cnonce="${cnonce}"`);
  }
  if (opaque) {
    parts.push(`opaque="${opaque}"`);
  }
  return `Digest ${parts.join(', ')}`;
}

function sendSingleRtspCommand(
  connectHost: string,
  port: number,
  requestText: string,
  timeoutMs: number,
): Promise<RtspRawResponse> {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const socket = new net.Socket();
    let buffer = '';
    let settled = false;

    const finishErr = (err: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(err);
    };

    const tryParse = () => {
      const headerEnd = buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) return false;
      const headerBlock = buffer.slice(0, headerEnd);
      const rest = buffer.slice(headerEnd + 4);
      const lines = headerBlock.split('\r\n');
      const statusLine = lines[0] || '';
      const statusMatch = statusLine.match(/^RTSP\/\d\.\d\s+(\d{3})\s*(.*)$/i);
      if (!statusMatch) {
        finishErr(new Error(`Unexpected non-RTSP response: ${statusLine.slice(0, 80)}`));
        return true;
      }
      const headers: Record<string, string> = {};
      for (const line of lines.slice(1)) {
        const idx = line.indexOf(':');
        if (idx > 0) {
          const k = line.slice(0, idx).trim().toLowerCase();
          const v = line.slice(idx + 1).trim();
          headers[k] = headers[k] ? `${headers[k]}, ${v}` : v;
        }
      }
      const contentLen = Number(headers['content-length'] || 0);
      if (contentLen > 0 && Buffer.byteLength(rest, 'utf8') < contentLen) {
        return false;
      }
      settled = true;
      socket.destroy();
      resolve({
        statusCode: Number(statusMatch[1]),
        statusText: statusMatch[2] || '',
        headers,
        body: contentLen > 0 ? rest.slice(0, contentLen) : rest,
        latencyMs: Date.now() - t0,
      });
      return true;
    };

    socket.setTimeout(timeoutMs);
    socket.on('connect', () => {
      socket.write(requestText);
    });
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (buffer.length > 65536) {
        finishErr(new Error('RTSP response exceeded 64KB diagnostic limit'));
        return;
      }
      tryParse();
    });
    socket.on('end', () => {
      if (!settled && !tryParse()) {
        finishErr(new Error('Remote host closed connection before completing RTSP response'));
      }
    });
    socket.on('timeout', () => {
      const e = new Error(`Connection timed out after ${timeoutMs}ms`);
      (e as NodeJS.ErrnoException).code = 'ETIMEDOUT';
      finishErr(e);
    });
    socket.on('error', (err) => finishErr(err));
    socket.connect(port, connectHost);
  });
}

async function diagnoseRtspUrl(rawUrl: string, timeoutMs = 2500): Promise<RtspDiagnosticResult> {
  const started = Date.now();
  const checkedAt = new Date().toISOString();
  const steps: RtspDiagnosticStep[] = [];
  const safeTimeout = Math.max(800, Math.min(5000, Math.round(timeoutMs) || 2500));

  if (/[\r\n]/.test(rawUrl)) {
    return {
      checkedAt,
      probeOrigin: 'cloud',
      maskedUrl: '',
      host: '',
      port: 554,
      isPrivateLan: false,
      reachable: false,
      verdict: 'invalid_url',
      summary: 'RTSP URL contains invalid newline control characters.',
      remediation: 'Remove line breaks and verify the RTSP URL format.',
      totalLatencyMs: Date.now() - started,
      steps: [{ name: 'URL & Syntax', status: 'fail', detail: 'Invalid control characters in RTSP URL.' }],
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return {
      checkedAt,
      probeOrigin: 'cloud',
      maskedUrl: maskRtspUrl(rawUrl.trim()),
      host: '',
      port: 554,
      isPrivateLan: false,
      reachable: false,
      verdict: 'invalid_url',
      summary: 'Malformed RTSP URL syntax.',
      remediation: 'Use format rtsp://username:password@host:554/Streaming/Channels/101',
      totalLatencyMs: Date.now() - started,
      steps: [{ name: 'URL & Syntax', status: 'fail', detail: 'Unable to parse URL structure.' }],
    };
  }

  if (parsed.protocol !== 'rtsp:' && parsed.protocol !== 'rtsps:') {
    return {
      checkedAt,
      probeOrigin: 'cloud',
      maskedUrl: maskRtspUrl(rawUrl.trim()),
      host: parsed.hostname,
      port: 554,
      isPrivateLan: false,
      reachable: false,
      verdict: 'invalid_url',
      summary: `Unsupported protocol "${parsed.protocol}". Expected rtsp://`,
      remediation: 'Change the URL scheme to rtsp:// before running the diagnostic.',
      totalLatencyMs: Date.now() - started,
      steps: [{ name: 'URL & Syntax', status: 'fail', detail: `Scheme ${parsed.protocol} is not RTSP.` }],
    };
  }

  const host = parsed.hostname;
  const port = parsed.port ? Number(parsed.port) : 554;
  if (!host || !Number.isFinite(port) || port < 1 || port > 65535) {
    return {
      checkedAt,
      probeOrigin: 'cloud',
      maskedUrl: maskRtspUrl(rawUrl.trim()),
      host,
      port: 554,
      isPrivateLan: false,
      reachable: false,
      verdict: 'invalid_url',
      summary: 'Missing host or invalid TCP port (expected 1–65535).',
      remediation: 'Provide a valid camera IP or hostname and RTSP port (typically 554).',
      totalLatencyMs: Date.now() - started,
      steps: [{ name: 'URL & Syntax', status: 'fail', detail: 'Invalid host or port.' }],
    };
  }

  const username = decodeURIComponent(parsed.username || '');
  const password = decodeURIComponent(parsed.password || '');
  const maskedUrl = maskRtspUrl(rawUrl.trim());
  const cleanUri = `rtsp://${host}:${port}${parsed.pathname || '/'}${parsed.search || ''}`;

  steps.push({
    name: 'URL & Syntax',
    status: 'pass',
    detail: `Parsed ${host}:${port}${parsed.pathname || '/'}${username ? ' (credentials supplied)' : ' (no credentials)'}`,
  });

  if (isBlockedInternalAddress(host)) {
    steps.push({
      name: 'Network Scope',
      status: 'fail',
      detail: `Host ${host} is a restricted loopback or link-local address.`,
    });
    return {
      checkedAt,
      probeOrigin: 'cloud',
      maskedUrl,
      host,
      port,
      isPrivateLan: false,
      reachable: false,
      verdict: 'blocked_host',
      summary: `Loopback or link-local host (${host}) cannot be probed from server diagnostics.`,
      remediation: 'Specify your NVR or IP camera LAN/WAN IP address instead of localhost/loopback.',
      totalLatencyMs: Date.now() - started,
      steps,
    };
  }

  const privateLan = isPrivateLanHost(host);
  if (privateLan) {
    steps.push({
      name: 'Network Scope',
      status: 'warn',
      detail: `${host} is an RFC-1918 private LAN address unreachable directly from the cloud host.`,
    });
    steps.push(
      { name: 'DNS Resolution', status: 'skip', detail: 'Skipped for private LAN address.' },
      { name: 'TCP Handshake', status: 'skip', detail: 'Cloud host cannot open sockets to private 192.168/10/172 subnets.' },
      { name: 'RTSP OPTIONS & Auth', status: 'skip', detail: 'Run via Local Edge Bridge on your LAN PC to test camera credentials directly.' },
    );
    return {
      checkedAt,
      probeOrigin: 'cloud',
      maskedUrl,
      host,
      port,
      isPrivateLan: true,
      reachable: false,
      verdict: 'private_lan',
      summary: `Private LAN address (${host}:${port}) cannot be reached directly from the cloud server.`,
      remediation:
        'Start app/edge_relay.py on a PC inside your local network and click "Probe via Local Bridge", or expose port 554 via public IP/DDNS.',
      totalLatencyMs: Date.now() - started,
      steps,
    };
  }

  steps.push({
    name: 'Network Scope',
    status: 'pass',
    detail: `Public / routable host target ${host}:${port}`,
  });

  // Step 3: DNS resolution
  let resolvedIp = host;
  if (net.isIP(host) === 0) {
    const dnsStart = Date.now();
    try {
      const lookup = await dns.lookup(host);
      resolvedIp = lookup.address;
      const dnsMs = Date.now() - dnsStart;
      if (isBlockedInternalAddress(resolvedIp)) {
        steps.push({
          name: 'DNS Resolution',
          status: 'fail',
          latencyMs: dnsMs,
          detail: `${host} resolved to restricted address ${resolvedIp}.`,
        });
        return {
          checkedAt,
          probeOrigin: 'cloud',
          maskedUrl,
          host,
          port,
          isPrivateLan: false,
          reachable: false,
          verdict: 'blocked_host',
          summary: `DNS resolved ${host} to restricted address ${resolvedIp}.`,
          remediation: 'Verify your DDNS hostname points to your public router IP.',
          totalLatencyMs: Date.now() - started,
          steps,
        };
      }
      if (isPrivateLanHost(resolvedIp)) {
        steps.push({
          name: 'DNS Resolution',
          status: 'warn',
          latencyMs: dnsMs,
          detail: `${host} resolved to private LAN IP ${resolvedIp}.`,
        });
        return {
          checkedAt,
          probeOrigin: 'cloud',
          maskedUrl,
          host,
          port,
          isPrivateLan: true,
          reachable: false,
          verdict: 'private_lan',
          summary: `Hostname ${host} resolved to private LAN IP ${resolvedIp}.`,
          remediation: 'Use the Local Edge Bridge on your LAN PC or update DNS to a public WAN IP.',
          totalLatencyMs: Date.now() - started,
          steps,
        };
      }
      steps.push({
        name: 'DNS Resolution',
        status: 'pass',
        latencyMs: dnsMs,
        detail: `Resolved ${host} -> ${resolvedIp}`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'DNS lookup failed';
      steps.push({
        name: 'DNS Resolution',
        status: 'fail',
        latencyMs: Date.now() - dnsStart,
        detail: msg,
      });
      return {
        checkedAt,
        probeOrigin: 'cloud',
        maskedUrl,
        host,
        port,
        isPrivateLan: false,
        reachable: false,
        verdict: 'dns_error',
        summary: `DNS resolution failed for ${host}: ${msg}`,
        remediation: 'Check spelling of the DDNS/hostname or enter the numeric WAN IP address directly.',
        totalLatencyMs: Date.now() - started,
        steps,
      };
    }
  } else {
    steps.push({
      name: 'DNS Resolution',
      status: 'pass',
      latencyMs: 0,
      detail: `Direct IPv${net.isIP(host)} address (${host})`,
    });
  }

  // Step 4: TCP Handshake
  const tcp = await probeTcpPort(resolvedIp, port, safeTimeout);
  if (!tcp.reachable) {
    const isTimeout = (tcp.error || '').toLowerCase().includes('timeout');
    const isRefused = (tcp.error || '').toLowerCase().includes('econnrefused');
    steps.push({
      name: 'TCP Handshake',
      status: 'fail',
      latencyMs: tcp.latencyMs,
      detail: tcp.error || `TCP connection failed on port ${port}`,
    });
    steps.push({
      name: 'RTSP OPTIONS & Auth',
      status: 'skip',
      detail: 'Skipped because TCP port is unreachable.',
    });
    return {
      checkedAt,
      probeOrigin: 'cloud',
      maskedUrl,
      host,
      port,
      isPrivateLan: false,
      reachable: false,
      verdict: isTimeout ? 'timeout' : isRefused ? 'refused' : 'timeout',
      summary: isTimeout
        ? `Connection timeout after ${tcp.latencyMs}ms probing ${host}:${port}.`
        : isRefused
        ? `Connection refused on ${host}:${port} (port closed or RTSP service stopped).`
        : `Unable to establish TCP connection to ${host}:${port}: ${tcp.error}`,
      remediation: isTimeout
        ? `Verify camera power, WAN firewall rules, and router port-forwarding for TCP ${port}.`
        : `Confirm RTSP is enabled on the NVR/camera and listening on TCP port ${port}.`,
      totalLatencyMs: Date.now() - started,
      steps,
    };
  }

  steps.push({
    name: 'TCP Handshake',
    status: 'pass',
    latencyMs: tcp.latencyMs,
    detail: `TCP port ${port} open (${tcp.latencyMs}ms)`,
  });

  // Step 5: RTSP OPTIONS
  let serverBanner: string | undefined;
  try {
    const optReq = `OPTIONS ${cleanUri} RTSP/1.0\r\nCSeq: 1\r\nUser-Agent: SentinelVision-Diag/1.0\r\n\r\n`;
    const optRes = await sendSingleRtspCommand(resolvedIp, port, optReq, safeTimeout);
    serverBanner = optRes.headers.server;
    steps.push({
      name: 'RTSP OPTIONS',
      status: optRes.statusCode === 200 || optRes.statusCode === 401 ? 'pass' : 'warn',
      latencyMs: optRes.latencyMs,
      detail: `RTSP ${optRes.statusCode} ${optRes.statusText}${optRes.headers.public ? ` · Methods: ${optRes.headers.public}` : ''}`,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'RTSP OPTIONS failed';
    const isTimeout = msg.toLowerCase().includes('timed out');
    steps.push({
      name: 'RTSP OPTIONS',
      status: 'fail',
      detail: msg,
    });
    return {
      checkedAt,
      probeOrigin: 'cloud',
      maskedUrl,
      host,
      port,
      isPrivateLan: false,
      reachable: true,
      verdict: isTimeout ? 'timeout' : 'protocol_error',
      summary: isTimeout
        ? `TCP connected, but RTSP OPTIONS timed out after ${safeTimeout}ms.`
        : `TCP connected to ${host}:${port}, but host did not return a valid RTSP OPTIONS response (${msg}).`,
      remediation: `Verify TCP ${port} maps to an RTSP service rather than HTTP or another protocol.`,
      totalLatencyMs: Date.now() - started,
      steps,
    };
  }

  // Step 6: RTSP DESCRIBE & Auth Verification
  try {
    const basicHeader =
      username || password
        ? `Authorization: Basic ${Buffer.from(`${username}:${password}`).toString('base64')}\r\n`
        : '';
    const descReq1 = `DESCRIBE ${cleanUri} RTSP/1.0\r\nCSeq: 2\r\nAccept: application/sdp\r\nUser-Agent: SentinelVision-Diag/1.0\r\n${basicHeader}\r\n`;
    let descRes = await sendSingleRtspCommand(resolvedIp, port, descReq1, safeTimeout);
    let authScheme: 'Basic' | 'Digest' | 'None' = basicHeader ? 'Basic' : 'None';

    if (descRes.statusCode === 401 && descRes.headers['www-authenticate']) {
      const wwwAuth = descRes.headers['www-authenticate'];
      if (wwwAuth.toLowerCase().includes('digest')) {
        authScheme = 'Digest';
        if (!username && !password) {
          steps.push({
            name: 'RTSP DESCRIBE & Auth',
            status: 'fail',
            latencyMs: descRes.latencyMs,
            detail: 'RTSP 401 Unauthorized · Server requires Digest credentials.',
          });
          return {
            checkedAt,
            probeOrigin: 'cloud',
            maskedUrl,
            host,
            port,
            isPrivateLan: false,
            reachable: true,
            verdict: 'auth_failed',
            rtspStatusCode: 401,
            authScheme: 'Digest',
            serverBanner,
            summary: 'Authentication required (RTSP 401 Digest) — no username/password supplied.',
            remediation: 'Enter valid NVR/camera username and password and run the diagnostic again.',
            totalLatencyMs: Date.now() - started,
            steps,
          };
        }

        const challenge = parseDigestChallenge(wwwAuth);
        const digestHeader = buildDigestAuthHeader({
          username,
          password,
          method: 'DESCRIBE',
          uri: cleanUri,
          challenge,
        });
        const descReq2 = `DESCRIBE ${cleanUri} RTSP/1.0\r\nCSeq: 3\r\nAccept: application/sdp\r\nUser-Agent: SentinelVision-Diag/1.0\r\nAuthorization: ${digestHeader}\r\n\r\n`;
        descRes = await sendSingleRtspCommand(resolvedIp, port, descReq2, safeTimeout);
      }
    }

    if (descRes.statusCode === 200) {
      const rtpmapMatch = descRes.body.match(/a=rtpmap:\d+\s+([A-Za-z0-9_-]+)\/\d+/i);
      const sdpCodec = rtpmapMatch ? rtpmapMatch[1].toUpperCase() : undefined;
      steps.push({
        name: 'RTSP DESCRIBE & Auth',
        status: 'pass',
        latencyMs: descRes.latencyMs,
        detail: `RTSP 200 OK (${authScheme} auth)${sdpCodec ? ` · Codec: ${sdpCodec}` : ''}`,
      });
      return {
        checkedAt,
        probeOrigin: 'cloud',
        maskedUrl,
        host,
        port,
        isPrivateLan: false,
        reachable: true,
        verdict: 'healthy',
        rtspStatusCode: 200,
        authScheme,
        sdpCodec,
        serverBanner,
        summary: `RTSP stream reachable and authenticated cleanly (200 OK${sdpCodec ? ` · ${sdpCodec}` : ''}).`,
        remediation: 'Stream endpoint is verified and ready for live decoding.',
        totalLatencyMs: Date.now() - started,
        steps,
      };
    }

    if (descRes.statusCode === 401 || descRes.statusCode === 403) {
      steps.push({
        name: 'RTSP DESCRIBE & Auth',
        status: 'fail',
        latencyMs: descRes.latencyMs,
        detail: `RTSP ${descRes.statusCode} ${descRes.statusText} (${authScheme} auth rejected)`,
      });
      return {
        checkedAt,
        probeOrigin: 'cloud',
        maskedUrl,
        host,
        port,
        isPrivateLan: false,
        reachable: true,
        verdict: 'auth_failed',
        rtspStatusCode: descRes.statusCode,
        authScheme,
        serverBanner,
        summary: `Authentication failed (RTSP ${descRes.statusCode} ${descRes.statusText}) using ${authScheme} auth.`,
        remediation:
          'Verify NVR username/password, confirm RTSP Digest auth is enabled on the camera, and ensure special characters (@, #, &) are valid.',
        totalLatencyMs: Date.now() - started,
        steps,
      };
    }

    if (descRes.statusCode === 404 || descRes.statusCode === 454) {
      steps.push({
        name: 'RTSP DESCRIBE & Auth',
        status: 'fail',
        latencyMs: descRes.latencyMs,
        detail: `RTSP ${descRes.statusCode} ${descRes.statusText} — stream channel/path not found.`,
      });
      return {
        checkedAt,
        probeOrigin: 'cloud',
        maskedUrl,
        host,
        port,
        isPrivateLan: false,
        reachable: true,
        verdict: 'not_found',
        rtspStatusCode: descRes.statusCode,
        authScheme,
        serverBanner,
        summary: `Host reachable and authenticated, but RTSP path returned ${descRes.statusCode} Not Found.`,
        remediation: 'Verify vendor channel path (e.g. /Streaming/Channels/101 for Hikvision or /cam/realmonitor?channel=1&subtype=0 for Dahua).',
        totalLatencyMs: Date.now() - started,
        steps,
      };
    }

    steps.push({
      name: 'RTSP DESCRIBE & Auth',
      status: 'warn',
      latencyMs: descRes.latencyMs,
      detail: `RTSP ${descRes.statusCode} ${descRes.statusText}`,
    });
    return {
      checkedAt,
      probeOrigin: 'cloud',
      maskedUrl,
      host,
      port,
      isPrivateLan: false,
      reachable: true,
      verdict: 'protocol_error',
      rtspStatusCode: descRes.statusCode,
      authScheme,
      serverBanner,
      summary: `RTSP server responded with status ${descRes.statusCode} ${descRes.statusText}.`,
      remediation: 'Inspect NVR channel status and concurrent RTSP session limits.',
      totalLatencyMs: Date.now() - started,
      steps,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'RTSP DESCRIBE failed';
    const isTimeout = msg.toLowerCase().includes('timed out');
    steps.push({
      name: 'RTSP DESCRIBE & Auth',
      status: 'fail',
      detail: msg,
    });
    return {
      checkedAt,
      probeOrigin: 'cloud',
      maskedUrl,
      host,
      port,
      isPrivateLan: false,
      reachable: true,
      verdict: isTimeout ? 'timeout' : 'protocol_error',
      serverBanner,
      summary: isTimeout
        ? `RTSP DESCRIBE timed out after ${safeTimeout}ms.`
        : `RTSP DESCRIBE error: ${msg}`,
      remediation: 'Verify stream channel availability and camera firmware RTSP compatibility.',
      totalLatencyMs: Date.now() - started,
      steps,
    };
  }
}

async function createServer() {
  await initLiveSqliteEngine(buildDatabaseSnapshot());
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  wss.on('error', (err) => {
    console.warn('WebSocket server error:', err);
  });

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const host = request.headers.host || 'localhost:3000';
      const parsedUrl = new URL(request.url || '/', `http://${host}`);
      if (parsedUrl.pathname !== '/ws/mobile' && parsedUrl.pathname !== '/ws/stream') {
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, parsedUrl);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws: WebSocket, parsedUrl: URL) => {
    ws.on('error', () => {
      // Ignore client socket errors cleanly
    });
    const streamId = parsedUrl.searchParams.get('streamId') || '';

    if (parsedUrl.pathname === '/ws/stream') {
      const edgeState = getOrCreateEdgeState(streamId);
      edgeState.viewers.add(ws);
      ws.send(
        JSON.stringify({
          type: 'status',
          streamId,
          connected: Boolean(edgeState.lastFrameAt && Date.now() - new Date(edgeState.lastFrameAt).getTime() < 8000),
          fpsActual: edgeState.fpsActual,
          resolution: edgeState.resolution,
          framesReceived: edgeState.framesReceived,
        }),
      );
      if (edgeState.latestFrameBase64) {
        ws.send(
          JSON.stringify({
            type: 'frame',
            streamId,
            imageBase64: edgeState.latestFrameBase64,
            fpsActual: edgeState.fpsActual,
            resolution: edgeState.resolution,
            ts: Date.now(),
          }),
        );
      }
      ws.on('close', () => {
        edgeState.viewers.delete(ws);
      });
      return;
    }

    const role = parsedUrl.searchParams.get('role');
    const token = parsedUrl.searchParams.get('token') || '';
    const state = mobileSessions.get(streamId);

    if (!state) {
      ws.send(JSON.stringify({ type: 'error', message: `Unknown mobile stream ${streamId}` }));
      ws.close(1008, 'Unknown stream');
      return;
    }

    if (role === 'sender') {
      if (state.session.token !== token) {
        ws.send(JSON.stringify({ type: 'error', message: 'Invalid pairing token.' }));
        ws.close(1008, 'Invalid token');
        return;
      }

      state.senders.add(ws);
      state.session.connected = true;
      const stream = streams.find((s) => s.id === streamId);
      if (stream) {
        stream.status = 'active';
        stream.enabled = true;
      }
      broadcastMobileStatus(state);

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as {
            type?: string;
            imageBase64?: string;
            width?: number;
            height?: number;
            deviceName?: string;
          };
          if (msg.deviceName && typeof msg.deviceName === 'string') {
            state.session.deviceName = msg.deviceName.slice(0, 60);
          }
          if (msg.type === 'frame' && typeof msg.imageBase64 === 'string') {
            ingestMobileFrame(state, msg.imageBase64, msg.width, msg.height);
          }
        } catch {
          // Ignore malformed WS packets
        }
      });

      ws.on('close', () => {
        state.senders.delete(ws);
        if (state.senders.size === 0) {
          state.session.connected = false;
          state.session.fpsActual = 0;
          const s = streams.find((item) => item.id === streamId);
          if (s) s.status = 'paused';
          broadcastMobileStatus(state);
        }
      });
    } else {
      state.viewers.add(ws);
      ws.send(
        JSON.stringify({
          type: 'status',
          streamId,
          connected: state.session.connected,
          fpsActual: state.session.fpsActual,
          resolution: state.session.resolution,
          framesReceived: state.session.framesReceived,
        }),
      );
      if (state.latestFrameBase64) {
        ws.send(
          JSON.stringify({
            type: 'frame',
            streamId,
            imageBase64: state.latestFrameBase64,
            fpsActual: state.session.fpsActual,
            resolution: state.session.resolution,
            ts: Date.now(),
          }),
        );
      }

      ws.on('close', () => {
        state.viewers.delete(ws);
      });
    }
  });

  // Health telemetry
  app.get('/api/v1/health', (_req, res) => {
    res.json({
      status: 'healthy',
      service: 'sentinelvision-python-server',
      uptimeSeconds: Math.round((Date.now() - STARTED_AT) / 1000),
      activeStreams: streams.filter((s) => s.enabled && s.status === 'active').length,
      totalStreams: streams.length,
      totalZones: zones.length,
      totalEvents: events.length,
      totalRoster: roster.length,
      totalAttendance: attendanceLog.length,
      totalPlates: registeredPlates.length,
      totalPlateReads: plateLog.length,
      visionInferenceConfigured: Boolean(process.env.GEMINI_API_KEY),
      pythonRuntimeTarget: 'FastAPI 0.115 · OpenCV 4.10 · ONNX Runtime',
      appUrl: process.env.APP_URL || null,
    });
  });

  // AI Policy Configuration
  app.get('/api/v1/policy', (_req, res) => {
    res.json(aiPolicy);
  });

  app.put('/api/v1/policy', (req, res) => {
    const body = req.body ?? {};
    aiPolicy = {
      motionSensitivity: Number.isFinite(Number(body.motionSensitivity))
        ? Math.max(0.1, Math.min(1, Number(body.motionSensitivity)))
        : aiPolicy.motionSensitivity,
      captureDelaySeconds: Number.isFinite(Number(body.captureDelaySeconds))
        ? Math.max(0, Math.min(30, Math.round(Number(body.captureDelaySeconds))))
        : aiPolicy.captureDelaySeconds ?? 3,
      flagCooldownSeconds: Number.isFinite(Number(body.flagCooldownSeconds))
        ? Math.max(0, Math.min(300, Math.round(Number(body.flagCooldownSeconds))))
        : aiPolicy.flagCooldownSeconds ?? 8,
      requireHardhat: typeof body.requireHardhat === 'boolean' ? body.requireHardhat : aiPolicy.requireHardhat,
      requireVest: typeof body.requireVest === 'boolean' ? body.requireVest : aiPolicy.requireVest,
      requireMask: typeof body.requireMask === 'boolean' ? body.requireMask : aiPolicy.requireMask,
      requireGloves: typeof body.requireGloves === 'boolean' ? body.requireGloves : aiPolicy.requireGloves,
      requireSafetyShoes:
        typeof body.requireSafetyShoes === 'boolean'
          ? body.requireSafetyShoes
          : aiPolicy.requireSafetyShoes ?? true,
      requireEarProtection:
        typeof body.requireEarProtection === 'boolean'
          ? body.requireEarProtection
          : aiPolicy.requireEarProtection ?? false,
      requireSafetyGlasses:
        typeof body.requireSafetyGlasses === 'boolean'
          ? body.requireSafetyGlasses
          : aiPolicy.requireSafetyGlasses ?? true,
      workPermitCategory:
        body.workPermitCategory === 'hot_work' || body.workPermitCategory === 'cold_work'
          ? body.workPermitCategory
          : aiPolicy.workPermitCategory ?? 'cold_work',
      activeMissionId:
        typeof body.activeMissionId === 'string' && body.activeMissionId.trim()
          ? body.activeMissionId.trim().slice(0, 80)
          : aiPolicy.activeMissionId ?? 'cold-mechanical',
      smokingAlertEnabled:
        typeof body.smokingAlertEnabled === 'boolean'
          ? body.smokingAlertEnabled
          : aiPolicy.smokingAlertEnabled,
      fireSmokeAlertEnabled:
        typeof body.fireSmokeAlertEnabled === 'boolean'
          ? body.fireSmokeAlertEnabled
          : aiPolicy.fireSmokeAlertEnabled ?? true,
      fireAlertRecipientEmail:
        typeof body.fireAlertRecipientEmail === 'string' &&
        body.fireAlertRecipientEmail.trim().includes('@')
          ? body.fireAlertRecipientEmail.trim().slice(0, 160)
          : aiPolicy.fireAlertRecipientEmail ?? 'aabdelfattah@asec-engineering.com',
      faceAttendanceEnabled:
        typeof body.faceAttendanceEnabled === 'boolean'
          ? body.faceAttendanceEnabled
          : aiPolicy.faceAttendanceEnabled,
      voiceGreetingEnabled:
        typeof body.voiceGreetingEnabled === 'boolean'
          ? body.voiceGreetingEnabled
          : aiPolicy.voiceGreetingEnabled ?? true,
      plateReaderEnabled:
        typeof body.plateReaderEnabled === 'boolean'
          ? body.plateReaderEnabled
          : aiPolicy.plateReaderEnabled ?? true,
      accidentAlertEnabled:
        typeof body.accidentAlertEnabled === 'boolean'
          ? body.accidentAlertEnabled
          : aiPolicy.accidentAlertEnabled ?? true,
      autoLogViolations:
        typeof body.autoLogViolations === 'boolean'
          ? body.autoLogViolations
          : aiPolicy.autoLogViolations,
      autoSystemReportEnabled:
        typeof body.autoSystemReportEnabled === 'boolean'
          ? body.autoSystemReportEnabled
          : aiPolicy.autoSystemReportEnabled ?? true,
      autoSystemReportIntervalMinutes: Number.isFinite(Number(body.autoSystemReportIntervalMinutes))
        ? Math.max(5, Math.min(1440, Math.round(Number(body.autoSystemReportIntervalMinutes))))
        : aiPolicy.autoSystemReportIntervalMinutes ?? 30,
      systemReportRecipientEmail:
        typeof body.systemReportRecipientEmail === 'string' &&
        body.systemReportRecipientEmail.trim().includes('@')
          ? body.systemReportRecipientEmail.trim().slice(0, 160)
          : aiPolicy.systemReportRecipientEmail ?? 'aabdelfattah@asec-engineering.com',
      lastSystemReportSentAt:
        typeof body.lastSystemReportSentAt === 'string' && body.lastSystemReportSentAt.trim()
          ? body.lastSystemReportSentAt.trim()
          : aiPolicy.lastSystemReportSentAt,
      audioAlerts:
        body.audioAlerts !== undefined
          ? sanitizeAudioAlerts(body.audioAlerts, aiPolicy.audioAlerts)
          : aiPolicy.audioAlerts ?? DEFAULT_AUDIO_ALERTS,
    };
    savePersistedState();
    res.json(aiPolicy);
  });

  // Saved Camera Grid Views
  app.get('/api/v1/views', (_req, res) => {
    res.json(savedViews);
  });

  app.post('/api/v1/views', (req, res) => {
    const body = req.body ?? {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'View name is required.' });
      return;
    }
    const view: SavedCameraView = {
      id: `view-${Math.random().toString(36).slice(2, 8)}`,
      name,
      layout:
        body.layout === '1x1' || body.layout === '3x3' || body.layout === '4x4'
          ? body.layout
          : '2x2',
      streamIds: Array.isArray(body.streamIds) ? body.streamIds.map(String) : [],
    };
    savedViews = [...savedViews, view];
    savePersistedState();
    res.status(201).json(view);
  });

  app.patch('/api/v1/views/:id', (req, res) => {
    const idx = savedViews.findIndex((v) => v.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Saved view not found.' });
      return;
    }
    const body = req.body ?? {};
    const nextName =
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim().slice(0, 80)
        : savedViews[idx].name;
    const nextLayout =
      body.layout === '1x1' ||
      body.layout === '2x2' ||
      body.layout === '3x3' ||
      body.layout === '4x4'
        ? body.layout
        : savedViews[idx].layout;

    savedViews[idx] = {
      ...savedViews[idx],
      name: nextName,
      layout: nextLayout,
      streamIds: Array.isArray(body.streamIds)
        ? body.streamIds.map(String)
        : savedViews[idx].streamIds,
    };
    savePersistedState();
    res.json(savedViews[idx]);
  });

  app.delete('/api/v1/views/:id', (req, res) => {
    savedViews = savedViews.filter((v) => v.id !== req.params.id);
    savePersistedState();
    res.json({ deleted: req.params.id });
  });

  // Edge Worker Relay info & HTTPS frame ingestion for LAN NVRs
  app.get('/api/v1/edge/info', (_req, res) => {
    const edgeStreams = streams
      .filter((s) => s.sourceType === 'nvr' || s.sourceType === 'rtsp')
      .map((s) => {
        const st = edgeStreamStates.get(s.id);
        return {
          id: s.id,
          name: s.name,
          rtspUrl: s.rtspUrl,
          nvrVendor: s.nvrVendor,
          nvrHost: s.nvrHost,
          nvrPort: s.nvrPort,
          nvrChannel: s.nvrChannel,
          fps: s.fps,
          edgeConnected: Boolean(
            st?.lastFrameAt && Date.now() - new Date(st.lastFrameAt).getTime() < 8000,
          ),
          framesReceived: st?.framesReceived ?? 0,
        };
      });
    res.json({
      edgeToken: EDGE_RELAY_TOKEN,
      streams: edgeStreams,
    });
  });

  app.post('/api/v1/edge/frame/:streamId', (req, res) => {
    const { streamId } = req.params;
    const providedToken =
      (typeof req.headers['x-edge-token'] === 'string' && req.headers['x-edge-token']) ||
      req.body?.edgeToken;
    if (providedToken !== EDGE_RELAY_TOKEN) {
      res.status(403).json({ error: 'Invalid Edge Worker relay token.' });
      return;
    }
    let stream = streams.find((s) => s.id === streamId);
    if (!stream) {
      stream = {
        id: streamId,
        name: typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : `Edge Camera (${streamId})`,
        location: 'LAN Edge Bridge',
        rtspUrl: `edge://${streamId}`,
        sourceType: 'nvr',
        fps: 5,
        resolution: '1280x720',
        modelProfile: 'yolov8n.onnx',
        confidenceThreshold: 0.3,
        enabled: true,
        targetClasses: ['person', 'face', 'missing_hardhat', 'missing_vest', 'fire', 'smoke', 'cigarette', 'smoking', 'vehicle'],
        aiModules: ['motion', 'hse_ppe', 'fire_smoke', 'smoking', 'face_attendance'],
        status: 'active',
        nvrVendor: 'hikvision',
        nvrChannel: 1,
      };
      streams = [...streams, stream];
      savePersistedState();
    }
    const { imageBase64, width, height } = req.body ?? {};
    if (typeof imageBase64 !== 'string' || !imageBase64) {
      res.status(400).json({ error: 'Missing imageBase64 frame.' });
      return;
    }

    const now = Date.now();
    const edgeState = getOrCreateEdgeState(streamId);
    edgeState.latestFrameBase64 = imageBase64.startsWith('data:image/')
      ? imageBase64
      : `data:image/jpeg;base64,${imageBase64}`;
    edgeState.frameTimestamps.push(now);
    edgeState.frameTimestamps = edgeState.frameTimestamps.filter((ts) => now - ts <= 2500);
    edgeState.fpsActual = Number((edgeState.frameTimestamps.length / 2.5).toFixed(1));
    edgeState.lastFrameAt = new Date(now).toISOString();
    edgeState.framesReceived += 1;
    if (width && height) {
      edgeState.resolution = `${width}x${height}`;
      stream.resolution = edgeState.resolution;
    }
    stream.status = 'active';
    stream.enabled = true;

    const payload = JSON.stringify({
      type: 'frame',
      streamId,
      imageBase64: edgeState.latestFrameBase64,
      fpsActual: edgeState.fpsActual,
      resolution: edgeState.resolution,
      ts: now,
    });
    for (const viewer of edgeState.viewers) {
      if (viewer.readyState === WebSocket.OPEN) {
        viewer.send(payload);
      }
    }

    res.json({ ok: true, framesReceived: edgeState.framesReceived });
  });

  // NVR / IP Camera Connection Test & Multi-Channel Import
  app.post('/api/v1/nvr/test', async (req, res) => {
    const body = req.body ?? {};
    const host = typeof body.host === 'string' ? body.host.trim() : '';
    const port = Number.isFinite(Number(body.port)) ? Number(body.port) : 554;
    const vendor: NvrVendor = body.vendor || 'hikvision';
    const channel = Number.isFinite(Number(body.channel)) ? Number(body.channel) : 1;
    const subtype = body.subtype === 'sub' ? 'sub' : 'main';

    if (!host) {
      res.status(400).json({ error: 'IP address or hostname is required.' });
      return;
    }

    const previewUrl = maskRtspUrl(
      buildNvrRtspUrl({
        vendor,
        host,
        port,
        username: typeof body.username === 'string' ? body.username : undefined,
        password: typeof body.password === 'string' ? body.password : undefined,
        channel,
        subtype,
        customPath: typeof body.customPath === 'string' ? body.customPath : undefined,
      }),
    );

    const privateLan = isPrivateLanHost(host);
    if (privateLan) {
      res.json({
        host,
        port,
        reachable: false,
        isPrivateLan: true,
        latencyMs: 0,
        error: null,
        rtspPreview: previewUrl,
        edgeToken: EDGE_RELAY_TOKEN,
      });
      return;
    }

    const probe = await probeTcpPort(host, port, 2000);
    res.json({
      host,
      port,
      reachable: probe.reachable,
      isPrivateLan: false,
      latencyMs: probe.latencyMs,
      error: probe.error ?? null,
      rtspPreview: previewUrl,
      edgeToken: EDGE_RELAY_TOKEN,
    });
  });

  // Full RTSP Network & Authentication Diagnostic Tool
  app.post('/api/v1/rtsp/diagnose', async (req, res) => {
    const body = req.body ?? {};
    const timeoutMs = Number.isFinite(Number(body.timeoutMs)) ? Number(body.timeoutMs) : 2500;
    let targetRtsp = typeof body.rtspUrl === 'string' ? body.rtspUrl.trim() : '';

    if (!targetRtsp && typeof body.streamId === 'string' && body.streamId.trim()) {
      const sid = body.streamId.trim();
      targetRtsp = streamSecretRtspMap.get(sid) || streams.find((s) => s.id === sid)?.rtspUrl || '';
      if (!targetRtsp) {
        res.status(404).json({ error: `Stream ${sid} not found.` });
        return;
      }
    }

    if (!targetRtsp && typeof body.host === 'string' && body.host.trim()) {
      targetRtsp = buildNvrRtspUrl({
        vendor: body.vendor || 'hikvision',
        host: body.host.trim(),
        port: Number.isFinite(Number(body.port)) ? Number(body.port) : 554,
        username: typeof body.username === 'string' ? body.username : undefined,
        password: typeof body.password === 'string' ? body.password : undefined,
        channel: Number.isFinite(Number(body.channel)) ? Number(body.channel) : 1,
        subtype: body.subtype === 'sub' ? 'sub' : 'main',
        customPath: typeof body.customPath === 'string' ? body.customPath : undefined,
      });
    }

    if (!targetRtsp) {
      res.status(400).json({ error: 'Provide an RTSP URL, saved streamId, or NVR host parameters.' });
      return;
    }

    const report = await diagnoseRtspUrl(targetRtsp, timeoutMs);
    res.json(report);
  });

  // Concurrent Batch RTSP Ping across all registered RTSP/NVR cameras
  app.post('/api/v1/rtsp/diagnose-all', async (req, res) => {
    const body = req.body ?? {};
    const timeoutMs = Math.min(
      8000,
      Math.max(500, Number.isFinite(Number(body.timeoutMs)) ? Number(body.timeoutMs) : 2500),
    );
    const batchStart = Date.now();

    const rtspTargets = streams.filter((s) => {
      if (s.sourceType === 'mobile' || s.sourceType === 'webcam' || s.sourceType === 'upload') {
        return false;
      }
      const raw = (streamSecretRtspMap.get(s.id) || s.rtspUrl || '').trim().toLowerCase();
      return s.sourceType === 'nvr' || s.sourceType === 'rtsp' || raw.startsWith('rtsp://');
    });

    const results: RtspBatchCameraResult[] = await Promise.all(
      rtspTargets.map(async (s) => {
        const targetRtsp = (streamSecretRtspMap.get(s.id) || s.rtspUrl || '').trim();
        const edgeState = edgeStreamStates.get(s.id);
        const edgeConnected = Boolean(
          edgeState?.lastFrameAt &&
            Date.now() - new Date(edgeState.lastFrameAt).getTime() < 8000,
        );
        let diagnostic: RtspDiagnosticResult;
        try {
          diagnostic = await diagnoseRtspUrl(targetRtsp, timeoutMs);
        } catch (err: unknown) {
          diagnostic = {
            checkedAt: new Date().toISOString(),
            probeOrigin: 'cloud',
            maskedUrl: s.rtspUrl,
            host: s.nvrHost || '',
            port: s.nvrPort || 554,
            isPrivateLan: false,
            reachable: false,
            verdict: 'protocol_error',
            summary: err instanceof Error ? err.message : 'Unexpected diagnostic probe error.',
            remediation: 'Verify the camera RTSP endpoint configuration and retry.',
            totalLatencyMs: 0,
            steps: [
              {
                name: 'Concurrent Probe',
                status: 'fail',
                detail: err instanceof Error ? err.message : 'Probe threw an unexpected exception.',
              },
            ],
          };
        }
        return {
          streamId: s.id,
          streamName: s.name,
          location: s.location,
          sourceType: s.sourceType,
          enabled: s.enabled,
          edgeConnected,
          diagnostic,
        };
      }),
    );

    const healthyCount = results.filter((r) => r.diagnostic.verdict === 'healthy').length;
    const authFailedCount = results.filter((r) => r.diagnostic.verdict === 'auth_failed').length;
    const privateLanCount = results.filter((r) => r.diagnostic.verdict === 'private_lan').length;
    const unreachableCount = results.length - healthyCount - authFailedCount - privateLanCount;
    const avgLatencyMs =
      results.length > 0
        ? Math.round(
            results.reduce((acc, r) => acc + r.diagnostic.totalLatencyMs, 0) / results.length,
          )
        : 0;

    const report: RtspBatchReport = {
      checkedAt: new Date().toISOString(),
      timeoutMs,
      totalTested: results.length,
      skippedNonRtsp: Math.max(0, streams.length - results.length),
      healthyCount,
      authFailedCount,
      privateLanCount,
      unreachableCount,
      avgLatencyMs,
      totalDurationMs: Date.now() - batchStart,
      results,
    };

    res.json(report);
  });

  app.post('/api/v1/nvr/import', (req, res) => {
    const body = req.body ?? {};
    const host = typeof body.host === 'string' ? body.host.trim() : '';
    const port = Number.isFinite(Number(body.port)) ? Number(body.port) : 554;
    const vendor: NvrVendor = body.vendor || 'hikvision';
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const baseName = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : `${vendor.toUpperCase()} NVR`;
    const location = typeof body.location === 'string' && body.location.trim() ? body.location.trim() : host;
    const channelStart = Math.max(1, Number(body.channelStart) || 1);
    const channelEnd = Math.min(16, Math.max(channelStart, Number(body.channelEnd) || channelStart));
    const subtype = body.subtype === 'sub' ? 'sub' : 'main';
    const aiModules: AiModule[] =
      Array.isArray(body.aiModules) && body.aiModules.length > 0
        ? (Array.from(new Set([...(body.aiModules as AiModule[]), 'face_attendance'])) as AiModule[])
        : ['motion', 'hse_ppe', 'fire_smoke', 'smoking', 'face_attendance'];

    if (!host) {
      res.status(400).json({ error: 'NVR / Camera IP address is required.' });
      return;
    }

    const created: CameraStream[] = [];
    for (let ch = channelStart; ch <= channelEnd; ch++) {
      const fullRtsp = buildNvrRtspUrl({
        vendor,
        host,
        port,
        username,
        password,
        channel: ch,
        subtype,
        customPath: typeof body.customPath === 'string' ? body.customPath : undefined,
      });
      const masked = maskRtspUrl(fullRtsp);
      const id = `nvr-${vendor.slice(0, 3)}-ch${ch}-${Math.random().toString(36).slice(2, 5)}`;
      streamSecretRtspMap.set(id, fullRtsp);

      const newCam: CameraStream = {
        id,
        name: channelStart === channelEnd ? baseName : `${baseName} · CH ${ch}`,
        location: `${location} (CH ${ch})`,
        rtspUrl: masked,
        sourceType: 'nvr',
        fps: Number.isFinite(Number(body.fps)) ? Number(body.fps) : 15,
        resolution: subtype === 'sub' ? '704x480' : '1920x1080',
        modelProfile: body.modelProfile === 'yolov8s.onnx' || body.modelProfile === 'rtdetr-l.pt' ? body.modelProfile : 'yolov8n.onnx',
        confidenceThreshold: Number.isFinite(Number(body.confidenceThreshold)) ? Number(body.confidenceThreshold) : 0.3,
        enabled: true,
        targetClasses: ['person', 'face', 'missing_hardhat', 'missing_vest', 'fire', 'smoke', 'cigarette', 'smoking', 'vehicle'],
        aiModules,
        status: 'active',
        nvrVendor: vendor,
        nvrHost: host,
        nvrPort: port,
        nvrChannel: ch,
        nvrUsername: username || undefined,
        hasCredentials: Boolean(username && password),
      };
      streams = [...streams, newCam];
      created.push(newCam);
    }

    savePersistedState();
    res.status(201).json({ created, count: created.length });
  });

  // Face Roster & Attendance APIs
  app.get('/api/v1/roster', (_req, res) => {
    res.json(roster);
  });

  app.post('/api/v1/roster', (req, res) => {
    const body = req.body ?? {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const employeeId = typeof body.employeeId === 'string' ? body.employeeId.trim() : '';
    if (!name || !employeeId) {
      res.status(400).json({ error: 'Employee name and ID are required.' });
      return;
    }

    const person: RosterPerson = {
      id: `emp-${Math.random().toString(36).slice(2, 7)}`,
      employeeId,
      name,
      department: typeof body.department === 'string' && body.department.trim() ? body.department.trim() : 'Operations',
      role: typeof body.role === 'string' && body.role.trim() ? body.role.trim() : 'Staff',
      status: body.status === 'vip' || body.status === 'restricted' ? body.status : 'authorized',
      photoBase64: typeof body.photoBase64 === 'string' ? body.photoBase64 : undefined,
      createdAt: new Date().toISOString(),
    };
    roster = [person, ...roster];
    savePersistedState();
    res.status(201).json(person);
  });

  app.patch('/api/v1/roster/:id', (req, res) => {
    const idx = roster.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Roster profile not found.' });
      return;
    }
    const body = req.body ?? {};
    const current = roster[idx];
    const nextName =
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim().slice(0, 80)
        : current.name;
    const nextEmpId =
      typeof body.employeeId === 'string' && body.employeeId.trim()
        ? body.employeeId.trim().slice(0, 40)
        : current.employeeId;

    roster[idx] = {
      ...current,
      name: nextName,
      employeeId: nextEmpId,
      department:
        typeof body.department === 'string' && body.department.trim()
          ? body.department.trim().slice(0, 60)
          : current.department,
      role:
        typeof body.role === 'string' && body.role.trim()
          ? body.role.trim().slice(0, 60)
          : current.role,
      status:
        body.status === 'authorized' || body.status === 'vip' || body.status === 'restricted'
          ? body.status
          : current.status,
      photoBase64:
        typeof body.photoBase64 === 'string'
          ? body.photoBase64 || undefined
          : current.photoBase64,
    };
    savePersistedState();
    res.json(roster[idx]);
  });

  app.delete('/api/v1/roster/:id', (req, res) => {
    const before = roster.length;
    roster = roster.filter((p) => p.id !== req.params.id);
    if (roster.length === before) {
      res.status(404).json({ error: 'Roster profile not found.' });
      return;
    }
    savePersistedState();
    res.json({ deleted: req.params.id });
  });

  app.get('/api/v1/attendance', (_req, res) => {
    res.json(attendanceLog);
  });

  app.post('/api/v1/attendance/manual', (req, res) => {
    const body = req.body ?? {};
    const person = roster.find((r) => r.id === body.personId);
    if (!person) {
      res.status(404).json({ error: 'Person not found in roster.' });
      return;
    }
    const stream = streams.find((s) => s.id === body.streamId) ?? streams[0];
    const rec: AttendanceRecord = {
      id: `att-${Math.random().toString(36).slice(2, 8)}`,
      personId: person.id,
      employeeId: person.employeeId,
      name: person.name,
      department: person.department,
      streamId: stream ? stream.id : 'manual',
      streamName: stream ? stream.name : 'Manual Check-In',
      timestamp: new Date().toISOString(),
      confidence: 1.0,
      status: person.status === 'restricted' ? 'flagged' : 'checked_in',
    };
    attendanceLog = [rec, ...attendanceLog].slice(0, 500);
    savePersistedState();
    res.status(201).json(rec);
  });

  app.patch('/api/v1/attendance/:id', (req, res) => {
    const idx = attendanceLog.findIndex((a) => a.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Attendance record not found.' });
      return;
    }
    const body = req.body ?? {};
    const current = attendanceLog[idx];
    const nextConf = Number(body.confidence);

    attendanceLog[idx] = {
      ...current,
      name:
        typeof body.name === 'string' && body.name.trim()
          ? body.name.trim().slice(0, 80)
          : current.name,
      employeeId:
        typeof body.employeeId === 'string' && body.employeeId.trim()
          ? body.employeeId.trim().slice(0, 40)
          : current.employeeId,
      department:
        typeof body.department === 'string' && body.department.trim()
          ? body.department.trim().slice(0, 60)
          : current.department,
      streamName:
        typeof body.streamName === 'string' && body.streamName.trim()
          ? body.streamName.trim().slice(0, 80)
          : current.streamName,
      status:
        body.status === 'checked_in' || body.status === 'flagged'
          ? body.status
          : current.status,
      confidence: Number.isFinite(nextConf)
        ? Math.max(0, Math.min(1, nextConf))
        : current.confidence,
    };
    savePersistedState();
    res.json(attendanceLog[idx]);
  });

  app.delete('/api/v1/attendance/:id', (req, res) => {
    const before = attendanceLog.length;
    attendanceLog = attendanceLog.filter((a) => a.id !== req.params.id);
    if (attendanceLog.length === before) {
      res.status(404).json({ error: 'Attendance record not found.' });
      return;
    }
    savePersistedState();
    res.json({ deleted: req.params.id });
  });

  app.delete('/api/v1/attendance', (_req, res) => {
    attendanceLog = [];
    savePersistedState();
    res.json({ cleared: true });
  });

  // Mobile Camera Pairing & Frame Uplink APIs
  app.get('/api/v1/mobile/sessions', (_req, res) => {
    res.json(Array.from(mobileSessions.values()).map((entry) => entry.session));
  });

  app.post('/api/v1/mobile/pair', (req, res) => {
    const body = req.body ?? {};
    const deviceName =
      typeof body.deviceName === 'string' && body.deviceName.trim()
        ? body.deviceName.trim().slice(0, 60)
        : `Mobile Camera ${mobileSessions.size + 1}`;
    const streamId = `cam-mob-${Math.random().toString(36).slice(2, 6)}`;
    const pairingCode = generatePairingCode();
    const token = generateToken();

    const session: MobilePairSession = {
      streamId,
      pairingCode,
      token,
      deviceName,
      connected: false,
      lastFrameAt: null,
      fpsActual: 0,
      resolution: '1280x720',
      framesReceived: 0,
    };

    const mobileStream: CameraStream = {
      id: streamId,
      name: deviceName,
      location: 'Mobile Camera Uplink',
      rtspUrl: `wss://mobile-uplink/${streamId}`,
      sourceType: 'mobile',
      fps: 5,
      resolution: '1280x720',
      modelProfile: 'yolov8n.onnx',
      confidenceThreshold: 0.28,
      enabled: true,
      targetClasses: ['person', 'face', 'missing_hardhat', 'missing_vest', 'fire', 'smoke', 'cigarette', 'smoking', 'motion'],
      aiModules: ['motion', 'hse_ppe', 'fire_smoke', 'smoking', 'face_attendance'],
      status: 'paused',
    };

    streams = [...streams, mobileStream];
    mobileSessions.set(streamId, {
      session,
      latestFrameBase64: null,
      frameTimestamps: [],
      senders: new Set(),
      viewers: new Set(),
    });
    savePersistedState();

    res.status(201).json({ session, stream: mobileStream });
  });

  app.get('/api/v1/mobile/resolve/:code', (req, res) => {
    const code = req.params.code.trim();
    const match = Array.from(mobileSessions.values()).find(
      (entry) => entry.session.pairingCode === code,
    );
    if (!match) {
      res.status(404).json({ error: `No active pairing session matches code ${code}.` });
      return;
    }
    res.json({
      streamId: match.session.streamId,
      token: match.session.token,
      deviceName: match.session.deviceName,
    });
  });

  app.post('/api/v1/mobile/frame/:streamId', (req, res) => {
    const { streamId } = req.params;
    const state = mobileSessions.get(streamId);
    if (!state) {
      res.status(404).json({ error: 'Mobile stream not found.' });
      return;
    }
    const { token, imageBase64, width, height } = req.body ?? {};
    if (token !== state.session.token) {
      res.status(403).json({ error: 'Invalid pairing token.' });
      return;
    }
    if (typeof imageBase64 !== 'string' || !imageBase64) {
      res.status(400).json({ error: 'Missing imageBase64 frame.' });
      return;
    }
    ingestMobileFrame(state, imageBase64, Number(width) || undefined, Number(height) || undefined);
    res.json({ ok: true, framesReceived: state.session.framesReceived });
  });

  app.patch('/api/v1/mobile/pair/:streamId', (req, res) => {
    const { streamId } = req.params;
    const state = mobileSessions.get(streamId);
    if (!state) {
      res.status(404).json({ error: 'Mobile pairing session not found.' });
      return;
    }
    const rawName = typeof req.body?.deviceName === 'string' ? req.body.deviceName.trim() : '';
    if (!rawName) {
      res.status(400).json({ error: 'Device name is required.' });
      return;
    }
    const nextName = rawName.slice(0, 80);
    state.session.deviceName = nextName;
    streams = streams.map((s) => (s.id === streamId ? { ...s, name: nextName } : s));
    savePersistedState();
    res.json(state.session);
  });

  app.delete('/api/v1/mobile/pair/:streamId', (req, res) => {
    const { streamId } = req.params;
    const state = mobileSessions.get(streamId);
    if (state) {
      for (const s of state.senders) s.close();
      for (const v of state.viewers) v.close();
      mobileSessions.delete(streamId);
    }
    streams = streams.filter((s) => s.id !== streamId);
    zones = zones.filter((z) => z.streamId !== streamId);
    savePersistedState();
    res.json({ deleted: streamId });
  });

  // Streams CRUD
  app.get('/api/v1/streams', (_req, res) => {
    res.json(streams);
  });

  app.post('/api/v1/streams/boost-face-sensitivity', (_req, res) => {
    streams = streams.map((s) => ({
      ...s,
      confidenceThreshold: Math.min(s.confidenceThreshold, 0.25),
      targetClasses: Array.from(new Set([...s.targetClasses, 'person', 'face'])),
      aiModules: Array.from(new Set([...s.aiModules, 'face_attendance'])) as AiModule[],
    }));
    savePersistedState();
    res.json({ ok: true, streams });
  });

  app.post('/api/v1/streams', (req, res) => {
    const body = req.body ?? {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const rtspUrl = typeof body.rtspUrl === 'string' ? body.rtspUrl.trim() : '';
    if (!name || !rtspUrl) {
      res.status(400).json({ error: 'Stream name and RTSP/source URL are required.' });
      return;
    }

    const id = `cam-${Math.random().toString(36).slice(2, 8)}`;
    streamSecretRtspMap.set(id, rtspUrl);

    const newStream: CameraStream = {
      id,
      name,
      location:
        typeof body.location === 'string' && body.location.trim()
          ? body.location.trim()
          : 'Perimeter Sector',
      rtspUrl: maskRtspUrl(rtspUrl),
      sourceType:
        body.sourceType === 'webcam' ||
        body.sourceType === 'upload' ||
        body.sourceType === 'facility' ||
        body.sourceType === 'mobile' ||
        body.sourceType === 'nvr'
          ? body.sourceType
          : 'rtsp',
      imageUrl: typeof body.imageUrl === 'string' ? body.imageUrl : undefined,
      fps: Number.isFinite(Number(body.fps)) ? Math.max(1, Math.min(60, Number(body.fps))) : 15,
      resolution: typeof body.resolution === 'string' ? body.resolution : '1920x1080',
      modelProfile:
        body.modelProfile === 'yolov8s.onnx' || body.modelProfile === 'rtdetr-l.pt'
          ? body.modelProfile
          : 'yolov8n.onnx',
      confidenceThreshold: Number.isFinite(Number(body.confidenceThreshold))
        ? Math.max(0.1, Math.min(0.95, Number(body.confidenceThreshold)))
        : 0.3,
      enabled: body.enabled !== false,
      targetClasses:
        Array.isArray(body.targetClasses) && body.targetClasses.length > 0
          ? Array.from(new Set([...body.targetClasses.map(String), 'person', 'face']))
          : ['person', 'face', 'vehicle', 'forklift', 'missing_hardhat', 'missing_vest', 'fire', 'smoke', 'cigarette', 'smoking'],
      aiModules:
        Array.isArray(body.aiModules) && body.aiModules.length > 0
          ? (Array.from(new Set([...(body.aiModules as AiModule[]), 'face_attendance'])) as AiModule[])
          : ['motion', 'hse_ppe', 'fire_smoke', 'smoking', 'face_attendance'],
      status: body.enabled === false ? 'paused' : 'active',
    };

    streams = [...streams, newStream];
    savePersistedState();
    res.status(201).json(newStream);
  });

  app.patch('/api/v1/streams/:id', (req, res) => {
    const { id } = req.params;
    const idx = streams.findIndex((s) => s.id === id);
    if (idx === -1) {
      res.status(404).json({ error: `Stream ${id} not found` });
      return;
    }
    const existing = streams[idx];
    const patch = req.body ?? {};
    let nextRtspMasked = existing.rtspUrl;
    if (typeof patch.rtspUrl === 'string' && patch.rtspUrl.trim()) {
      const rawRtsp = patch.rtspUrl.trim();
      if (!rawRtsp.includes('****') && !rawRtsp.includes('••••')) {
        streamSecretRtspMap.set(id, rawRtsp);
        nextRtspMasked = maskRtspUrl(rawRtsp);
      }
    }
    const updated: CameraStream = {
      ...existing,
      name:
        typeof patch.name === 'string' && patch.name.trim()
          ? patch.name.trim().slice(0, 80)
          : existing.name,
      location:
        typeof patch.location === 'string' && patch.location.trim()
          ? patch.location.trim().slice(0, 80)
          : existing.location,
      rtspUrl: nextRtspMasked,
      fps: Number.isFinite(Number(patch.fps))
        ? Math.max(1, Math.min(60, Number(patch.fps)))
        : existing.fps,
      confidenceThreshold: Number.isFinite(Number(patch.confidenceThreshold))
        ? Math.max(0.1, Math.min(0.95, Number(patch.confidenceThreshold)))
        : existing.confidenceThreshold,
      modelProfile:
        patch.modelProfile === 'yolov8n.onnx' ||
        patch.modelProfile === 'yolov8s.onnx' ||
        patch.modelProfile === 'rtdetr-l.pt'
          ? patch.modelProfile
          : existing.modelProfile,
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : existing.enabled,
      targetClasses: Array.isArray(patch.targetClasses)
        ? patch.targetClasses.map(String)
        : existing.targetClasses,
      aiModules: Array.isArray(patch.aiModules) ? patch.aiModules : existing.aiModules,
      status:
        typeof patch.enabled === 'boolean'
          ? patch.enabled
            ? 'active'
            : 'paused'
          : patch.status ?? existing.status,
    };
    streams[idx] = updated;
    savePersistedState();
    res.json(updated);
  });

  app.delete('/api/v1/streams/:id', (req, res) => {
    const { id } = req.params;
    const before = streams.length;
    streams = streams.filter((s) => s.id !== id);
    if (streams.length === before) {
      res.status(404).json({ error: `Stream ${id} not found` });
      return;
    }
    streamSecretRtspMap.delete(id);
    edgeStreamStates.delete(id);
    const mobileState = mobileSessions.get(id);
    if (mobileState) {
      for (const s of mobileState.senders) s.close();
      for (const v of mobileState.viewers) v.close();
      mobileSessions.delete(id);
    }
    zones = zones.filter((z) => z.streamId !== id);
    savedViews = savedViews.map((v) => ({
      ...v,
      streamIds: v.streamIds.filter((sid) => sid !== id),
    }));
    savePersistedState();
    res.json({ deleted: id });
  });

  // ROI Zones CRUD
  app.get('/api/v1/zones', (req, res) => {
    const streamId = typeof req.query.streamId === 'string' ? req.query.streamId : null;
    res.json(streamId ? zones.filter((z) => z.streamId === streamId) : zones);
  });

  app.post('/api/v1/zones', (req, res) => {
    const body = req.body ?? {};
    const streamId = typeof body.streamId === 'string' ? body.streamId : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const points = Array.isArray(body.points) ? body.points : [];

    if (!streamId || !name || points.length < 3) {
      res.status(400).json({ error: 'streamId, name, and at least 3 polygon points are required.' });
      return;
    }

    const zone: RoiZone = {
      id: `zone-${Math.random().toString(36).slice(2, 8)}`,
      streamId,
      name,
      severity: body.severity === 'warning' ? 'warning' : 'alert',
      enabled: body.enabled !== false,
      classes: Array.isArray(body.classes)
        ? body.classes.map(String)
        : ['person', 'vehicle', 'forklift'],
      points: points.map((p: { x: number; y: number }) => ({
        x: Math.max(0, Math.min(1, Number(p.x) || 0)),
        y: Math.max(0, Math.min(1, Number(p.y) || 0)),
      })),
    };

    zones = [...zones, zone];
    savePersistedState();
    res.status(201).json(zone);
  });

  app.patch('/api/v1/zones/:id', (req, res) => {
    const { id } = req.params;
    const idx = zones.findIndex((z) => z.id === id);
    if (idx === -1) {
      res.status(404).json({ error: `Zone ${id} not found` });
      return;
    }
    const patch = req.body ?? {};
    zones[idx] = {
      ...zones[idx],
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : zones[idx].enabled,
      severity:
        patch.severity === 'warning' || patch.severity === 'alert'
          ? patch.severity
          : zones[idx].severity,
      name:
        typeof patch.name === 'string' && patch.name.trim()
          ? patch.name.trim().slice(0, 80)
          : zones[idx].name,
      classes:
        Array.isArray(patch.classes) && patch.classes.length > 0
          ? patch.classes.map(String)
          : zones[idx].classes,
    };
    savePersistedState();
    res.json(zones[idx]);
  });

  app.delete('/api/v1/zones/:id', (req, res) => {
    const { id } = req.params;
    const before = zones.length;
    zones = zones.filter((z) => z.id !== id);
    if (zones.length === before) {
      res.status(404).json({ error: `Zone ${id} not found` });
      return;
    }
    savePersistedState();
    res.json({ deleted: id });
  });

  // Detection events audit log
  app.get('/api/v1/events', (req, res) => {
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 150));
    res.json(events.slice(0, limit));
  });

  app.post('/api/v1/events', (req, res) => {
    const body = req.body ?? {};
    const label = String(body.label || 'motion');
    const classified = classifyDetection(label);
    const evt: DetectionEvent = {
      id: `evt-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      streamId: String(body.streamId || 'cam-manual'),
      streamName: String(body.streamName || 'Manual Feed'),
      label,
      confidence: Number(body.confidence) || 0.75,
      severity:
        body.severity === 'alert' || body.severity === 'warning' ? body.severity : 'nominal',
      category: body.category || classified.category,
      zoneName: typeof body.zoneName === 'string' ? body.zoneName : null,
      summary: typeof body.summary === 'string' ? body.summary : undefined,
      source: body.source === 'vision-inference' ? 'vision-inference' : 'stream-tracker',
      bbox:
        Array.isArray(body.bbox) && body.bbox.length === 4
          ? [
              Number(body.bbox[0]),
              Number(body.bbox[1]),
              Number(body.bbox[2]),
              Number(body.bbox[3]),
            ]
          : [0.2, 0.2, 0.5, 0.5],
    };
    events = [evt, ...events].slice(0, 500);
    savePersistedState();
    res.status(201).json(evt);
  });

  app.post('/api/v1/events/accident', (req, res) => {
    const body = req.body ?? {};
    const streamId =
      typeof body.streamId === 'string' && body.streamId.trim()
        ? body.streamId.trim()
        : streams[0]?.id || 'cam-dock-01';
    const streamObj = streams.find((s) => s.id === streamId);
    const label =
      typeof body.label === 'string' && body.label.trim()
        ? body.label.trim().slice(0, 80)
        : 'vehicle_accident';
    const summary =
      typeof body.summary === 'string' && body.summary.trim()
        ? body.summary.trim().slice(0, 300)
        : `Emergency accident alert reported on ${streamObj?.name || streamId}.`;
    const zoneName =
      typeof body.zoneName === 'string' && body.zoneName.trim()
        ? body.zoneName.trim().slice(0, 80)
        : streamObj?.location || 'Primary Yard';

    const evt: DetectionEvent = {
      id: `evt-acc-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      streamId,
      streamName: streamObj?.name || streamId,
      label,
      confidence: Number.isFinite(Number(body.confidence))
        ? Math.max(0.1, Math.min(1, Number(body.confidence)))
        : 0.96,
      severity: 'alert',
      category: 'accident',
      zoneName,
      summary,
      source: 'stream-tracker',
      bbox: [0.22, 0.25, 0.72, 0.75],
      acknowledged: false,
    };
    events = [evt, ...events].slice(0, 500);
    savePersistedState();
    res.status(201).json(evt);
  });

  app.post('/api/v1/events/fire-smoke', (req, res) => {
    const body = req.body ?? {};
    const streamId =
      typeof body.streamId === 'string' && body.streamId.trim()
        ? body.streamId.trim()
        : streams[0]?.id || 'cam-dock-01';
    const streamObj = streams.find((s) => s.id === streamId);
    const rawType = String(body.detectionType || body.label || 'FIRE').trim().toUpperCase();
    const hasFire = rawType.includes('FIRE') || rawType.includes('FLAME');
    const hasSmoke = rawType.includes('SMOKE') && !rawType.includes('SMOKING');
    const hasCigarette = rawType.includes('CIGARETTE') || rawType.includes('CIGAR');
    const hasSmoking = rawType.includes('SMOKING') || rawType.includes('VAPE');

    const label =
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
        : 'FIRE';
    const eventCategory: EventCategory =
      !hasFire && !hasSmoke && (hasCigarette || hasSmoking) ? 'smoking' : 'fire_smoke';

    const summary =
      typeof body.summary === 'string' && body.summary.trim()
        ? body.summary.trim().slice(0, 300)
        : `CRITICAL ${label} ALARM triggered on ${streamObj?.name || streamId} (${streamObj?.location || 'Facility'}).`;
    const zoneName =
      typeof body.zoneName === 'string' && body.zoneName.trim()
        ? body.zoneName.trim().slice(0, 80)
        : streamObj?.location || 'Primary Yard';

    const evt: DetectionEvent = {
      id: `evt-fire-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      streamId,
      streamName: streamObj?.name || streamId,
      label,
      confidence: Number.isFinite(Number(body.confidence))
        ? Math.max(0.1, Math.min(1, Number(body.confidence)))
        : 0.97,
      severity: 'alert',
      category: eventCategory,
      zoneName,
      summary,
      source: 'stream-tracker',
      bbox: [0.18, 0.22, 0.78, 0.78],
      acknowledged: false,
    };
    events = [evt, ...events].slice(0, 500);
    savePersistedState();
    res.status(201).json(evt);
  });

  app.patch('/api/v1/events/:id/acknowledge', (req, res) => {
    const idx = events.findIndex((e) => e.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Incident event not found.' });
      return;
    }
    const admin = authenticateAdminRequest(req);
    const body = req.body ?? {};
    const ackBy =
      admin?.name ||
      (typeof body.acknowledgedBy === 'string' && body.acknowledgedBy.trim()
        ? body.acknowledgedBy.trim().slice(0, 80)
        : 'Operator');

    events[idx] = {
      ...events[idx],
      acknowledged: true,
      acknowledgedBy: ackBy,
      acknowledgedAt: new Date().toISOString(),
    };
    savePersistedState();
    res.json(events[idx]);
  });

  app.patch('/api/v1/events/:id', (req, res) => {
    const idx = events.findIndex((e) => e.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Incident event not found.' });
      return;
    }
    const patch = req.body ?? {};
    const current = events[idx];
    const nextLabel =
      typeof patch.label === 'string' && patch.label.trim()
        ? patch.label.trim().slice(0, 80)
        : current.label;
    const nextSeverity =
      patch.severity === 'alert' || patch.severity === 'warning' || patch.severity === 'nominal'
        ? patch.severity
        : current.severity;
    const allowedCategories: EventCategory[] = [
      'hse_ppe',
      'smoking',
      'fire_smoke',
      'intrusion',
      'motion',
      'face_attendance',
      'anpr',
      'accident',
    ];
    const nextCategory = allowedCategories.includes(patch.category)
      ? (patch.category as EventCategory)
      : current.category;

    events[idx] = {
      ...current,
      label: nextLabel,
      severity: nextSeverity,
      category: nextCategory,
      zoneName:
        patch.zoneName === null
          ? null
          : typeof patch.zoneName === 'string'
          ? patch.zoneName.trim().slice(0, 80) || null
          : current.zoneName,
      summary:
        typeof patch.summary === 'string'
          ? patch.summary.trim().slice(0, 300)
          : current.summary,
    };
    savePersistedState();
    res.json(events[idx]);
  });

  app.post('/api/v1/events/:id/feedback', (req, res) => {
    const idx = events.findIndex((e) => e.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Incident event not found.' });
      return;
    }
    const evt = events[idx];
    const body = req.body ?? {};
    const verdict = body.verdict === 'false_positive' ? 'false_positive' : 'confirmed';
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 240) : '';

    const feedbackType: LearnedSiteRule['feedbackType'] =
      verdict === 'false_positive' ? 'false_positive_suppression' : 'confirmed_pattern';

    const existingIdx = learnedSiteMemory.findIndex(
      (r) =>
        r.streamId === evt.streamId &&
        r.targetLabel.toLowerCase() === evt.label.toLowerCase() &&
        r.feedbackType === feedbackType,
    );

    let savedRule: LearnedSiteRule;
    if (existingIdx !== -1) {
      const existing = learnedSiteMemory[existingIdx];
      savedRule = {
        ...existing,
        hitCount: existing.hitCount + 1,
        active: true,
        visualCue: note || existing.visualCue,
      };
      learnedSiteMemory[existingIdx] = savedRule;
    } else {
      savedRule = {
        id: `lrn-${Math.random().toString(36).slice(2, 8)}`,
        streamId: evt.streamId,
        streamName: evt.streamName,
        targetLabel: evt.label,
        feedbackType,
        visualCue:
          note ||
          evt.summary ||
          (verdict === 'false_positive'
            ? `Operator flagged "${evt.label}" on ${evt.streamName} as false alarm`
            : `Operator verified "${evt.label}" pattern on ${evt.streamName}`),
        actionGuidance:
          verdict === 'false_positive'
            ? `Suppress false positives for "${evt.label}" matching this visual pattern on ${evt.streamName} unless clear primary evidence is visible.`
            : `Prioritize accurate detection of "${evt.label}" on ${evt.streamName} using operator-confirmed scene characteristics.`,
        confidenceAdjustment: verdict === 'false_positive' ? -0.15 : 0.1,
        hitCount: 1,
        active: true,
        createdAt: new Date().toISOString(),
      };
      learnedSiteMemory = [savedRule, ...learnedSiteMemory];
    }

    events[idx] = {
      ...evt,
      acknowledged: true,
      acknowledgedBy: verdict === 'false_positive' ? 'AI Feedback (False Positive)' : 'AI Feedback (Verified)',
      acknowledgedAt: new Date().toISOString(),
    };

    savePersistedState();
    res.status(201).json({
      event: events[idx],
      learnedRule: savedRule,
    });
  });

  app.post('/api/v1/events/acknowledge-all', (req, res) => {
    const admin = authenticateAdminRequest(req);
    const body = req.body ?? {};
    const ackBy =
      admin?.name ||
      (typeof body.acknowledgedBy === 'string' && body.acknowledgedBy.trim()
        ? body.acknowledgedBy.trim().slice(0, 80)
        : 'Operator');
    const nowIso = new Date().toISOString();
    let count = 0;

    events = events.map((ev) => {
      if (
        !ev.acknowledged &&
        (ev.category === 'accident' || ev.severity === 'alert' || ev.severity === 'warning')
      ) {
        count += 1;
        return {
          ...ev,
          acknowledged: true,
          acknowledgedBy: ackBy,
          acknowledgedAt: nowIso,
        };
      }
      return ev;
    });

    if (count > 0) {
      savePersistedState();
    }
    res.json({ acknowledgedCount: count, acknowledgedAt: nowIso });
  });

  app.delete('/api/v1/events', (_req, res) => {
    events = [];
    savePersistedState();
    res.json({ cleared: true });
  });

  // Vehicle License Plate Registry & ANPR Read Log
  app.get('/api/v1/plates', (_req, res) => {
    res.json(registeredPlates);
  });

  app.post('/api/v1/plates', (req, res) => {
    const body = req.body ?? {};
    const plateNumber = typeof body.plateNumber === 'string' ? body.plateNumber.trim() : '';
    const ownerName = typeof body.ownerName === 'string' ? body.ownerName.trim() : '';
    if (!plateNumber || !ownerName) {
      res.status(400).json({ error: 'plateNumber and ownerName are required.' });
      return;
    }
    const normalizedPlate = normalizePlateText(plateNumber);
    if (!normalizedPlate) {
      res.status(400).json({ error: 'Provide a valid alphanumeric or regional license plate.' });
      return;
    }
    const status =
      body.status === 'vip' || body.status === 'blocked' ? body.status : 'authorized';

    const entry: RegisteredPlate = {
      id: `plt-${Math.random().toString(36).slice(2, 8)}`,
      plateNumber: plateNumber.slice(0, 32),
      normalizedPlate,
      ownerName: ownerName.slice(0, 80),
      vehicleModel:
        typeof body.vehicleModel === 'string' && body.vehicleModel.trim()
          ? body.vehicleModel.trim().slice(0, 80)
          : 'Passenger Vehicle',
      department:
        typeof body.department === 'string' && body.department.trim()
          ? body.department.trim().slice(0, 60)
          : 'Operations',
      status,
      region:
        typeof body.region === 'string' && body.region.trim()
          ? body.region.trim().slice(0, 40)
          : undefined,
      createdAt: new Date().toISOString(),
    };

    registeredPlates = [entry, ...registeredPlates];
    savePersistedState();
    res.status(201).json(entry);
  });

  app.patch('/api/v1/plates/:id', (req, res) => {
    const { id } = req.params;
    const idx = registeredPlates.findIndex((p) => p.id === id);
    if (idx === -1) {
      res.status(404).json({ error: `Plate ${id} not found.` });
      return;
    }
    const patch = req.body ?? {};
    const nextPlate =
      typeof patch.plateNumber === 'string' && patch.plateNumber.trim()
        ? patch.plateNumber.trim().slice(0, 32)
        : registeredPlates[idx].plateNumber;
    const nextStatus =
      patch.status === 'authorized' || patch.status === 'vip' || patch.status === 'blocked'
        ? patch.status
        : registeredPlates[idx].status;

    registeredPlates[idx] = {
      ...registeredPlates[idx],
      plateNumber: nextPlate,
      normalizedPlate: normalizePlateText(nextPlate),
      ownerName:
        typeof patch.ownerName === 'string' && patch.ownerName.trim()
          ? patch.ownerName.trim().slice(0, 80)
          : registeredPlates[idx].ownerName,
      vehicleModel:
        typeof patch.vehicleModel === 'string' && patch.vehicleModel.trim()
          ? patch.vehicleModel.trim().slice(0, 80)
          : registeredPlates[idx].vehicleModel,
      department:
        typeof patch.department === 'string' && patch.department.trim()
          ? patch.department.trim().slice(0, 60)
          : registeredPlates[idx].department,
      status: nextStatus,
      region:
        typeof patch.region === 'string' ? patch.region.trim().slice(0, 40) : registeredPlates[idx].region,
    };
    savePersistedState();
    res.json(registeredPlates[idx]);
  });

  app.delete('/api/v1/plates/:id', (req, res) => {
    const { id } = req.params;
    const before = registeredPlates.length;
    registeredPlates = registeredPlates.filter((p) => p.id !== id);
    if (registeredPlates.length === before) {
      res.status(404).json({ error: `Plate ${id} not found.` });
      return;
    }
    savePersistedState();
    res.json({ deleted: id });
  });

  app.get('/api/v1/plate-reads', (req, res) => {
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
    const streamId = typeof req.query.streamId === 'string' ? req.query.streamId.trim() : '';
    const list = streamId ? plateLog.filter((r) => r.streamId === streamId) : plateLog;
    res.json(list.slice(0, limit));
  });

  app.delete('/api/v1/plate-reads', (_req, res) => {
    plateLog = [];
    savePersistedState();
    res.json({ cleared: true });
  });

  // Dedicated Car License Plate Recognition (ANPR) endpoint
  app.post('/api/v1/anpr/scan', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured. Add your key in Settings > Secrets to run AI license plate recognition.',
      });
      return;
    }

    const { imageBase64, mimeType, streamId } = req.body ?? {};
    if (typeof imageBase64 !== 'string' || !imageBase64.trim()) {
      res.status(400).json({ error: 'imageBase64 payload is required.' });
      return;
    }

    const cleanedBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, '');
    const resolvedStreamId = typeof streamId === 'string' && streamId.trim() ? streamId.trim() : 'anpr-upload';
    const streamObj = streams.find((s) => s.id === resolvedStreamId);
    const resolvedStreamName = streamObj ? streamObj.name : resolvedStreamId === 'anpr-upload' ? 'Manual Car Photo Upload' : resolvedStreamId;

    const t0 = Date.now();
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const { response, usedModel } = await generateContentWithRetry(ai, (candidateModel) => ({
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: typeof mimeType === 'string' ? mimeType : 'image/jpeg',
                data: cleanedBase64,
              },
            },
            {
              text: `Inspect this camera frame or vehicle photo for Automatic Number Plate Recognition (ANPR).
Extract EVERY readable vehicle license plate (cars, SUVs, vans, trucks, forklifts, motorcycles), supporting Latin alphanumeric plates and Arabic/regional plates accurately.
For each detected plate, return:
- plateNumber: exact plate text as printed (preserving Arabic letters/digits or Latin letters/digits cleanly separated by single spaces)
- vehicleType: e.g. car, suv, truck, van, motorcycle
- vehicleColor: vehicle paint color if visible
- region: country/plate region if identifiable (e.g. Egypt, EU, US, Gulf, Unknown)
- confidence: 0.0 to 1.0
- ymin, xmin, ymax, xmax: normalized bounding box (0.0 to 1.0) around the license plate or vehicle front/rear plate area.
Keep sceneSummary to one concise operational sentence.`,
            },
          ],
        },
        config: {
          ...(candidateModel === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              sceneSummary: { type: Type.STRING },
              plates: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    plateNumber: { type: Type.STRING },
                    vehicleType: { type: Type.STRING },
                    vehicleColor: { type: Type.STRING },
                    region: { type: Type.STRING },
                    confidence: { type: Type.NUMBER },
                    ymin: { type: Type.NUMBER },
                    xmin: { type: Type.NUMBER },
                    ymax: { type: Type.NUMBER },
                    xmax: { type: Type.NUMBER },
                  },
                  required: ['plateNumber', 'vehicleType', 'confidence', 'ymin', 'xmin', 'ymax', 'xmax'],
                },
              },
            },
            required: ['sceneSummary', 'plates'],
          },
        },
      }));

      const parsed = safeParseModelJson<{
        sceneSummary?: string;
        plates?: Array<{
          plateNumber: string;
          vehicleType?: string;
          vehicleColor?: string;
          region?: string;
          confidence: number;
          ymin: number;
          xmin: number;
          ymax: number;
          xmax: number;
        }>;
      }>(response.text, { plates: [] });

      const nowIso = new Date().toISOString();
      const rawPlates = Array.isArray(parsed.plates) ? parsed.plates : [];
      const plateReads: PlateReadRecord[] = [];
      const newEvents: DetectionEvent[] = [];

      for (const p of rawPlates.slice(0, 12)) {
        const plateText = String(p.plateNumber || '').trim();
        const norm = normalizePlateText(plateText);
        if (!plateText || !norm) continue;

        const match = registeredPlates.find((reg) => reg.normalizedPlate === norm);
        const status: PlateReadRecord['status'] = match ? match.status : 'unknown';
        const bbox: [number, number, number, number] = [
          clampNorm(p.ymin),
          clampNorm(p.xmin),
          clampNorm(p.ymax),
          clampNorm(p.xmax),
        ];
        const conf = Math.max(0, Math.min(1, Number(p.confidence) || 0.85));

        const record: PlateReadRecord = {
          id: `prd-${Math.random().toString(36).slice(2, 8)}`,
          plateNumber: plateText,
          normalizedPlate: norm,
          vehicleType: String(p.vehicleType || 'car').toLowerCase(),
          vehicleColor: p.vehicleColor ? String(p.vehicleColor) : undefined,
          region: p.region ? String(p.region) : match?.region,
          confidence: conf,
          streamId: resolvedStreamId,
          streamName: resolvedStreamName,
          timestamp: nowIso,
          status,
          matchedOwner: match?.ownerName,
          matchedVehicleModel: match?.vehicleModel,
          bbox,
        };
        plateReads.push(record);

        newEvents.push({
          id: `evt-${Math.random().toString(36).slice(2, 8)}`,
          timestamp: nowIso,
          streamId: resolvedStreamId,
          streamName: resolvedStreamName,
          label: `Plate ${plateText}`,
          confidence: conf,
          severity: status === 'blocked' ? 'alert' : status === 'unknown' ? 'warning' : 'nominal',
          category: 'anpr',
          zoneName: 'ANPR Vehicle Gate',
          summary: match
            ? `${status.toUpperCase()} vehicle ${plateText} (${match.ownerName} · ${match.vehicleModel}) recognized.`
            : `Unregistered ${record.vehicleColor ? `${record.vehicleColor} ` : ''}${record.vehicleType} plate ${plateText} detected.`,
          source: 'vision-inference',
          bbox,
        });
      }

      if (plateReads.length > 0) {
        plateLog = [...plateReads, ...plateLog].slice(0, 500);
        if (aiPolicy.autoLogViolations) {
          events = [...newEvents, ...events].slice(0, 500);
        }
        savePersistedState();
      }

      res.json({
        streamId: resolvedStreamId,
        streamName: resolvedStreamName,
        scannedAt: nowIso,
        inferenceMs: Date.now() - t0,
        model: usedModel,
        sceneSummary: parsed.sceneSummary || 'License plate scan completed.',
        plateReads,
      });
    } catch (err: unknown) {
      const info = extractGeminiError(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  // Server-side Vision Frame Inference (Motion, HSE PPE, Smoking, and Face Attendance)
  app.post('/api/vision/analyze', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured. Add your key in Settings > Secrets to run AI vision frame inference.',
      });
      return;
    }

    const {
      imageBase64,
      mimeType,
      streamId,
      confidenceThreshold,
      targetClasses,
      aiModules,
      workPermitCategory,
      missionId,
    } = req.body ?? {};
    if (typeof imageBase64 !== 'string' || !imageBase64.trim()) {
      res.status(400).json({ error: 'imageBase64 payload is required.' });
      return;
    }

    const cleanedBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, '');
    const threshold = Number.isFinite(Number(confidenceThreshold))
      ? Number(confidenceThreshold)
      : 0.4;
    const resolvedStreamId = typeof streamId === 'string' ? streamId : 'ad-hoc-frame';
    const streamObj = streams.find((s) => s.id === resolvedStreamId);
    const streamZones = zones.filter((z) => z.streamId === resolvedStreamId);
    const activeModules: AiModule[] =
      Array.isArray(aiModules) && aiModules.length > 0
        ? aiModules
        : streamObj?.aiModules ?? ['motion', 'hse_ppe', 'smoking', 'face_attendance'];

    const resolvedWorkCategory: OshaWorkCategory =
      workPermitCategory === 'hot_work' || workPermitCategory === 'cold_work'
        ? workPermitCategory
        : aiPolicy.workPermitCategory === 'hot_work'
        ? 'hot_work'
        : 'cold_work';
    const resolvedMissionId =
      typeof missionId === 'string' && missionId.trim()
        ? missionId.trim()
        : aiPolicy.activeMissionId ||
          (resolvedWorkCategory === 'hot_work' ? 'hot-welding' : 'cold-mechanical');
    const activeMission = getMissionById(resolvedMissionId);

    const policyRequiredKeys: PpeItemKey[] = OSHA_PPE_CATALOG.filter(
      (rule) => aiPolicy[rule.policyKey] === true,
    ).map((r) => r.id);
    const activeRequiredPpeSet = new Set<PpeItemKey>([
      ...activeMission.requiredPpe,
      ...policyRequiredKeys,
    ]);
    const activeRequiredSpecs = OSHA_PPE_CATALOG.filter((rule) =>
      activeRequiredPpeSet.has(rule.id),
    );

    // High-sensitivity face detection & recognition is armed across ALL cameras
    const faceRecognitionActive = aiPolicy.faceAttendanceEnabled !== false;
    const faceMinConfidence = Math.min(threshold, 0.2);

    const defaultPpeTokens = activeRequiredSpecs.flatMap((spec) => [
      spec.detectedLabel,
      spec.missingLabel,
    ]);
    const baseClasses =
      Array.isArray(targetClasses) && targetClasses.length > 0
        ? [...targetClasses, ...defaultPpeTokens]
        : ['person', 'vehicle', 'forklift', 'smoking', ...defaultPpeTokens];
    if (faceRecognitionActive) {
      baseClasses.push('face', 'person');
    }
    const classList = Array.from(new Set(baseClasses)).join(', ');

    const hsePpeActive =
      activeModules.includes('hse_ppe') ||
      typeof missionId === 'string' ||
      typeof workPermitCategory === 'string';

    const policyLines: string[] = [];
    if (hsePpeActive) {
      const requiredListText = activeRequiredSpecs
        .map(
          (spec) =>
            `${spec.label} (worn="${spec.detectedLabel}", missing="${spec.missingLabel}", ${spec.oshaStandard})`,
        )
        .join('; ');
      policyLines.push(
        `OSHA Pre-Work HSE PPE Audit (${resolvedWorkCategory === 'hot_work' ? 'OSHA HOT WORK' : 'OSHA COLD WORK'} — Mission: "${activeMission.name}", Equipment: ${activeMission.equipmentUsed}, Standard: ${activeMission.oshaReference}): Inspect EVERY visible technician/worker BEFORE they start work. Check ALL required PPE: ${requiredListText}. For each item visibly worn emit a detection box with its worn label; for each required item NOT worn by a visible technician emit a detection box with its missing_* label (e.g. missing_gloves, missing_safety_shoes, missing_mask, missing_ear_protection, missing_safety_glasses, missing_hardhat, missing_vest). Also populate ppeAudit.technicianCount, ppeAudit.wornEquipment (array of worn item IDs from [hardhat, safety_vest, gloves, safety_shoes, mask, ear_protection, safety_glasses]), and ppeAudit.missingEquipment (array of missing item IDs from the same enum).`,
      );
    }
    const fireSmokeActive =
      aiPolicy.fireSmokeAlertEnabled !== false &&
      (activeModules.includes('fire_smoke') ||
        activeModules.includes('motion') ||
        activeModules.includes('smoking') ||
        classList.toLowerCase().includes('fire') ||
        classList.toLowerCase().includes('smoke'));
    const smokingActive =
      aiPolicy.smokingAlertEnabled !== false &&
      (activeModules.includes('smoking') ||
        activeModules.includes('fire_smoke') ||
        classList.toLowerCase().includes('smoking') ||
        classList.toLowerCase().includes('cigarette'));

    if (smokingActive) {
      policyLines.push(
        `Cigarette, Vape & Smoking Detection: Carefully inspect hands, mouths, faces, desks, and the entire scene for ANY lit or unlit cigarette, cigar, e-cigarette, vape pen, smoking pipe, lighter, or hand-to-mouth smoking posture. Immediately emit exact label "CIGARETTE" for any visible cigarette/cigar/vape and "SMOKING" for smoking behavior (plus "SMOKE" if smoke or vapor plume is visible).`,
      );
    }
    if (fireSmokeActive) {
      policyLines.push(
        `Fire & Smoke Detection: Carefully inspect the entire scene for ANY visible fire, open flames, lighter/match flames, sparks, embers, burning objects, or smoke/haze/fumes (including thin smoke plumes from combustion or cigarettes). Immediately emit exact label "FIRE" for fire/flames/embers and exact label "SMOKE" for smoke/fumes with tight bounding boxes.`,
      );
    }

    // Include up to 16 enrolled roster photos for maximum-sensitivity visual face matching across all cameras
    const enrolledWithPhotos = faceRecognitionActive
      ? roster.filter((p) => Boolean(p.photoBase64)).slice(0, 16)
      : [];

    if (faceRecognitionActive) {
      if (enrolledWithPhotos.length > 0) {
        const namesList = enrolledWithPhotos
          .map((p) => `${p.employeeId}: ${p.name} (${p.department})`)
          .join('; ');
        policyLines.push(
          `Maximum-Sensitivity Face Detection & Recognition (Active on ALL Cameras): Carefully scan the entire frame—including background areas, distant corridors, side profiles, angled heads, partial faces, low-light/shadowed regions, backlit doorways, or motion-blurred frames—and emit a tight "face" bounding box (down to ${faceMinConfidence.toFixed(2)} confidence) plus a "person" box for EVERY human face or person visible. Compare every visible face against the reference portrait photos [${namesList}]. Whenever a face resembles an enrolled employee (even at a distance, side angle, or compressed frame with similarity >= 0.30), populate matchedEmployeeIds with their employeeId, confidence, and tight normalized bounding box [ymin, xmin, ymax, xmax] around that face/person in the main camera frame.`,
        );
      } else {
        policyLines.push(
          `Maximum-Sensitivity Face Detection (Active on ALL Cameras): Carefully scan foreground and background areas—including small, distant, side-profile, partial, or low-light faces—and emit a tight "face" bounding box (down to ${faceMinConfidence.toFixed(2)} confidence) plus a "person" box for every visible human face.`,
        );
      }
    }

    const anprActive = activeModules.includes('anpr') && aiPolicy.plateReaderEnabled !== false;
    if (anprActive) {
      policyLines.push(
        `License Plate Recognition (ANPR): Read every visible car, SUV, van, or truck license plate (Latin alphanumeric or Arabic/regional plates) into detectedPlates with exact plateNumber, vehicleType, vehicleColor, region, confidence, and plate bounding box.`,
      );
    }
    if (activeModules.includes('accident') && aiPolicy.accidentAlertEnabled !== false) {
      policyLines.push(
        `Accident & Collision Detection: Immediately flag any vehicle collision, forklift impact, worker slip/fall, or safety accident using label "vehicle_accident", "slip_fall", or "accident".`,
      );
    }

    const ensembleCtx = buildEnsembleVisionContext({
      models: aiModelProfiles,
      siteMemory: learnedSiteMemory,
      streamId: resolvedStreamId,
      dbInsights: dbLearningInsights,
    });

    const t0 = Date.now();
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const modelBlock =
        ensembleCtx.modelContextLines.length > 0
          ? `\nInstalled Model Knowledge Ensemble:\n${ensembleCtx.modelContextLines.join('\n')}`
          : '';
      const memoryBlock =
        ensembleCtx.siteMemoryLines.length > 0
          ? `\nAdaptive Site Memory (Learned From Operator Feedback — strictly follow these rules):\n${ensembleCtx.siteMemoryLines.join('\n')}`
          : '';

      const promptText = `Inspect the FIRST image (the live camera frame) for industrial surveillance & safety analytics.
Target classes: ${classList}.
${policyLines.join('\n')}${modelBlock}${memoryBlock}
Return tight normalized bounding boxes in [ymin, xmin, ymax, xmax] format using floats between 0.0 and 1.0.
Only include general non-face objects with confidence >= ${threshold.toFixed(2)}, EXCEPT "face" and "person" detections which MUST use high sensitivity (confidence >= ${faceMinConfidence.toFixed(2)}) across all cameras.
Keep sceneSummary to one concise operational sentence.`;

      const parts: Array<{ inlineData?: { mimeType: string; data: string }; text?: string }> = [
        {
          inlineData: {
            mimeType: typeof mimeType === 'string' ? mimeType : 'image/jpeg',
            data: cleanedBase64,
          },
        },
      ];

      for (const person of enrolledWithPhotos) {
        if (!person.photoBase64) continue;
        parts.push({
          text: `Reference portrait for enrolled employee ${person.employeeId} (${person.name}):`,
        });
        parts.push({
          inlineData: {
            mimeType: 'image/jpeg',
            data: person.photoBase64.replace(/^data:image\/\w+;base64,/, ''),
          },
        });
      }

      parts.push({ text: promptText });

      const schemaConfig = {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            sceneSummary: {
              type: Type.STRING,
              description: 'One-sentence operational summary of the camera frame.',
            },
            matchedEmployeeIds: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  employeeId: { type: Type.STRING },
                  confidence: { type: Type.NUMBER },
                  ymin: { type: Type.NUMBER },
                  xmin: { type: Type.NUMBER },
                  ymax: { type: Type.NUMBER },
                  xmax: { type: Type.NUMBER },
                },
                required: ['employeeId', 'confidence'],
              },
            },
            detectedPlates: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  plateNumber: { type: Type.STRING },
                  vehicleType: { type: Type.STRING },
                  vehicleColor: { type: Type.STRING },
                  region: { type: Type.STRING },
                  confidence: { type: Type.NUMBER },
                  ymin: { type: Type.NUMBER },
                  xmin: { type: Type.NUMBER },
                  ymax: { type: Type.NUMBER },
                  xmax: { type: Type.NUMBER },
                },
                required: ['plateNumber', 'vehicleType', 'confidence', 'ymin', 'xmin', 'ymax', 'xmax'],
              },
            },
            ppeAudit: {
              type: Type.OBJECT,
              description:
                'Explicit OSHA Pre-Work PPE checklist audit for visible technicians in the frame.',
              properties: {
                technicianCount: { type: Type.NUMBER },
                wornEquipment: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description:
                    'Subset of [hardhat, safety_vest, gloves, safety_shoes, mask, ear_protection, safety_glasses] clearly worn by ALL visible technicians.',
                },
                missingEquipment: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description:
                    'Subset of required PPE items [hardhat, safety_vest, gloves, safety_shoes, mask, ear_protection, safety_glasses] visibly missing or NOT worn by any visible technician.',
                },
              },
              required: ['technicianCount', 'wornEquipment', 'missingEquipment'],
            },
            detections: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  confidence: { type: Type.NUMBER },
                  ymin: { type: Type.NUMBER },
                  xmin: { type: Type.NUMBER },
                  ymax: { type: Type.NUMBER },
                  xmax: { type: Type.NUMBER },
                },
                required: ['label', 'confidence', 'ymin', 'xmin', 'ymax', 'xmax'],
              },
            },
          },
          required: hsePpeActive
            ? ['sceneSummary', 'ppeAudit', 'detections']
            : ['sceneSummary', 'detections'],
        },
      };

      const { response, usedModel } = await generateContentWithRetry(ai, (candidateModel) => ({
        contents: { parts },
        config: {
          ...schemaConfig,
          ...(candidateModel === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        },
      }));

      const parsed = safeParseModelJson<{
        sceneSummary?: string;
        ppeAudit?: {
          technicianCount?: number;
          wornEquipment?: string[];
          missingEquipment?: string[];
        };
        matchedEmployeeIds?: Array<{
          employeeId: string;
          confidence: number;
          ymin?: number;
          xmin?: number;
          ymax?: number;
          xmax?: number;
        }>;
        detectedPlates?: Array<{
          plateNumber: string;
          vehicleType?: string;
          vehicleColor?: string;
          region?: string;
          confidence: number;
          ymin: number;
          xmin: number;
          ymax: number;
          xmax: number;
        }>;
        detections?: Array<{
          label: string;
          confidence: number;
          ymin: number;
          xmin: number;
          ymax: number;
          xmax: number;
        }>;
      }>(response.text, { detections: [] });

      const inferenceMs = Date.now() - t0;
      const rawDetections = Array.isArray(parsed.detections) ? parsed.detections : [];
      const detections: DetectionBox[] = rawDetections
        .filter((d) => {
          const lower = String(d.label || '').toLowerCase();
          const isFaceOrPerson =
            lower.includes('face') ||
            lower === 'person' ||
            lower.includes('worker') ||
            lower.includes('technician') ||
            lower.includes('employee');
          const effectiveMinConf = isFaceOrPerson ? faceMinConfidence : threshold;
          return Number(d.confidence) >= effectiveMinConf;
        })
        .slice(0, 32)
        .map((d, idx) => {
          const bbox: [number, number, number, number] = [
            clampNorm(d.ymin),
            clampNorm(d.xmin),
            clampNorm(d.ymax),
            clampNorm(d.xmax),
          ];
          const rawLabel = String(d.label || 'object').trim();
          const lowerLabel = rawLabel.toLowerCase();
          const violatedZone = findZoneViolation(bbox, lowerLabel, streamZones);
          const classified = classifyDetection(lowerLabel);
          const normalizedLabel =
            classified.category === 'fire_smoke'
              ? lowerLabel.includes('fire') ||
                lowerLabel.includes('flame') ||
                lowerLabel.includes('blaze') ||
                lowerLabel.includes('ember')
                ? 'FIRE'
                : 'SMOKE'
              : classified.category === 'smoking'
              ? lowerLabel.includes('cigarette') || lowerLabel.includes('cigar')
                ? 'CIGARETTE'
                : 'SMOKING'
              : lowerLabel;
          return {
            id: `det-${Date.now().toString(36)}-${idx}`,
            label: normalizedLabel,
            confidence: Math.max(0, Math.min(1, Number(d.confidence) || 0.5)),
            bbox,
            trackId: `T-${100 + idx}`,
            category:
              classified.category === 'fire_smoke'
                ? 'fire_smoke'
                : violatedZone
                ? 'intrusion'
                : classified.category,
            isViolation: Boolean(violatedZone) || classified.isViolation,
            zoneViolation: violatedZone ? violatedZone.name : null,
          };
        });

      const attendanceMatches: Array<AttendanceRecord & { bbox?: [number, number, number, number] }> = [];
      if (Array.isArray(parsed.matchedEmployeeIds)) {
        for (let mIdx = 0; mIdx < parsed.matchedEmployeeIds.length; mIdx++) {
          const m = parsed.matchedEmployeeIds[mIdx];
          const person = roster.find(
            (r) => r.employeeId.toLowerCase() === String(m.employeeId || '').toLowerCase(),
          );
          if (person && Number(m.confidence) >= 0.3) {
            const hasExplicitBox =
              Number.isFinite(Number(m.ymin)) &&
              Number.isFinite(Number(m.xmin)) &&
              Number.isFinite(Number(m.ymax)) &&
              Number.isFinite(Number(m.xmax)) &&
              Number(m.ymax) > Number(m.ymin) &&
              Number(m.xmax) > Number(m.xmin);

            const fallbackPersonBox = detections.find(
              (d) =>
                !d.personName &&
                (d.label === 'person' || d.label === 'face' || d.category === 'face_attendance'),
            );

            const matchBbox: [number, number, number, number] = hasExplicitBox
              ? [
                  clampNorm(Number(m.ymin)),
                  clampNorm(Number(m.xmin)),
                  clampNorm(Number(m.ymax)),
                  clampNorm(Number(m.xmax)),
                ]
              : fallbackPersonBox
              ? fallbackPersonBox.bbox
              : [0.16, 0.28, 0.82, 0.72];

            const conf = Math.min(1, Number(m.confidence) || 0.85);
            const rec: AttendanceRecord & { bbox?: [number, number, number, number] } = {
              id: `att-${Math.random().toString(36).slice(2, 8)}`,
              personId: person.id,
              employeeId: person.employeeId,
              name: person.name,
              department: person.department,
              streamId: resolvedStreamId,
              streamName: streamObj ? streamObj.name : resolvedStreamId,
              timestamp: new Date().toISOString(),
              confidence: conf,
              status: person.status === 'restricted' ? 'flagged' : 'checked_in',
              bbox: matchBbox,
            };
            attendanceMatches.push(rec);

            // Attach the recognized person's name directly onto the camera frame bounding box
            const matchedTarget = detections.find((d) => {
              if (d.personName) return false;
              const isHumanBox =
                d.label === 'person' || d.label === 'face' || d.category === 'face_attendance';
              if (!isHumanBox) return false;
              const cx1 = (d.bbox[1] + d.bbox[3]) / 2;
              const cy1 = (d.bbox[0] + d.bbox[2]) / 2;
              const cx2 = (matchBbox[1] + matchBbox[3]) / 2;
              const cy2 = (matchBbox[0] + matchBbox[2]) / 2;
              return Math.hypot(cx1 - cx2, cy1 - cy2) < 0.25;
            });

            if (matchedTarget) {
              matchedTarget.personName = person.name;
              matchedTarget.employeeId = person.employeeId;
              matchedTarget.personStatus = person.status;
              matchedTarget.category = 'face_attendance';
              matchedTarget.label = person.name;
              matchedTarget.isViolation = person.status === 'restricted';
            } else {
              detections.push({
                id: `det-face-${person.employeeId}-${mIdx}`,
                label: person.name,
                personName: person.name,
                employeeId: person.employeeId,
                personStatus: person.status,
                confidence: conf,
                bbox: matchBbox,
                trackId: person.employeeId,
                category: 'face_attendance',
                isViolation: person.status === 'restricted',
                zoneViolation: null,
              });
            }
          }
        }
        if (attendanceMatches.length > 0) {
          const nowTs = Date.now();
          const newRecords = attendanceMatches
            .map(({ bbox: _b, ...rest }) => rest)
            .filter((rec) => {
              return !attendanceLog.some((existing) => {
                if (existing.personId !== rec.personId || existing.streamId !== rec.streamId) {
                  return false;
                }
                const age = nowTs - new Date(existing.timestamp).getTime();
                return Number.isFinite(age) && age >= 0 && age < 30_000;
              });
            });
          if (newRecords.length > 0) {
            attendanceLog = [...newRecords, ...attendanceLog].slice(0, 500);
          }
        }
      }

      const plateMatches: PlateReadRecord[] = [];
      if (anprActive && Array.isArray(parsed.detectedPlates)) {
        const plateNow = new Date().toISOString();
        for (const p of parsed.detectedPlates.slice(0, 10)) {
          const plateText = String(p.plateNumber || '').trim();
          const norm = normalizePlateText(plateText);
          if (!plateText || !norm) continue;
          const match = registeredPlates.find((reg) => reg.normalizedPlate === norm);
          const status: PlateReadRecord['status'] = match ? match.status : 'unknown';
          const bbox: [number, number, number, number] = [
            clampNorm(p.ymin),
            clampNorm(p.xmin),
            clampNorm(p.ymax),
            clampNorm(p.xmax),
          ];
          const conf = Math.max(0, Math.min(1, Number(p.confidence) || 0.85));
          const plateRec: PlateReadRecord = {
            id: `prd-${Math.random().toString(36).slice(2, 8)}`,
            plateNumber: plateText,
            normalizedPlate: norm,
            vehicleType: String(p.vehicleType || 'car').toLowerCase(),
            vehicleColor: p.vehicleColor ? String(p.vehicleColor) : undefined,
            region: p.region ? String(p.region) : match?.region,
            confidence: conf,
            streamId: resolvedStreamId,
            streamName: streamObj ? streamObj.name : resolvedStreamId,
            timestamp: plateNow,
            status,
            matchedOwner: match?.ownerName,
            matchedVehicleModel: match?.vehicleModel,
            bbox,
          };
          plateMatches.push(plateRec);
          detections.push({
            id: `det-anpr-${Math.random().toString(36).slice(2, 7)}`,
            label: `plate:${plateText}`,
            confidence: conf,
            bbox,
            trackId: `ANPR-${plateMatches.length}`,
            category: 'anpr',
            isViolation: status === 'blocked',
            zoneViolation: null,
          });
        }
        if (plateMatches.length > 0) {
          plateLog = [...plateMatches, ...plateLog].slice(0, 500);
        }
      }

      // Build structured OSHA Cold/Hot Work Pre-Work PPE Check
      const normalizePpeToken = (rawToken: string): PpeItemKey | null => {
        const t = rawToken.trim().toLowerCase().replace(/[\s-]+/g, '_');
        if (!t) return null;
        if (t.includes('hardhat') || t.includes('helmet')) return 'hardhat';
        if (t.includes('vest')) return 'safety_vest';
        if (t.includes('glove')) return 'gloves';
        if (t.includes('shoe') || t.includes('boot') || t.includes('footwear')) return 'safety_shoes';
        if (t.includes('mask') || t.includes('respirator')) return 'mask';
        if (t.includes('ear') || t.includes('hearing') || t.includes('muff') || t.includes('plug')) {
          return 'ear_protection';
        }
        if (t.includes('glass') || t.includes('goggle') || t.includes('eyewear')) {
          return 'safety_glasses';
        }
        return null;
      };

      const wornSet = new Set<PpeItemKey>();
      const missingSet = new Set<PpeItemKey>();

      if (Array.isArray(parsed.ppeAudit?.wornEquipment)) {
        for (const item of parsed.ppeAudit.wornEquipment) {
          const key = normalizePpeToken(String(item));
          if (key) wornSet.add(key);
        }
      }
      if (Array.isArray(parsed.ppeAudit?.missingEquipment)) {
        for (const item of parsed.ppeAudit.missingEquipment) {
          const key = normalizePpeToken(String(item));
          if (key) missingSet.add(key);
        }
      }

      for (const det of detections) {
        const key = normalizePpeToken(det.label);
        if (!key) continue;
        if (det.isViolation || det.label.toLowerCase().startsWith('missing_') || det.label.toLowerCase().startsWith('no_')) {
          missingSet.add(key);
        } else {
          wornSet.add(key);
        }
      }

      const personAnchorBox = detections.find(
        (d) =>
          d.label === 'person' ||
          d.label === 'technician' ||
          d.label === 'worker' ||
          d.category === 'face_attendance' ||
          Boolean(d.personName),
      );

      const technicianDetected =
        (Number(parsed.ppeAudit?.technicianCount) || 0) > 0 ||
        Boolean(personAnchorBox) ||
        attendanceMatches.length > 0 ||
        wornSet.size > 0 ||
        missingSet.size > 0;

      // Ensure every missing required PPE item has a concrete violation box for canvas + incident log
      if (hsePpeActive && technicianDetected) {
        for (const spec of activeRequiredSpecs) {
          if (missingSet.has(spec.id)) {
            const hasExplicitMissingBox = detections.some(
              (d) =>
                normalizePpeToken(d.label) === spec.id &&
                (d.isViolation || d.label.toLowerCase().startsWith('missing_')),
            );
            if (!hasExplicitMissingBox) {
              const anchor = personAnchorBox?.bbox ?? [0.18, 0.28, 0.84, 0.72];
              detections.push({
                id: `det-ppe-missing-${spec.id}-${Date.now().toString(36)}`,
                label: spec.missingLabel,
                confidence: 0.88,
                bbox: anchor,
                trackId: `PPE-${spec.id.slice(0, 3).toUpperCase()}`,
                category: 'hse_ppe',
                isViolation: true,
                zoneViolation: null,
              });
            }
          }
        }
      }

      const requiredItems: PreWorkPpeItemStatus[] = activeRequiredSpecs.map((spec) => {
        let status: PreWorkPpeItemStatus['status'] = 'not_visible';
        if (missingSet.has(spec.id)) {
          status = 'missing';
        } else if (wornSet.has(spec.id)) {
          status = 'verified';
        } else if (technicianDetected) {
          status = 'not_visible';
        }
        return {
          id: spec.id,
          label: spec.label,
          oshaStandard: spec.oshaStandard,
          status,
        };
      });

      const verifiedLabels = requiredItems
        .filter((i) => i.status === 'verified')
        .map((i) => i.label);
      const missingLabels = requiredItems
        .filter((i) => i.status !== 'verified')
        .map((i) => i.label);

      const clearedToStartWork =
        technicianDetected &&
        requiredItems.length > 0 &&
        requiredItems.every((i) => i.status === 'verified');

      const preWorkCheck: PreWorkPpeCheck | null = hsePpeActive
        ? {
            workCategory: activeMission.workCategory,
            missionId: activeMission.id,
            missionName: activeMission.name,
            oshaReference: activeMission.oshaReference,
            technicianDetected,
            clearedToStartWork,
            requiredItems,
            verifiedLabels,
            missingLabels: technicianDetected ? missingLabels : [],
            verdictMessage: !technicianDetected
              ? `No technician visible in camera frame for pre-work ${activeMission.workCategory === 'hot_work' ? 'OSHA Hot Work' : 'OSHA Cold Work'} check.`
              : clearedToStartWork
              ? `CLEARED TO START WORK — Technician wearing all ${requiredItems.length} OSHA ${activeMission.workCategory === 'hot_work' ? 'Hot Work' : 'Cold Work'} PPE items for ${activeMission.name}.`
              : `HOLD WORK — Technician missing or unverified PPE for ${activeMission.name}: ${missingLabels.join(', ')}.`,
          }
        : null;

      const loggedEvents: DetectionEvent[] = detections
        .filter((d) => d.category !== 'anpr')
        .map((det) => {
          const violated = streamZones.find((z) => z.name === det.zoneViolation);
          const isFireSmoke = det.category === 'fire_smoke';
          const isSmoking = det.category === 'smoking';
          const isAccident = det.category === 'accident';
          const isPpeViolation = det.category === 'hse_ppe' && det.isViolation;
          const severity = isFireSmoke || isAccident || isSmoking || violated
            ? 'alert'
            : isPpeViolation
            ? preWorkCheck && !preWorkCheck.clearedToStartWork
              ? 'alert'
              : det.label.includes('hardhat')
              ? 'alert'
              : 'warning'
            : 'nominal';

          return {
            id: `evt-${Math.random().toString(36).slice(2, 8)}`,
            timestamp: new Date().toISOString(),
            streamId: resolvedStreamId,
            streamName: streamObj ? streamObj.name : resolvedStreamId,
            label: det.label,
            confidence: det.confidence,
            severity,
            category: det.category ?? 'motion',
            zoneName: det.zoneViolation ?? (streamObj?.location || null),
            summary: parsed.sceneSummary || `${det.label} detected via frame inference`,
            source: 'vision-inference',
            bbox: det.bbox,
          };
        });

      for (const att of attendanceMatches) {
        loggedEvents.unshift({
          id: `evt-${Math.random().toString(36).slice(2, 8)}`,
          timestamp: att.timestamp,
          streamId: resolvedStreamId,
          streamName: att.streamName,
          label: `${att.name} (${att.employeeId})`,
          confidence: att.confidence,
          severity: att.status === 'flagged' ? 'alert' : 'nominal',
          category: 'face_attendance',
          zoneName: 'Face Attendance Gate',
          summary: `Face attendance ${att.status === 'flagged' ? 'watchlist flag' : 'check-in'} for ${att.name}.`,
          source: 'vision-inference',
          bbox: att.bbox ?? [0.18, 0.28, 0.80, 0.72],
        });
      }

      for (const plt of plateMatches) {
        loggedEvents.unshift({
          id: `evt-${Math.random().toString(36).slice(2, 8)}`,
          timestamp: plt.timestamp,
          streamId: resolvedStreamId,
          streamName: plt.streamName,
          label: `Plate ${plt.plateNumber}`,
          confidence: plt.confidence,
          severity: plt.status === 'blocked' ? 'alert' : plt.status === 'unknown' ? 'warning' : 'nominal',
          category: 'anpr',
          zoneName: 'ANPR Vehicle Gate',
          summary: plt.matchedOwner
            ? `${plt.status.toUpperCase()} vehicle ${plt.plateNumber} (${plt.matchedOwner}) recognized.`
            : `Unregistered vehicle plate ${plt.plateNumber} detected.`,
          source: 'vision-inference',
          bbox: plt.bbox ?? [0.4, 0.35, 0.65, 0.65],
        });
      }

      const { triggeredPlaybookEvents, triggeredPlaybookIds } = evaluateSafetyPlaybooks({
        playbooks: safetyPlaybooks,
        detections,
        plateMatches,
        streamId: resolvedStreamId,
        streamName: streamObj ? streamObj.name : resolvedStreamId,
      });

      if (triggeredPlaybookEvents.length > 0) {
        const nowIso = new Date().toISOString();
        safetyPlaybooks = safetyPlaybooks.map((pb) =>
          triggeredPlaybookIds.includes(pb.id)
            ? { ...pb, triggerCount: pb.triggerCount + 1, lastTriggeredAt: nowIso }
            : pb,
        );
        for (const pbEvt of triggeredPlaybookEvents) {
          loggedEvents.unshift(pbEvt);
        }
      }

      const cooldownMs = Math.max(0, (aiPolicy.flagCooldownSeconds ?? 8) * 1000);
      const nowMs = Date.now();
      let suppressedByCooldown = 0;
      const acceptedLoggedEvents: DetectionEvent[] = [];

      for (const candidate of loggedEvents) {
        if (cooldownMs > 0) {
          const dupInBatch = acceptedLoggedEvents.some(
            (e) =>
              e.streamId === candidate.streamId &&
              e.label.toLowerCase() === candidate.label.toLowerCase(),
          );
          const dupRecent = events.some((e) => {
            if (e.streamId !== candidate.streamId) return false;
            if (e.label.toLowerCase() !== candidate.label.toLowerCase()) return false;
            const age = nowMs - new Date(e.timestamp).getTime();
            return Number.isFinite(age) && age >= 0 && age < cooldownMs;
          });
          if (dupInBatch || dupRecent) {
            suppressedByCooldown += 1;
            continue;
          }
        }
        acceptedLoggedEvents.push(candidate);
      }

      if (acceptedLoggedEvents.length > 0 && aiPolicy.autoLogViolations) {
        events = [...acceptedLoggedEvents, ...events].slice(0, 500);
        savePersistedState();
      } else if (plateMatches.length > 0 || attendanceMatches.length > 0 || triggeredPlaybookIds.length > 0) {
        savePersistedState();
      }

      res.json({
        streamId: resolvedStreamId,
        analyzedAt: new Date().toISOString(),
        inferenceMs,
        model: usedModel,
        sceneSummary: parsed.sceneSummary || 'Frame analyzed.',
        detections,
        loggedEvents: acceptedLoggedEvents,
        suppressedByCooldown,
        attendanceMatches,
        plateMatches,
        triggeredPlaybooks: triggeredPlaybookIds,
        preWorkCheck,
      });
    } catch (err: unknown) {
      const info = extractGeminiError(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  // Human Voice Name Greeting (Gemini 3.8 Flash Lite TTS, v1beta client, with WAV cache)
  app.post('/api/v1/voice/speak', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const personName =
      typeof body.personName === 'string' ? body.personName.trim().slice(0, 80) : '';
    const status =
      body.status === 'vip' || body.status === 'restricted' ? body.status : 'authorized';
    const customText = typeof body.text === 'string' ? body.text.trim().slice(0, 220) : '';

    const spokenText =
      customText ||
      (personName
        ? status === 'vip'
          ? `Welcome back, ${personName}. Great to see you.`
          : status === 'restricted'
          ? `Attention, ${personName} has been identified on camera.`
          : `Hello ${personName}, welcome!`
        : '');

    if (!spokenText) {
      res.status(400).json({ error: 'personName or text is required to generate speech.' });
      return;
    }

    const allowedVoices = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];
    const requestedVoice = typeof body.voiceName === 'string' ? body.voiceName.trim() : 'Kore';
    const voiceName = allowedVoices.includes(requestedVoice) ? requestedVoice : 'Kore';

    const cacheKey = `${voiceName}:${spokenText.toLowerCase()}`;
    const cachedAudio = voiceTtsCache.get(cacheKey);
    if (cachedAudio) {
      res.json({
        text: spokenText,
        mimeType: 'audio/wav',
        audioBase64: cachedAudio,
        model: 'gemini-3.8-flash-lite-tts',
        voiceName,
        cached: true,
      });
      return;
    }

    const ttsClient = getTtsGeminiClient();
    if (!ttsClient) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server for human voice synthesis.',
      });
      return;
    }

    try {
      const ttsResp = await ttsClient.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: spokenText,
                speechMetadata: {
                  style: 'Warm, natural, friendly human voice speaking clearly',
                },
              } as { text: string },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      });

      const base64Audio =
        ttsResp.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({ error: 'Voice model returned empty audio output.' });
        return;
      }

      if (voiceTtsCache.size >= 80) {
        const oldestKey = voiceTtsCache.keys().next().value;
        if (oldestKey) voiceTtsCache.delete(oldestKey);
      }
      voiceTtsCache.set(cacheKey, base64Audio);

      res.json({
        text: spokenText,
        mimeType: 'audio/wav',
        audioBase64: base64Audio,
        model: 'gemini-3.8-flash-lite-tts',
        voiceName,
        cached: false,
      });
    } catch (err: unknown) {
      const info = extractGeminiError(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  // Downloadable sentinelvision-python-server ZIP bundle
  app.get('/api/python-bundle.zip', async (_req, res) => {
    try {
      const zip = new JSZip();
      const root = zip.folder('sentinelvision-python-server');
      if (!root) {
        res.status(500).json({ error: 'Unable to initialize zip archive.' });
        return;
      }
      for (const file of PYTHON_SERVER_FILES) {
        root.file(file.path, file.content);
      }
      const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="sentinelvision-python-server.zip"');
      res.send(buffer);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to build Python bundle';
      res.status(500).json({ error: message });
    }
  });

  // Portable Cross-Platform Database Export (Server, Laptop, iOS, Android) & Live SQLite 3 Engine
  const guardExportAccess = (req: express.Request, res: express.Response): boolean => {
    if (!requireAdminForExport || dbAdmins.length === 0) return true;
    const admin = authenticateAdminRequest(req);
    if (!admin || !admin.permissions.includes('export_db')) {
      res.status(401).json({
        error: 'Database export is locked by an administrator. Sign in as a Database Administrator to download.',
      });
      return false;
    }
    return true;
  };

  app.get('/api/v1/database/summary', (_req, res) => {
    const snap = buildDatabaseSnapshot();
    const meta = getLiveSqliteMeta();
    res.json({
      schemaVersion: snap.schemaVersion,
      application: snap.application,
      exportedAt: snap.exportedAt,
      platforms: snap.platforms,
      counts: snap.counts,
      requireAdminForExport,
      hasAdmins: dbAdmins.length > 0,
      engineStatus: {
        ...meta,
        installedModelCount: aiModelProfiles.filter((m) => m.installed).length,
        learnedRuleCount: learnedSiteMemory.filter((r) => r.active).length,
        activePlaybookCount: safetyPlaybooks.filter((p) => p.enabled).length,
        llmInsightCount: dbLearningInsights.length,
      },
    });
  });

  app.get('/api/v1/system-report/package', (req, res) => {
    const snap = buildDatabaseSnapshot();
    const admin = authenticateAdminRequest(req);
    const databaseLocked = Boolean(
      requireAdminForExport &&
        dbAdmins.length > 0 &&
        (!admin || !admin.permissions.includes('export_db')),
    );

    const unackedCriticalStreamIds = new Set(
      events
        .filter(
          (e) =>
            !e.acknowledged &&
            (e.category === 'fire_smoke' || e.category === 'accident' || e.severity === 'alert'),
        )
        .map((e) => e.streamId),
    );
    const preferredStream =
      streams.find((s) => s.enabled && unackedCriticalStreamIds.has(s.id) && s.imageUrl) ||
      streams.find((s) => s.enabled && s.imageUrl) ||
      streams[0] ||
      null;

    const health = {
      status: 'healthy' as const,
      service: 'sentinelvision-python-server',
      uptimeSeconds: Math.round((Date.now() - STARTED_AT) / 1000),
      activeStreams: streams.filter((s) => s.enabled && s.status === 'active').length,
      totalStreams: streams.length,
      totalZones: zones.length,
      totalEvents: events.length,
      totalRoster: roster.length,
      totalAttendance: attendanceLog.length,
      totalPlates: registeredPlates.length,
      totalPlateReads: plateLog.length,
      visionInferenceConfigured: Boolean(process.env.GEMINI_API_KEY),
      pythonRuntimeTarget: 'FastAPI 0.115 · OpenCV 4.10 · ONNX Runtime',
      appUrl: process.env.APP_URL || null,
    };

    res.json({
      generatedAt: new Date().toISOString(),
      recipientEmail:
        aiPolicy.systemReportRecipientEmail ||
        aiPolicy.fireAlertRecipientEmail ||
        'aabdelfattah@asec-engineering.com',
      health,
      aiPolicy,
      streams,
      events: events.slice(0, 120),
      attendance: attendanceLog.slice(0, 80),
      plateReads: plateLog.slice(0, 80),
      counts: snap.counts,
      learnedRulesCount: learnedSiteMemory.filter((r) => r.active).length,
      installedModelsCount: aiModelProfiles.filter((m) => m.installed).length,
      llmInsightsCount: dbLearningInsights.length,
      cameraPreviewUrl: preferredStream?.imageUrl || null,
      cameraPreviewName: preferredStream?.name || 'System Cameras',
      databaseLocked,
      databaseJsonText: databaseLocked ? null : JSON.stringify(snap, null, 2),
      databaseSqlText: databaseLocked ? null : buildSqlDump(snap),
    });
  });

  app.post('/api/v1/system-report/mark-sent', (req, res) => {
    const body = req.body ?? {};
    const sentAt =
      typeof body.sentAt === 'string' && body.sentAt.trim()
        ? body.sentAt.trim()
        : new Date().toISOString();
    aiPolicy = {
      ...aiPolicy,
      lastSystemReportSentAt: sentAt,
    };
    savePersistedState();
    res.json({ ok: true, lastSystemReportSentAt: sentAt });
  });

  app.get('/api/v1/database/tables/:tableName', async (req, res) => {
    if (!guardExportAccess(req, res)) return;
    try {
      const limit = Number(req.query.limit) || 50;
      const preview = await queryTablePreview(
        req.params.tableName,
        buildDatabaseSnapshot(),
        limit,
      );
      res.json(preview);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to inspect database table.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/v1/database/query', async (req, res) => {
    if (!guardExportAccess(req, res)) return;
    const sql = typeof req.body?.sql === 'string' ? req.body.sql : '';
    try {
      const result = await executeReadOnlySql(sql, buildDatabaseSnapshot());
      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'SQL execution failed.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/v1/database/nl-query', async (req, res) => {
    if (!guardExportAccess(req, res)) return;
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question) {
      res.status(400).json({ error: 'Natural language question is required.' });
      return;
    }
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is required to translate natural-language questions into SQL queries.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const prompt = `Convert this security operator question into ONE valid, safe, read-only SQLite 3 SELECT query against the SentinelVision schema below.
Question: "${question.slice(0, 400)}"

Schema DDL:
${SCHEMA_SQL}

Rules:
- Output ONLY a single read-only SELECT or WITH ... SELECT statement (no semicolons, no INSERT/UPDATE/DELETE/DROP/ALTER/PRAGMA).
- Limit results to 100 rows unless an aggregate is requested.
- Return clear column aliases.`;

      const { response } = await generateContentWithRetry(ai, (candidateModel) => ({
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              sql: { type: Type.STRING, description: 'Read-only SQLite 3 SELECT statement' },
              explanation: { type: Type.STRING, description: 'Short plain-English summary of what the query retrieves' },
            },
            required: ['sql', 'explanation'],
          },
          ...(candidateModel === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        },
      }));

      const parsed = safeParseModelJson<{ sql?: string; explanation?: string }>(
        response.text,
        {},
      );
      if (!parsed.sql || typeof parsed.sql !== 'string') {
        res.status(422).json({ error: 'AI could not generate a valid SQLite SELECT query for that question.' });
        return;
      }

      const result = await executeReadOnlySql(parsed.sql, buildDatabaseSnapshot());
      res.json({
        ...result,
        explanation: parsed.explanation || 'Executed natural-language SQL query against sentinelvision.db.',
      });
    } catch (err: unknown) {
      const info = extractGeminiError(err);
      res.status(info.status === 500 ? 400 : info.status).json({ error: info.message });
    }
  });

  app.get('/api/v1/database/admins/status', (_req, res) => {
    res.json({
      hasAdmins: dbAdmins.length > 0,
      requireAdminForExport,
      totalAdmins: dbAdmins.length,
      activeAdmins: dbAdmins.filter((a) => a.active).length,
      masterPasscodeConfigured: Boolean(process.env.SV_MASTER_ADMIN_PASSCODE?.trim()),
      admins: dbAdmins.map(toPublicAdmin),
    });
  });

  app.post('/api/v1/database/admins/bootstrap', (req, res) => {
    if (dbAdmins.length > 0 || process.env.SV_MASTER_ADMIN_PASSCODE?.trim()) {
      res.status(409).json({
        error: 'Initial administrator already exists or master passcode is configured. Sign in as an administrator to add more.',
      });
      return;
    }
    const body = req.body ?? {};
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 120) : '';
    const passcode = typeof body.passcode === 'string' ? body.passcode : '';

    if (!name || !email || !email.includes('@')) {
      res.status(400).json({ error: 'Valid administrator name and email are required.' });
      return;
    }
    if (passcode.length < 6) {
      res.status(400).json({ error: 'Administrator passcode must be at least 6 characters.' });
      return;
    }

    const { salt, hash } = hashAdminPasscode(passcode);
    const nowIso = new Date().toISOString();
    const firstAdmin: InternalDbAdmin = {
      id: `adm-${Math.random().toString(36).slice(2, 8)}`,
      name,
      email,
      role: 'super_admin',
      permissions: [...DEFAULT_ROLE_PERMISSIONS.super_admin],
      active: true,
      createdAt: nowIso,
      lastLoginAt: nowIso,
      passwordSalt: salt,
      passwordHash: hash,
    };
    dbAdmins = [firstAdmin];
    savePersistedState();
    const session = signAdminToken(firstAdmin);
    res.status(201).json({
      token: session.token,
      expiresAt: session.expiresAt,
      admin: toPublicAdmin(firstAdmin),
    });
  });

  app.post('/api/v1/database/admins/login', (req, res) => {
    const body = req.body ?? {};
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const passcode = typeof body.passcode === 'string' ? body.passcode : '';

    const masterPass = process.env.SV_MASTER_ADMIN_PASSCODE?.trim();
    if (masterPass && passcode && verifyConstantTimeString(passcode, masterPass)) {
      const masterAdmin: InternalDbAdmin = {
        id: 'master-env-admin',
        name: 'Environment Master Admin',
        email: email || 'master@sentinelvision.local',
        role: 'super_admin',
        permissions: [...DEFAULT_ROLE_PERMISSIONS.super_admin],
        active: true,
        createdAt: new Date(STARTED_AT).toISOString(),
        lastLoginAt: new Date().toISOString(),
        passwordSalt: '',
        passwordHash: '',
      };
      const session = signAdminToken(masterAdmin);
      res.json({
        token: session.token,
        expiresAt: session.expiresAt,
        admin: toPublicAdmin(masterAdmin),
      });
      return;
    }

    if (!email || !passcode) {
      res.status(400).json({ error: 'Email and passcode are required.' });
      return;
    }
    const found = dbAdmins.find((a) => a.email.toLowerCase() === email);
    if (!found || !found.active || !verifyAdminPasscode(passcode, found.passwordSalt, found.passwordHash)) {
      res.status(401).json({ error: 'Invalid administrator credentials or inactive account.' });
      return;
    }
    found.lastLoginAt = new Date().toISOString();
    savePersistedState();
    const session = signAdminToken(found);
    res.json({
      token: session.token,
      expiresAt: session.expiresAt,
      admin: toPublicAdmin(found),
    });
  });

  app.post('/api/v1/database/admins', (req, res) => {
    const actor = authenticateAdminRequest(req);
    if (!actor || !actor.permissions.includes('manage_admins')) {
      res.status(403).json({
        error: 'Super Admin authentication required to add database administrators.',
      });
      return;
    }

    const body = req.body ?? {};
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 120) : '';
    const passcode = typeof body.passcode === 'string' ? body.passcode : '';
    const role: DbAdminRole =
      body.role === 'super_admin' || body.role === 'auditor' ? body.role : 'db_admin';

    if (!name || !email || !email.includes('@')) {
      res.status(400).json({ error: 'Valid administrator name and email are required.' });
      return;
    }
    if (passcode.length < 6) {
      res.status(400).json({ error: 'Passcode must be at least 6 characters.' });
      return;
    }
    if (dbAdmins.some((a) => a.email.toLowerCase() === email)) {
      res.status(409).json({ error: `Administrator ${email} already exists.` });
      return;
    }

    const allowedPerms: DbAdminPermission[] = ['export_db', 'import_db', 'purge_tables', 'manage_admins'];
    const permissions: DbAdminPermission[] = Array.isArray(body.permissions)
      ? body.permissions.filter((p: unknown): p is DbAdminPermission =>
          typeof p === 'string' && allowedPerms.includes(p as DbAdminPermission),
        )
      : [...DEFAULT_ROLE_PERMISSIONS[role]];

    const { salt, hash } = hashAdminPasscode(passcode);
    const created: InternalDbAdmin = {
      id: `adm-${Math.random().toString(36).slice(2, 8)}`,
      name,
      email,
      role,
      permissions: permissions.length > 0 ? permissions : [...DEFAULT_ROLE_PERMISSIONS[role]],
      active: true,
      createdAt: new Date().toISOString(),
      lastLoginAt: null,
      passwordSalt: salt,
      passwordHash: hash,
    };
    dbAdmins = [...dbAdmins, created];
    savePersistedState();
    res.status(201).json(toPublicAdmin(created));
  });

  app.patch('/api/v1/database/admins/:id', (req, res) => {
    const actor = authenticateAdminRequest(req);
    if (!actor || !actor.permissions.includes('manage_admins')) {
      res.status(403).json({
        error: 'Super Admin authentication required to update database administrators.',
      });
      return;
    }
    const idx = dbAdmins.findIndex((a) => a.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Administrator not found.' });
      return;
    }

    const current = dbAdmins[idx];
    const body = req.body ?? {};
    const nextActive = typeof body.active === 'boolean' ? body.active : current.active;
    const nextRole: DbAdminRole =
      body.role === 'super_admin' || body.role === 'db_admin' || body.role === 'auditor'
        ? body.role
        : current.role;

    const activeSuperAdminsAfter = dbAdmins.filter((a) =>
      a.id === current.id ? nextActive && nextRole === 'super_admin' : a.active && a.role === 'super_admin',
    );
    if (activeSuperAdminsAfter.length === 0) {
      res.status(400).json({ error: 'Cannot disable or demote the last active Super Admin.' });
      return;
    }

    const allowedPerms: DbAdminPermission[] = ['export_db', 'import_db', 'purge_tables', 'manage_admins'];
    const nextPerms: DbAdminPermission[] = Array.isArray(body.permissions)
      ? body.permissions.filter((p: unknown): p is DbAdminPermission =>
          typeof p === 'string' && allowedPerms.includes(p as DbAdminPermission),
        )
      : body.role && body.role !== current.role
      ? [...DEFAULT_ROLE_PERMISSIONS[nextRole]]
      : current.permissions;

    let nextSalt = current.passwordSalt;
    let nextHash = current.passwordHash;
    if (typeof body.passcode === 'string' && body.passcode.trim().length > 0) {
      if (body.passcode.length < 6) {
        res.status(400).json({ error: 'New passcode must be at least 6 characters.' });
        return;
      }
      const updatedCreds = hashAdminPasscode(body.passcode);
      nextSalt = updatedCreds.salt;
      nextHash = updatedCreds.hash;
    }

    let nextEmail = current.email;
    if (typeof body.email === 'string' && body.email.trim()) {
      const normalizedEmail = body.email.trim().toLowerCase();
      if (!normalizedEmail.includes('@')) {
        res.status(400).json({ error: 'A valid administrator email is required.' });
        return;
      }
      if (dbAdmins.some((a) => a.id !== current.id && a.email === normalizedEmail)) {
        res.status(409).json({ error: 'Another administrator already uses that email.' });
        return;
      }
      nextEmail = normalizedEmail;
    }
    const nextName =
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim().slice(0, 80)
        : current.name;

    dbAdmins[idx] = {
      ...current,
      name: nextName,
      email: nextEmail,
      role: nextRole,
      permissions: nextPerms,
      active: nextActive,
      passwordSalt: nextSalt,
      passwordHash: nextHash,
    };
    savePersistedState();
    res.json(toPublicAdmin(dbAdmins[idx]));
  });

  app.delete('/api/v1/database/admins/:id', (req, res) => {
    const actor = authenticateAdminRequest(req);
    if (!actor || !actor.permissions.includes('manage_admins')) {
      res.status(403).json({
        error: 'Super Admin authentication required to remove database administrators.',
      });
      return;
    }
    const target = dbAdmins.find((a) => a.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Administrator not found.' });
      return;
    }
    const remainingSuperAdmins = dbAdmins.filter(
      (a) => a.id !== target.id && a.active && a.role === 'super_admin',
    );
    if (remainingSuperAdmins.length === 0) {
      res.status(400).json({ error: 'Cannot remove the last active Super Admin.' });
      return;
    }
    dbAdmins = dbAdmins.filter((a) => a.id !== target.id);
    savePersistedState();
    res.json({ deleted: target.id });
  });

  app.post('/api/v1/database/control', (req, res) => {
    const actor = authenticateAdminRequest(req);
    if (!actor) {
      res.status(401).json({ error: 'Administrator authentication required for database control.' });
      return;
    }
    const body = req.body ?? {};
    const action = typeof body.action === 'string' ? body.action : '';

    if (action === 'toggle_export_lock') {
      if (!actor.permissions.includes('manage_admins')) {
        res.status(403).json({ error: 'manage_admins permission required to change export lock.' });
        return;
      }
      requireAdminForExport = Boolean(body.enabled);
      savePersistedState();
      res.json({
        ok: true,
        action,
        requireAdminForExport,
      });
      return;
    }

    if (action === 'purge_table') {
      if (!actor.permissions.includes('purge_tables')) {
        res.status(403).json({ error: 'purge_tables permission required to clear database tables.' });
        return;
      }
      const table = typeof body.table === 'string' ? body.table : '';
      switch (table) {
        case 'events':
          events = [];
          break;
        case 'attendance_log':
          attendanceLog = [];
          break;
        case 'plate_log':
          plateLog = [];
          break;
        case 'registered_plates':
          registeredPlates = [];
          break;
        case 'zones':
          zones = [];
          break;
        case 'roster':
          roster = [];
          break;
        case 'saved_views':
          savedViews = [];
          break;
        case 'learned_site_memory':
          learnedSiteMemory = [];
          break;
        case 'safety_playbooks':
          safetyPlaybooks = [];
          break;
        case 'db_learning_insights':
          dbLearningInsights = [];
          break;
        default:
          res.status(400).json({ error: `Unsupported or protected table for purge: ${table}` });
          return;
      }
      savePersistedState();
      res.json({
        ok: true,
        action,
        table,
        controlledBy: actor.name,
        counts: buildDatabaseSnapshot().counts,
      });
      return;
    }

    if (action === 'compact_state') {
      events = events.slice(0, 500);
      attendanceLog = attendanceLog.slice(0, 500);
      plateLog = plateLog.slice(0, 500);
      savePersistedState();
      res.json({
        ok: true,
        action,
        controlledBy: actor.name,
        counts: buildDatabaseSnapshot().counts,
      });
      return;
    }

    res.status(400).json({ error: `Unknown database control action: ${action}` });
  });

  app.get('/api/v1/database/export.json', (req, res) => {
    if (!guardExportAccess(req, res)) return;
    const snap = buildDatabaseSnapshot();
    const jsonText = JSON.stringify(snap, null, 2);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="sentinelvision_backup.json"',
    );
    res.send(jsonText);
  });

  app.get('/api/v1/database/export.sql', (req, res) => {
    if (!guardExportAccess(req, res)) return;
    const snap = buildDatabaseSnapshot();
    const sqlText = buildSqlDump(snap);
    res.setHeader('Content-Type', 'application/sql; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="sentinelvision_schema.sql"',
    );
    res.send(sqlText);
  });

  app.get('/api/v1/database/export.sqlite', async (req, res) => {
    if (!guardExportAccess(req, res)) return;
    try {
      const snap = buildDatabaseSnapshot();
      const dbBuffer = await getLiveSqliteBinaryBuffer(snap);
      res.setHeader('Content-Type', 'application/vnd.sqlite3');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="sentinelvision.db"',
      );
      res.send(dbBuffer);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to build SQLite database';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/v1/database/export.zip', async (req, res) => {
    if (!guardExportAccess(req, res)) return;
    try {
      const snap = buildDatabaseSnapshot();
      const [dbBuffer, sqlText, readmeText] = await Promise.all([
        buildSqliteDatabaseBuffer(snap),
        Promise.resolve(buildSqlDump(snap)),
        Promise.resolve(buildPlatformReadme(snap)),
      ]);
      const zip = new JSZip();
      const root = zip.folder('sentinelvision-database');
      if (!root) {
        res.status(500).json({ error: 'Unable to initialize database bundle.' });
        return;
      }
      root.file('sentinelvision.db', dbBuffer);
      root.file('sentinelvision_schema.sql', sqlText);
      root.file('sentinelvision_backup.json', JSON.stringify(snap, null, 2));
      root.file('README_PLATFORMS.md', readmeText);
      const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="sentinelvision-database-bundle.zip"',
      );
      res.send(buffer);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to create database ZIP bundle';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/v1/database/import', (req, res) => {
    if (dbAdmins.length > 0) {
      const actor = authenticateAdminRequest(req);
      if (!actor || !actor.permissions.includes('import_db')) {
        res.status(401).json({
          error: 'Database Administrator sign-in (with import_db permission) is required to restore backups.',
        });
        return;
      }
    }

    const body = req.body ?? {};
    const payload = (body.data && typeof body.data === 'object' ? body.data : body) as Record<
      string,
      unknown
    >;
    if (!payload || typeof payload !== 'object') {
      res.status(400).json({ error: 'Invalid database backup JSON payload.' });
      return;
    }

    let restoredTables = 0;
    if (Array.isArray(payload.streams)) {
      streams = sanitizeImportedStreams(payload.streams);
      restoredTables++;
    }
    if (Array.isArray(payload.zones)) {
      zones = sanitizeImportedZones(payload.zones);
      restoredTables++;
    }
    if (Array.isArray(payload.events)) {
      events = sanitizeImportedEvents(payload.events);
      restoredTables++;
    }
    if (Array.isArray(payload.roster)) {
      roster = payload.roster.filter(
        (item): item is RosterPerson => Boolean(item && typeof item === 'object' && typeof (item as RosterPerson).name === 'string'),
      );
      restoredTables++;
    }
    if (Array.isArray(payload.attendanceLog)) {
      attendanceLog = (payload.attendanceLog as AttendanceRecord[]).slice(0, 500);
      restoredTables++;
    }
    if (Array.isArray(payload.registeredPlates)) {
      registeredPlates = payload.registeredPlates.filter(
        (item): item is RegisteredPlate =>
          Boolean(item && typeof item === 'object' && typeof (item as RegisteredPlate).plateNumber === 'string'),
      );
      restoredTables++;
    }
    if (Array.isArray(payload.plateLog)) {
      plateLog = (payload.plateLog as PlateReadRecord[]).slice(0, 500);
      restoredTables++;
    }
    if (Array.isArray(payload.savedViews)) {
      savedViews = (payload.savedViews as SavedCameraView[]).map((v, idx) => ({
        id: typeof v?.id === 'string' && v.id ? v.id : `view-imp-${idx + 1}`,
        name: typeof v?.name === 'string' && v.name ? v.name : `View ${idx + 1}`,
        layout: v?.layout === '1x1' || v?.layout === '3x3' || v?.layout === '4x4' ? v.layout : '2x2',
        streamIds: Array.isArray(v?.streamIds) ? v.streamIds.map(String) : [],
      }));
      restoredTables++;
    }
    if (payload.aiPolicy && typeof payload.aiPolicy === 'object') {
      const incomingPolicy = payload.aiPolicy as Partial<AiPolicyConfig>;
      aiPolicy = {
        ...aiPolicy,
        ...incomingPolicy,
        captureDelaySeconds: Number.isFinite(Number(incomingPolicy.captureDelaySeconds))
          ? Math.max(0, Math.min(30, Math.round(Number(incomingPolicy.captureDelaySeconds))))
          : aiPolicy.captureDelaySeconds,
        flagCooldownSeconds: Number.isFinite(Number(incomingPolicy.flagCooldownSeconds))
          ? Math.max(0, Math.min(300, Math.round(Number(incomingPolicy.flagCooldownSeconds))))
          : aiPolicy.flagCooldownSeconds,
        audioAlerts: sanitizeAudioAlerts(incomingPolicy.audioAlerts, aiPolicy.audioAlerts),
      };
      restoredTables++;
    }

    if (Array.isArray(payload.aiModelProfiles)) {
      aiModelProfiles = payload.aiModelProfiles as AiModelProfile[];
      restoredTables++;
    }
    if (Array.isArray(payload.learnedSiteMemory)) {
      learnedSiteMemory = payload.learnedSiteMemory as LearnedSiteRule[];
      restoredTables++;
    }
    if (Array.isArray(payload.safetyPlaybooks)) {
      safetyPlaybooks = payload.safetyPlaybooks as SafetyPlaybook[];
      restoredTables++;
    }
    if (Array.isArray(payload.dbLearningInsights)) {
      dbLearningInsights = payload.dbLearningInsights as DbLearningInsight[];
      restoredTables++;
    }

    if (restoredTables === 0) {
      res.status(400).json({
        error:
          'No recognizable SentinelVision tables found in backup JSON (expected streams, zones, events, roster, registeredPlates, etc.).',
      });
      return;
    }

    savePersistedState();
    res.json({
      restored: true,
      restoredTables,
      counts: buildDatabaseSnapshot().counts,
    });
  });

  // External Vision Model Knowledge Registry, Spec Learning, Adaptive Memory & Safety Playbooks
  app.get('/api/v1/models', (_req, res) => {
    res.json(aiModelProfiles);
  });

  app.post('/api/v1/models/learn', async (req, res) => {
    const body = req.body ?? {};
    const nameHint = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
    const specText = typeof body.specText === 'string' ? body.specText.trim() : '';

    if (Array.isArray(body.classes) && nameHint) {
      const allowedFamilies: ModelFamily[] = ['yolo', 'rtdetr', 'fire_smoke', 'face', 'anpr', 'ppe', 'custom'];
      const family: ModelFamily = allowedFamilies.includes(body.family) ? body.family : 'custom';
      const created: AiModelProfile = {
        id: `mod-${Math.random().toString(36).slice(2, 8)}`,
        name: nameHint,
        family,
        sourceFormat: typeof body.sourceFormat === 'string' && body.sourceFormat.trim() ? body.sourceFormat.trim().slice(0, 80) : 'Custom Model Spec',
        version: typeof body.version === 'string' && body.version.trim() ? body.version.trim().slice(0, 24) : '1.0.0',
        installed: true,
        activeInEnsemble: true,
        classes: body.classes.map(String).filter(Boolean).slice(0, 60),
        defaultConfidence: Number.isFinite(Number(body.defaultConfidence))
          ? Math.max(0.15, Math.min(0.95, Number(body.defaultConfidence)))
          : 0.45,
        promptGuidance: typeof body.promptGuidance === 'string' ? body.promptGuidance.trim().slice(0, 400) : 'Detect imported target classes accurately.',
        falsePositiveGuardrails: typeof body.falsePositiveGuardrails === 'string' ? body.falsePositiveGuardrails.trim().slice(0, 400) : 'Suppress background reflections and static posters.',
        learnedFrom: typeof body.learnedFrom === 'string' ? body.learnedFrom.trim().slice(0, 120) : 'User-Imported Model Registry',
        installedAt: new Date().toISOString(),
      };
      aiModelProfiles = [created, ...aiModelProfiles];
      savePersistedState();
      res.status(201).json(created);
      return;
    }

    if (!specText) {
      res.status(400).json({ error: 'Provide either a model specification (YOLO data.yaml, HF config.json, class list, or description) or structured classes.' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is required to analyze and learn from pasted external model specifications.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const prompt = `Analyze this external computer-vision model specification (YAML, JSON, model card, or description) and distill it into a SentinelVision Ensemble Knowledge Profile stored in SQLite.
Optional Model Name Hint: ${nameHint || 'Auto-detect from spec'}
Specification:
${specText.slice(0, 6000)}

Extract clean detection class names, realistic confidence threshold (0.25-0.85), visual prompt guidance for frame analysis, and false-positive guardrails.`;

      const { response } = await generateContentWithRetry(ai, (candidateModel) => ({
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              family: { type: Type.STRING },
              sourceFormat: { type: Type.STRING },
              version: { type: Type.STRING },
              classes: { type: Type.ARRAY, items: { type: Type.STRING } },
              defaultConfidence: { type: Type.NUMBER },
              promptGuidance: { type: Type.STRING },
              falsePositiveGuardrails: { type: Type.STRING },
              learnedFrom: { type: Type.STRING },
            },
            required: ['name', 'family', 'classes', 'defaultConfidence', 'promptGuidance', 'falsePositiveGuardrails'],
          },
          ...(candidateModel === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        },
      }));

      const parsed = safeParseModelJson<Partial<AiModelProfile>>(response.text, {});
      const allowedFamilies: ModelFamily[] = ['yolo', 'rtdetr', 'fire_smoke', 'face', 'anpr', 'ppe', 'custom'];
      const family: ModelFamily = allowedFamilies.includes(parsed.family as ModelFamily)
        ? (parsed.family as ModelFamily)
        : 'custom';
      const classes = Array.isArray(parsed.classes)
        ? parsed.classes.map(String).map((c) => c.trim()).filter(Boolean).slice(0, 50)
        : [];
      if (classes.length === 0) {
        res.status(422).json({ error: 'Could not extract any detection classes from the provided model specification.' });
        return;
      }

      const installedProfile: AiModelProfile = {
        id: `mod-${Math.random().toString(36).slice(2, 8)}`,
        name: (nameHint || parsed.name || 'Imported Vision Model').slice(0, 120),
        family,
        sourceFormat: (parsed.sourceFormat || 'Distilled External Spec').slice(0, 80),
        version: (parsed.version || '1.0.0').slice(0, 24),
        installed: true,
        activeInEnsemble: true,
        classes,
        defaultConfidence: Number.isFinite(Number(parsed.defaultConfidence))
          ? Math.max(0.2, Math.min(0.9, Number(parsed.defaultConfidence)))
          : 0.45,
        promptGuidance: (parsed.promptGuidance || 'Detect distilled model classes accurately.').slice(0, 400),
        falsePositiveGuardrails: (parsed.falsePositiveGuardrails || 'Verify bounding box context before raising alerts.').slice(0, 400),
        learnedFrom: (parsed.learnedFrom || 'Distilled via SentinelVision Model Lab').slice(0, 120),
        installedAt: new Date().toISOString(),
      };

      aiModelProfiles = [installedProfile, ...aiModelProfiles];
      savePersistedState();
      res.status(201).json(installedProfile);
    } catch (err: unknown) {
      const info = extractGeminiError(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  app.patch('/api/v1/models/:id', (req, res) => {
    const idx = aiModelProfiles.findIndex((m) => m.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Model profile not found.' });
      return;
    }
    const cur = aiModelProfiles[idx];
    const body = req.body ?? {};
    const nextInstalled = typeof body.installed === 'boolean' ? body.installed : cur.installed;
    aiModelProfiles[idx] = {
      ...cur,
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 120) : cur.name,
      installed: nextInstalled,
      activeInEnsemble:
        typeof body.activeInEnsemble === 'boolean'
          ? nextInstalled && body.activeInEnsemble
          : nextInstalled
          ? cur.activeInEnsemble
          : false,
      defaultConfidence: Number.isFinite(Number(body.defaultConfidence))
        ? Math.max(0.15, Math.min(0.95, Number(body.defaultConfidence)))
        : cur.defaultConfidence,
      promptGuidance:
        typeof body.promptGuidance === 'string' && body.promptGuidance.trim()
          ? body.promptGuidance.trim().slice(0, 400)
          : cur.promptGuidance,
      falsePositiveGuardrails:
        typeof body.falsePositiveGuardrails === 'string' && body.falsePositiveGuardrails.trim()
          ? body.falsePositiveGuardrails.trim().slice(0, 400)
          : cur.falsePositiveGuardrails,
      classes: Array.isArray(body.classes)
        ? body.classes.map(String).filter(Boolean).slice(0, 60)
        : cur.classes,
      installedAt: nextInstalled && !cur.installedAt ? new Date().toISOString() : cur.installedAt,
    };
    savePersistedState();
    res.json(aiModelProfiles[idx]);
  });

  app.delete('/api/v1/models/:id', (req, res) => {
    const before = aiModelProfiles.length;
    aiModelProfiles = aiModelProfiles.filter((m) => m.id !== req.params.id);
    if (aiModelProfiles.length === before) {
      res.status(404).json({ error: 'Model profile not found.' });
      return;
    }
    savePersistedState();
    res.json({ deleted: req.params.id });
  });

  app.get('/api/v1/learning/memory', (_req, res) => {
    res.json(learnedSiteMemory);
  });

  app.post('/api/v1/learning/memory', (req, res) => {
    const body = req.body ?? {};
    const targetLabel = typeof body.targetLabel === 'string' ? body.targetLabel.trim().slice(0, 80) : '';
    const visualCue = typeof body.visualCue === 'string' ? body.visualCue.trim().slice(0, 260) : '';
    const actionGuidance = typeof body.actionGuidance === 'string' ? body.actionGuidance.trim().slice(0, 320) : '';
    if (!targetLabel || !visualCue || !actionGuidance) {
      res.status(400).json({ error: 'targetLabel, visualCue, and actionGuidance are required.' });
      return;
    }
    const streamId = typeof body.streamId === 'string' && body.streamId.trim() ? body.streamId.trim() : 'all';
    const matchedStream = streams.find((s) => s.id === streamId);
    const feedbackType: LearnedSiteRule['feedbackType'] =
      body.feedbackType === 'false_positive_suppression' || body.feedbackType === 'site_policy_rule'
        ? body.feedbackType
        : 'confirmed_pattern';

    const created: LearnedSiteRule = {
      id: `lrn-${Math.random().toString(36).slice(2, 8)}`,
      streamId,
      streamName: streamId === 'all' ? 'All Cameras' : matchedStream?.name || streamId,
      targetLabel,
      feedbackType,
      visualCue,
      actionGuidance,
      confidenceAdjustment: Number.isFinite(Number(body.confidenceAdjustment))
        ? Math.max(-0.25, Math.min(0.25, Number(body.confidenceAdjustment)))
        : feedbackType === 'false_positive_suppression'
        ? -0.15
        : 0.1,
      hitCount: 1,
      active: true,
      createdAt: new Date().toISOString(),
    };
    learnedSiteMemory = [created, ...learnedSiteMemory];
    savePersistedState();
    res.status(201).json(created);
  });

  app.patch('/api/v1/learning/memory/:id', (req, res) => {
    const idx = learnedSiteMemory.findIndex((r) => r.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Learned site rule not found.' });
      return;
    }
    const cur = learnedSiteMemory[idx];
    const body = req.body ?? {};
    learnedSiteMemory[idx] = {
      ...cur,
      active: typeof body.active === 'boolean' ? body.active : cur.active,
      visualCue: typeof body.visualCue === 'string' && body.visualCue.trim() ? body.visualCue.trim().slice(0, 260) : cur.visualCue,
      actionGuidance: typeof body.actionGuidance === 'string' && body.actionGuidance.trim() ? body.actionGuidance.trim().slice(0, 320) : cur.actionGuidance,
    };
    savePersistedState();
    res.json(learnedSiteMemory[idx]);
  });

  app.delete('/api/v1/learning/memory/:id', (req, res) => {
    const before = learnedSiteMemory.length;
    learnedSiteMemory = learnedSiteMemory.filter((r) => r.id !== req.params.id);
    if (learnedSiteMemory.length === before) {
      res.status(404).json({ error: 'Learned site rule not found.' });
      return;
    }
    savePersistedState();
    res.json({ deleted: req.params.id });
  });

  app.get('/api/v1/playbooks', (_req, res) => {
    res.json(safetyPlaybooks);
  });

  app.post('/api/v1/playbooks', (req, res) => {
    const body = req.body ?? {};
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
    const outputLabel = typeof body.outputLabel === 'string' ? body.outputLabel.trim().slice(0, 80) : '';
    const signals = Array.isArray(body.requiredSignals)
      ? body.requiredSignals.map((item: unknown) => String(item).trim()).filter(Boolean).slice(0, 10)
      : [];
    if (!name || signals.length === 0) {
      res.status(400).json({ error: 'Playbook name and at least one required signal are required.' });
      return;
    }
    const pb: SafetyPlaybook = {
      id: `pbk-${Math.random().toString(36).slice(2, 8)}`,
      name,
      description:
        typeof body.description === 'string' && body.description.trim()
          ? body.description.trim().slice(0, 260)
          : `Escalates when ${signals.join(' + ')} appear together.`,
      requiredSignals: signals,
      matchMode: body.matchMode === 'any' ? 'any' : 'all',
      escalateSeverity:
        body.escalateSeverity === 'warning' || body.escalateSeverity === 'nominal'
          ? body.escalateSeverity
          : 'alert',
      outputLabel: outputLabel || name.toUpperCase().replace(/[^A-Z0-9]+/g, '_'),
      autoNotifyEmail: Boolean(body.autoNotifyEmail),
      enabled: body.enabled !== false,
      triggerCount: 0,
      lastTriggeredAt: null,
      createdAt: new Date().toISOString(),
    };
    safetyPlaybooks = [pb, ...safetyPlaybooks];
    savePersistedState();
    res.status(201).json(pb);
  });

  app.patch('/api/v1/playbooks/:id', (req, res) => {
    const idx = safetyPlaybooks.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Safety playbook not found.' });
      return;
    }
    const cur = safetyPlaybooks[idx];
    const body = req.body ?? {};
    safetyPlaybooks[idx] = {
      ...cur,
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 120) : cur.name,
      description:
        typeof body.description === 'string' && body.description.trim()
          ? body.description.trim().slice(0, 260)
          : cur.description,
      enabled: typeof body.enabled === 'boolean' ? body.enabled : cur.enabled,
      autoNotifyEmail:
        typeof body.autoNotifyEmail === 'boolean' ? body.autoNotifyEmail : cur.autoNotifyEmail,
      requiredSignals: Array.isArray(body.requiredSignals)
        ? body.requiredSignals.map(String).filter(Boolean).slice(0, 10)
        : cur.requiredSignals,
      matchMode: body.matchMode === 'any' || body.matchMode === 'all' ? body.matchMode : cur.matchMode,
      escalateSeverity:
        body.escalateSeverity === 'alert' || body.escalateSeverity === 'warning' || body.escalateSeverity === 'nominal'
          ? body.escalateSeverity
          : cur.escalateSeverity,
    };
    savePersistedState();
    res.json(safetyPlaybooks[idx]);
  });

  app.delete('/api/v1/playbooks/:id', (req, res) => {
    const before = safetyPlaybooks.length;
    safetyPlaybooks = safetyPlaybooks.filter((p) => p.id !== req.params.id);
    if (safetyPlaybooks.length === before) {
      res.status(404).json({ error: 'Safety playbook not found.' });
      return;
    }
    savePersistedState();
    res.json({ deleted: req.params.id });
  });

  // LLM Database Learning & SQL-Grounded Conversational Analyst (Server-Side Gemini Function Calling)
  const querySqliteDeclaration: FunctionDeclaration = {
    name: 'query_sentinel_sqlite',
    description:
      'Execute a single read-only SQLite 3 SELECT query against SentinelVision live database (sentinelvision.db) to inspect camera streams, detection events, face attendance, ANPR plate logs, installed AI models, learned site memory, or safety playbooks.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        sql: {
          type: Type.STRING,
          description:
            'A single read-only SQLite 3 SELECT or WITH ... SELECT statement (no semicolons, no DML/DDL). Limit rows to <= 100.',
        },
      },
      required: ['sql'],
    },
  };

  app.get('/api/v1/database/learn/insights', (req, res) => {
    if (!guardExportAccess(req, res)) return;
    res.json(dbLearningInsights);
  });

  app.post('/api/v1/database/learn', async (req, res) => {
    if (!guardExportAccess(req, res)) return;
    const objectiveRaw =
      typeof req.body?.objective === 'string' ? req.body.objective.trim() : '';
    const objective =
      objectiveRaw.slice(0, 320) ||
      'Comprehensive Security, Fire/Smoke & False-Positive Pattern Audit across sentinelvision.db';

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is required to run LLM Database Learning over sentinelvision.db.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const snapshot = buildDatabaseSnapshot();
      const baseQueries = [
        'SELECT stream_id, stream_name, category, severity, label, COUNT(*) AS event_count, ROUND(AVG(confidence), 3) AS avg_conf FROM events GROUP BY stream_id, stream_name, category, severity, label ORDER BY event_count DESC LIMIT 30',
        'SELECT id, name, location, source_type, confidence_threshold, enabled, ai_modules_json FROM streams LIMIT 20',
        'SELECT id, name, family, active_in_ensemble, default_confidence FROM ai_model_profiles LIMIT 20',
        'SELECT stream_name, target_label, feedback_type, hit_count, active FROM learned_site_memory LIMIT 20',
        'SELECT name, match_mode, escalate_severity, output_label, trigger_count, enabled FROM safety_playbooks LIMIT 20',
        'SELECT status, COUNT(*) AS plate_count FROM plate_log GROUP BY status',
        'SELECT department, status, COUNT(*) AS checkin_count FROM attendance_log GROUP BY department, status',
      ];
      const preQueryResults: Array<{ sql: string; rows: unknown[] }> = [];
      for (const q of baseQueries) {
        try {
          const qr = await executeReadOnlySql(q, snapshot);
          preQueryResults.push({ sql: q, rows: qr.rows });
        } catch {
          // ignore individual query error
        }
      }

      // Optional single fast exploratory SQL round via Gemini Function Calling
      const sqlObservations: Array<{ sql: string; rowCount: number; rows: unknown[] }> = [];
      const exploreContents: Content[] = [
        {
          role: 'user',
          parts: [
            {
              text: `You are SentinelVision's LLM Database Learning Engine analyzing live SQLite 3 database sentinelvision.db.
Learning Objective: "${objective}"

Database Schema:
${SCHEMA_SQL}

Baseline SQLite Aggregations Already Executed:
${JSON.stringify(preQueryResults).slice(0, 6500)}

If you need any additional row-level detail (e.g. recent events or zones), call query_sentinel_sqlite once; otherwise reply "READY".`,
            },
          ],
        },
      ];

      let exploreModel = 'gemini-4-hydrogen';
      for (let step = 0; step < 1; step++) {
        const { response, usedModel } = await generateContentWithRetry(
          ai,
          (candidateModel) => ({
            contents: exploreContents,
            config: {
              tools: [{ functionDeclarations: [querySqliteDeclaration] }],
              ...(candidateModel === 'gemini-4-hydrogen'
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
            },
          }),
        );
        exploreModel = usedModel;
        const prevContent = response.candidates?.[0]?.content;
        const calls = response.functionCalls;
        if (!calls || calls.length === 0 || !prevContent) {
          break;
        }
        exploreContents.push(prevContent);
        const toolParts: Array<{
          functionResponse: {
            id?: string;
            name: string;
            response: Record<string, unknown>;
          };
        }> = [];
        for (const call of calls.slice(0, 3)) {
          const sqlArg =
            typeof (call.args as Record<string, unknown> | undefined)?.sql === 'string'
              ? String((call.args as Record<string, unknown>).sql)
              : '';
          try {
            const qr = await executeReadOnlySql(sqlArg, snapshot);
            sqlObservations.push({
              sql: qr.sql,
              rowCount: qr.rowCount,
              rows: qr.rows.slice(0, 25),
            });
            toolParts.push({
              functionResponse: {
                id: call.id,
                name: call.name || 'query_sentinel_sqlite',
                response: { rowCount: qr.rowCount, rows: qr.rows.slice(0, 25) },
              },
            });
          } catch (err: unknown) {
            const errMsg = err instanceof Error ? err.message : 'SQL execution failed';
            toolParts.push({
              functionResponse: {
                id: call.id,
                name: call.name || 'query_sentinel_sqlite',
                response: { error: errMsg },
              },
            });
          }
        }
        exploreContents.push({ role: 'user', parts: toolParts });
      }

      // Structured JSON Learning Synthesis saved to db_learning_insights
      const synthesisPrompt = `Synthesize concrete operational intelligence learned from sentinelvision.db for objective: "${objective}".
Active Cameras (use exact streamId values when targeting a specific camera, or "all"):
${JSON.stringify(streams.map((s) => ({ id: s.id, name: s.name, location: s.location })))}

Baseline SQLite Results:
${JSON.stringify(preQueryResults).slice(0, 5500)}

LLM Exploratory SQL Results:
${JSON.stringify(sqlObservations).slice(0, 5500)}

Produce:
- summary: concise 2-sentence learning summary grounded in actual database metrics.
- evidenceSql: one clean read-only SQLite SELECT query that best surfaces the primary finding.
- keyFindings: 3 to 5 concise bullet findings backed by the data.
- recommendedRules: 1 to 3 actionable rules for learned_site_memory (feedbackType: "false_positive_suppression" | "confirmed_pattern" | "site_policy_rule").
- recommendedPlaybooks: 0 to 2 multi-signal escalation playbooks for safety_playbooks.`;

      const { response: synthRes, usedModel: finalModel } = await generateContentWithRetry(
        ai,
        (candidateModel) => ({
          contents: synthesisPrompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summary: { type: Type.STRING },
                evidenceSql: { type: Type.STRING },
                keyFindings: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                recommendedRules: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      streamId: { type: Type.STRING },
                      targetLabel: { type: Type.STRING },
                      feedbackType: { type: Type.STRING },
                      visualCue: { type: Type.STRING },
                      actionGuidance: { type: Type.STRING },
                    },
                    required: [
                      'streamId',
                      'targetLabel',
                      'feedbackType',
                      'visualCue',
                      'actionGuidance',
                    ],
                  },
                },
                recommendedPlaybooks: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      description: { type: Type.STRING },
                      requiredSignals: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      matchMode: { type: Type.STRING },
                      escalateSeverity: { type: Type.STRING },
                      outputLabel: { type: Type.STRING },
                    },
                    required: [
                      'name',
                      'description',
                      'requiredSignals',
                      'matchMode',
                      'escalateSeverity',
                      'outputLabel',
                    ],
                  },
                },
              },
              required: [
                'summary',
                'evidenceSql',
                'keyFindings',
                'recommendedRules',
                'recommendedPlaybooks',
              ],
            },
            ...(candidateModel === 'gemini-4-hydrogen'
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
          },
        }),
      );

      const parsed = safeParseModelJson<{
        summary?: string;
        evidenceSql?: string;
        keyFindings?: string[];
        recommendedRules?: Array<{
          streamId?: string;
          targetLabel?: string;
          feedbackType?: string;
          visualCue?: string;
          actionGuidance?: string;
        }>;
        recommendedPlaybooks?: Array<{
          name?: string;
          description?: string;
          requiredSignals?: string[];
          matchMode?: string;
          escalateSeverity?: string;
          outputLabel?: string;
        }>;
      }>(synthRes.text, {});

      const allowedFeedbackTypes: LearnedRuleType[] = [
        'confirmed_pattern',
        'false_positive_suppression',
        'site_policy_rule',
      ];
      const insight: DbLearningInsight = {
        id: `ins-${Math.random().toString(36).slice(2, 8)}`,
        objective,
        summary:
          (typeof parsed.summary === 'string' && parsed.summary.trim()) ||
          'Completed SQLite database pattern audit across active cameras, incidents, and AI models.',
        evidenceSql:
          (typeof parsed.evidenceSql === 'string' && parsed.evidenceSql.trim()) ||
          baseQueries[0],
        keyFindings: Array.isArray(parsed.keyFindings)
          ? parsed.keyFindings.map(String).filter(Boolean).slice(0, 6)
          : [],
        queriesExecuted: preQueryResults.length + sqlObservations.length,
        recommendedRules: Array.isArray(parsed.recommendedRules)
          ? parsed.recommendedRules.slice(0, 4).map((r) => {
              const sid =
                typeof r.streamId === 'string' &&
                (r.streamId === 'all' || streams.some((s) => s.id === r.streamId))
                  ? r.streamId
                  : 'all';
              const fType = allowedFeedbackTypes.includes(r.feedbackType as LearnedRuleType)
                ? (r.feedbackType as LearnedRuleType)
                : 'site_policy_rule';
              return {
                streamId: sid,
                targetLabel: String(r.targetLabel || 'safety_violation').slice(0, 60),
                feedbackType: fType,
                visualCue: String(r.visualCue || 'Database-learned pattern').slice(0, 260),
                actionGuidance: String(
                  r.actionGuidance || 'Apply learned verification threshold during analysis.',
                ).slice(0, 320),
                applied: false,
              };
            })
          : [],
        recommendedPlaybooks: Array.isArray(parsed.recommendedPlaybooks)
          ? parsed.recommendedPlaybooks.slice(0, 3).map((pb) => ({
              name: String(pb.name || 'LLM Compound Escalation').slice(0, 100),
              description: String(
                pb.description || 'Compound escalation discovered via SQLite pattern mining.',
              ).slice(0, 240),
              requiredSignals: Array.isArray(pb.requiredSignals)
                ? pb.requiredSignals.map(String).filter(Boolean).slice(0, 6)
                : ['FIRE|SMOKE', 'person'],
              matchMode: pb.matchMode === 'any' ? 'any' : 'all',
              escalateSeverity:
                pb.escalateSeverity === 'warning' || pb.escalateSeverity === 'nominal'
                  ? pb.escalateSeverity
                  : 'alert',
              outputLabel: String(pb.outputLabel || 'LLM_COMPOUND_ALERT')
                .toUpperCase()
                .replace(/\s+/g, '_')
                .slice(0, 60),
              applied: false,
            }))
          : [],
        model: finalModel || exploreModel || 'gemini-4-hydrogen',
        createdAt: new Date().toISOString(),
      };

      dbLearningInsights = [insight, ...dbLearningInsights].slice(0, 25);
      savePersistedState();
      res.status(201).json(insight);
    } catch (err: unknown) {
      const info = extractGeminiError(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  app.post('/api/v1/database/learn/insights/:id/apply', (req, res) => {
    if (!guardExportAccess(req, res)) return;
    const idx = dbLearningInsights.findIndex((i) => i.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Database learning insight not found.' });
      return;
    }

    const insight = dbLearningInsights[idx];
    const kind = typeof req.body?.kind === 'string' ? req.body.kind : 'all';
    const targetIndex =
      typeof req.body?.index === 'number' ? Math.floor(req.body.index) : -1;

    let addedRules = 0;
    let addedPlaybooks = 0;

    const nextRules = insight.recommendedRules.map((rule, rIdx) => {
      const shouldApply =
        kind === 'all' || (kind === 'rule' && (targetIndex < 0 || targetIndex === rIdx));
      if (!shouldApply || rule.applied) return rule;
      const matchedStream = streams.find((s) => s.id === rule.streamId);
      const createdRule: LearnedSiteRule = {
        id: `lrn-${Math.random().toString(36).slice(2, 8)}`,
        streamId: rule.streamId || 'all',
        streamName:
          rule.streamId === 'all' ? 'All Cameras' : matchedStream?.name || rule.streamId,
        targetLabel: rule.targetLabel,
        feedbackType: rule.feedbackType,
        visualCue: rule.visualCue,
        actionGuidance: rule.actionGuidance,
        confidenceAdjustment:
          rule.feedbackType === 'false_positive_suppression' ? -0.15 : 0.1,
        hitCount: 1,
        active: true,
        createdAt: new Date().toISOString(),
      };
      learnedSiteMemory = [createdRule, ...learnedSiteMemory];
      addedRules++;
      return { ...rule, applied: true };
    });

    const nextPlaybooks = insight.recommendedPlaybooks.map((pb, pIdx) => {
      const shouldApply =
        kind === 'all' || (kind === 'playbook' && (targetIndex < 0 || targetIndex === pIdx));
      if (!shouldApply || pb.applied) return pb;
      const createdPb: SafetyPlaybook = {
        id: `pbk-${Math.random().toString(36).slice(2, 8)}`,
        name: pb.name,
        description: pb.description,
        requiredSignals: pb.requiredSignals,
        matchMode: pb.matchMode,
        escalateSeverity: pb.escalateSeverity,
        outputLabel: pb.outputLabel,
        autoNotifyEmail: false,
        enabled: true,
        triggerCount: 0,
        lastTriggeredAt: null,
        createdAt: new Date().toISOString(),
      };
      safetyPlaybooks = [createdPb, ...safetyPlaybooks];
      addedPlaybooks++;
      return { ...pb, applied: true };
    });

    dbLearningInsights[idx] = {
      ...insight,
      recommendedRules: nextRules,
      recommendedPlaybooks: nextPlaybooks,
    };
    savePersistedState();
    res.json({
      insight: dbLearningInsights[idx],
      addedRules,
      addedPlaybooks,
    });
  });

  app.delete('/api/v1/database/learn/insights/:id', (req, res) => {
    if (!guardExportAccess(req, res)) return;
    const before = dbLearningInsights.length;
    dbLearningInsights = dbLearningInsights.filter((i) => i.id !== req.params.id);
    if (dbLearningInsights.length === before) {
      res.status(404).json({ error: 'Database learning insight not found.' });
      return;
    }
    savePersistedState();
    res.json({ deleted: req.params.id });
  });

  app.post('/api/v1/database/llm-chat', async (req, res) => {
    if (!guardExportAccess(req, res)) return;
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) {
      res.status(400).json({ error: 'Message is required for LLM Database Analyst.' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is required for the LLM Database Analyst.',
      });
      return;
    }

    const startedAt = Date.now();
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const historyRaw = Array.isArray(req.body?.history) ? req.body.history : [];
      const historyContents: Content[] = historyRaw
        .slice(-6)
        .filter(
          (h: unknown): h is { role: 'user' | 'model'; text: string } =>
            Boolean(
              h &&
                typeof h === 'object' &&
                ((h as { role?: unknown }).role === 'user' ||
                  (h as { role?: unknown }).role === 'model') &&
                typeof (h as { text?: unknown }).text === 'string',
            ),
        )
        .map((h: { role: 'user' | 'model'; text: string }) => ({
          role: h.role,
          parts: [{ text: h.text.slice(0, 1500) }],
        }));

      const systemContext = `You are SentinelVision's LLM Database Analyst & Learning Advisor.
You have live read-only access to the SQLite 3 database (sentinelvision.db) via query_sentinel_sqlite.
ALWAYS verify facts by calling query_sentinel_sqlite before answering data questions.
Database Schema:
${SCHEMA_SQL}
Be concise, factual, cite table metrics accurately, and if the user asks how to prevent false positives or improve accuracy, give actionable advice.`;

      const chatContents: Content[] = [
        ...historyContents,
        { role: 'user', parts: [{ text: message.slice(0, 1200) }] },
      ];

      const sqlSteps: DatabaseLlmChatResult['sqlSteps'] = [];
      const snapshot = buildDatabaseSnapshot();
      let finalAnswer = '';
      let modelUsedFinal = 'gemini-4-hydrogen';

      for (let step = 0; step < 4; step++) {
        const { response, usedModel } = await generateContentWithRetry(
          ai,
          (candidateModel) => ({
            contents: chatContents,
            config: {
              systemInstruction: systemContext,
              tools: [{ functionDeclarations: [querySqliteDeclaration] }],
              ...(candidateModel === 'gemini-4-hydrogen'
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
            },
          }),
        );
        modelUsedFinal = usedModel;

        const prevContent = response.candidates?.[0]?.content;
        const calls = response.functionCalls;
        if (!calls || calls.length === 0 || !prevContent) {
          finalAnswer = (response.text || '').trim();
          break;
        }

        chatContents.push(prevContent);
        const toolParts: Array<{
          functionResponse: {
            id?: string;
            name: string;
            response: Record<string, unknown>;
          };
        }> = [];

        for (const call of calls.slice(0, 3)) {
          const sqlArg =
            typeof (call.args as Record<string, unknown> | undefined)?.sql === 'string'
              ? String((call.args as Record<string, unknown>).sql)
              : '';
          try {
            const qr = await executeReadOnlySql(sqlArg, snapshot);
            sqlSteps.push({
              sql: qr.sql,
              rowCount: qr.rowCount,
              executionMs: qr.executionMs,
            });
            toolParts.push({
              functionResponse: {
                id: call.id,
                name: call.name || 'query_sentinel_sqlite',
                response: {
                  columns: qr.columns,
                  rowCount: qr.rowCount,
                  rows: qr.rows.slice(0, 40),
                },
              },
            });
          } catch (err: unknown) {
            const errMsg = err instanceof Error ? err.message : 'SQL execution failed';
            sqlSteps.push({
              sql: sqlArg,
              rowCount: 0,
              executionMs: 0,
              error: errMsg,
            });
            toolParts.push({
              functionResponse: {
                id: call.id,
                name: call.name || 'query_sentinel_sqlite',
                response: { error: errMsg },
              },
            });
          }
        }
        chatContents.push({ role: 'user', parts: toolParts });
      }

      if (!finalAnswer) {
        finalAnswer =
          sqlSteps.length > 0
            ? `Executed ${sqlSteps.length} SQLite queries against sentinelvision.db.`
            : 'No answer generated.';
      }

      const payload: DatabaseLlmChatResult = {
        answer: finalAnswer,
        model: modelUsedFinal,
        durationMs: Date.now() - startedAt,
        sqlSteps,
      };
      res.json(payload);
    } catch (err: unknown) {
      const info = extractGeminiError(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  // AI Operations & Verification Agent (Server-Side Gemini Function Calling + Structured Audits)
  const buildVerificationChecks = async (includeRtspProbe: boolean): Promise<AgentVerificationCheck[]> => {
    const checks: AgentVerificationCheck[] = [];

    const activeCams = streams.filter((s) => s.enabled && s.status === 'active');
    const missingModuleCams = streams.filter(
      (s) => !s.aiModules.includes('accident') || !s.aiModules.includes('hse_ppe'),
    );
    checks.push({
      id: 'chk-cameras',
      domain: 'cameras',
      title: 'Camera Streams & AI Module Coverage',
      status: activeCams.length === 0 ? 'fail' : missingModuleCams.length > 0 ? 'warn' : 'pass',
      metric: `${activeCams.length}/${streams.length} active`,
      detail:
        missingModuleCams.length > 0
          ? `${missingModuleCams.length} camera(s) missing accident or HSE PPE modules (${missingModuleCams.map((c) => c.name).join(', ')}).`
          : 'All configured camera streams have active safety & accident modules assigned.',
    });

    if (includeRtspProbe) {
      const rtspCams = streams.filter((s) => s.sourceType === 'rtsp' || s.sourceType === 'nvr');
      if (rtspCams.length > 0) {
        const probeResults = await Promise.all(
          rtspCams.map(async (s) => {
            const targetRtsp = streamSecretRtspMap.get(s.id) || s.rtspUrl;
            const diag = await diagnoseRtspUrl(targetRtsp, 2000);
            const edge = edgeStreamStates.get(s.id);
            const edgeLive = Boolean(edge?.lastFrameAt && Date.now() - new Date(edge.lastFrameAt).getTime() < 15_000);
            return { s, diag, edgeLive };
          }),
        );
        const healthyRtsp = probeResults.filter((r) => r.diag.reachable || r.edgeLive).length;
        checks.push({
          id: 'chk-rtsp-probe',
          domain: 'cameras',
          title: 'Live RTSP / Edge Relay Reachability',
          status: healthyRtsp === rtspCams.length ? 'pass' : healthyRtsp > 0 ? 'warn' : 'fail',
          metric: `${healthyRtsp}/${rtspCams.length} reachable`,
          detail: probeResults
            .map((r) => `${r.s.name}: ${r.edgeLive ? 'Edge Relay Active' : r.diag.verdict}`)
            .join(' · '),
        });
      }
    }

    const unackedAccidents = events.filter((e) => e.category === 'accident' && !e.acknowledged);
    const accidentPolicyOk = aiPolicy.accidentAlertEnabled !== false;
    checks.push({
      id: 'chk-accidents',
      domain: 'safety',
      title: 'Accident Detection & Moving Alert Readiness',
      status: !accidentPolicyOk ? 'fail' : unackedAccidents.length > 0 ? 'warn' : 'pass',
      metric: `${unackedAccidents.length} unacked`,
      detail: !accidentPolicyOk
        ? 'Accident & Collision Moving Alerts are disabled in AI Policy.'
        : unackedAccidents.length > 0
        ? `${unackedAccidents.length} active unacknowledged accident alert(s) on dashboard ticker.`
        : 'Accident detection active with 0 unresolved moving alerts.',
    });

    const audioEnabled = aiPolicy.audioAlerts?.masterEnabled !== false;
    const enabledZones = zones.filter((z) => z.enabled);
    checks.push({
      id: 'chk-policy-zones',
      domain: 'policy',
      title: 'AI Safety Policy, Audio Sirens & ROI Zones',
      status: !audioEnabled || enabledZones.length === 0 ? 'warn' : 'pass',
      metric: `${enabledZones.length} active zones`,
      detail: `PPE (Hardhat=${aiPolicy.requireHardhat}, Vest=${aiPolicy.requireVest}), Smoking=${aiPolicy.smokingAlertEnabled}, Master Audio=${audioEnabled ? 'ON' : 'MUTED'}.`,
    });

    const anprEnabled = aiPolicy.plateReaderEnabled !== false;
    const blockedPlateReads = plateLog.filter((p) => p.status === 'blocked');
    checks.push({
      id: 'chk-anpr-attendance',
      domain: 'anpr',
      title: 'ANPR Plate Registry & Face Attendance',
      status: !anprEnabled ? 'warn' : blockedPlateReads.length > 0 ? 'warn' : 'pass',
      metric: `${registeredPlates.length} plates · ${roster.length} faces`,
      detail: `${plateLog.length} ANPR reads (${blockedPlateReads.length} blocked) and ${attendanceLog.length} attendance check-ins logged.`,
    });

    let sqliteBytes = 0;
    let sqliteOk = false;
    try {
      const buf = await buildSqliteDatabaseBuffer(buildDatabaseSnapshot());
      sqliteBytes = buf.byteLength;
      sqliteOk = buf.subarray(0, 15).toString('utf8') === 'SQLite format 3';
    } catch {
      sqliteOk = false;
    }

    checks.push({
      id: 'chk-database-admin',
      domain: 'database',
      title: 'Portable SQLite Database & Administrator Control',
      status: !sqliteOk ? 'fail' : dbAdmins.length === 0 ? 'warn' : 'pass',
      metric: sqliteOk ? `${Math.round(sqliteBytes / 1024)} KB SQLite` : 'Build Error',
      detail:
        dbAdmins.length === 0
          ? 'SQLite 3 export verified, but no Database Administrator account is configured yet.'
          : `${dbAdmins.filter((a) => a.active).length} active administrator(s) configured (export lock: ${requireAdminForExport ? 'ON' : 'OFF'}).`,
    });

    return checks;
  };

  app.post('/api/v1/agent/verify', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Add your key in Settings > Secrets to run the AI Verification Agent.',
      });
      return;
    }

    const t0 = Date.now();
    const includeRtspProbe = Boolean(req.body?.includeRtspProbe);
    const checks = await buildVerificationChecks(includeRtspProbe);

    const passCount = checks.filter((c) => c.status === 'pass').length;
    const failCount = checks.filter((c) => c.status === 'fail').length;
    const warnCount = checks.filter((c) => c.status === 'warn').length;
    const readinessScore = Math.max(
      0,
      Math.min(100, Math.round(((passCount + warnCount * 0.5) / Math.max(1, checks.length)) * 100)),
    );

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const prompt = `You are the SentinelVision AI Operations & Verification Agent.
Analyze these live verification telemetry results and generate an accurate operational assessment and executable enhancement recommendations:
${JSON.stringify({ checks, readinessScore, failCount, warnCount }, null, 2)}

Allowed actionType values for enhancements (only suggest actions that are genuinely needed based on the telemetry above):
- "enable_accident_alerts": enable accident detection if disabled
- "enable_all_camera_modules": attach missing accident/hse_ppe/anpr modules to cameras
- "enable_master_audio": unmute master audio alert sirens if muted
- "enable_plate_reader": enable ANPR plate reader if disabled
- "compact_database": compact & flush persisted database state
- "acknowledge_all_accidents": acknowledge unacknowledged accident alerts if any exist

Keep executiveSummary concise (2 sentences) and grounded strictly in the telemetry above.`;

      const { response, usedModel } = await generateContentWithRetry(ai, (candidateModel) => ({
        contents: prompt,
        config: {
          ...(candidateModel === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              overallStatus: {
                type: Type.STRING,
                description: 'Must be "verified", "attention", or "critical".',
              },
              executiveSummary: { type: Type.STRING },
              enhancements: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    impact: { type: Type.STRING },
                    rationale: { type: Type.STRING },
                    actionType: { type: Type.STRING },
                  },
                  required: ['title', 'impact', 'rationale', 'actionType'],
                },
              },
            },
            required: ['overallStatus', 'executiveSummary', 'enhancements'],
          },
        },
      }));

      const parsed = safeParseModelJson<{
        overallStatus?: string;
        executiveSummary?: string;
        enhancements?: Array<{
          title: string;
          impact: string;
          rationale: string;
          actionType: string;
        }>;
      }>(response.text, {});

      const validActions = new Set<AgentEnhancementAction['actionType']>([
        'enable_accident_alerts',
        'enable_all_camera_modules',
        'enable_master_audio',
        'enable_plate_reader',
        'compact_database',
        'acknowledge_all_accidents',
      ]);

      const enhancements: AgentEnhancementAction[] = (parsed.enhancements ?? [])
        .filter((e) => validActions.has(e.actionType as AgentEnhancementAction['actionType']))
        .slice(0, 6)
        .map((e, idx) => ({
          id: `enh-${idx}-${Date.now().toString(36)}`,
          title: e.title,
          impact: e.impact === 'high' || e.impact === 'low' ? e.impact : 'medium',
          rationale: e.rationale,
          actionType: e.actionType as AgentEnhancementAction['actionType'],
          applied: false,
        }));

      const overallStatus =
        parsed.overallStatus === 'critical' || parsed.overallStatus === 'verified'
          ? parsed.overallStatus
          : failCount > 0
          ? 'critical'
          : warnCount > 0
          ? 'attention'
          : 'verified';

      res.json({
        checkedAt: new Date().toISOString(),
        model: usedModel,
        durationMs: Date.now() - t0,
        overallStatus,
        readinessScore,
        executiveSummary: parsed.executiveSummary || 'Verification completed.',
        checks,
        enhancements,
      });
    } catch (err: unknown) {
      const info = extractGeminiError(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  app.post('/api/v1/agent/apply-enhancement', (req, res) => {
    const actionType = String(req.body?.actionType || '');
    let summary = '';

    switch (actionType) {
      case 'enable_accident_alerts':
        aiPolicy = { ...aiPolicy, accidentAlertEnabled: true };
        summary = 'Enabled global Accident & Collision Moving Alerts in AI Policy.';
        break;
      case 'enable_all_camera_modules':
        streams = streams.map((s) => {
          const next = Array.from(new Set<AiModule>([...s.aiModules, 'motion', 'hse_ppe', 'accident']));
          return { ...s, aiModules: next };
        });
        summary = `Synchronized motion, HSE PPE, and accident modules across ${streams.length} cameras.`;
        break;
      case 'enable_master_audio':
        aiPolicy = {
          ...aiPolicy,
          audioAlerts: {
            ...(aiPolicy.audioAlerts ?? DEFAULT_AUDIO_ALERTS),
            masterEnabled: true,
          },
        };
        summary = 'Enabled Master Audio Alert Sirens in AI Policy.';
        break;
      case 'enable_plate_reader':
        aiPolicy = { ...aiPolicy, plateReaderEnabled: true };
        summary = 'Enabled ANPR Car License Plate Reader in AI Policy.';
        break;
      case 'compact_database':
        events = events.slice(0, 500);
        attendanceLog = attendanceLog.slice(0, 500);
        plateLog = plateLog.slice(0, 500);
        summary = 'Compacted and flushed persisted SentinelVision database snapshot.';
        break;
      case 'acknowledge_all_accidents': {
        let ackCount = 0;
        const nowIso = new Date().toISOString();
        events = events.map((e) => {
          if (e.category === 'accident' && !e.acknowledged) {
            ackCount++;
            return { ...e, acknowledged: true, acknowledgedBy: 'AI Verification Agent', acknowledgedAt: nowIso };
          }
          return e;
        });
        summary = `Acknowledged ${ackCount} active accident alert(s).`;
        break;
      }
      default:
        res.status(400).json({ error: `Unsupported enhancement action: ${actionType}` });
        return;
    }

    savePersistedState();
    res.json({ ok: true, actionType, summary });
  });

  app.post('/api/v1/agent/verify-incident/:id', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Add your key in Settings > Secrets.',
      });
      return;
    }

    const evt = events.find((e) => e.id === req.params.id);
    if (!evt) {
      res.status(404).json({ error: 'Incident not found.' });
      return;
    }

    const cam = streams.find((s) => s.id === evt.streamId);
    const camZones = zones.filter((z) => z.streamId === evt.streamId && z.enabled);

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const { response, usedModel } = await generateContentWithRetry(ai, (candidateModel) => ({
        contents: `Audit this SentinelVision incident against the camera configuration, active ROI zones, and global AI Policy:
Incident: ${JSON.stringify(evt)}
Camera: ${JSON.stringify(cam ?? { id: evt.streamId, name: evt.streamName })}
Active Zones: ${JSON.stringify(camZones)}
AI Policy: ${JSON.stringify({
          motionSensitivity: aiPolicy.motionSensitivity,
          requireHardhat: aiPolicy.requireHardhat,
          requireVest: aiPolicy.requireVest,
          smokingAlertEnabled: aiPolicy.smokingAlertEnabled,
          accidentAlertEnabled: aiPolicy.accidentAlertEnabled !== false,
          plateReaderEnabled: aiPolicy.plateReaderEnabled !== false,
        })}

Determine whether this incident is a confirmed_alert, needs_operator_review, or resolved_or_low_risk.`,
        config: {
          ...(candidateModel === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              verdict: { type: Type.STRING },
              confidenceAssessment: { type: Type.STRING },
              rationale: { type: Type.STRING },
              recommendedAction: { type: Type.STRING },
            },
            required: ['verdict', 'confidenceAssessment', 'rationale', 'recommendedAction'],
          },
        },
      }));

      const parsed = safeParseModelJson<Partial<AgentIncidentAudit>>(response.text, {});
      const verdict =
        parsed.verdict === 'confirmed_alert' ||
        parsed.verdict === 'resolved_or_low_risk'
          ? parsed.verdict
          : 'needs_operator_review';

      res.json({
        incidentId: evt.id,
        auditedAt: new Date().toISOString(),
        model: usedModel,
        verdict,
        confidenceAssessment: parsed.confidenceAssessment || `${Math.round(evt.confidence * 100)}% raw detector confidence`,
        rationale: parsed.rationale || 'Incident checked against camera threshold and ROI rules.',
        recommendedAction: parsed.recommendedAction || 'Review camera feed and acknowledge once resolved.',
      });
    } catch (err: unknown) {
      const info = extractGeminiError(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  app.post('/api/v1/agent/run', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Add your key in Settings > Secrets to run the AI Agent.',
      });
      return;
    }

    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt) {
      res.status(400).json({ error: 'Agent instruction prompt is required.' });
      return;
    }

    const t0 = Date.now();
    const steps: AgentToolStep[] = [];
    let mutatedState = false;

    const agentTools: FunctionDeclaration[] = [
      {
        name: 'inspect_system_state',
        description: 'Inspect live SentinelVision streams, zones, unacknowledged accidents, recent incidents, ANPR plates, face roster, AI policy, and database admin configuration.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            focus: {
              type: Type.STRING,
              description: 'Optional focus domain: all, cameras, accidents, anpr, policy, database.',
            },
          },
        },
      },
      {
        name: 'verify_rtsp_cameras',
        description: 'Run TCP/RTSP connectivity diagnostics on registered RTSP/NVR cameras.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            timeoutMs: {
              type: Type.NUMBER,
              description: 'TCP timeout in milliseconds (500 to 5000).',
            },
          },
        },
      },
      {
        name: 'verify_database_integrity',
        description: 'Verify SQLite 3 database export generation, check table counts, and confirm administrator protection status.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            compactState: {
              type: Type.BOOLEAN,
              description: 'If true, flushes and compacts the persisted state file.',
            },
          },
        },
      },
      {
        name: 'apply_policy_enhancement',
        description: 'Update AI Policy flags including HSE PPE (requireHardhat, requireVest, requireGloves, requireSafetyShoes, requireMask, requireEarProtection, requireSafetyGlasses), fireSmokeAlertEnabled, accidentAlertEnabled, plateReaderEnabled, smokingAlertEnabled, or masterAudioEnabled.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            fireSmokeAlertEnabled: { type: Type.BOOLEAN },
            accidentAlertEnabled: { type: Type.BOOLEAN },
            plateReaderEnabled: { type: Type.BOOLEAN },
            smokingAlertEnabled: { type: Type.BOOLEAN },
            requireHardhat: { type: Type.BOOLEAN },
            requireVest: { type: Type.BOOLEAN },
            requireGloves: { type: Type.BOOLEAN },
            requireSafetyShoes: { type: Type.BOOLEAN },
            requireMask: { type: Type.BOOLEAN },
            requireEarProtection: { type: Type.BOOLEAN },
            requireSafetyGlasses: { type: Type.BOOLEAN },
            masterAudioEnabled: { type: Type.BOOLEAN },
          },
        },
      },
      {
        name: 'enable_camera_ai_modules',
        description: 'Enable specific AI modules (motion, hse_ppe, smoking, fire_smoke, face_attendance, anpr, accident) on all active cameras.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            modules: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'List of AI module IDs to ensure are enabled across cameras.',
            },
          },
          required: ['modules'],
        },
      },
      {
        name: 'acknowledge_accident_alert',
        description: 'Acknowledge a specific unacknowledged accident event by eventId, or acknowledge all unacknowledged accidents when eventId is "all".',
        parameters: {
          type: Type.OBJECT,
          properties: {
            eventId: {
              type: Type.STRING,
              description: 'The accident event ID or "all".',
            },
          },
          required: ['eventId'],
        },
      },
    ];

    const executeTool = async (
      name: string,
      args: Record<string, unknown>,
    ): Promise<Record<string, unknown>> => {
      const s0 = Date.now();
      try {
        let result: Record<string, unknown>;
        let summary = '';

        switch (name) {
          case 'inspect_system_state': {
            const unackedAcc = events.filter((e) => e.category === 'accident' && !e.acknowledged);
            result = {
              streams: streams.map((s) => ({
                id: s.id,
                name: s.name,
                sourceType: s.sourceType,
                status: s.status,
                enabled: s.enabled,
                aiModules: s.aiModules,
                confidenceThreshold: s.confidenceThreshold,
              })),
              zonesCount: zones.length,
              totalEvents: events.length,
              unacknowledgedAccidents: unackedAcc.map((a) => ({
                id: a.id,
                label: a.label,
                streamName: a.streamName,
                timestamp: a.timestamp,
                summary: a.summary,
              })),
              recentEvents: events.slice(0, 8).map((e) => ({
                id: e.id,
                category: e.category,
                severity: e.severity,
                label: e.label,
                streamName: e.streamName,
                acknowledged: Boolean(e.acknowledged),
              })),
              registeredPlatesCount: registeredPlates.length,
              plateReadsCount: plateLog.length,
              rosterCount: roster.length,
              aiPolicy: {
                motionSensitivity: aiPolicy.motionSensitivity,
                requireHardhat: aiPolicy.requireHardhat,
                requireVest: aiPolicy.requireVest,
                requireGloves: aiPolicy.requireGloves,
                requireSafetyShoes: aiPolicy.requireSafetyShoes !== false,
                requireMask: aiPolicy.requireMask,
                requireEarProtection: Boolean(aiPolicy.requireEarProtection),
                requireSafetyGlasses: aiPolicy.requireSafetyGlasses !== false,
                workPermitCategory: aiPolicy.workPermitCategory ?? 'cold_work',
                activeMissionId: aiPolicy.activeMissionId ?? 'cold-mechanical',
                smokingAlertEnabled: aiPolicy.smokingAlertEnabled,
                faceAttendanceEnabled: aiPolicy.faceAttendanceEnabled,
                plateReaderEnabled: aiPolicy.plateReaderEnabled !== false,
                accidentAlertEnabled: aiPolicy.accidentAlertEnabled !== false,
                masterAudioEnabled: aiPolicy.audioAlerts?.masterEnabled !== false,
              },
              databaseAdmins: dbAdmins.length,
              requireAdminForExport,
            };
            summary = `Inspected ${streams.length} cameras, ${events.length} events (${unackedAcc.length} unacked accidents), and ${dbAdmins.length} DB admins.`;
            break;
          }
          case 'verify_rtsp_cameras': {
            const timeoutMs = Math.max(500, Math.min(5000, Number(args.timeoutMs) || 2000));
            const rtspCams = streams.filter((s) => s.sourceType === 'rtsp' || s.sourceType === 'nvr');
            const probes = await Promise.all(
              rtspCams.map(async (s) => {
                const target = streamSecretRtspMap.get(s.id) || s.rtspUrl;
                const diag = await diagnoseRtspUrl(target, timeoutMs);
                return { streamId: s.id, name: s.name, verdict: diag.verdict, reachable: diag.reachable, latencyMs: diag.totalLatencyMs };
              }),
            );
            result = { testedCount: rtspCams.length, probes };
            summary = `Probed ${rtspCams.length} RTSP/NVR camera(s).`;
            break;
          }
          case 'verify_database_integrity': {
            const snap = buildDatabaseSnapshot();
            const buf = await buildSqliteDatabaseBuffer(snap);
            const validHeader = buf.subarray(0, 15).toString('utf8') === 'SQLite format 3';
            if (args.compactState === true) {
              savePersistedState();
              mutatedState = true;
            }
            result = {
              sqliteHeaderValid: validHeader,
              sqliteBytes: buf.byteLength,
              counts: snap.counts,
              hasAdmins: dbAdmins.length > 0,
              requireAdminForExport,
            };
            summary = `Verified SQLite 3 binary (${Math.round(buf.byteLength / 1024)} KB, header=${validHeader}).`;
            break;
          }
          case 'apply_policy_enhancement': {
            const updatedFields: string[] = [];
            if (typeof args.fireSmokeAlertEnabled === 'boolean') {
              aiPolicy.fireSmokeAlertEnabled = args.fireSmokeAlertEnabled;
              updatedFields.push(`fireSmokeAlertEnabled=${args.fireSmokeAlertEnabled}`);
            }
            if (typeof args.accidentAlertEnabled === 'boolean') {
              aiPolicy.accidentAlertEnabled = args.accidentAlertEnabled;
              updatedFields.push(`accidentAlertEnabled=${args.accidentAlertEnabled}`);
            }
            if (typeof args.plateReaderEnabled === 'boolean') {
              aiPolicy.plateReaderEnabled = args.plateReaderEnabled;
              updatedFields.push(`plateReaderEnabled=${args.plateReaderEnabled}`);
            }
            if (typeof args.smokingAlertEnabled === 'boolean') {
              aiPolicy.smokingAlertEnabled = args.smokingAlertEnabled;
              updatedFields.push(`smokingAlertEnabled=${args.smokingAlertEnabled}`);
            }
            if (typeof args.requireHardhat === 'boolean') {
              aiPolicy.requireHardhat = args.requireHardhat;
              updatedFields.push(`requireHardhat=${args.requireHardhat}`);
            }
            if (typeof args.requireVest === 'boolean') {
              aiPolicy.requireVest = args.requireVest;
              updatedFields.push(`requireVest=${args.requireVest}`);
            }
            if (typeof args.requireGloves === 'boolean') {
              aiPolicy.requireGloves = args.requireGloves;
              updatedFields.push(`requireGloves=${args.requireGloves}`);
            }
            if (typeof args.requireSafetyShoes === 'boolean') {
              aiPolicy.requireSafetyShoes = args.requireSafetyShoes;
              updatedFields.push(`requireSafetyShoes=${args.requireSafetyShoes}`);
            }
            if (typeof args.requireMask === 'boolean') {
              aiPolicy.requireMask = args.requireMask;
              updatedFields.push(`requireMask=${args.requireMask}`);
            }
            if (typeof args.requireEarProtection === 'boolean') {
              aiPolicy.requireEarProtection = args.requireEarProtection;
              updatedFields.push(`requireEarProtection=${args.requireEarProtection}`);
            }
            if (typeof args.requireSafetyGlasses === 'boolean') {
              aiPolicy.requireSafetyGlasses = args.requireSafetyGlasses;
              updatedFields.push(`requireSafetyGlasses=${args.requireSafetyGlasses}`);
            }
            if (typeof args.masterAudioEnabled === 'boolean') {
              aiPolicy.audioAlerts = {
                ...(aiPolicy.audioAlerts ?? DEFAULT_AUDIO_ALERTS),
                masterEnabled: args.masterAudioEnabled,
              };
              updatedFields.push(`masterAudioEnabled=${args.masterAudioEnabled}`);
            }
            savePersistedState();
            mutatedState = true;
            result = { updatedFields, aiPolicy };
            summary = `Updated AI Policy: ${updatedFields.join(', ') || 'no changes'}.`;
            break;
          }
          case 'enable_camera_ai_modules': {
            const allowed: AiModule[] = ['motion', 'hse_ppe', 'smoking', 'fire_smoke', 'face_attendance', 'anpr', 'accident'];
            const requested = Array.isArray(args.modules)
              ? args.modules.filter((m): m is AiModule => typeof m === 'string' && allowed.includes(m as AiModule))
              : [];
            if (requested.length > 0) {
              streams = streams.map((s) => ({
                ...s,
                aiModules: Array.from(new Set<AiModule>([...s.aiModules, ...requested])),
              }));
              savePersistedState();
              mutatedState = true;
            }
            result = { updatedCameras: streams.length, addedModules: requested };
            summary = `Enabled [${requested.join(', ')}] across ${streams.length} camera(s).`;
            break;
          }
          case 'acknowledge_accident_alert': {
            const eventId = String(args.eventId || '');
            const nowIso = new Date().toISOString();
            let ackCount = 0;
            events = events.map((e) => {
              if (e.category === 'accident' && !e.acknowledged && (eventId === 'all' || e.id === eventId)) {
                ackCount++;
                return { ...e, acknowledged: true, acknowledgedBy: 'AI Verification Agent', acknowledgedAt: nowIso };
              }
              return e;
            });
            if (ackCount > 0) {
              savePersistedState();
              mutatedState = true;
            }
            result = { acknowledgedCount: ackCount, target: eventId };
            summary = `Acknowledged ${ackCount} accident alert(s).`;
            break;
          }
          default:
            result = { error: `Unknown tool: ${name}` };
            summary = `Unknown tool ${name}`;
        }

        steps.push({
          step: steps.length + 1,
          toolName: name,
          args,
          status: 'ok',
          durationMs: Date.now() - s0,
          summary,
        });
        return result;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Tool execution failed';
        steps.push({
          step: steps.length + 1,
          toolName: name,
          args,
          status: 'error',
          durationMs: Date.now() - s0,
          summary: msg,
        });
        return { error: msg };
      }
    };

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const contents: Content[] = [
        {
          role: 'user',
          parts: [{ text: prompt }],
        },
      ];

      let finalAnswer = '';
      let activeModel = 'gemini-4-hydrogen';
      const tools = [{ functionDeclarations: agentTools }];
      const systemInstruction =
        'You are the SentinelVision AI Verification & Operations Agent. Always call inspect_system_state first before making claims about cameras, accidents, ANPR plates, AI policy, or database state. Use your tools to verify real telemetry and apply requested enhancements cleanly, then summarize verified findings and any actions taken in clear operational prose.';

      for (let turn = 0; turn < 6; turn++) {
        const { response, usedModel } = await generateContentWithRetry(ai, (candidateModel) => ({
          contents,
          config: {
            systemInstruction,
            ...(candidateModel === 'gemini-4-hydrogen'
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH } }
              : {}),
            tools,
          },
        }));
        activeModel = usedModel;

        const candidateContent = response.candidates?.[0]?.content;
        const calls = response.functionCalls;

        if (!calls || calls.length === 0) {
          finalAnswer = (response.text ?? '').trim();
          break;
        }

        if (candidateContent) {
          contents.push(candidateContent);
        }

        const responseParts = [];
        for (const call of calls) {
          const callName = call.name ?? '';
          const callArgs = (call.args && typeof call.args === 'object' ? call.args : {}) as Record<string, unknown>;
          const toolResult = await executeTool(callName, callArgs);
          responseParts.push({
            functionResponse: {
              id: call.id,
              name: callName,
              response: { result: toolResult },
            },
          });
        }

        contents.push({
          role: 'user',
          parts: responseParts,
        });
      }

      if (!finalAnswer) {
        const { response: summaryResp, usedModel } = await generateContentWithRetry(
          ai,
          (candidateModel) => ({
            contents,
            config: {
              systemInstruction,
              ...(candidateModel === 'gemini-4-hydrogen'
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
            },
          }),
        );
        activeModel = usedModel;
        finalAnswer = (summaryResp.text ?? 'Completed verification tool sequence.').trim();
      }

      res.json({
        ranAt: new Date().toISOString(),
        model: activeModel,
        durationMs: Date.now() - t0,
        answer: finalAnswer || 'Agent execution completed.',
        steps,
        mutatedState,
      });
    } catch (err: unknown) {
      const info = extractGeminiError(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  // Guarantee all /api/* 404s and body-parser errors return JSON instead of HTML
  app.all('/api/*', (req, res) => {
    res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.path}` });
  });

  app.use(
    '/api',
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      const status =
        typeof (err as { status?: number })?.status === 'number'
          ? (err as { status: number }).status
          : 500;
      const message = err instanceof Error ? err.message : 'Unexpected server error';
      res.status(status).json({ error: message });
    },
  );

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const assetsImgDir = path.resolve(process.cwd(), 'src/assets/images');
    if (fs.existsSync(assetsImgDir)) {
      app.use('/src/assets/images', express.static(assetsImgDir));
    }
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SentinelVision server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer();

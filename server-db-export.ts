import path from 'path';
import initSqlJs from 'sql.js';
import type {
  AiModelProfile,
  AiPolicyConfig,
  AttendanceRecord,
  CameraStream,
  DbAdministrator,
  DbLearningInsight,
  DetectionEvent,
  LearnedSiteRule,
  PlateReadRecord,
  RegisteredPlate,
  RoiZone,
  RosterPerson,
  SafetyPlaybook,
  SavedCameraView,
} from './src/types.ts';

export interface DatabaseSnapshot {
  schemaVersion: string;
  application: string;
  exportedAt: string;
  platforms: string[];
  counts: {
    streams: number;
    zones: number;
    events: number;
    roster: number;
    attendanceLog: number;
    registeredPlates: number;
    plateLog: number;
    savedViews: number;
    administrators: number;
    aiModelProfiles: number;
    learnedSiteMemory: number;
    safetyPlaybooks: number;
    dbLearningInsights: number;
  };
  data: {
    aiPolicy: AiPolicyConfig;
    streams: CameraStream[];
    zones: RoiZone[];
    events: DetectionEvent[];
    roster: RosterPerson[];
    attendanceLog: AttendanceRecord[];
    registeredPlates: RegisteredPlate[];
    plateLog: PlateReadRecord[];
    savedViews: SavedCameraView[];
    administrators: DbAdministrator[];
    aiModelProfiles: AiModelProfile[];
    learnedSiteMemory: LearnedSiteRule[];
    safetyPlaybooks: SafetyPlaybook[];
    dbLearningInsights: DbLearningInsight[];
  };
}

let sqlJsPromise: ReturnType<typeof initSqlJs> | null = null;

export function getSqlJs() {
  if (!sqlJsPromise) {
    sqlJsPromise = initSqlJs({
      locateFile: (file: string) =>
        path.resolve(process.cwd(), 'node_modules', 'sql.js', 'dist', file),
    });
  }
  return sqlJsPromise;
}

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS db_metadata (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_policy (
  id TEXT PRIMARY KEY,
  motion_sensitivity REAL NOT NULL,
  capture_delay_seconds INTEGER NOT NULL DEFAULT 3,
  flag_cooldown_seconds INTEGER NOT NULL DEFAULT 8,
  require_hardhat INTEGER NOT NULL,
  require_vest INTEGER NOT NULL,
  require_mask INTEGER NOT NULL,
  require_gloves INTEGER NOT NULL,
  smoking_alert_enabled INTEGER NOT NULL,
  fire_smoke_alert_enabled INTEGER NOT NULL DEFAULT 1,
  fire_alert_recipient_email TEXT NOT NULL DEFAULT 'aabdelfattah@asec-engineering.com',
  face_attendance_enabled INTEGER NOT NULL,
  plate_reader_enabled INTEGER NOT NULL,
  accident_alert_enabled INTEGER NOT NULL,
  auto_log_violations INTEGER NOT NULL,
  audio_alerts_json TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS streams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  location TEXT NOT NULL,
  rtsp_url TEXT NOT NULL,
  source_type TEXT NOT NULL,
  image_url TEXT,
  fps INTEGER NOT NULL,
  resolution TEXT NOT NULL,
  model_profile TEXT NOT NULL,
  confidence_threshold REAL NOT NULL,
  enabled INTEGER NOT NULL,
  target_classes_json TEXT NOT NULL,
  ai_modules_json TEXT NOT NULL,
  status TEXT NOT NULL,
  nvr_vendor TEXT,
  nvr_host TEXT,
  nvr_port INTEGER,
  nvr_channel INTEGER,
  nvr_username TEXT,
  has_credentials INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS zones (
  id TEXT PRIMARY KEY,
  stream_id TEXT NOT NULL,
  name TEXT NOT NULL,
  severity TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  points_json TEXT NOT NULL,
  classes_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  timestamp TEXT NOT NULL,
  stream_id TEXT NOT NULL,
  stream_name TEXT NOT NULL,
  label TEXT NOT NULL,
  confidence REAL NOT NULL,
  severity TEXT NOT NULL,
  category TEXT NOT NULL,
  zone_name TEXT,
  summary TEXT,
  source TEXT NOT NULL,
  bbox_json TEXT NOT NULL,
  acknowledged INTEGER NOT NULL DEFAULT 0,
  acknowledged_by TEXT,
  acknowledged_at TEXT
);

CREATE TABLE IF NOT EXISTS roster (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
  name TEXT NOT NULL,
  department TEXT NOT NULL,
  role TEXT NOT NULL,
  status TEXT NOT NULL,
  photo_base64 TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attendance_log (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  name TEXT NOT NULL,
  department TEXT NOT NULL,
  stream_id TEXT NOT NULL,
  stream_name TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  confidence REAL NOT NULL,
  status TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS registered_plates (
  id TEXT PRIMARY KEY,
  plate_number TEXT NOT NULL,
  normalized_plate TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  vehicle_model TEXT NOT NULL,
  department TEXT NOT NULL,
  status TEXT NOT NULL,
  region TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS plate_log (
  id TEXT PRIMARY KEY,
  plate_number TEXT NOT NULL,
  normalized_plate TEXT NOT NULL,
  vehicle_type TEXT NOT NULL,
  vehicle_color TEXT,
  region TEXT,
  confidence REAL NOT NULL,
  stream_id TEXT NOT NULL,
  stream_name TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  status TEXT NOT NULL,
  matched_owner TEXT,
  matched_vehicle_model TEXT,
  bbox_json TEXT
);

CREATE TABLE IF NOT EXISTS saved_views (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  layout TEXT NOT NULL,
  stream_ids_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS db_administrators (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL,
  permissions_json TEXT NOT NULL,
  active INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS ai_model_profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  family TEXT NOT NULL,
  source_format TEXT NOT NULL,
  version TEXT NOT NULL,
  installed INTEGER NOT NULL,
  active_in_ensemble INTEGER NOT NULL,
  classes_json TEXT NOT NULL,
  default_confidence REAL NOT NULL,
  prompt_guidance TEXT NOT NULL,
  false_positive_guardrails TEXT NOT NULL,
  learned_from TEXT NOT NULL,
  installed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS learned_site_memory (
  id TEXT PRIMARY KEY,
  stream_id TEXT NOT NULL,
  stream_name TEXT NOT NULL,
  target_label TEXT NOT NULL,
  feedback_type TEXT NOT NULL,
  visual_cue TEXT NOT NULL,
  action_guidance TEXT NOT NULL,
  confidence_adjustment REAL NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS safety_playbooks (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  required_signals_json TEXT NOT NULL,
  match_mode TEXT NOT NULL,
  escalate_severity TEXT NOT NULL,
  output_label TEXT NOT NULL,
  auto_notify_email INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  trigger_count INTEGER NOT NULL DEFAULT 0,
  last_triggered_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS db_learning_insights (
  id TEXT PRIMARY KEY,
  objective TEXT NOT NULL,
  summary TEXT NOT NULL,
  evidence_sql TEXT NOT NULL,
  key_findings_json TEXT NOT NULL,
  queries_executed INTEGER NOT NULL DEFAULT 0,
  recommended_rules_json TEXT NOT NULL,
  recommended_playbooks_json TEXT NOT NULL,
  model TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_events_timestamp ON events(timestamp);
CREATE INDEX IF NOT EXISTS idx_events_stream ON events(stream_id);
CREATE INDEX IF NOT EXISTS idx_attendance_ts ON attendance_log(timestamp);
CREATE INDEX IF NOT EXISTS idx_plates_norm ON registered_plates(normalized_plate);
CREATE INDEX IF NOT EXISTS idx_plate_log_ts ON plate_log(timestamp);
CREATE INDEX IF NOT EXISTS idx_admins_email ON db_administrators(email);
CREATE INDEX IF NOT EXISTS idx_learning_stream ON learned_site_memory(stream_id);
CREATE INDEX IF NOT EXISTS idx_llm_insights_ts ON db_learning_insights(created_at);
`;

export function populateSqliteDatabase(
  db: InstanceType<Awaited<ReturnType<typeof getSqlJs>>['Database']>,
  snapshot: DatabaseSnapshot,
): void {
  db.run(SCHEMA_SQL);

  const metaStmt = db.prepare(
    'INSERT OR REPLACE INTO db_metadata (key, value) VALUES (?, ?)',
  );
  metaStmt.run(['schema_version', snapshot.schemaVersion]);
  metaStmt.run(['application', snapshot.application]);
  metaStmt.run(['exported_at', snapshot.exportedAt]);
  metaStmt.run(['platforms', snapshot.platforms.join(', ')]);
  metaStmt.free();

  const p = snapshot.data.aiPolicy;
  db.run('DELETE FROM ai_policy');
  const policyStmt = db.prepare(
    `INSERT INTO ai_policy (
      id, motion_sensitivity, capture_delay_seconds, flag_cooldown_seconds,
      require_hardhat, require_vest, require_mask,
      require_gloves, smoking_alert_enabled, fire_smoke_alert_enabled,
      fire_alert_recipient_email, face_attendance_enabled,
      plate_reader_enabled, accident_alert_enabled, auto_log_violations, audio_alerts_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  policyStmt.run([
    'global',
    p.motionSensitivity,
    p.captureDelaySeconds ?? 3,
    p.flagCooldownSeconds ?? 8,
    p.requireHardhat ? 1 : 0,
    p.requireVest ? 1 : 0,
    p.requireMask ? 1 : 0,
    p.requireGloves ? 1 : 0,
    p.smokingAlertEnabled ? 1 : 0,
    p.fireSmokeAlertEnabled !== false ? 1 : 0,
    p.fireAlertRecipientEmail || 'aabdelfattah@asec-engineering.com',
    p.faceAttendanceEnabled ? 1 : 0,
    p.plateReaderEnabled !== false ? 1 : 0,
    p.accidentAlertEnabled !== false ? 1 : 0,
    p.autoLogViolations ? 1 : 0,
    p.audioAlerts ? JSON.stringify(p.audioAlerts) : null,
    snapshot.exportedAt,
  ]);
  policyStmt.free();

  db.run('DELETE FROM streams');
  const streamStmt = db.prepare(
    `INSERT INTO streams (
      id, name, location, rtsp_url, source_type, image_url, fps, resolution,
      model_profile, confidence_threshold, enabled, target_classes_json,
      ai_modules_json, status, nvr_vendor, nvr_host, nvr_port, nvr_channel,
      nvr_username, has_credentials
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const s of snapshot.data.streams) {
    streamStmt.run([
      s.id,
      s.name,
      s.location,
      s.rtspUrl,
      s.sourceType,
      s.imageUrl ?? null,
      s.fps,
      s.resolution,
      s.modelProfile,
      s.confidenceThreshold,
      s.enabled ? 1 : 0,
      JSON.stringify(s.targetClasses),
      JSON.stringify(s.aiModules),
      s.status,
      s.nvrVendor ?? null,
      s.nvrHost ?? null,
      s.nvrPort ?? null,
      s.nvrChannel ?? null,
      s.nvrUsername ?? null,
      s.hasCredentials ? 1 : 0,
    ]);
  }
  streamStmt.free();

  db.run('DELETE FROM zones');
  const zoneStmt = db.prepare(
    `INSERT INTO zones (id, stream_id, name, severity, enabled, points_json, classes_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const z of snapshot.data.zones) {
    zoneStmt.run([
      z.id,
      z.streamId,
      z.name,
      z.severity,
      z.enabled ? 1 : 0,
      JSON.stringify(z.points),
      JSON.stringify(z.classes),
    ]);
  }
  zoneStmt.free();

  db.run('DELETE FROM events');
  const evtStmt = db.prepare(
    `INSERT INTO events (
      id, timestamp, stream_id, stream_name, label, confidence,
      severity, category, zone_name, summary, source, bbox_json,
      acknowledged, acknowledged_by, acknowledged_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const e of snapshot.data.events) {
    evtStmt.run([
      e.id,
      e.timestamp,
      e.streamId,
      e.streamName,
      e.label,
      e.confidence,
      e.severity,
      e.category,
      e.zoneName ?? null,
      e.summary ?? null,
      e.source,
      JSON.stringify(e.bbox),
      e.acknowledged ? 1 : 0,
      e.acknowledgedBy ?? null,
      e.acknowledgedAt ?? null,
    ]);
  }
  evtStmt.free();

  db.run('DELETE FROM roster');
  const rosterStmt = db.prepare(
    `INSERT INTO roster (id, employee_id, name, department, role, status, photo_base64, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const r of snapshot.data.roster) {
    rosterStmt.run([
      r.id,
      r.employeeId,
      r.name,
      r.department,
      r.role,
      r.status,
      r.photoBase64 ?? null,
      r.createdAt,
    ]);
  }
  rosterStmt.free();

  db.run('DELETE FROM attendance_log');
  const attStmt = db.prepare(
    `INSERT INTO attendance_log (
      id, person_id, employee_id, name, department, stream_id, stream_name, timestamp, confidence, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const a of snapshot.data.attendanceLog) {
    attStmt.run([
      a.id,
      a.personId,
      a.employeeId,
      a.name,
      a.department,
      a.streamId,
      a.streamName,
      a.timestamp,
      a.confidence,
      a.status,
    ]);
  }
  attStmt.free();

  db.run('DELETE FROM registered_plates');
  const plateStmt = db.prepare(
    `INSERT INTO registered_plates (
      id, plate_number, normalized_plate, owner_name, vehicle_model, department, status, region, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const pl of snapshot.data.registeredPlates) {
    plateStmt.run([
      pl.id,
      pl.plateNumber,
      pl.normalizedPlate,
      pl.ownerName,
      pl.vehicleModel,
      pl.department,
      pl.status,
      pl.region ?? null,
      pl.createdAt,
    ]);
  }
  plateStmt.free();

  db.run('DELETE FROM plate_log');
  const plateLogStmt = db.prepare(
    `INSERT INTO plate_log (
      id, plate_number, normalized_plate, vehicle_type, vehicle_color, region,
      confidence, stream_id, stream_name, timestamp, status, matched_owner, matched_vehicle_model, bbox_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const pr of snapshot.data.plateLog) {
    plateLogStmt.run([
      pr.id,
      pr.plateNumber,
      pr.normalizedPlate,
      pr.vehicleType,
      pr.vehicleColor ?? null,
      pr.region ?? null,
      pr.confidence,
      pr.streamId,
      pr.streamName,
      pr.timestamp,
      pr.status,
      pr.matchedOwner ?? null,
      pr.matchedVehicleModel ?? null,
      pr.bbox ? JSON.stringify(pr.bbox) : null,
    ]);
  }
  plateLogStmt.free();

  db.run('DELETE FROM saved_views');
  const viewStmt = db.prepare(
    `INSERT INTO saved_views (id, name, layout, stream_ids_json) VALUES (?, ?, ?, ?)`,
  );
  for (const v of snapshot.data.savedViews) {
    viewStmt.run([v.id, v.name, v.layout, JSON.stringify(v.streamIds)]);
  }
  viewStmt.free();

  db.run('DELETE FROM db_administrators');
  const adminStmt = db.prepare(
    `INSERT INTO db_administrators (id, name, email, role, permissions_json, active, created_at, last_login_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const adm of snapshot.data.administrators ?? []) {
    adminStmt.run([
      adm.id,
      adm.name,
      adm.email,
      adm.role,
      JSON.stringify(adm.permissions),
      adm.active ? 1 : 0,
      adm.createdAt,
      adm.lastLoginAt ?? null,
    ]);
  }
  adminStmt.free();

  db.run('DELETE FROM ai_model_profiles');
  const modelStmt = db.prepare(
    `INSERT INTO ai_model_profiles (
      id, name, family, source_format, version, installed, active_in_ensemble,
      classes_json, default_confidence, prompt_guidance, false_positive_guardrails, learned_from, installed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const m of snapshot.data.aiModelProfiles ?? []) {
    modelStmt.run([
      m.id,
      m.name,
      m.family,
      m.sourceFormat,
      m.version,
      m.installed ? 1 : 0,
      m.activeInEnsemble ? 1 : 0,
      JSON.stringify(m.classes),
      m.defaultConfidence,
      m.promptGuidance,
      m.falsePositiveGuardrails,
      m.learnedFrom,
      m.installedAt,
    ]);
  }
  modelStmt.free();

  db.run('DELETE FROM learned_site_memory');
  const learnStmt = db.prepare(
    `INSERT INTO learned_site_memory (
      id, stream_id, stream_name, target_label, feedback_type, visual_cue,
      action_guidance, confidence_adjustment, hit_count, active, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const l of snapshot.data.learnedSiteMemory ?? []) {
    learnStmt.run([
      l.id,
      l.streamId,
      l.streamName,
      l.targetLabel,
      l.feedbackType,
      l.visualCue,
      l.actionGuidance,
      l.confidenceAdjustment,
      l.hitCount,
      l.active ? 1 : 0,
      l.createdAt,
    ]);
  }
  learnStmt.free();

  db.run('DELETE FROM safety_playbooks');
  const playStmt = db.prepare(
    `INSERT INTO safety_playbooks (
      id, name, description, required_signals_json, match_mode, escalate_severity,
      output_label, auto_notify_email, enabled, trigger_count, last_triggered_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const pb of snapshot.data.safetyPlaybooks ?? []) {
    playStmt.run([
      pb.id,
      pb.name,
      pb.description,
      JSON.stringify(pb.requiredSignals),
      pb.matchMode,
      pb.escalateSeverity,
      pb.outputLabel,
      pb.autoNotifyEmail ? 1 : 0,
      pb.enabled ? 1 : 0,
      pb.triggerCount,
      pb.lastTriggeredAt ?? null,
      pb.createdAt,
    ]);
  }
  playStmt.free();

  db.run('DELETE FROM db_learning_insights');
  const insightStmt = db.prepare(
    `INSERT INTO db_learning_insights (
      id, objective, summary, evidence_sql, key_findings_json, queries_executed,
      recommended_rules_json, recommended_playbooks_json, model, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const ins of snapshot.data.dbLearningInsights ?? []) {
    insightStmt.run([
      ins.id,
      ins.objective,
      ins.summary,
      ins.evidenceSql,
      JSON.stringify(ins.keyFindings),
      ins.queriesExecuted,
      JSON.stringify(ins.recommendedRules),
      JSON.stringify(ins.recommendedPlaybooks),
      ins.model,
      ins.createdAt,
    ]);
  }
  insightStmt.free();
}

export async function buildSqliteDatabaseBuffer(
  snapshot: DatabaseSnapshot,
): Promise<Buffer> {
  const SQL = await getSqlJs();
  const db = new SQL.Database();

  try {
    populateSqliteDatabase(db, snapshot);
    const exported = db.export();
    return Buffer.from(exported);
  } finally {
    db.close();
  }
}

function sqlVal(v: string | number | boolean | null | undefined): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '0';
  return `'${String(v).replace(/'/g, "''")}'`;
}

export function buildSqlDump(snapshot: DatabaseSnapshot): string {
  const lines: string[] = [
    `-- SentinelVision Portable SQL Database Export`,
    `-- Schema Version: ${snapshot.schemaVersion}`,
    `-- Exported At: ${snapshot.exportedAt}`,
    `-- Compatible With: SQLite 3 (iOS / Android / macOS / Windows / Linux), PostgreSQL, MySQL`,
    `BEGIN TRANSACTION;`,
    SCHEMA_SQL.trim(),
  ];

  const metaRows: Array<[string, string]> = [
    ['schema_version', snapshot.schemaVersion],
    ['application', snapshot.application],
    ['exported_at', snapshot.exportedAt],
    ['platforms', snapshot.platforms.join(', ')],
  ];
  for (const [k, v] of metaRows) {
    lines.push(
      `INSERT INTO db_metadata (key, value) VALUES (${sqlVal(k)}, ${sqlVal(v)});`,
    );
  }

  const p = snapshot.data.aiPolicy;
  lines.push(
    `INSERT INTO ai_policy (id, motion_sensitivity, capture_delay_seconds, flag_cooldown_seconds, require_hardhat, require_vest, require_mask, require_gloves, smoking_alert_enabled, fire_smoke_alert_enabled, fire_alert_recipient_email, face_attendance_enabled, plate_reader_enabled, accident_alert_enabled, auto_log_violations, audio_alerts_json, updated_at) VALUES (${sqlVal('global')}, ${sqlVal(p.motionSensitivity)}, ${sqlVal(p.captureDelaySeconds ?? 3)}, ${sqlVal(p.flagCooldownSeconds ?? 8)}, ${sqlVal(p.requireHardhat)}, ${sqlVal(p.requireVest)}, ${sqlVal(p.requireMask)}, ${sqlVal(p.requireGloves)}, ${sqlVal(p.smokingAlertEnabled)}, ${sqlVal(p.fireSmokeAlertEnabled !== false)}, ${sqlVal(p.fireAlertRecipientEmail || 'aabdelfattah@asec-engineering.com')}, ${sqlVal(p.faceAttendanceEnabled)}, ${sqlVal(p.plateReaderEnabled !== false)}, ${sqlVal(p.accidentAlertEnabled !== false)}, ${sqlVal(p.autoLogViolations)}, ${sqlVal(p.audioAlerts ? JSON.stringify(p.audioAlerts) : null)}, ${sqlVal(snapshot.exportedAt)});`,
  );

  for (const s of snapshot.data.streams) {
    lines.push(
      `INSERT INTO streams (id, name, location, rtsp_url, source_type, image_url, fps, resolution, model_profile, confidence_threshold, enabled, target_classes_json, ai_modules_json, status, nvr_vendor, nvr_host, nvr_port, nvr_channel, nvr_username, has_credentials) VALUES (${sqlVal(s.id)}, ${sqlVal(s.name)}, ${sqlVal(s.location)}, ${sqlVal(s.rtspUrl)}, ${sqlVal(s.sourceType)}, ${sqlVal(s.imageUrl ?? null)}, ${sqlVal(s.fps)}, ${sqlVal(s.resolution)}, ${sqlVal(s.modelProfile)}, ${sqlVal(s.confidenceThreshold)}, ${sqlVal(s.enabled)}, ${sqlVal(JSON.stringify(s.targetClasses))}, ${sqlVal(JSON.stringify(s.aiModules))}, ${sqlVal(s.status)}, ${sqlVal(s.nvrVendor ?? null)}, ${sqlVal(s.nvrHost ?? null)}, ${sqlVal(s.nvrPort ?? null)}, ${sqlVal(s.nvrChannel ?? null)}, ${sqlVal(s.nvrUsername ?? null)}, ${sqlVal(Boolean(s.hasCredentials))});`,
    );
  }

  for (const z of snapshot.data.zones) {
    lines.push(
      `INSERT INTO zones (id, stream_id, name, severity, enabled, points_json, classes_json) VALUES (${sqlVal(z.id)}, ${sqlVal(z.streamId)}, ${sqlVal(z.name)}, ${sqlVal(z.severity)}, ${sqlVal(z.enabled)}, ${sqlVal(JSON.stringify(z.points))}, ${sqlVal(JSON.stringify(z.classes))});`,
    );
  }

  for (const e of snapshot.data.events) {
    lines.push(
      `INSERT INTO events (id, timestamp, stream_id, stream_name, label, confidence, severity, category, zone_name, summary, source, bbox_json, acknowledged, acknowledged_by, acknowledged_at) VALUES (${sqlVal(e.id)}, ${sqlVal(e.timestamp)}, ${sqlVal(e.streamId)}, ${sqlVal(e.streamName)}, ${sqlVal(e.label)}, ${sqlVal(e.confidence)}, ${sqlVal(e.severity)}, ${sqlVal(e.category)}, ${sqlVal(e.zoneName ?? null)}, ${sqlVal(e.summary ?? null)}, ${sqlVal(e.source)}, ${sqlVal(JSON.stringify(e.bbox))}, ${sqlVal(Boolean(e.acknowledged))}, ${sqlVal(e.acknowledgedBy ?? null)}, ${sqlVal(e.acknowledgedAt ?? null)});`,
    );
  }

  for (const r of snapshot.data.roster) {
    lines.push(
      `INSERT INTO roster (id, employee_id, name, department, role, status, photo_base64, created_at) VALUES (${sqlVal(r.id)}, ${sqlVal(r.employeeId)}, ${sqlVal(r.name)}, ${sqlVal(r.department)}, ${sqlVal(r.role)}, ${sqlVal(r.status)}, ${sqlVal(r.photoBase64 ?? null)}, ${sqlVal(r.createdAt)});`,
    );
  }

  for (const a of snapshot.data.attendanceLog) {
    lines.push(
      `INSERT INTO attendance_log (id, person_id, employee_id, name, department, stream_id, stream_name, timestamp, confidence, status) VALUES (${sqlVal(a.id)}, ${sqlVal(a.personId)}, ${sqlVal(a.employeeId)}, ${sqlVal(a.name)}, ${sqlVal(a.department)}, ${sqlVal(a.streamId)}, ${sqlVal(a.streamName)}, ${sqlVal(a.timestamp)}, ${sqlVal(a.confidence)}, ${sqlVal(a.status)});`,
    );
  }

  for (const pl of snapshot.data.registeredPlates) {
    lines.push(
      `INSERT INTO registered_plates (id, plate_number, normalized_plate, owner_name, vehicle_model, department, status, region, created_at) VALUES (${sqlVal(pl.id)}, ${sqlVal(pl.plateNumber)}, ${sqlVal(pl.normalizedPlate)}, ${sqlVal(pl.ownerName)}, ${sqlVal(pl.vehicleModel)}, ${sqlVal(pl.department)}, ${sqlVal(pl.status)}, ${sqlVal(pl.region ?? null)}, ${sqlVal(pl.createdAt)});`,
    );
  }

  for (const pr of snapshot.data.plateLog) {
    lines.push(
      `INSERT INTO plate_log (id, plate_number, normalized_plate, vehicle_type, vehicle_color, region, confidence, stream_id, stream_name, timestamp, status, matched_owner, matched_vehicle_model, bbox_json) VALUES (${sqlVal(pr.id)}, ${sqlVal(pr.plateNumber)}, ${sqlVal(pr.normalizedPlate)}, ${sqlVal(pr.vehicleType)}, ${sqlVal(pr.vehicleColor ?? null)}, ${sqlVal(pr.region ?? null)}, ${sqlVal(pr.confidence)}, ${sqlVal(pr.streamId)}, ${sqlVal(pr.streamName)}, ${sqlVal(pr.timestamp)}, ${sqlVal(pr.status)}, ${sqlVal(pr.matchedOwner ?? null)}, ${sqlVal(pr.matchedVehicleModel ?? null)}, ${sqlVal(pr.bbox ? JSON.stringify(pr.bbox) : null)});`,
    );
  }

  for (const v of snapshot.data.savedViews) {
    lines.push(
      `INSERT INTO saved_views (id, name, layout, stream_ids_json) VALUES (${sqlVal(v.id)}, ${sqlVal(v.name)}, ${sqlVal(v.layout)}, ${sqlVal(JSON.stringify(v.streamIds))});`,
    );
  }

  for (const adm of snapshot.data.administrators ?? []) {
    lines.push(
      `INSERT INTO db_administrators (id, name, email, role, permissions_json, active, created_at, last_login_at) VALUES (${sqlVal(adm.id)}, ${sqlVal(adm.name)}, ${sqlVal(adm.email)}, ${sqlVal(adm.role)}, ${sqlVal(JSON.stringify(adm.permissions))}, ${sqlVal(adm.active)}, ${sqlVal(adm.createdAt)}, ${sqlVal(adm.lastLoginAt ?? null)});`,
    );
  }

  for (const m of snapshot.data.aiModelProfiles ?? []) {
    lines.push(
      `INSERT INTO ai_model_profiles (id, name, family, source_format, version, installed, active_in_ensemble, classes_json, default_confidence, prompt_guidance, false_positive_guardrails, learned_from, installed_at) VALUES (${sqlVal(m.id)}, ${sqlVal(m.name)}, ${sqlVal(m.family)}, ${sqlVal(m.sourceFormat)}, ${sqlVal(m.version)}, ${sqlVal(m.installed)}, ${sqlVal(m.activeInEnsemble)}, ${sqlVal(JSON.stringify(m.classes))}, ${sqlVal(m.defaultConfidence)}, ${sqlVal(m.promptGuidance)}, ${sqlVal(m.falsePositiveGuardrails)}, ${sqlVal(m.learnedFrom)}, ${sqlVal(m.installedAt)});`,
    );
  }

  for (const l of snapshot.data.learnedSiteMemory ?? []) {
    lines.push(
      `INSERT INTO learned_site_memory (id, stream_id, stream_name, target_label, feedback_type, visual_cue, action_guidance, confidence_adjustment, hit_count, active, created_at) VALUES (${sqlVal(l.id)}, ${sqlVal(l.streamId)}, ${sqlVal(l.streamName)}, ${sqlVal(l.targetLabel)}, ${sqlVal(l.feedbackType)}, ${sqlVal(l.visualCue)}, ${sqlVal(l.actionGuidance)}, ${sqlVal(l.confidenceAdjustment)}, ${sqlVal(l.hitCount)}, ${sqlVal(l.active)}, ${sqlVal(l.createdAt)});`,
    );
  }

  for (const pb of snapshot.data.safetyPlaybooks ?? []) {
    lines.push(
      `INSERT INTO safety_playbooks (id, name, description, required_signals_json, match_mode, escalate_severity, output_label, auto_notify_email, enabled, trigger_count, last_triggered_at, created_at) VALUES (${sqlVal(pb.id)}, ${sqlVal(pb.name)}, ${sqlVal(pb.description)}, ${sqlVal(JSON.stringify(pb.requiredSignals))}, ${sqlVal(pb.matchMode)}, ${sqlVal(pb.escalateSeverity)}, ${sqlVal(pb.outputLabel)}, ${sqlVal(pb.autoNotifyEmail)}, ${sqlVal(pb.enabled)}, ${sqlVal(pb.triggerCount)}, ${sqlVal(pb.lastTriggeredAt ?? null)}, ${sqlVal(pb.createdAt)});`,
    );
  }

  for (const ins of snapshot.data.dbLearningInsights ?? []) {
    lines.push(
      `INSERT INTO db_learning_insights (id, objective, summary, evidence_sql, key_findings_json, queries_executed, recommended_rules_json, recommended_playbooks_json, model, created_at) VALUES (${sqlVal(ins.id)}, ${sqlVal(ins.objective)}, ${sqlVal(ins.summary)}, ${sqlVal(ins.evidenceSql)}, ${sqlVal(JSON.stringify(ins.keyFindings))}, ${sqlVal(ins.queriesExecuted)}, ${sqlVal(JSON.stringify(ins.recommendedRules))}, ${sqlVal(JSON.stringify(ins.recommendedPlaybooks))}, ${sqlVal(ins.model)}, ${sqlVal(ins.createdAt)});`,
    );
  }

  lines.push('COMMIT;');
  return lines.join('\n');
}

export function buildPlatformReadme(snapshot: DatabaseSnapshot): string {
  return `# SentinelVision Portable Cross-Platform Database Bundle

Exported At: ${snapshot.exportedAt}
Schema Version: ${snapshot.schemaVersion}

## Contents
- \`sentinelvision.db\` — Self-contained SQLite 3 binary database (Server, Laptop, iOS, Android)
- \`sentinelvision_schema.sql\` — Portable SQL DDL & data dump (SQLite, PostgreSQL, MySQL)
- \`sentinelvision_backup.json\` — Full JSON backup (re-importable into SentinelVision Database tab)

## Table Row Counts
- Streams / Cameras: ${snapshot.counts.streams}
- ROI Zones: ${snapshot.counts.zones}
- Detection Events: ${snapshot.counts.events}
- Face Roster: ${snapshot.counts.roster}
- Attendance Log: ${snapshot.counts.attendanceLog}
- Registered Plates (ANPR): ${snapshot.counts.registeredPlates}
- Plate Read Log: ${snapshot.counts.plateLog}
- Saved Views: ${snapshot.counts.savedViews}
- Database Administrators: ${snapshot.counts.administrators}
- AI Model Profiles: ${snapshot.counts.aiModelProfiles}
- Learned Site Memory: ${snapshot.counts.learnedSiteMemory}
- Safety Playbooks: ${snapshot.counts.safetyPlaybooks}
- LLM DB Learning Insights: ${snapshot.counts.dbLearningInsights}

---

## 1. Server (Linux / Docker / Python / Node.js)
\`\`\`bash
# Python stdlib (no extra packages needed)
python3 -c "import sqlite3; db=sqlite3.connect('sentinelvision.db'); print(db.execute('SELECT count(*) FROM events').fetchone())"

# Or SQLite CLI
sqlite3 sentinelvision.db ".tables"
\`\`\`

## 2. Laptop / Desktop (Windows / macOS / Linux)
- Open \`sentinelvision.db\` directly in **DB Browser for SQLite**, **DBeaver**, or **TablePlus**.
- Or run \`sentinelvision_schema.sql\` inside PostgreSQL/MySQL/SQLite.

## 3. iOS (Swift / SQLite3 / GRDB)
1. Drag \`sentinelvision.db\` into your Xcode project (check *Copy items if needed*).
2. Open read-only or copy to the app Documents directory:
\`\`\`swift
let dbURL = Bundle.main.url(forResource: "sentinelvision", withExtension: "db")!
var db: OpaquePointer?
sqlite3_open_v2(dbURL.path, &db, SQLITE_OPEN_READWRITE, nil)
\`\`\`

## 4. Android (Kotlin / SQLite / Room)
1. Copy \`sentinelvision.db\` into \`app/src/main/assets/sentinelvision.db\`.
2. Pre-populate Room or open with \`SQLiteDatabase\`:
\`\`\`kotlin
Room.databaseBuilder(context, SentinelDatabase::class.java, "sentinelvision.db")
    .createFromAsset("sentinelvision.db")
    .build()
\`\`\`

## Security Note
Camera RTSP passwords and secret pairing/relay tokens are intentionally masked/omitted from portable database exports.
`;
}


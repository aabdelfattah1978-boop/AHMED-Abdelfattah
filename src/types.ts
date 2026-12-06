export type StreamSourceType = 'facility' | 'webcam' | 'upload' | 'rtsp' | 'mobile' | 'nvr';
export type StreamStatus = 'active' | 'paused' | 'error';
export type EventSeverity = 'nominal' | 'warning' | 'alert';
export type AiModule = 'motion' | 'hse_ppe' | 'smoking' | 'fire_smoke' | 'face_attendance' | 'anpr' | 'accident';
export type EventCategory = 'motion' | 'hse_ppe' | 'smoking' | 'fire_smoke' | 'face_attendance' | 'intrusion' | 'anpr' | 'accident';
export type GridLayoutMode = '1x1' | '2x2' | '3x3' | '4x4';
export type NvrVendor = 'hikvision' | 'dahua' | 'uniview' | 'axis' | 'reolink' | 'onvif' | 'custom';

export interface MobilePairSession {
  streamId: string;
  pairingCode: string;
  token: string;
  deviceName: string;
  connected: boolean;
  lastFrameAt: string | null;
  fpsActual: number;
  resolution: string;
  framesReceived: number;
}

export interface ZonePoint {
  x: number; // Normalized 0..1
  y: number; // Normalized 0..1
}

export interface RoiZone {
  id: string;
  streamId: string;
  name: string;
  severity: 'warning' | 'alert';
  points: ZonePoint[];
  enabled: boolean;
  classes: string[];
}

export interface CameraStream {
  id: string;
  name: string;
  location: string;
  rtspUrl: string;
  sourceType: StreamSourceType;
  imageUrl?: string;
  fps: number;
  resolution: string;
  modelProfile: 'yolov8n.onnx' | 'yolov8s.onnx' | 'rtdetr-l.pt';
  confidenceThreshold: number;
  enabled: boolean;
  targetClasses: string[];
  aiModules: AiModule[];
  status: StreamStatus;
  nvrVendor?: NvrVendor;
  nvrHost?: string;
  nvrPort?: number;
  nvrChannel?: number;
  nvrUsername?: string;
  hasCredentials?: boolean;
}

export interface DetectionBox {
  id: string;
  label: string;
  confidence: number;
  bbox: [number, number, number, number]; // Normalized [ymin, xmin, ymax, xmax]
  trackId?: string;
  zoneViolation?: string | null;
  category?: EventCategory;
  isViolation?: boolean;
  personName?: string;
  employeeId?: string;
  personStatus?: 'authorized' | 'vip' | 'restricted';
}

export interface DetectionEvent {
  id: string;
  timestamp: string;
  streamId: string;
  streamName: string;
  label: string;
  confidence: number;
  severity: EventSeverity;
  category: EventCategory;
  zoneName?: string | null;
  summary?: string;
  source: 'stream-tracker' | 'vision-inference';
  bbox: [number, number, number, number];
  acknowledged?: boolean;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
}

export interface RosterPerson {
  id: string;
  employeeId: string;
  name: string;
  department: string;
  role: string;
  status: 'authorized' | 'vip' | 'restricted';
  photoBase64?: string;
  createdAt: string;
}

export interface AttendanceRecord {
  id: string;
  personId: string;
  employeeId: string;
  name: string;
  department: string;
  streamId: string;
  streamName: string;
  timestamp: string;
  confidence: number;
  status: 'checked_in' | 'flagged';
}

export type AudioAlertPreset = 'siren' | 'chime' | 'beep' | 'custom';

export interface SeverityAudioRule {
  enabled: boolean;
  preset: AudioAlertPreset;
  customFileName?: string;
  customAudioDataUrl?: string;
  volume: number;
}

export interface AudioAlertsConfig {
  masterEnabled: boolean;
  cooldownSeconds: number;
  severities: Record<EventSeverity, SeverityAudioRule>;
}

export interface RegisteredPlate {
  id: string;
  plateNumber: string;
  normalizedPlate: string;
  ownerName: string;
  vehicleModel: string;
  department: string;
  status: 'authorized' | 'vip' | 'blocked';
  region?: string;
  createdAt: string;
}

export interface PlateReadRecord {
  id: string;
  plateNumber: string;
  normalizedPlate: string;
  vehicleType: string;
  vehicleColor?: string;
  region?: string;
  confidence: number;
  streamId: string;
  streamName: string;
  timestamp: string;
  status: 'authorized' | 'vip' | 'blocked' | 'unknown';
  matchedOwner?: string;
  matchedVehicleModel?: string;
  bbox?: [number, number, number, number];
}

export interface AnprScanResponse {
  streamId: string;
  streamName: string;
  scannedAt: string;
  inferenceMs: number;
  model: string;
  sceneSummary: string;
  plateReads: PlateReadRecord[];
}

export interface AiPolicyConfig {
  motionSensitivity: number;
  captureDelaySeconds?: number;
  flagCooldownSeconds?: number;
  requireHardhat: boolean;
  requireVest: boolean;
  requireMask: boolean;
  requireGloves: boolean;
  requireSafetyShoes?: boolean;
  requireEarProtection?: boolean;
  requireSafetyGlasses?: boolean;
  workPermitCategory?: 'cold_work' | 'hot_work';
  activeMissionId?: string;
  smokingAlertEnabled: boolean;
  fireSmokeAlertEnabled?: boolean;
  fireAlertRecipientEmail?: string;
  faceAttendanceEnabled: boolean;
  voiceGreetingEnabled?: boolean;
  plateReaderEnabled?: boolean;
  accidentAlertEnabled?: boolean;
  autoLogViolations: boolean;
  autoSystemReportEnabled?: boolean;
  autoSystemReportIntervalMinutes?: number;
  systemReportRecipientEmail?: string;
  lastSystemReportSentAt?: string;
  audioAlerts?: AudioAlertsConfig;
}

export interface PreWorkPpeItemStatus {
  id:
    | 'hardhat'
    | 'safety_vest'
    | 'gloves'
    | 'safety_shoes'
    | 'mask'
    | 'ear_protection'
    | 'safety_glasses';
  label: string;
  oshaStandard: string;
  status: 'verified' | 'missing' | 'not_visible';
}

export interface PreWorkPpeCheck {
  workCategory: 'cold_work' | 'hot_work';
  missionId: string;
  missionName: string;
  oshaReference: string;
  technicianDetected: boolean;
  clearedToStartWork: boolean;
  requiredItems: PreWorkPpeItemStatus[];
  verifiedLabels: string[];
  missingLabels: string[];
  verdictMessage: string;
}

export interface SystemReportPackage {
  generatedAt: string;
  recipientEmail: string;
  health: ServerHealth;
  aiPolicy: AiPolicyConfig;
  streams: CameraStream[];
  events: DetectionEvent[];
  attendance: AttendanceRecord[];
  plateReads: PlateReadRecord[];
  counts: Record<string, number>;
  learnedRulesCount: number;
  installedModelsCount: number;
  llmInsightsCount: number;
  cameraPreviewUrl: string | null;
  cameraPreviewName: string;
  databaseLocked: boolean;
  databaseJsonText: string | null;
  databaseSqlText: string | null;
}

export interface VisionAnalyzeResponse {
  streamId: string;
  analyzedAt: string;
  inferenceMs: number;
  model: string;
  sceneSummary: string;
  detections: DetectionBox[];
  loggedEvents: DetectionEvent[];
  suppressedByCooldown?: number;
  attendanceMatches?: AttendanceRecord[];
  plateMatches?: PlateReadRecord[];
  preWorkCheck?: PreWorkPpeCheck | null;
}

export interface SavedCameraView {
  id: string;
  name: string;
  layout: GridLayoutMode;
  streamIds: string[];
}

export interface ServerHealth {
  status: 'healthy' | 'degraded';
  service: string;
  uptimeSeconds: number;
  activeStreams: number;
  totalStreams: number;
  totalZones: number;
  totalEvents: number;
  totalRoster: number;
  totalAttendance: number;
  totalPlates?: number;
  totalPlateReads?: number;
  visionInferenceConfigured: boolean;
  pythonRuntimeTarget: string;
  appUrl?: string | null;
}

export interface LocalBridgeStatus {
  state: 'offline' | 'connecting' | 'streaming' | 'error';
  streamId?: string;
  targetStreamId?: string;
  fpsActual: number;
  resolution?: string;
  framesRelayed: number;
  blockedByIframe?: boolean;
  error: string | null;
}

export type RtspDiagnosticVerdict =
  | 'healthy'
  | 'auth_failed'
  | 'timeout'
  | 'refused'
  | 'not_found'
  | 'dns_error'
  | 'private_lan'
  | 'blocked_host'
  | 'invalid_url'
  | 'protocol_error';

export interface RtspDiagnosticStep {
  name: string;
  status: 'pass' | 'warn' | 'fail' | 'skip';
  latencyMs?: number;
  detail: string;
}

export interface RtspDiagnosticResult {
  checkedAt: string;
  probeOrigin: 'cloud' | 'local-bridge';
  maskedUrl: string;
  host: string;
  port: number;
  isPrivateLan: boolean;
  reachable: boolean;
  verdict: RtspDiagnosticVerdict;
  summary: string;
  remediation: string;
  rtspStatusCode?: number;
  authScheme?: 'Basic' | 'Digest' | 'None';
  sdpCodec?: string;
  serverBanner?: string;
  totalLatencyMs: number;
  steps: RtspDiagnosticStep[];
}

export interface RtspBatchCameraResult {
  streamId: string;
  streamName: string;
  location: string;
  sourceType: StreamSourceType;
  enabled: boolean;
  edgeConnected: boolean;
  diagnostic: RtspDiagnosticResult;
}

export interface RtspBatchReport {
  checkedAt: string;
  timeoutMs: number;
  totalTested: number;
  skippedNonRtsp: number;
  healthyCount: number;
  authFailedCount: number;
  privateLanCount: number;
  unreachableCount: number;
  avgLatencyMs: number;
  totalDurationMs: number;
  results: RtspBatchCameraResult[];
}

export type DbAdminRole = 'super_admin' | 'db_admin' | 'auditor';
export type DbAdminPermission = 'export_db' | 'import_db' | 'purge_tables' | 'manage_admins';

export interface DbAdministrator {
  id: string;
  name: string;
  email: string;
  role: DbAdminRole;
  permissions: DbAdminPermission[];
  active: boolean;
  createdAt: string;
  lastLoginAt?: string | null;
}

export interface DbAdminStatusResponse {
  hasAdmins: boolean;
  requireAdminForExport: boolean;
  totalAdmins: number;
  activeAdmins: number;
  masterPasscodeConfigured: boolean;
  admins: DbAdministrator[];
}

export interface DbAdminSession {
  token: string;
  expiresAt: string;
  admin: DbAdministrator;
}

export type AgentCheckStatus = 'pass' | 'warn' | 'fail';

export interface AgentVerificationCheck {
  id: string;
  domain: 'cameras' | 'safety' | 'anpr' | 'policy' | 'database';
  title: string;
  status: AgentCheckStatus;
  metric: string;
  detail: string;
}

export interface AgentEnhancementAction {
  id: string;
  title: string;
  impact: 'high' | 'medium' | 'low';
  rationale: string;
  actionType:
    | 'enable_accident_alerts'
    | 'enable_all_camera_modules'
    | 'enable_master_audio'
    | 'enable_plate_reader'
    | 'compact_database'
    | 'acknowledge_all_accidents';
  applied?: boolean;
}

export interface AgentVerificationReport {
  checkedAt: string;
  model: string;
  durationMs: number;
  overallStatus: 'verified' | 'attention' | 'critical';
  readinessScore: number;
  executiveSummary: string;
  checks: AgentVerificationCheck[];
  enhancements: AgentEnhancementAction[];
}

export interface AgentToolStep {
  step: number;
  toolName: string;
  args: Record<string, unknown>;
  status: 'ok' | 'error';
  durationMs: number;
  summary: string;
}

export interface AgentRunResponse {
  ranAt: string;
  model: string;
  durationMs: number;
  answer: string;
  steps: AgentToolStep[];
  mutatedState: boolean;
}

export interface AgentIncidentAudit {
  incidentId: string;
  auditedAt: string;
  model: string;
  verdict: 'confirmed_alert' | 'needs_operator_review' | 'resolved_or_low_risk';
  confidenceAssessment: string;
  rationale: string;
  recommendedAction: string;
}

export type ModelFamily =
  | 'yolo'
  | 'rtdetr'
  | 'fire_smoke'
  | 'face'
  | 'anpr'
  | 'ppe'
  | 'custom';

export interface AiModelProfile {
  id: string;
  name: string;
  family: ModelFamily;
  sourceFormat: string;
  version: string;
  installed: boolean;
  activeInEnsemble: boolean;
  classes: string[];
  defaultConfidence: number;
  promptGuidance: string;
  falsePositiveGuardrails: string;
  learnedFrom: string;
  installedAt: string;
}

export type LearnedRuleType =
  | 'confirmed_pattern'
  | 'false_positive_suppression'
  | 'site_policy_rule';

export interface LearnedSiteRule {
  id: string;
  streamId: string;
  streamName: string;
  targetLabel: string;
  feedbackType: LearnedRuleType;
  visualCue: string;
  actionGuidance: string;
  confidenceAdjustment: number;
  hitCount: number;
  active: boolean;
  createdAt: string;
}

export interface SafetyPlaybook {
  id: string;
  name: string;
  description: string;
  requiredSignals: string[];
  matchMode: 'all' | 'any';
  escalateSeverity: EventSeverity;
  outputLabel: string;
  autoNotifyEmail: boolean;
  enabled: boolean;
  triggerCount: number;
  lastTriggeredAt?: string | null;
  createdAt: string;
}

export interface DatabaseEngineStatus {
  engine: string;
  sqliteVersion: string;
  dbFileName: string;
  fileSizeBytes: number;
  lastSyncedAt: string;
  tableCount: number;
  installedModelCount: number;
  learnedRuleCount: number;
  activePlaybookCount: number;
  llmInsightCount?: number;
}

export interface SqlQueryResult {
  sql: string;
  columns: string[];
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  executionMs: number;
  explanation?: string;
}

export interface LlmRecommendedRule {
  streamId: string;
  targetLabel: string;
  feedbackType: LearnedRuleType;
  visualCue: string;
  actionGuidance: string;
  applied?: boolean;
}

export interface LlmRecommendedPlaybook {
  name: string;
  description: string;
  requiredSignals: string[];
  matchMode: 'all' | 'any';
  escalateSeverity: EventSeverity;
  outputLabel: string;
  applied?: boolean;
}

export interface DbLearningInsight {
  id: string;
  objective: string;
  summary: string;
  evidenceSql: string;
  keyFindings: string[];
  queriesExecuted: number;
  recommendedRules: LlmRecommendedRule[];
  recommendedPlaybooks: LlmRecommendedPlaybook[];
  model: string;
  createdAt: string;
}

export interface DatabaseLlmChatResult {
  answer: string;
  model: string;
  durationMs: number;
  sqlSteps: Array<{
    sql: string;
    rowCount: number;
    executionMs: number;
    error?: string;
  }>;
  suggestedRule?: LlmRecommendedRule | null;
}

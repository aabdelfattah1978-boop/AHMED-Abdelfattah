import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  Bot,
  Brain,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Eye,
  FileCode2,
  FileJson,
  HardDrive,
  KeyRound,
  Laptop,
  Lock,
  LogOut,
  MessageSquare,
  Pencil,
  Play,
  RefreshCw,
  Send,
  Server,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Table2,
  TabletSmartphone,
  Terminal,
  Trash2,
  Unlock,
  Upload,
  UserPlus,
  Users,
  Workflow,
} from 'lucide-react';
import type {
  DatabaseEngineStatus,
  DatabaseLlmChatResult,
  DbAdminPermission,
  DbAdminRole,
  DbAdminSession,
  DbAdminStatusResponse,
  DbAdministrator,
  DbLearningInsight,
  SqlQueryResult,
} from '../types';
import { copyTextToClipboard } from '../utils/clipboard';

interface DatabaseSummaryResponse {
  schemaVersion: string;
  application: string;
  exportedAt: string;
  platforms: string[];
  requireAdminForExport?: boolean;
  hasAdmins?: boolean;
  engineStatus?: DatabaseEngineStatus;
  counts: {
    streams: number;
    zones: number;
    events: number;
    roster: number;
    attendanceLog: number;
    registeredPlates: number;
    plateLog: number;
    savedViews: number;
    administrators?: number;
    aiModelProfiles?: number;
    learnedSiteMemory?: number;
    safetyPlaybooks?: number;
    dbLearningInsights?: number;
  };
}

interface DatabaseViewProps {
  onDatabaseRestored: () => Promise<void>;
}

interface PlatformGuide {
  id: string;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  formatNote: string;
  snippet: string;
}

const PLATFORM_GUIDES: PlatformGuide[] = [
  {
    id: 'server',
    title: 'Server',
    subtitle: 'Linux · Docker · Python · Node.js · PostgreSQL',
    icon: Server,
    formatNote: 'Use sentinelvision.db with SQLite3 or load sentinelvision_schema.sql into PostgreSQL/MySQL.',
    snippet: `python3 -c "import sqlite3; db=sqlite3.connect('sentinelvision.db'); print(db.execute('SELECT count(*) FROM events').fetchone())"`,
  },
  {
    id: 'laptop',
    title: 'Laptop / Desktop',
    subtitle: 'Windows · macOS · Linux',
    icon: Laptop,
    formatNote: 'Open sentinelvision.db directly in DB Browser for SQLite, DBeaver, TablePlus, or Python.',
    snippet: `sqlite3 sentinelvision.db "SELECT id, name, source_type, status FROM streams;"`,
  },
  {
    id: 'ios',
    title: 'iOS',
    subtitle: 'Swift · SQLite3 · GRDB · Xcode',
    icon: Smartphone,
    formatNote: 'Add sentinelvision.db to your Xcode bundle resources and open via sqlite3_open_v2 or GRDB.',
    snippet: `let dbURL = Bundle.main.url(forResource: "sentinelvision", withExtension: "db")!\nvar db: OpaquePointer?\nsqlite3_open_v2(dbURL.path, &db, SQLITE_OPEN_READWRITE, nil)`,
  },
  {
    id: 'android',
    title: 'Android',
    subtitle: 'Kotlin · Room · SQLiteDatabase',
    icon: TabletSmartphone,
    formatNote: 'Place sentinelvision.db inside app/src/main/assets/ and pre-populate Room or SQLiteOpenHelper.',
    snippet: `Room.databaseBuilder(context, SentinelDatabase::class.java, "sentinelvision.db")\n    .createFromAsset("sentinelvision.db")\n    .build()`,
  },
];

const ALL_PERMISSIONS: Array<{ id: DbAdminPermission; label: string }> = [
  { id: 'export_db', label: 'Export DB' },
  { id: 'import_db', label: 'Restore Backup' },
  { id: 'purge_tables', label: 'Purge Tables' },
  { id: 'manage_admins', label: 'Manage Admins' },
];

const ROLE_DEFAULT_PERMS: Record<DbAdminRole, DbAdminPermission[]> = {
  super_admin: ['export_db', 'import_db', 'purge_tables', 'manage_admins'],
  db_admin: ['export_db', 'import_db', 'purge_tables'],
  auditor: ['export_db'],
};

const PURGEABLE_TABLES: Array<{ id: string; label: string }> = [
  { id: 'events', label: 'Detection Events' },
  { id: 'attendance_log', label: 'Attendance Log' },
  { id: 'plate_log', label: 'Plate Read Log' },
  { id: 'registered_plates', label: 'Registered Plates' },
  { id: 'zones', label: 'ROI Zones' },
  { id: 'roster', label: 'Face Roster' },
  { id: 'saved_views', label: 'Saved Views' },
  { id: 'learned_site_memory', label: 'Learned AI Rules' },
  { id: 'safety_playbooks', label: 'Safety Playbooks' },
  { id: 'db_learning_insights', label: 'LLM DB Insights' },
];

const QUICK_NL_QUESTIONS = [
  'Show alert events grouped by camera',
  'List all installed AI vision models and their classes',
  'Show blocked or unknown license plate detections',
  'Summarize employee attendance check-ins by department',
];

const QUICK_LLM_LEARNING_OBJECTIVES = [
  'Find false positives and recommend suppression rules',
  'Analyze Fire, Smoke & PPE hazards per camera',
  'Audit ANPR watchlist plates & attendance patterns',
];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DatabaseView({ onDatabaseRestored }: DatabaseViewProps) {
  const [summary, setSummary] = useState<DatabaseSummaryResponse | null>(null);
  const [adminStatus, setAdminStatus] = useState<DbAdminStatusResponse | null>(null);
  const [adminSession, setAdminSession] = useState<DbAdminSession | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Admin setup / login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPasscode, setLoginPasscode] = useState('');
  const [bootstrapName, setBootstrapName] = useState('');
  const [bootstrapEmail, setBootstrapEmail] = useState('');
  const [bootstrapPasscode, setBootstrapPasscode] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Add administrator form state
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<DbAdminRole>('db_admin');
  const [newAdminPasscode, setNewAdminPasscode] = useState('');
  const [newAdminPerms, setNewAdminPerms] = useState<DbAdminPermission[]>(
    ROLE_DEFAULT_PERMS.db_admin,
  );
  const [creatingAdmin, setCreatingAdmin] = useState(false);

  // Edit administrator inline form state
  const [editingAdminId, setEditingAdminId] = useState<string | null>(null);
  const [editAdminName, setEditAdminName] = useState('');
  const [editAdminEmail, setEditAdminEmail] = useState('');
  const [editAdminRole, setEditAdminRole] = useState<DbAdminRole>('db_admin');
  const [editAdminPerms, setEditAdminPerms] = useState<DbAdminPermission[]>([]);
  const [editAdminPasscode, setEditAdminPasscode] = useState('');
  const [editAdminSaving, setEditAdminSaving] = useState(false);

  // Database control actions & backup import state
  const [confirmPurgeTable, setConfirmPurgeTable] = useState<string | null>(null);
  const [controlBusy, setControlBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [downloadingFormat, setDownloadingFormat] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Live SQLite Workbench & Table Row Inspector state
  const [sqlInput, setSqlInput] = useState(
    'SELECT stream_name, category, severity, COUNT(*) AS total FROM events GROUP BY stream_name, category, severity ORDER BY total DESC LIMIT 25',
  );
  const [nlQuestion, setNlQuestion] = useState('');
  const [sqlResult, setSqlResult] = useState<SqlQueryResult | null>(null);
  const [sqlRunning, setSqlRunning] = useState(false);
  const [sqlError, setSqlError] = useState<string | null>(null);

  const [inspectedTable, setInspectedTable] = useState<string | null>(null);
  const [tablePreview, setTablePreview] = useState<{
    table: string;
    columns: string[];
    rows: Array<Record<string, unknown>>;
    totalRows: number;
  } | null>(null);
  const [tableLoading, setTableLoading] = useState(false);
  const [tableError, setTableError] = useState<string | null>(null);

  // LLM Database Learning & SQL-Grounded Analyst Chat state
  const [llmTab, setLlmTab] = useState<'learn' | 'chat'>('learn');
  const [llmObjective, setLlmObjective] = useState('');
  const [llmLearningBusy, setLlmLearningBusy] = useState(false);
  const [llmLearnError, setLlmLearnError] = useState<string | null>(null);
  const [llmLearnNotice, setLlmLearnNotice] = useState<string | null>(null);
  const [llmInsights, setLlmInsights] = useState<DbLearningInsight[]>([]);
  const [applyingInsightId, setApplyingInsightId] = useState<string | null>(null);

  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<
    Array<{
      id: string;
      role: 'user' | 'model';
      text: string;
      sqlSteps?: DatabaseLlmChatResult['sqlSteps'];
      durationMs?: number;
    }>
  >([]);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const authHeaders: Record<string, string> = {};
      if (adminSession?.token) {
        authHeaders.Authorization = `Bearer ${adminSession.token}`;
      }
      const [sumRes, admRes, insRes] = await Promise.all([
        fetch('/api/v1/database/summary'),
        fetch('/api/v1/database/admins/status'),
        fetch('/api/v1/database/learn/insights', { headers: authHeaders }),
      ]);
      if (!sumRes.ok) {
        throw new Error(`Failed to load database summary (HTTP ${sumRes.status})`);
      }
      setSummary((await sumRes.json()) as DatabaseSummaryResponse);
      if (admRes.ok) {
        setAdminStatus((await admRes.json()) as DbAdminStatusResponse);
      }
      if (insRes.ok) {
        const insData = (await insRes.json()) as DbLearningInsight[];
        setLlmInsights(Array.isArray(insData) ? insData : []);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to fetch database summary.');
    } finally {
      setLoading(false);
    }
  }, [adminSession?.token]);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  const handleCopySnippet = async (id: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    }
  };

  const handleAuthorizedDownload = async (endpoint: string, filename: string) => {
    setDownloadingFormat(filename);
    setError(null);
    try {
      const headers: Record<string, string> = {};
      if (adminSession?.token) {
        headers.Authorization = `Bearer ${adminSession.token}`;
      }
      const res = await fetch(endpoint, { headers });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Download blocked (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to download database artifact.');
    } finally {
      setDownloadingFormat(null);
    }
  };

  const buildAuthHeaders = () => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (adminSession?.token) {
      headers.Authorization = `Bearer ${adminSession.token}`;
    }
    return headers;
  };

  const handleRunSql = async (sqlToRun?: string) => {
    const targetSql = (sqlToRun ?? sqlInput).trim();
    if (!targetSql) return;
    setSqlRunning(true);
    setSqlError(null);
    try {
      const res = await fetch('/api/v1/database/query', {
        method: 'POST',
        headers: buildAuthHeaders(),
        body: JSON.stringify({ sql: targetSql }),
      });
      const data = (await res.json().catch(() => ({}))) as SqlQueryResult & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `SQL query failed (HTTP ${res.status})`);
      }
      setSqlResult(data);
    } catch (err: unknown) {
      setSqlError(err instanceof Error ? err.message : 'Unable to execute SQLite query.');
    } finally {
      setSqlRunning(false);
    }
  };

  const handleAskNlSql = async (questionOverride?: string) => {
    const q = (questionOverride ?? nlQuestion).trim();
    if (!q) return;
    if (questionOverride) setNlQuestion(questionOverride);
    setSqlRunning(true);
    setSqlError(null);
    try {
      const res = await fetch('/api/v1/database/nl-query', {
        method: 'POST',
        headers: buildAuthHeaders(),
        body: JSON.stringify({ question: q }),
      });
      const data = (await res.json().catch(() => ({}))) as SqlQueryResult & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Natural-language query failed (HTTP ${res.status})`);
      }
      setSqlInput(data.sql);
      setSqlResult(data);
    } catch (err: unknown) {
      setSqlError(err instanceof Error ? err.message : 'Failed to translate or run natural-language query.');
    } finally {
      setSqlRunning(false);
    }
  };

  const handleInspectTable = async (tableName: string) => {
    if (inspectedTable === tableName && tablePreview) {
      setInspectedTable(null);
      setTablePreview(null);
      return;
    }
    setInspectedTable(tableName);
    setTableLoading(true);
    setTableError(null);
    try {
      const headers: Record<string, string> = {};
      if (adminSession?.token) {
        headers.Authorization = `Bearer ${adminSession.token}`;
      }
      const res = await fetch(`/api/v1/database/tables/${encodeURIComponent(tableName)}?limit=40`, {
        headers,
      });
      const data = (await res.json().catch(() => ({}))) as {
        table: string;
        columns: string[];
        rows: Array<Record<string, unknown>>;
        totalRows: number;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `Unable to read table ${tableName}`);
      }
      setTablePreview(data);
    } catch (err: unknown) {
      setTableError(err instanceof Error ? err.message : 'Failed to inspect SQLite table.');
    } finally {
      setTableLoading(false);
    }
  };

  const handleRunLlmLearning = async (objectiveOverride?: string) => {
    const targetObj = (objectiveOverride ?? llmObjective).trim();
    if (objectiveOverride) setLlmObjective(objectiveOverride);
    setLlmLearningBusy(true);
    setLlmLearnError(null);
    setLlmLearnNotice(null);
    try {
      const res = await fetch('/api/v1/database/learn', {
        method: 'POST',
        headers: buildAuthHeaders(),
        body: JSON.stringify({ objective: targetObj || undefined }),
      });
      const data = (await res.json().catch(() => ({}))) as DbLearningInsight & { error?: string };
      if (!res.ok || !data.id) {
        throw new Error(data.error || `LLM Database Learning failed (HTTP ${res.status})`);
      }
      setLlmInsights((prev) => [data, ...prev]);
      setLlmLearnNotice(
        `LLM scanned sentinelvision.db (${data.queriesExecuted} SQLite queries) and persisted a new learning brief with ${data.recommendedRules.length} rule(s).`,
      );
      await fetchAll();
    } catch (err: unknown) {
      setLlmLearnError(err instanceof Error ? err.message : 'LLM Database Learning failed.');
    } finally {
      setLlmLearningBusy(false);
    }
  };

  const handleApplyInsight = async (
    insightId: string,
    kind: 'rule' | 'playbook' | 'all',
    index?: number,
  ) => {
    setApplyingInsightId(`${insightId}:${kind}:${index ?? 'all'}`);
    setLlmLearnError(null);
    setLlmLearnNotice(null);
    try {
      const res = await fetch(`/api/v1/database/learn/insights/${encodeURIComponent(insightId)}/apply`, {
        method: 'POST',
        headers: buildAuthHeaders(),
        body: JSON.stringify({ kind, index }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        insight?: DbLearningInsight;
        addedRules?: number;
        addedPlaybooks?: number;
        error?: string;
      };
      if (!res.ok || !data.insight) {
        throw new Error(data.error || 'Unable to install learned recommendation.');
      }
      setLlmInsights((prev) => prev.map((i) => (i.id === insightId ? data.insight! : i)));
      setLlmLearnNotice(
        `Installed ${data.addedRules ?? 0} AI rule(s) and ${data.addedPlaybooks ?? 0} safety playbook(s) into sentinelvision.db.`,
      );
      await onDatabaseRestored();
      await fetchAll();
    } catch (err: unknown) {
      setLlmLearnError(err instanceof Error ? err.message : 'Failed to install LLM rule.');
    } finally {
      setApplyingInsightId(null);
    }
  };

  const handleDeleteInsight = async (insightId: string) => {
    try {
      const headers: Record<string, string> = {};
      if (adminSession?.token) headers.Authorization = `Bearer ${adminSession.token}`;
      const res = await fetch(`/api/v1/database/learn/insights/${encodeURIComponent(insightId)}`, {
        method: 'DELETE',
        headers,
      });
      if (res.ok) {
        setLlmInsights((prev) => prev.filter((i) => i.id !== insightId));
        await fetchAll();
      }
    } catch {
      // ignore transient delete error
    }
  };

  const handleSendDatabaseChat = async (promptOverride?: string) => {
    const text = (promptOverride ?? chatInput).trim();
    if (!text) return;
    if (!promptOverride) setChatInput('');
    setChatError(null);
    const userMsg = {
      id: `u-${Date.now()}`,
      role: 'user' as const,
      text,
    };
    const nextHistory = [...chatMessages, userMsg];
    setChatMessages(nextHistory);
    setChatBusy(true);
    try {
      const res = await fetch('/api/v1/database/llm-chat', {
        method: 'POST',
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          message: text,
          history: chatMessages.slice(-6).map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as DatabaseLlmChatResult & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `LLM Database Analyst failed (HTTP ${res.status})`);
      }
      setChatMessages((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          role: 'model',
          text: data.answer,
          sqlSteps: data.sqlSteps,
          durationMs: data.durationMs,
        },
      ]);
    } catch (err: unknown) {
      setChatError(err instanceof Error ? err.message : 'Unable to query LLM Database Analyst.');
    } finally {
      setChatBusy(false);
    }
  };

  const handleBootstrapAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const res = await fetch('/api/v1/database/admins/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: bootstrapName,
          email: bootstrapEmail,
          passcode: bootstrapPasscode,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as DbAdminSession & { error?: string };
      if (!res.ok || !data.token) {
        throw new Error(data.error || 'Failed to register initial administrator.');
      }
      setAdminSession({ token: data.token, expiresAt: data.expiresAt, admin: data.admin });
      setBootstrapName('');
      setBootstrapEmail('');
      setBootstrapPasscode('');
      setAuthNotice(`Super Admin ${data.admin.name} created and signed in.`);
      await fetchAll();
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Failed to create administrator.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const res = await fetch('/api/v1/database/admins/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: loginEmail,
          passcode: loginPasscode,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as DbAdminSession & { error?: string };
      if (!res.ok || !data.token) {
        throw new Error(data.error || 'Invalid administrator email or passcode.');
      }
      setAdminSession({ token: data.token, expiresAt: data.expiresAt, admin: data.admin });
      setLoginPasscode('');
      setAuthNotice(`Signed in as ${data.admin.name} (${data.admin.role}).`);
      await fetchAll();
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleAddAdministrator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminSession) return;
    setCreatingAdmin(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const res = await fetch('/api/v1/database/admins', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminSession.token}`,
        },
        body: JSON.stringify({
          name: newAdminName,
          email: newAdminEmail,
          role: newAdminRole,
          passcode: newAdminPasscode,
          permissions: newAdminPerms,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as DbAdministrator & { error?: string };
      if (!res.ok || !data.id) {
        throw new Error(data.error || 'Unable to add administrator.');
      }
      setNewAdminName('');
      setNewAdminEmail('');
      setNewAdminPasscode('');
      setAuthNotice(`Added administrator ${data.name} (${data.email}).`);
      await fetchAll();
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Unable to add administrator.');
    } finally {
      setCreatingAdmin(false);
    }
  };

  const handleToggleAdminActive = async (adm: DbAdministrator) => {
    if (!adminSession) return;
    setAuthError(null);
    try {
      const res = await fetch(`/api/v1/database/admins/${encodeURIComponent(adm.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminSession.token}`,
        },
        body: JSON.stringify({ active: !adm.active }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Unable to update administrator status.');
      }
      await fetchAll();
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Unable to update administrator.');
    }
  };

  const handleStartEditAdmin = (adm: DbAdministrator) => {
    setEditingAdminId(adm.id);
    setEditAdminName(adm.name);
    setEditAdminEmail(adm.email);
    setEditAdminRole(adm.role);
    setEditAdminPerms([...adm.permissions]);
    setEditAdminPasscode('');
    setAuthError(null);
    setAuthNotice(null);
  };

  const handleSaveEditAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminSession || !editingAdminId) return;
    if (!editAdminName.trim() || !editAdminEmail.trim()) {
      setAuthError('Administrator name and email are required.');
      return;
    }
    setEditAdminSaving(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const payload: Record<string, unknown> = {
        name: editAdminName.trim(),
        email: editAdminEmail.trim(),
        role: editAdminRole,
        permissions: editAdminPerms,
      };
      if (editAdminPasscode.trim()) {
        payload.passcode = editAdminPasscode.trim();
      }
      const res = await fetch(
        `/api/v1/database/admins/${encodeURIComponent(editingAdminId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminSession.token}`,
          },
          body: JSON.stringify(payload),
        },
      );
      const data = (await res.json().catch(() => ({}))) as DbAdministrator & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Unable to save administrator changes.');
      }
      if (adminSession.admin.id === editingAdminId && data.id) {
        setAdminSession((prev) => (prev ? { ...prev, admin: data } : prev));
      }
      setEditingAdminId(null);
      setEditAdminPasscode('');
      setAuthNotice(`Updated administrator ${data.name || editAdminName.trim()}.`);
      await fetchAll();
    } catch (err: unknown) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to save administrator changes.',
      );
    } finally {
      setEditAdminSaving(false);
    }
  };

  const handleDeleteAdmin = async (adm: DbAdministrator) => {
    if (!adminSession) return;
    setAuthError(null);
    try {
      const res = await fetch(`/api/v1/database/admins/${encodeURIComponent(adm.id)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${adminSession.token}`,
        },
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Unable to remove administrator.');
      }
      setAuthNotice(`Removed administrator ${adm.email}.`);
      await fetchAll();
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Unable to remove administrator.');
    }
  };

  const handleDatabaseControl = async (
    payload: Record<string, unknown>,
    successMsg: string,
  ) => {
    if (!adminSession) return;
    setControlBusy(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const res = await fetch('/api/v1/database/control', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminSession.token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Database control action failed.');
      }
      setConfirmPurgeTable(null);
      setAuthNotice(successMsg);
      await onDatabaseRestored();
      await fetchAll();
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Database control action failed.');
    } finally {
      setControlBusy(false);
    }
  };

  const handleBackupFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImporting(true);
    setImportError(null);
    setImportSuccess(null);

    try {
      const rawText = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        throw new Error('Selected file is not valid JSON. Please upload sentinelvision_backup.json.');
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (adminSession?.token) {
        headers.Authorization = `Bearer ${adminSession.token}`;
      }

      const res = await fetch('/api/v1/database/import', {
        method: 'POST',
        headers,
        body: JSON.stringify(parsed),
      });
      const result = (await res.json().catch(() => ({}))) as {
        restored?: boolean;
        restoredTables?: number;
        counts?: DatabaseSummaryResponse['counts'];
        error?: string;
      };

      if (!res.ok || !result.restored) {
        throw new Error(result.error || `Restore failed (HTTP ${res.status})`);
      }

      await onDatabaseRestored();
      await fetchAll();
      const totalRows = result.counts
        ? Object.values(result.counts).reduce((acc, n) => acc + n, 0)
        : 0;
      setImportSuccess(
        `Restored ${result.restoredTables ?? 0} tables (${totalRows} total records) from ${file.name}.`,
      );
    } catch (err: unknown) {
      setImportError(err instanceof Error ? err.message : 'Failed to import database backup.');
    } finally {
      setImporting(false);
    }
  };

  const counts = summary?.counts;
  const totalRecords = counts
    ? counts.streams +
      counts.zones +
      counts.events +
      counts.roster +
      counts.attendanceLog +
      counts.registeredPlates +
      counts.plateLog +
      counts.savedViews +
      (counts.administrators ?? 0) +
      (counts.aiModelProfiles ?? 0) +
      (counts.learnedSiteMemory ?? 0) +
      (counts.safetyPlaybooks ?? 0) +
      (counts.dbLearningInsights ?? 0) +
      2 // ai_policy + db_metadata
    : 0;

  const exportLocked = Boolean(adminStatus?.requireAdminForExport && adminStatus?.hasAdmins);
  const canDownloadExports = !exportLocked || Boolean(adminSession?.admin.permissions.includes('export_db'));
  const canManageAdmins = Boolean(adminSession?.admin.permissions.includes('manage_admins'));
  const canPurgeTables = Boolean(adminSession?.admin.permissions.includes('purge_tables'));
  const canImportBackup = !adminStatus?.hasAdmins || Boolean(adminSession?.admin.permissions.includes('import_db'));

  const tableRows: Array<{ table: string; label: string; rows: number; note: string }> = [
    {
      table: 'db_learning_insights',
      label: 'LLM Database Learning Insights',
      rows: counts?.dbLearningInsights ?? llmInsights.length,
      note: 'SQL-grounded patterns, evidence queries & recommended rules discovered by Gemini LLM',
    },
    {
      table: 'ai_model_profiles',
      label: 'Installed Vision Model Profiles',
      rows: counts?.aiModelProfiles ?? 0,
      note: 'Knowledge packs learned from YOLOv8, RT-DETR, FireNet, InsightFace, PaddleOCR & custom models',
    },
    {
      table: 'learned_site_memory',
      label: 'Adaptive Site Learning Memory',
      rows: counts?.learnedSiteMemory ?? 0,
      note: 'Operator feedback rules & false-positive suppressions injected into live vision prompts',
    },
    {
      table: 'safety_playbooks',
      label: 'Compound Safety Playbooks',
      rows: counts?.safetyPlaybooks ?? 0,
      note: 'Multi-model escalation rules correlating fire, PPE, zones & ANPR signals',
    },
    {
      table: 'streams',
      label: 'Streams & Cameras',
      rows: counts?.streams ?? 0,
      note: 'RTSP/NVR endpoints, mobile uplinks, confidence thresholds & active AI modules',
    },
    {
      table: 'zones',
      label: 'ROI Zones',
      rows: counts?.zones ?? 0,
      note: 'Normalized polygon vertices, severity levels & target detection classes',
    },
    {
      table: 'events',
      label: 'Detection & Accident Events',
      rows: counts?.events ?? 0,
      note: 'Fire/smoke alerts, safety violations, acknowledgements, bounding boxes & timestamps',
    },
    {
      table: 'roster',
      label: 'Face Roster',
      rows: counts?.roster ?? 0,
      note: 'Enrolled personnel IDs, departments, roles & reference snapshots',
    },
    {
      table: 'attendance_log',
      label: 'Attendance Log',
      rows: counts?.attendanceLog ?? 0,
      note: 'Facial recognition check-ins matched to camera streams',
    },
    {
      table: 'registered_plates',
      label: 'Registered Plates (ANPR)',
      rows: counts?.registeredPlates ?? 0,
      note: 'Authorized/watchlist license plates, owners, vehicle models & regions',
    },
    {
      table: 'plate_log',
      label: 'Plate Read Log',
      rows: counts?.plateLog ?? 0,
      note: 'Detected license plates, vehicle type/color, confidence & match status',
    },
    {
      table: 'saved_views',
      label: 'Saved Multi-Camera Views',
      rows: counts?.savedViews ?? 0,
      note: 'Grid layouts and pinned camera groups',
    },
    {
      table: 'db_administrators',
      label: 'Database Administrators',
      rows: counts?.administrators ?? adminStatus?.totalAdmins ?? 0,
      note: 'Role-based administrator accounts and permissions (credentials never exported)',
    },
    {
      table: 'ai_policy',
      label: 'AI Policy & Audio Alerts',
      rows: 1,
      note: 'Global PPE/Fire/ANPR/accident toggles, recipient email & per-severity alert sounds',
    },
    {
      table: 'db_metadata',
      label: 'Schema Metadata',
      rows: 4,
      note: 'Schema version, export timestamp & target platform compatibility manifest',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Primary Export Hero Card */}
      <section className="sv-panel rounded-lg p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-5">
          <div className="space-y-2 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <Database className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>Schema {summary?.schemaVersion ?? '1.1.0'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{totalRecords} total records</span>
              <span aria-hidden="true">·</span>
              <span>Passwords &amp; secret tokens masked</span>
              {exportLocked && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-amber-300 font-medium">
                    <Lock className="w-3 h-3" /> Export Protected by Admin
                  </span>
                </>
              )}
            </div>
            <h2 className="text-lg font-semibold text-slate-100">
              Portable Cross-Platform Program Database
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Collects every SentinelVision configuration, camera stream, ROI zone, accident &amp; incident log, face attendance roster, ANPR vehicle database, and administrator registry into native SQLite 3, portable SQL, and JSON formats ready for Server, Laptop, iOS, and Android.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={fetchAll}
              disabled={loading}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh Counts
            </button>
            <button
              type="button"
              disabled={!canDownloadExports || downloadingFormat !== null}
              onClick={() =>
                void handleAuthorizedDownload(
                  '/api/v1/database/export.zip',
                  'sentinelvision-database-bundle.zip',
                )
              }
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Archive className="w-3.5 h-3.5" />
              {downloadingFormat === 'sentinelvision-database-bundle.zip'
                ? 'Packaging ZIP...'
                : 'Download Complete Bundle (.zip)'}
            </button>
          </div>
        </div>

        {/* Direct Format Downloads */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-800/80">
          <button
            type="button"
            disabled={!canDownloadExports || downloadingFormat !== null}
            onClick={() =>
              void handleAuthorizedDownload('/api/v1/database/export.sqlite', 'sentinelvision.db')
            }
            className="flex items-center justify-between gap-3 p-3.5 bg-[#0B0F17] border border-slate-800 hover:border-sky-500/50 rounded-md transition-colors group text-left cursor-pointer disabled:opacity-50"
          >
            <div className="flex items-center gap-3 min-w-0">
              <HardDrive className="w-4 h-4 text-sky-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100 group-hover:text-sky-300 truncate">
                  SQLite 3 Binary (.db)
                </div>
                <div className="text-[11px] font-mono text-slate-400 truncate">
                  sentinelvision.db · Server / Laptop / iOS / Android
                </div>
              </div>
            </div>
            <Download className="w-4 h-4 text-slate-400 group-hover:text-sky-300 shrink-0" />
          </button>

          <button
            type="button"
            disabled={!canDownloadExports || downloadingFormat !== null}
            onClick={() =>
              void handleAuthorizedDownload(
                '/api/v1/database/export.sql',
                'sentinelvision_schema.sql',
              )
            }
            className="flex items-center justify-between gap-3 p-3.5 bg-[#0B0F17] border border-slate-800 hover:border-sky-500/50 rounded-md transition-colors group text-left cursor-pointer disabled:opacity-50"
          >
            <div className="flex items-center gap-3 min-w-0">
              <FileCode2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100 group-hover:text-emerald-300 truncate">
                  Portable SQL Dump (.sql)
                </div>
                <div className="text-[11px] font-mono text-slate-400 truncate">
                  sentinelvision_schema.sql · SQLite / Postgres / MySQL
                </div>
              </div>
            </div>
            <Download className="w-4 h-4 text-slate-400 group-hover:text-emerald-300 shrink-0" />
          </button>

          <button
            type="button"
            disabled={!canDownloadExports || downloadingFormat !== null}
            onClick={() =>
              void handleAuthorizedDownload(
                '/api/v1/database/export.json',
                'sentinelvision_backup.json',
              )
            }
            className="flex items-center justify-between gap-3 p-3.5 bg-[#0B0F17] border border-slate-800 hover:border-sky-500/50 rounded-md transition-colors group text-left cursor-pointer disabled:opacity-50"
          >
            <div className="flex items-center gap-3 min-w-0">
              <FileJson className="w-4 h-4 text-amber-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100 group-hover:text-amber-300 truncate">
                  JSON Backup (.json)
                </div>
                <div className="text-[11px] font-mono text-slate-400 truncate">
                  sentinelvision_backup.json · Re-importable snapshot
                </div>
              </div>
            </div>
            <Download className="w-4 h-4 text-slate-400 group-hover:text-amber-300 shrink-0" />
          </button>
        </div>

        {error && (
          <div className="p-3 bg-red-950/30 border border-red-800/60 rounded text-xs text-red-200">
            {error}
          </div>
        )}
      </section>

      {/* Live On-Disk SQLite 3 Engine Status Strip */}
      {summary?.engineStatus && (
        <section className="grid grid-cols-2 lg:grid-cols-4 bg-[#111827] border border-slate-800 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-800">
          <div className="px-5 py-3.5">
            <div className="text-xs text-slate-400">Active SQLite 3 Engine</div>
            <div className="text-sm font-semibold font-mono tabular-nums text-emerald-300 mt-0.5">
              v{summary.engineStatus.sqliteVersion} · {summary.engineStatus.dbFileName}
            </div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-xs text-slate-400">On-Disk Database Size</div>
            <div className="text-sm font-semibold font-mono tabular-nums text-slate-100 mt-0.5">
              {formatBytes(summary.engineStatus.fileSizeBytes)} · {summary.engineStatus.tableCount} tables
            </div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-xs text-slate-400">Model Knowledge &amp; Rules</div>
            <div className="text-sm font-semibold font-mono tabular-nums text-sky-300 mt-0.5">
              {summary.engineStatus.installedModelCount} models · {summary.engineStatus.learnedRuleCount} rules · {summary.engineStatus.activePlaybookCount} playbooks
            </div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-xs text-slate-400">Last Disk Sync</div>
            <div className="text-sm font-semibold font-mono tabular-nums text-slate-200 mt-0.5">
              {new Date(summary.engineStatus.lastSyncedAt).toLocaleTimeString([], {
                hour12: false,
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })}
            </div>
          </div>
        </section>
      )}

      {/* Interactive SQLite 3 Workbench + Natural-Language Investigative Search */}
      <section className="sv-panel rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Terminal className="w-4 h-4 text-sky-400" />
              Live SQL Query Workbench &amp; AI Investigative Search
            </h3>
            <p className="text-xs text-slate-400">
              Ask questions in plain English (translated to SQLite 3 SELECT queries) or run direct read-only SQL against the live sentinelvision.db database.
            </p>
          </div>
        </div>

        {/* Plain English Ask-Database Bar */}
        <div className="space-y-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAskNlSql();
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <div className="relative flex-1">
              <Sparkles className="w-3.5 h-3.5 text-sky-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Ask your security database in plain English (e.g. Which camera has the most fire or PPE alerts?)..."
                value={nlQuestion}
                onChange={(e) => setNlQuestion(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
            <button
              type="submit"
              disabled={sqlRunning || !nlQuestion.trim() || !canDownloadExports}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {sqlRunning ? 'Querying...' : 'Ask Database (AI → SQL)'}
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-500 mr-1">Quick queries:</span>
            {QUICK_NL_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={sqlRunning || !canDownloadExports}
                onClick={() => void handleAskNlSql(q)}
                className="px-2.5 py-1 text-[11px] text-slate-300 bg-[#0B0F17] border border-slate-800 hover:border-sky-500/60 hover:text-sky-200 rounded transition-colors cursor-pointer disabled:opacity-40"
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        {/* Direct Read-Only SQL Editor */}
        <div className="space-y-2 pt-2 border-t border-slate-800/80">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="sv-sql-editor" className="text-[11px] font-medium text-slate-400">
              SQLite 3 Read-Only Console (SELECT · WITH · EXPLAIN · PRAGMA)
            </label>
            <button
              type="button"
              disabled={sqlRunning || !sqlInput.trim() || !canDownloadExports}
              onClick={() => void handleRunSql()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Play className="w-3 h-3 text-emerald-400" />
              Run SQL
            </button>
          </div>
          <textarea
            id="sv-sql-editor"
            rows={3}
            value={sqlInput}
            onChange={(e) => setSqlInput(e.target.value)}
            className="w-full p-3 text-xs font-mono bg-[#0B0F17] border border-slate-800 rounded-md text-sky-200 focus:outline-none focus:border-sky-500"
          />
        </div>

        {sqlError && (
          <div className="p-3 bg-red-950/35 border border-red-800/60 rounded text-xs text-red-200">
            {sqlError}
          </div>
        )}

        {sqlResult && (
          <div className="space-y-2 border border-slate-800 rounded-md overflow-hidden bg-[#0B0F17]">
            <div className="px-4 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-slate-300 truncate">
                {sqlResult.explanation ? (
                  <span>{sqlResult.explanation}</span>
                ) : (
                  <span className="font-mono text-sky-300">Query Executed</span>
                )}
              </div>
              <div className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                {sqlResult.rowCount} rows · {sqlResult.executionMs} ms
              </div>
            </div>

            {sqlResult.rows.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500">
                Query returned 0 rows.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-80">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-[11px] text-slate-400 bg-[#111827]">
                      {sqlResult.columns.map((col) => (
                        <th key={col} className="py-2 px-3.5 font-mono font-medium whitespace-nowrap">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {sqlResult.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-slate-800/35">
                        {sqlResult.columns.map((col) => {
                          const val = row[col];
                          const formatted =
                            val === null || val === undefined
                              ? 'NULL'
                              : typeof val === 'string' && val.length > 110
                              ? `${val.slice(0, 110)}…`
                              : String(val);
                          return (
                            <td
                              key={col}
                              className="py-2 px-3.5 font-mono tabular-nums text-slate-200 whitespace-nowrap"
                            >
                              {formatted}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* LLM Database Learning & SQL-Grounded Analyst */}
      <section className="sv-panel rounded-lg p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-800">
          <div className="space-y-1 max-w-3xl">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Brain className="w-4 h-4 text-emerald-400" />
              LLM Database Learning &amp; SQL-Grounded Analyst
            </h3>
            <p className="text-xs text-slate-400">
              Gemini reads live tables in sentinelvision.db using read-only SQLite tool calls, discovers operational patterns and false-positive trends, stores learned insights in SQLite, and installs rules directly into live camera detection.
            </p>
          </div>

          <div className="inline-flex p-1 bg-[#0B0F17] border border-slate-800 rounded-md shrink-0">
            <button
              type="button"
              onClick={() => setLlmTab('learn')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                llmTab === 'learn' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
              Autonomous Learning ({llmInsights.length})
            </button>
            <button
              type="button"
              onClick={() => setLlmTab('chat')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                llmTab === 'chat' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
              LLM Analyst Chat
            </button>
          </div>
        </div>

        {llmLearnError && (
          <div className="p-3 bg-red-950/35 border border-red-800/60 rounded text-xs text-red-200">
            {llmLearnError}
          </div>
        )}
        {llmLearnNotice && (
          <div className="p-3 bg-emerald-950/30 border border-emerald-800/60 rounded text-xs text-emerald-200">
            {llmLearnNotice}
          </div>
        )}

        {llmTab === 'learn' && (
          <div className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleRunLlmLearning();
              }}
              className="flex flex-col sm:flex-row gap-2"
            >
              <input
                type="text"
                placeholder="Learning objective (optional — e.g. Detect false positives on Loading Bay Apron or propose new PPE playbooks)..."
                value={llmObjective}
                onChange={(e) => setLlmObjective(e.target.value)}
                className="flex-1 px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={llmLearningBusy || !canDownloadExports}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Brain className="w-3.5 h-3.5" />
                {llmLearningBusy ? 'LLM Scanning SQLite...' : 'Learn From Database'}
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 mr-1">Learning presets:</span>
              {QUICK_LLM_LEARNING_OBJECTIVES.map((obj) => (
                <button
                  key={obj}
                  type="button"
                  disabled={llmLearningBusy || !canDownloadExports}
                  onClick={() => void handleRunLlmLearning(obj)}
                  className="px-2.5 py-1 text-[11px] text-slate-300 bg-[#0B0F17] border border-slate-800 hover:border-emerald-500/60 hover:text-emerald-200 rounded transition-colors cursor-pointer disabled:opacity-40"
                >
                  {obj}
                </button>
              ))}
            </div>

            {llmInsights.length === 0 ? (
              <div className="p-6 bg-[#0B0F17] border border-slate-800 rounded-md text-center text-xs text-slate-400">
                No LLM learning scans saved yet. Click <span className="text-slate-200 font-medium">Learn From Database</span> to analyze live SQLite records and distill adaptive AI rules.
              </div>
            ) : (
              <div className="space-y-3">
                {llmInsights.map((ins) => {
                  const hasPending =
                    ins.recommendedRules.some((r) => !r.applied) ||
                    ins.recommendedPlaybooks.some((p) => !p.applied);
                  return (
                    <div
                      key={ins.id}
                      className="bg-[#0B0F17] border border-slate-800 rounded-md p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-400">
                            <span className="text-emerald-300">{ins.model}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{ins.queriesExecuted} SQL queries</span>
                            <span aria-hidden="true">·</span>
                            <span>{new Date(ins.createdAt).toLocaleString()}</span>
                          </div>
                          <h4 className="text-xs font-semibold text-slate-100">{ins.objective}</h4>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={!canDownloadExports}
                            onClick={() => {
                              setSqlInput(ins.evidenceSql);
                              void handleRunSql(ins.evidenceSql);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-sky-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer disabled:opacity-40"
                          >
                            <Play className="w-3 h-3" />
                            Run Evidence SQL
                          </button>
                          {hasPending && (
                            <button
                              type="button"
                              disabled={applyingInsightId !== null || !canDownloadExports}
                              onClick={() => void handleApplyInsight(ins.id, 'all')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded cursor-pointer disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              Install All to AI Memory
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Delete insight ${ins.id}`}
                            disabled={!canDownloadExports}
                            onClick={() => void handleDeleteInsight(ins.id)}
                            className="p-1 text-slate-500 hover:text-red-300 cursor-pointer disabled:opacity-40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <p className="text-xs text-slate-300 leading-relaxed">{ins.summary}</p>

                      {ins.keyFindings.length > 0 && (
                        <ul className="space-y-1 text-xs text-slate-400 list-disc pl-5">
                          {ins.keyFindings.map((f, fIdx) => (
                            <li key={fIdx}>{f}</li>
                          ))}
                        </ul>
                      )}

                      {(ins.recommendedRules.length > 0 || ins.recommendedPlaybooks.length > 0) && (
                        <div className="pt-2 border-t border-slate-800/80 grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                          {ins.recommendedRules.map((rule, rIdx) => (
                            <div
                              key={rIdx}
                              className="p-3 bg-[#111827] border border-slate-800 rounded flex items-start justify-between gap-3"
                            >
                              <div className="space-y-1 min-w-0">
                                <div className="text-[11px] font-mono text-emerald-300 truncate">
                                  Rule · {rule.targetLabel} ({rule.streamId})
                                </div>
                                <div className="text-xs text-slate-200">{rule.visualCue}</div>
                                <div className="text-[11px] text-slate-400">{rule.actionGuidance}</div>
                              </div>
                              <button
                                type="button"
                                disabled={Boolean(rule.applied) || applyingInsightId !== null || !canDownloadExports}
                                onClick={() => void handleApplyInsight(ins.id, 'rule', rIdx)}
                                className={`px-2.5 py-1 text-[11px] font-semibold rounded shrink-0 whitespace-nowrap ${
                                  rule.applied
                                    ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-700/60'
                                    : 'bg-sky-600 hover:bg-sky-500 text-white cursor-pointer'
                                }`}
                              >
                                {rule.applied ? 'Installed' : 'Install Rule'}
                              </button>
                            </div>
                          ))}
                          {ins.recommendedPlaybooks.map((pb, pIdx) => (
                            <div
                              key={pIdx}
                              className="p-3 bg-[#111827] border border-slate-800 rounded flex items-start justify-between gap-3"
                            >
                              <div className="space-y-1 min-w-0">
                                <div className="text-[11px] font-mono text-amber-300 inline-flex items-center gap-1">
                                  <Workflow className="w-3 h-3" />
                                  Playbook · {pb.outputLabel}
                                </div>
                                <div className="text-xs font-medium text-slate-100">{pb.name}</div>
                                <div className="text-[11px] text-slate-400">
                                  Signals: {pb.requiredSignals.join(pb.matchMode === 'all' ? ' + ' : ' OR ')}
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={Boolean(pb.applied) || applyingInsightId !== null || !canDownloadExports}
                                onClick={() => void handleApplyInsight(ins.id, 'playbook', pIdx)}
                                className={`px-2.5 py-1 text-[11px] font-semibold rounded shrink-0 whitespace-nowrap ${
                                  pb.applied
                                    ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-700/60'
                                    : 'bg-amber-600 hover:bg-amber-500 text-white cursor-pointer'
                                }`}
                              >
                                {pb.applied ? 'Installed' : 'Install Playbook'}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {llmTab === 'chat' && (
          <div className="space-y-3">
            {chatError && (
              <div className="p-3 bg-red-950/35 border border-red-800/60 rounded text-xs text-red-200">
                {chatError}
              </div>
            )}

            <div className="bg-[#0B0F17] border border-slate-800 rounded-md p-4 space-y-3 max-h-96 overflow-y-auto">
              {chatMessages.length === 0 ? (
                <div className="text-xs text-slate-400 space-y-2 py-2">
                  <p className="flex items-center gap-2 text-slate-300 font-medium">
                    <Bot className="w-4 h-4 text-sky-400" />
                    Ask the LLM Analyst anything about your SQLite database, false positives, or camera trends.
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      'Which camera generates the most alerts and what should we tune?',
                      'Summarize which AI models and learned rules are currently active',
                      'Check if any blocked license plates or attendance anomalies exist',
                    ].map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        disabled={chatBusy || !canDownloadExports}
                        onClick={() => void handleSendDatabaseChat(prompt)}
                        className="px-2.5 py-1 text-[11px] text-slate-300 bg-[#111827] border border-slate-800 hover:border-sky-500/60 rounded cursor-pointer"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                chatMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`p-3 rounded-md text-xs space-y-2 ${
                      msg.role === 'user'
                        ? 'bg-sky-950/40 border border-sky-800/60 text-slate-100 ml-8'
                        : 'bg-[#111827] border border-slate-800 text-slate-200 mr-8'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                      <span>{msg.role === 'user' ? 'Operator' : 'LLM Database Analyst'}</span>
                      {typeof msg.durationMs === 'number' && (
                        <span className="tabular-nums">
                          {msg.sqlSteps?.length ?? 0} SQL queries · {msg.durationMs} ms
                        </span>
                      )}
                    </div>
                    <div className="whitespace-pre-wrap leading-relaxed">{msg.text}</div>
                    {msg.sqlSteps && msg.sqlSteps.length > 0 && (
                      <div className="pt-2 border-t border-slate-800/80 space-y-1">
                        {msg.sqlSteps.map((st, idx) => (
                          <div
                            key={idx}
                            className="text-[11px] font-mono text-sky-300/90 flex items-center justify-between gap-2 bg-[#0B0F17] px-2.5 py-1 rounded"
                          >
                            <span className="truncate">{st.sql}</span>
                            <span className="text-slate-400 shrink-0 tabular-nums">
                              {st.error ? 'ERR' : `${st.rowCount} rows`}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendDatabaseChat();
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                placeholder="Ask the LLM Analyst to query and learn from sentinelvision.db..."
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                className="flex-1 px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-500"
              />
              <button
                type="submit"
                disabled={chatBusy || !chatInput.trim() || !canDownloadExports}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                {chatBusy ? 'Analyzing...' : 'Ask Analyst'}
              </button>
            </form>
          </div>
        )}
      </section>

      {/* Database Administrator Control Center */}
      <section className="sv-panel rounded-lg p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-800">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-sky-400" />
              Database Administrator &amp; Access Control
            </h3>
            <p className="text-xs text-slate-400">
              Add database administrators with role-based permissions to control database exports, backup restores, table purges, and user management.
            </p>
          </div>

          <div className="flex items-center gap-3">
            {adminSession ? (
              <div className="flex items-center gap-3 bg-[#0B0F17] border border-emerald-700/60 rounded-md px-3 py-1.5 text-xs">
                <Unlock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <span className="font-semibold text-emerald-200">{adminSession.admin.name}</span>
                  <span className="text-slate-400 ml-1.5 font-mono">
                    ({adminSession.admin.role})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAdminSession(null);
                    setAuthNotice('Administrator session locked.');
                  }}
                  className="inline-flex items-center gap-1 text-slate-400 hover:text-white cursor-pointer ml-1"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Lock
                </button>
              </div>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-400 font-mono">
                <Lock className="w-3.5 h-3.5 text-amber-400" />
                {adminStatus?.hasAdmins
                  ? `${adminStatus.activeAdmins} active admin(s) · Session locked`
                  : 'No administrator configured yet'}
              </span>
            )}
          </div>
        </div>

        {authError && (
          <div className="p-3 bg-red-950/35 border border-red-800/60 rounded text-xs text-red-200">
            {authError}
          </div>
        )}
        {authNotice && (
          <div className="p-3 bg-emerald-950/30 border border-emerald-800/60 rounded text-xs text-emerald-200">
            {authNotice}
          </div>
        )}

        {/* First-Run Bootstrap OR Sign-In when not authenticated */}
        {!adminSession && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {!adminStatus?.hasAdmins && !adminStatus?.masterPasscodeConfigured ? (
              <form
                onSubmit={handleBootstrapAdmin}
                className="bg-[#0B0F17] border border-slate-800 rounded-md p-4 space-y-3 lg:col-span-2"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                  <UserPlus className="w-4 h-4 text-sky-400" />
                  Create Primary Database Super Administrator
                </div>
                <p className="text-xs text-slate-400">
                  Set up the first administrator account to lock and manage all database tables, exports, and backup restores. Credentials are hashed on the server with scrypt.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <input
                    type="text"
                    required
                    placeholder="Full Name (e.g. Ahmed Admin)"
                    value={bootstrapName}
                    onChange={(e) => setBootstrapName(e.target.value)}
                    className="px-3 py-2 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                  />
                  <input
                    type="email"
                    required
                    placeholder="Admin Email"
                    value={bootstrapEmail}
                    onChange={(e) => setBootstrapEmail(e.target.value)}
                    className="px-3 py-2 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Passcode (min 6 chars)"
                    value={bootstrapPasscode}
                    onChange={(e) => setBootstrapPasscode(e.target.value)}
                    className="px-3 py-2 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  disabled={authLoading}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded cursor-pointer disabled:opacity-50"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {authLoading ? 'Creating Super Admin...' : 'Add First Administrator & Unlock'}
                </button>
              </form>
            ) : (
              <form
                onSubmit={handleAdminLogin}
                className="bg-[#0B0F17] border border-slate-800 rounded-md p-4 space-y-3 lg:col-span-2"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                  <KeyRound className="w-4 h-4 text-sky-400" />
                  Administrator Sign-In to Control Database
                </div>
                <p className="text-xs text-slate-400">
                  Sign in with an administrator email and passcode to add more admins, purge tables, toggle export locks, or restore backups.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <input
                    type="email"
                    required={!adminStatus?.masterPasscodeConfigured}
                    placeholder="Administrator Email"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    className="px-3 py-2 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                  />
                  <input
                    type="password"
                    required
                    placeholder="Administrator Passcode"
                    value={loginPasscode}
                    onChange={(e) => setLoginPasscode(e.target.value)}
                    className="px-3 py-2 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={authLoading}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded cursor-pointer disabled:opacity-50"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    {authLoading ? 'Verifying...' : 'Unlock Database Control'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* Authenticated Admin Controls: Add Admins + Table Control + Directory */}
        {adminSession && (
          <div className="space-y-5">
            {canManageAdmins && (
              <form
                onSubmit={handleAddAdministrator}
                className="bg-[#0B0F17] border border-slate-800 rounded-md p-4 space-y-3"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                  <UserPlus className="w-4 h-4 text-sky-400" />
                  Add Database Administrator
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <input
                    type="text"
                    required
                    placeholder="Full Name"
                    value={newAdminName}
                    onChange={(e) => setNewAdminName(e.target.value)}
                    className="px-3 py-2 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                  />
                  <input
                    type="email"
                    required
                    placeholder="Email Address"
                    value={newAdminEmail}
                    onChange={(e) => setNewAdminEmail(e.target.value)}
                    className="px-3 py-2 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                  />
                  <select
                    aria-label="Administrator role"
                    value={newAdminRole}
                    onChange={(e) => {
                      const r = e.target.value as DbAdminRole;
                      setNewAdminRole(r);
                      setNewAdminPerms([...ROLE_DEFAULT_PERMS[r]]);
                    }}
                    className="px-3 py-2 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                  >
                    <option value="super_admin">Super Admin (Full Control)</option>
                    <option value="db_admin">Database Admin (Export/Import/Purge)</option>
                    <option value="auditor">Auditor (Export Only)</option>
                  </select>
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Passcode (min 6 chars)"
                    value={newAdminPasscode}
                    onChange={(e) => setNewAdminPasscode(e.target.value)}
                    className="px-3 py-2 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="text-slate-400">Permissions:</span>
                    {ALL_PERMISSIONS.map((perm) => {
                      const checked = newAdminPerms.includes(perm.id);
                      return (
                        <label
                          key={perm.id}
                          className="inline-flex items-center gap-1.5 text-slate-200 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setNewAdminPerms((prev) =>
                                checked
                                  ? prev.filter((p) => p !== perm.id)
                                  : [...prev, perm.id],
                              )
                            }
                            className="accent-sky-500"
                          />
                          <span>{perm.label}</span>
                        </label>
                      );
                    })}
                  </div>

                  <button
                    type="submit"
                    disabled={creatingAdmin}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded cursor-pointer disabled:opacity-50"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    {creatingAdmin ? 'Adding...' : 'Add Administrator'}
                  </button>
                </div>
              </form>
            )}

            {/* Database Protection & Purge Controls */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-[#0B0F17] border border-slate-800 rounded-md p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-100">
                      Lock Database Downloads to Signed-In Admins
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      Require administrator authentication before exporting .db, .sql, .json, or .zip files.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    disabled={!canManageAdmins || controlBusy}
                    aria-checked={exportLocked}
                    onClick={() =>
                      void handleDatabaseControl(
                        { action: 'toggle_export_lock', enabled: !exportLocked },
                        !exportLocked
                          ? 'Database exports now require administrator authentication.'
                          : 'Database exports unlocked for console users.',
                      )
                    }
                    className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer disabled:opacity-50 ${
                      exportLocked ? 'bg-sky-600' : 'bg-slate-700'
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                        exportLocked ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-3">
                  <span className="text-[11px] text-slate-400">
                    Flush and compact persisted server database snapshot
                  </span>
                  <button
                    type="button"
                    disabled={controlBusy}
                    onClick={() =>
                      void handleDatabaseControl(
                        { action: 'compact_state' },
                        'Database state flushed and compacted on server.',
                      )
                    }
                    className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#111827] border border-slate-700 hover:bg-slate-800 rounded cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    Compact &amp; Save DB
                  </button>
                </div>
              </div>

              <div className="bg-[#0B0F17] border border-slate-800 rounded-md p-4 space-y-2.5">
                <div className="text-xs font-semibold text-slate-100">
                  Controlled Table Purge / Reset
                </div>
                <p className="text-[11px] text-slate-400">
                  Select a table to clear its rows. Requires purge_tables administrator permission.
                </p>
                <div className="flex flex-wrap gap-2">
                  {PURGEABLE_TABLES.map((tbl) =>
                    confirmPurgeTable === tbl.id ? (
                      <div
                        key={tbl.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-red-950/60 border border-red-600 rounded text-[11px]"
                      >
                        <span className="text-red-200">Clear {tbl.label}?</span>
                        <button
                          type="button"
                          disabled={controlBusy}
                          onClick={() =>
                            void handleDatabaseControl(
                              { action: 'purge_table', table: tbl.id },
                              `Cleared table "${tbl.id}" as ${adminSession.admin.name}.`,
                            )
                          }
                          className="px-2 py-0.5 bg-red-600 hover:bg-red-500 text-white font-semibold rounded cursor-pointer"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmPurgeTable(null)}
                          className="text-slate-300 hover:text-white cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        key={tbl.id}
                        type="button"
                        disabled={!canPurgeTables || controlBusy}
                        onClick={() => setConfirmPurgeTable(tbl.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-300 bg-[#111827] border border-slate-800 hover:border-red-700/70 hover:text-red-300 rounded cursor-pointer disabled:opacity-40"
                      >
                        <Trash2 className="w-3 h-3" />
                        {tbl.label}
                      </button>
                    ),
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Administrators Directory */}
        {adminStatus && adminStatus.admins.length > 0 && (
          <div className="border border-slate-800 rounded-md overflow-hidden">
            <div className="px-4 py-2.5 bg-[#0B0F17] border-b border-slate-800 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-200 inline-flex items-center gap-2">
                <Users className="w-3.5 h-3.5 text-sky-400" />
                Registered Database Administrators ({adminStatus.admins.length})
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] text-slate-400 bg-[#0B0F17]">
                    <th className="py-2 px-4 font-medium">Name</th>
                    <th className="py-2 px-4 font-medium">Email</th>
                    <th className="py-2 px-4 font-medium">Role</th>
                    <th className="py-2 px-4 font-medium">Permissions</th>
                    <th className="py-2 px-4 font-medium">Status</th>
                    {canManageAdmins && <th className="py-2 px-4 font-medium text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {adminStatus.admins.map((adm) => (
                    <React.Fragment key={adm.id}>
                      <tr className="hover:bg-slate-800/30">
                        <td className="py-2.5 px-4 font-medium text-slate-100 whitespace-nowrap">
                          {adm.name}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-300 whitespace-nowrap">
                          {adm.email}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-sky-300 whitespace-nowrap">
                          {adm.role}
                        </td>
                        <td className="py-2.5 px-4 text-slate-400">
                          {adm.permissions.join(', ')}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span
                            className={
                              adm.active ? 'text-emerald-400 font-medium' : 'text-amber-400 font-medium'
                            }
                          >
                            {adm.active ? 'Active' : 'Suspended'}
                          </span>
                        </td>
                        {canManageAdmins && (
                          <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-2">
                            <button
                              type="button"
                              aria-label={`Edit administrator ${adm.name}`}
                              onClick={() => handleStartEditAdmin(adm)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-sky-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleAdminActive(adm)}
                              className="px-2 py-1 text-[11px] text-slate-200 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                            >
                              {adm.active ? 'Suspend' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteAdmin(adm)}
                              className="px-2 py-1 text-[11px] text-red-300 bg-red-950/50 hover:bg-red-900/60 border border-red-800/60 rounded cursor-pointer"
                            >
                              Remove
                            </button>
                          </td>
                        )}
                      </tr>
                      {canManageAdmins && editingAdminId === adm.id && (
                        <tr className="bg-[#0B0F17]">
                          <td colSpan={6} className="p-4 border-t border-sky-500/40">
                            <form onSubmit={handleSaveEditAdmin} className="space-y-3">
                              <div className="text-[11px] font-semibold text-sky-300">
                                Edit Administrator ({adm.name})
                              </div>
                              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                                <input
                                  type="text"
                                  required
                                  placeholder="Full Name"
                                  value={editAdminName}
                                  onChange={(e) => setEditAdminName(e.target.value)}
                                  className="px-3 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                                />
                                <input
                                  type="email"
                                  required
                                  placeholder="Admin Email"
                                  value={editAdminEmail}
                                  onChange={(e) => setEditAdminEmail(e.target.value)}
                                  className="px-3 py-1.5 text-xs font-mono bg-[#111827] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                                />
                                <select
                                  value={editAdminRole}
                                  onChange={(e) => {
                                    const nextRole = e.target.value as DbAdminRole;
                                    setEditAdminRole(nextRole);
                                    setEditAdminPerms(ROLE_DEFAULT_PERMS[nextRole]);
                                  }}
                                  className="px-3 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                                >
                                  <option value="super_admin">super_admin (Full Control)</option>
                                  <option value="db_admin">db_admin (Export + Purge)</option>
                                  <option value="auditor">auditor (Export Only)</option>
                                </select>
                                <input
                                  type="password"
                                  minLength={6}
                                  placeholder="New Passcode (optional)"
                                  value={editAdminPasscode}
                                  onChange={(e) => setEditAdminPasscode(e.target.value)}
                                  className="px-3 py-1.5 text-xs font-mono bg-[#111827] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                                />
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex flex-wrap items-center gap-3">
                                  {ALL_PERMISSIONS.map((perm) => {
                                    const checked = editAdminPerms.includes(perm.id);
                                    return (
                                      <label
                                        key={perm.id}
                                        className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={() =>
                                            setEditAdminPerms((prev) =>
                                              prev.includes(perm.id)
                                                ? prev.filter((p) => p !== perm.id)
                                                : [...prev, perm.id],
                                            )
                                          }
                                          className="accent-sky-500"
                                        />
                                        {perm.label}
                                      </label>
                                    );
                                  })}
                                </div>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingAdminId(null)}
                                    className="px-2.5 py-1 text-[11px] text-slate-300 hover:text-white cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="submit"
                                    disabled={editAdminSaving}
                                    className="px-3 py-1 text-[11px] font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded cursor-pointer disabled:opacity-60"
                                  >
                                    {editAdminSaving ? 'Saving...' : 'Save Changes'}
                                  </button>
                                </div>
                              </div>
                            </form>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Table Inventory */}
      <section className="sv-panel rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Collected Database Tables ({tableRows.length})
            </h3>
            <p className="text-xs text-slate-400">
              Live row inventory included in every SQLite, SQL, JSON, and ZIP export
            </p>
          </div>
          {summary?.exportedAt && (
            <span className="text-xs font-mono tabular-nums text-slate-400">
              Snapshot: {new Date(summary.exportedAt).toLocaleString()}
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-medium text-slate-400 bg-[#0B0F17]">
                <th className="py-2.5 px-5">SQL Table</th>
                <th className="py-2.5 px-4">Dataset</th>
                <th className="py-2.5 px-4">Contents</th>
                <th className="py-2.5 px-4 text-right">Rows</th>
                <th className="py-2.5 px-5 text-right">Browse</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 text-xs">
              {loading && !summary
                ? Array.from({ length: 5 }).map((_, idx) => (
                    <tr key={idx}>
                      <td className="py-3 px-5">
                        <div className="h-4 w-28 bg-slate-800 rounded" />
                      </td>
                      <td className="py-3 px-4">
                        <div className="h-4 w-36 bg-slate-800 rounded" />
                      </td>
                      <td className="py-3 px-4">
                        <div className="h-4 w-64 bg-slate-800 rounded" />
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="h-4 w-10 bg-slate-800 rounded ml-auto" />
                      </td>
                      <td className="py-3 px-5 text-right">
                        <div className="h-4 w-16 bg-slate-800 rounded ml-auto" />
                      </td>
                    </tr>
                  ))
                : tableRows.map((row) => {
                    const isInspecting = inspectedTable === row.table;
                    return (
                      <tr
                        key={row.table}
                        className={`transition-colors ${
                          isInspecting ? 'bg-sky-950/30' : 'hover:bg-slate-800/30'
                        }`}
                      >
                        <td className="py-2.5 px-5 font-mono text-sky-300 whitespace-nowrap">
                          {row.table}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-slate-200 whitespace-nowrap">
                          {row.label}
                        </td>
                        <td className="py-2.5 px-4 text-slate-400">{row.note}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-100 font-semibold">
                          {row.rows}
                        </td>
                        <td className="py-2.5 px-5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={!canDownloadExports}
                            onClick={() => void handleInspectTable(row.table)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-sky-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer disabled:opacity-40"
                          >
                            <Eye className="w-3 h-3" />
                            {isInspecting ? 'Hide' : 'Inspect'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
            </tbody>
          </table>
        </div>

        {/* Live SQLite Table Row Browser */}
        {inspectedTable && (
          <div className="border-t border-slate-800 bg-[#0B0F17] p-4 space-y-3">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="font-semibold text-slate-100 inline-flex items-center gap-2">
                <Table2 className="w-3.5 h-3.5 text-sky-400" />
                Live SQLite Rows: <span className="font-mono text-sky-300">{inspectedTable}</span>
                {tablePreview && (
                  <span className="font-mono text-[11px] text-slate-400">
                    ({tablePreview.rows.length} of {tablePreview.totalRows})
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={() => {
                  setInspectedTable(null);
                  setTablePreview(null);
                }}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                Close Inspector
              </button>
            </div>

            {tableError && (
              <div className="p-2.5 bg-red-950/35 border border-red-800/60 rounded text-xs text-red-200">
                {tableError}
              </div>
            )}

            {tableLoading ? (
              <div className="text-xs text-slate-400 py-4">Reading rows from sentinelvision.db...</div>
            ) : tablePreview && tablePreview.rows.length === 0 ? (
              <div className="text-xs text-slate-500 py-4">Table "{tablePreview.table}" currently has 0 rows.</div>
            ) : (
              tablePreview && (
                <div className="overflow-x-auto max-h-72 border border-slate-800 rounded">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-[11px] text-slate-400 bg-[#111827]">
                        {tablePreview.columns.map((col) => (
                          <th key={col} className="py-2 px-3 font-mono font-medium whitespace-nowrap">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {tablePreview.rows.map((r, idx) => (
                        <tr key={idx} className="hover:bg-slate-800/35">
                          {tablePreview.columns.map((col) => {
                            const v = r[col];
                            const text =
                              v === null || v === undefined
                                ? 'NULL'
                                : typeof v === 'string' && v.length > 90
                                ? `${v.slice(0, 90)}…`
                                : String(v);
                            return (
                              <td
                                key={col}
                                className="py-1.5 px-3 font-mono tabular-nums text-slate-200 whitespace-nowrap"
                              >
                                {text}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            )}
          </div>
        )}
      </section>

      {/* Cross-Platform Usage Guides */}
      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">
            Target Platform Integration
          </h3>
          <p className="text-xs text-slate-400">
            The same sentinelvision.db SQLite 3 binary works natively across servers, laptops, iOS, and Android apps without conversion.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {PLATFORM_GUIDES.map((guide) => {
            const Icon = guide.icon;
            const isCopied = copiedId === guide.id;
            return (
              <div
                key={guide.id}
                className="sv-panel rounded-lg p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <Icon className="w-4 h-4 text-sky-400 shrink-0" />
                      <h4 className="text-sm font-semibold text-slate-100 truncate">
                        {guide.title}
                      </h4>
                    </div>
                    <span className="text-[11px] text-slate-400 truncate">
                      {guide.subtitle}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {guide.formatNote}
                  </p>
                </div>

                <div className="bg-[#0B0F17] border border-slate-800 rounded p-3 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Quick Connect Snippet</span>
                    <button
                      type="button"
                      onClick={() => handleCopySnippet(guide.id, guide.snippet)}
                      className="inline-flex items-center gap-1 text-slate-400 hover:text-white cursor-pointer"
                    >
                      {isCopied ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      {isCopied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <pre className="text-[11px] font-mono text-slate-200 overflow-x-auto leading-relaxed">
                    {guide.snippet}
                  </pre>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Restore / Import JSON Backup */}
      <section className="sv-panel rounded-lg p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-slate-100">
            Restore Database Backup (.json)
          </h3>
          <p className="text-xs text-slate-400">
            Upload a previously exported sentinelvision_backup.json snapshot to restore cameras, ROI zones, incident logs, face roster, registered plates, and AI policy settings.
            {!canImportBackup && ' Sign in as a Database Administrator with import_db permission to restore.'}
          </p>
          {importSuccess && (
            <p className="text-xs text-emerald-400 pt-1">{importSuccess}</p>
          )}
          {importError && (
            <p className="text-xs text-red-400 pt-1">{importError}</p>
          )}
        </div>

        <div className="shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleBackupFileSelected}
            className="hidden"
          />
          <button
            type="button"
            disabled={importing || !canImportBackup}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-sky-400" />
            {importing ? 'Restoring Backup...' : 'Import Backup JSON'}
          </button>
        </div>
      </section>
    </div>
  );
}

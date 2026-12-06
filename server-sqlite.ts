import fs from 'fs';
import path from 'path';
import type { Database as SqlJsDatabase } from 'sql.js';
import {
  getSqlJs,
  populateSqliteDatabase,
  SCHEMA_SQL,
  type DatabaseSnapshot,
} from './server-db-export.ts';
import type { SqlQueryResult } from './src/types.ts';

const DB_FILENAME = 'sentinelvision.db';
const configuredPath = process.env.SV_SQLITE_PATH
  ? path.resolve(process.cwd(), process.env.SV_SQLITE_PATH)
  : path.resolve(process.cwd(), DB_FILENAME);
const DB_PATH = configuredPath.startsWith(process.cwd() + path.sep)
  ? configuredPath
  : path.resolve(process.cwd(), DB_FILENAME);

export const ALLOWED_DB_TABLES = [
  'streams',
  'zones',
  'events',
  'roster',
  'attendance_log',
  'registered_plates',
  'plate_log',
  'saved_views',
  'db_administrators',
  'ai_policy',
  'db_metadata',
  'ai_model_profiles',
  'learned_site_memory',
  'safety_playbooks',
  'db_learning_insights',
] as const;

export type AllowedDbTable = (typeof ALLOWED_DB_TABLES)[number];

let liveDb: SqlJsDatabase | null = null;
let sqliteVersionCache = '3.x';
let lastSyncedAt = new Date().toISOString();
let lastFileSizeBytes = 0;
let syncQueue: Promise<void> = Promise.resolve();

function ensurePolicyColumnsMigrated(db: SqlJsDatabase) {
  try {
    const infoRes = db.exec('PRAGMA table_info(ai_policy);');
    const colNames = new Set<string>();
    if (infoRes.length > 0) {
      const nameIdx = infoRes[0].columns.indexOf('name');
      for (const row of infoRes[0].values) {
        if (nameIdx >= 0 && typeof row[nameIdx] === 'string') {
          colNames.add(row[nameIdx]);
        }
      }
    }
    if (colNames.size > 0 && !colNames.has('fire_smoke_alert_enabled')) {
      db.run(
        'ALTER TABLE ai_policy ADD COLUMN fire_smoke_alert_enabled INTEGER NOT NULL DEFAULT 1;',
      );
    }
    if (colNames.size > 0 && !colNames.has('fire_alert_recipient_email')) {
      db.run(
        "ALTER TABLE ai_policy ADD COLUMN fire_alert_recipient_email TEXT NOT NULL DEFAULT 'aabdelfattah@asec-engineering.com';",
      );
    }
  } catch {
    // Ignore if table not yet populated
  }
}

export async function initLiveSqliteEngine(
  initialSnapshot?: DatabaseSnapshot,
): Promise<void> {
  const SQL = await getSqlJs();
  if (fs.existsSync(DB_PATH)) {
    try {
      const existingBytes = fs.readFileSync(DB_PATH);
      liveDb = new SQL.Database(existingBytes);
      liveDb.run(SCHEMA_SQL);
      ensurePolicyColumnsMigrated(liveDb);
    } catch (err) {
      console.warn('Existing sentinelvision.db unreadable; creating fresh SQLite 3 database:', err);
      liveDb = new SQL.Database();
      liveDb.run(SCHEMA_SQL);
    }
  } else {
    liveDb = new SQL.Database();
    liveDb.run(SCHEMA_SQL);
  }

  try {
    const verRes = liveDb.exec('SELECT sqlite_version() AS v;');
    const v = verRes?.[0]?.values?.[0]?.[0];
    if (typeof v === 'string' && v.trim()) {
      sqliteVersionCache = v.trim();
    }
  } catch {
    // fallback version label
  }

  if (initialSnapshot) {
    await syncSnapshotToSqlite(initialSnapshot);
  } else {
    persistDbBufferToDisk(Buffer.from(liveDb.export()));
  }
}

function persistDbBufferToDisk(buf: Buffer) {
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, buf);
  fs.renameSync(tmpPath, DB_PATH);
  lastFileSizeBytes = buf.byteLength;
  lastSyncedAt = new Date().toISOString();
}

export function syncSnapshotToSqlite(snapshot: DatabaseSnapshot): Promise<void> {
  syncQueue = syncQueue
    .then(async () => {
      if (!liveDb) {
        const SQL = await getSqlJs();
        liveDb = new SQL.Database();
      }
      liveDb.run('BEGIN TRANSACTION;');
      try {
        populateSqliteDatabase(liveDb, snapshot);
        liveDb.run('COMMIT;');
      } catch (err) {
        try {
          liveDb.run('ROLLBACK;');
        } catch {
          // ignore rollback error
        }
        throw err;
      }
      const exported = Buffer.from(liveDb.export());
      persistDbBufferToDisk(exported);
    })
    .catch((err) => {
      console.warn('Failed to sync runtime state to sentinelvision.db:', err);
    });
  return syncQueue;
}

export async function getLiveSqliteBinaryBuffer(
  fallbackSnapshot: DatabaseSnapshot,
): Promise<Buffer> {
  await syncQueue;
  if (liveDb) {
    return Buffer.from(liveDb.export());
  }
  await initLiveSqliteEngine(fallbackSnapshot);
  return Buffer.from(liveDb!.export());
}

export function getLiveSqliteMeta(): {
  engine: string;
  sqliteVersion: string;
  dbFileName: string;
  fileSizeBytes: number;
  lastSyncedAt: string;
  tableCount: number;
} {
  let tableCount: number = ALLOWED_DB_TABLES.length;
  if (liveDb) {
    try {
      const res = liveDb.exec(
        "SELECT count(*) AS cnt FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';",
      );
      const cnt = Number(res?.[0]?.values?.[0]?.[0]);
      if (Number.isFinite(cnt) && cnt > 0) tableCount = cnt;
    } catch {
      // keep default
    }
  }
  let sizeBytes = lastFileSizeBytes;
  if (sizeBytes === 0 && fs.existsSync(DB_PATH)) {
    try {
      sizeBytes = fs.statSync(DB_PATH).size;
    } catch {
      // ignore
    }
  }
  return {
    engine: 'SQLite 3 (Persistent On-Disk)',
    sqliteVersion: sqliteVersionCache,
    dbFileName: path.basename(DB_PATH),
    fileSizeBytes: sizeBytes,
    lastSyncedAt,
    tableCount,
  };
}

function stripStringLiterals(sql: string): string {
  return sql
    .replace(/'(?:''|[^'])*'/g, "''")
    .replace(/"(?:""|[^"])*"/g, '""');
}

function validateReadOnlySql(rawSql: string): { ok: true; sql: string } | { ok: false; error: string } {
  const trimmed = rawSql.trim().replace(/;+\s*$/, '');
  if (!trimmed) {
    return { ok: false, error: 'SQL query cannot be empty.' };
  }
  if (trimmed.length > 4000) {
    return { ok: false, error: 'SQL query exceeds maximum length of 4000 characters.' };
  }

  const sanitized = stripStringLiterals(trimmed);
  if (sanitized.includes(';')) {
    return { ok: false, error: 'Only a single read-only SQL statement may be executed at a time.' };
  }
  if (/--|\/\*/.test(sanitized)) {
    return { ok: false, error: 'SQL comments are disabled in the live query console.' };
  }

  const forbidden =
    /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|TRUNCATE|ATTACH|DETACH|VACUUM|REINDEX|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|ANALYZE|LOAD_EXTENSION)\b/i;
  if (forbidden.test(sanitized)) {
    return {
      ok: false,
      error: 'Write, DDL, and transaction statements are blocked. Only read-only SELECT, WITH, EXPLAIN, or safe PRAGMA queries are allowed.',
    };
  }

  const upper = sanitized.trimStart().toUpperCase();
  if (upper.startsWith('PRAGMA')) {
    const allowedPragma = /^PRAGMA\s+(TABLE_INFO|TABLE_LIST|INDEX_LIST|DATABASE_LIST)\b/i;
    if (!allowedPragma.test(sanitized.trimStart())) {
      return {
        ok: false,
        error: 'Only read-only schema PRAGMAs (table_info, table_list, index_list, database_list) are allowed.',
      };
    }
    return { ok: true, sql: trimmed };
  }

  if (
    !upper.startsWith('SELECT') &&
    !upper.startsWith('WITH') &&
    !upper.startsWith('EXPLAIN')
  ) {
    return {
      ok: false,
      error: 'Query must start with SELECT, WITH, EXPLAIN, or read-only PRAGMA.',
    };
  }

  return { ok: true, sql: trimmed };
}

export async function executeReadOnlySql(
  rawSql: string,
  fallbackSnapshot: DatabaseSnapshot,
): Promise<SqlQueryResult> {
  await syncQueue;
  if (!liveDb) {
    await initLiveSqliteEngine(fallbackSnapshot);
  }
  const validated = validateReadOnlySql(rawSql);
  if (!validated.ok) {
    throw new Error(validated.error);
  }

  const t0 = Date.now();
  const stmt = liveDb!.prepare(validated.sql);
  try {
    const columns = stmt.getColumnNames();
    const rows: Array<Record<string, unknown>> = [];
    const maxRows = 250;
    while (stmt.step()) {
      if (rows.length >= maxRows) break;
      const obj = stmt.getAsObject();
      rows.push(obj as Record<string, unknown>);
    }
    return {
      sql: validated.sql,
      columns,
      rows,
      rowCount: rows.length,
      executionMs: Math.max(1, Date.now() - t0),
    };
  } finally {
    stmt.free();
  }
}

export async function queryTablePreview(
  tableName: string,
  fallbackSnapshot: DatabaseSnapshot,
  limit = 50,
): Promise<{
  table: AllowedDbTable;
  columns: string[];
  rows: Array<Record<string, unknown>>;
  totalRows: number;
}> {
  if (!ALLOWED_DB_TABLES.includes(tableName as AllowedDbTable)) {
    throw new Error(`Unknown or restricted table "${tableName}".`);
  }
  const safeTable = tableName as AllowedDbTable;
  const safeLimit = Math.max(1, Math.min(200, Math.round(limit)));
  await syncQueue;
  if (!liveDb) {
    await initLiveSqliteEngine(fallbackSnapshot);
  }

  const countRes = liveDb!.exec(`SELECT count(*) FROM ${safeTable};`);
  const totalRows = Number(countRes?.[0]?.values?.[0]?.[0] ?? 0);
  const queryRes = await executeReadOnlySql(
    `SELECT * FROM ${safeTable} LIMIT ${safeLimit}`,
    fallbackSnapshot,
  );
  return {
    table: safeTable,
    columns: queryRes.columns,
    rows: queryRes.rows,
    totalRows,
  };
}

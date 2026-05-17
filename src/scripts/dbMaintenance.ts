import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

export interface BackupDatabaseOptions {
  databasePath: string;
  out?: string;
  keep?: number;
  now?: Date;
}

export interface BackupDatabaseResult {
  outputPath: string;
  sizeBytes: number;
  check: RestoreCheckResult;
  prunedBackups: string[];
}

export interface RestoreCheckResult {
  ok: boolean;
  errors: string[];
  checkedTables: string[];
}

interface TableInfoRow {
  name: string;
}

interface CountRow {
  count: number;
}

const DEFAULT_BACKUP_DIR = "backups";
const LATEST_RESTORE_SCHEMA_VERSION = 4;
const SQLITE_EXTENSIONS = new Set([".sqlite", ".db", ".sqlite3"]);
const BACKUP_FILE_PATTERN = /^murabito-a-\d{8}-\d{6}\.sqlite$/;

const REQUIRED_SCHEMA: Record<string, string[]> = {
  applications: [
    "id",
    "discord_user_id",
    "cycle_number",
    "status",
    "forum_thread_id",
    "forum_starter_message_id",
    "server_name",
    "availability",
    "referrer_or_return",
    "created_at",
    "updated_at",
    "decided_at",
  ],
  profile_revisions: [
    "id",
    "application_id",
    "discord_user_id",
    "server_name",
    "availability",
    "referrer_or_return",
    "submitted_at",
  ],
  interview_reports: [
    "id",
    "application_id",
    "interviewer_user_id",
    "recommendation",
    "memo",
    "extra_note",
    "log_channel_id",
    "log_message_id",
    "created_at",
  ],
  decisions: [
    "id",
    "application_id",
    "interview_report_id",
    "decision",
    "actor_user_id",
    "reason",
    "interview_log_link",
    "role_action",
    "manual_note",
    "created_at",
  ],
  discord_sync_issues: [
    "id",
    "application_id",
    "interview_report_id",
    "target",
    "reason",
    "detail",
    "first_seen_at",
    "last_seen_at",
    "resolved_at",
  ],
  access_audit_logs: ["id", "action", "actor_user_id", "target_user_id", "result_count", "created_at"],
};

export function defaultDatabasePath(): string {
  return process.env.DATABASE_PATH ?? path.join("data", "bot.sqlite");
}

export function resolveBackupOutputPath(out: string | undefined, now = new Date()): string {
  if (!out) {
    return path.join(DEFAULT_BACKUP_DIR, defaultBackupFileName(now));
  }

  if (isSqliteFilePath(out)) {
    return out;
  }

  return path.join(out, defaultBackupFileName(now));
}

export async function backupDatabase(options: BackupDatabaseOptions): Promise<BackupDatabaseResult> {
  const databasePath = path.resolve(options.databasePath);
  if (!fs.existsSync(databasePath)) {
    throw new Error("対象DBが存在しません。");
  }

  const outputPath = path.resolve(resolveBackupOutputPath(options.out, options.now));
  if (fs.existsSync(outputPath)) {
    throw new Error("出力先ファイルが既に存在します。");
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true, mode: 0o700 });

  const db = new Database(databasePath, { readonly: true, fileMustExist: true });
  try {
    await db.backup(outputPath);
  } finally {
    db.close();
  }

  try {
    fs.chmodSync(outputPath, 0o600);
  } catch {
    // 権限変更に失敗しても、バックアップと検査の結果を優先して返す。
  }

  const check = checkRestoreFile(outputPath);
  if (!check.ok) {
    throw new Error("バックアップ後の検査に失敗しました。");
  }
  const prunedBackups =
    options.keep === undefined ? [] : pruneBackupDirectory(path.dirname(outputPath), options.keep, outputPath);

  return {
    outputPath,
    sizeBytes: fs.statSync(outputPath).size,
    check,
    prunedBackups,
  };
}

export function pruneBackupDirectory(directoryPath: string, keep: number, protectedPath?: string): string[] {
  if (!Number.isInteger(keep) || keep < 1) {
    throw new Error("--keep には1以上の整数を指定してください。");
  }

  const resolvedDirectory = path.resolve(directoryPath);
  if (!fs.existsSync(resolvedDirectory)) {
    return [];
  }

  const protectedResolvedPath = protectedPath ? path.resolve(protectedPath) : null;
  const candidates = fs
    .readdirSync(resolvedDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && BACKUP_FILE_PATTERN.test(entry.name))
    .map((entry) => path.join(resolvedDirectory, entry.name))
    .sort((left, right) => right.localeCompare(left));
  const deletable = candidates.slice(keep).filter((filePath) => filePath !== protectedResolvedPath);
  const deleted: string[] = [];

  for (const filePath of deletable) {
    fs.rmSync(filePath);
    deleted.push(filePath);
  }

  return deleted;
}

export function checkRestoreFile(filePath: string): RestoreCheckResult {
  const errors: string[] = [];
  const checkedTables = Object.keys(REQUIRED_SCHEMA);
  const resolvedPath = path.resolve(filePath);

  if (!fs.existsSync(resolvedPath)) {
    return {
      ok: false,
      errors: ["指定されたDBファイルが存在しません。"],
      checkedTables,
    };
  }

  let db: Database.Database | null = null;
  try {
    db = new Database(resolvedPath, { readonly: true, fileMustExist: true });
    db.pragma("foreign_keys = ON");

    const integrityRows = db.pragma("integrity_check") as Array<Record<string, string>>;
    const integrityValues = integrityRows.flatMap((row) => Object.values(row));
    if (integrityValues.length !== 1 || integrityValues[0] !== "ok") {
      errors.push("SQLite integrity_check に失敗しました。");
    }

    const foreignKeyViolations = db.pragma("foreign_key_check") as unknown[];
    if (foreignKeyViolations.length > 0) {
      errors.push(`foreign_key_check で ${foreignKeyViolations.length} 件の不整合が見つかりました。`);
    }

    const schemaVersion = getSchemaVersion(db);
    if (schemaVersion > LATEST_RESTORE_SCHEMA_VERSION) {
      errors.push("このBotより新しいDBスキーマです。Botを更新してください。");
    }

    for (const [tableName, requiredColumns] of Object.entries(REQUIRED_SCHEMA)) {
      const tableExists = db
        .prepare("SELECT COUNT(*) AS count FROM sqlite_schema WHERE type = 'table' AND name = ?")
        .get(tableName) as CountRow;

      if (tableExists.count !== 1) {
        if (isMigratableMissingTable(tableName, schemaVersion)) {
          continue;
        }
        errors.push(`必須テーブル ${tableName} がありません。`);
        continue;
      }

      const tableColumns = new Set(
        (db.pragma(`table_info(${quoteIdentifier(tableName)})`) as TableInfoRow[]).map((row) => row.name),
      );
      for (const columnName of requiredColumns) {
        if (!tableColumns.has(columnName)) {
          errors.push(`必須カラム ${tableName}.${columnName} がありません。`);
        }
      }
    }
  } catch {
    errors.push("DBファイルを検査できませんでした。");
  } finally {
    db?.close();
  }

  return {
    ok: errors.length === 0,
    errors,
    checkedTables,
  };
}

function defaultBackupFileName(now: Date): string {
  const pad = (value: number): string => value.toString().padStart(2, "0");
  const year = now.getFullYear();
  const month = pad(now.getMonth() + 1);
  const day = pad(now.getDate());
  const hour = pad(now.getHours());
  const minute = pad(now.getMinutes());
  const second = pad(now.getSeconds());
  return `murabito-a-${year}${month}${day}-${hour}${minute}${second}.sqlite`;
}

function isSqliteFilePath(filePath: string): boolean {
  return SQLITE_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

function getSchemaVersion(db: Database.Database): number {
  const row = db.pragma("user_version", { simple: true });
  return typeof row === "number" ? row : 0;
}

function isMigratableMissingTable(tableName: string, schemaVersion: number): boolean {
  if (tableName === "discord_sync_issues" && schemaVersion < 3) {
    return true;
  }
  return tableName === "access_audit_logs" && schemaVersion < 4;
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

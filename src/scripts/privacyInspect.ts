import "dotenv/config";
import Database from "better-sqlite3";
import { defaultDatabasePath } from "./dbMaintenance";

interface Args {
  databasePath?: string;
  userId?: string;
  olderThanDays?: number;
  before?: string;
}

interface CountRow {
  count: number;
}

interface StatusCountRow {
  status: string;
  count: number;
}

const SNOWFLAKE_PATTERN = /^\d{15,25}$/;

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const databasePath = args.databasePath ?? defaultDatabasePath();
  const db = new Database(databasePath, { readonly: true, fileMustExist: true });
  try {
    if (args.userId) {
      const report = inspectUserPrivacy(db, args.userId);
      printUserReport(report);
    }

    if (args.olderThanDays !== undefined || args.before) {
      const cutoff = resolveCutoff(args);
      const report = inspectRetentionCandidates(db, cutoff);
      printRetentionReport(cutoff, report);
    }

    if (!args.userId && args.olderThanDays === undefined && !args.before) {
      throw new Error("--user、--older-than-days、--before のいずれかを指定してください。");
    }
  } finally {
    db.close();
  }
}

export interface UserPrivacyReport {
  userIdMasked: string;
  applications: number;
  profileRevisions: number;
  interviewReports: number;
  decisions: number;
  discordSyncIssues: number;
  accessAuditAsActor: number;
  accessAuditAsTarget: number;
  forumThreads: number;
  interviewLogMessages: number;
}

export interface RetentionInspectionReport {
  finalizedApplications: number;
  activeApplications: number;
  interviewReports: number;
  decisions: number;
  discordSyncIssues: number;
  accessAuditLogs: number;
  finalizedByStatus: Array<{ status: string; count: number }>;
}

export function inspectUserPrivacy(db: Database.Database, userId: string): UserPrivacyReport {
  const applicationIds = db
    .prepare("SELECT id FROM applications WHERE discord_user_id = ?")
    .all(userId)
    .map((row) => (row as { id: number }).id);

  return {
    userIdMasked: maskId(userId),
    applications: applicationIds.length,
    profileRevisions: count(db, "SELECT COUNT(*) AS count FROM profile_revisions WHERE discord_user_id = ?", userId),
    interviewReports: countRelated(db, "interview_reports", applicationIds),
    decisions: countRelated(db, "decisions", applicationIds),
    discordSyncIssues: tableExists(db, "discord_sync_issues")
      ? countRelated(db, "discord_sync_issues", applicationIds)
      : 0,
    accessAuditAsActor: tableExists(db, "access_audit_logs")
      ? count(db, "SELECT COUNT(*) AS count FROM access_audit_logs WHERE actor_user_id = ?", userId)
      : 0,
    accessAuditAsTarget: tableExists(db, "access_audit_logs")
      ? count(db, "SELECT COUNT(*) AS count FROM access_audit_logs WHERE target_user_id = ?", userId)
      : 0,
    forumThreads: count(db, "SELECT COUNT(*) AS count FROM applications WHERE discord_user_id = ? AND forum_thread_id IS NOT NULL", userId),
    interviewLogMessages: countInterviewLogMessages(db, applicationIds),
  };
}

export function inspectRetentionCandidates(db: Database.Database, cutoffIso: string): RetentionInspectionReport {
  const finalizedByStatus = db
    .prepare(
      `
        SELECT status, COUNT(*) AS count
        FROM applications
        WHERE status IN ('passed', 'rejected')
          AND decided_at IS NOT NULL
          AND decided_at < ?
        GROUP BY status
        ORDER BY status
      `,
    )
    .all(cutoffIso) as StatusCountRow[];

  return {
    finalizedApplications: count(
      db,
      `
        SELECT COUNT(*) AS count
        FROM applications
        WHERE status IN ('passed', 'rejected')
          AND decided_at IS NOT NULL
          AND decided_at < ?
      `,
      cutoffIso,
    ),
    activeApplications: count(
      db,
      `
        SELECT COUNT(*) AS count
        FROM applications
        WHERE status IN ('profile_submitted', 'interviewed', 'pending')
          AND updated_at < ?
      `,
      cutoffIso,
    ),
    interviewReports: count(
      db,
      `
        SELECT COUNT(*) AS count
        FROM interview_reports AS reports
        JOIN applications AS applications ON applications.id = reports.application_id
        WHERE applications.status IN ('passed', 'rejected')
          AND applications.decided_at IS NOT NULL
          AND applications.decided_at < ?
      `,
      cutoffIso,
    ),
    decisions: count(
      db,
      `
        SELECT COUNT(*) AS count
        FROM decisions AS decisions
        JOIN applications AS applications ON applications.id = decisions.application_id
        WHERE applications.status IN ('passed', 'rejected')
          AND applications.decided_at IS NOT NULL
          AND applications.decided_at < ?
      `,
      cutoffIso,
    ),
    discordSyncIssues: tableExists(db, "discord_sync_issues")
      ? count(
          db,
          `
            SELECT COUNT(*) AS count
            FROM discord_sync_issues AS issues
            JOIN applications AS applications ON applications.id = issues.application_id
            WHERE applications.status IN ('passed', 'rejected')
              AND applications.decided_at IS NOT NULL
              AND applications.decided_at < ?
          `,
          cutoffIso,
        )
      : 0,
    accessAuditLogs: tableExists(db, "access_audit_logs")
      ? count(db, "SELECT COUNT(*) AS count FROM access_audit_logs WHERE created_at < ?", cutoffIso)
      : 0,
    finalizedByStatus: finalizedByStatus.map((row) => ({ status: row.status, count: row.count })),
  };
}

function parseArgs(args: string[]): Args {
  const parsed: Args = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--db") {
      parsed.databasePath = requireValue(args, index, arg);
      index += 1;
      continue;
    }
    if (arg === "--user") {
      const userId = requireValue(args, index, arg);
      if (!SNOWFLAKE_PATTERN.test(userId)) {
        throw new Error("--user にはDiscordユーザーIDを指定してください。");
      }
      parsed.userId = userId;
      index += 1;
      continue;
    }
    if (arg === "--older-than-days") {
      const value = requireValue(args, index, arg);
      if (!/^\d+$/.test(value) || Number(value) < 1) {
        throw new Error("--older-than-days には1以上の整数を指定してください。");
      }
      parsed.olderThanDays = Number(value);
      index += 1;
      continue;
    }
    if (arg === "--before") {
      const value = requireValue(args, index, arg);
      if (!isValidDateOnly(value)) {
        throw new Error("--before は YYYY-MM-DD 形式で指定してください。");
      }
      parsed.before = value;
      index += 1;
      continue;
    }
    if (arg === "--help") {
      printHelp();
      process.exit(0);
    }
    throw new Error(`不明な引数です: ${arg}`);
  }
  return parsed;
}

function requireValue(args: string[], index: number, option: string): string {
  const value = args[index + 1];
  if (!value) {
    throw new Error(`${option} には値を指定してください。`);
  }
  return value;
}

function resolveCutoff(args: Args): string {
  if (args.before) {
    return `${args.before}T00:00:00.000Z`;
  }
  const days = args.olderThanDays;
  if (days === undefined) {
    throw new Error("--older-than-days または --before を指定してください。");
  }
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return cutoff.toISOString();
}

export function isValidDateOnly(value: string): boolean {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function count(db: Database.Database, sql: string, ...params: unknown[]): number {
  const row = db.prepare(sql).get(...params) as CountRow | undefined;
  return row?.count ?? 0;
}

function countRelated(db: Database.Database, tableName: string, applicationIds: number[]): number {
  if (applicationIds.length === 0) {
    return 0;
  }
  const placeholders = applicationIds.map(() => "?").join(", ");
  return count(db, `SELECT COUNT(*) AS count FROM ${tableName} WHERE application_id IN (${placeholders})`, ...applicationIds);
}

function countInterviewLogMessages(db: Database.Database, applicationIds: number[]): number {
  if (applicationIds.length === 0) {
    return 0;
  }
  const placeholders = applicationIds.map(() => "?").join(", ");
  return count(
    db,
    `
      SELECT COUNT(*) AS count
      FROM interview_reports
      WHERE application_id IN (${placeholders})
        AND log_channel_id IS NOT NULL
        AND log_message_id IS NOT NULL
    `,
    ...applicationIds,
  );
}

function tableExists(db: Database.Database, tableName: string): boolean {
  return count(db, "SELECT COUNT(*) AS count FROM sqlite_schema WHERE type = 'table' AND name = ?", tableName) === 1;
}

function printUserReport(report: UserPrivacyReport): void {
  console.log("privacy_inspect: user");
  console.log(`target_user_id: ${report.userIdMasked}`);
  console.log(`applications: ${report.applications}`);
  console.log(`profile_revisions: ${report.profileRevisions}`);
  console.log(`interview_reports: ${report.interviewReports}`);
  console.log(`decisions: ${report.decisions}`);
  console.log(`discord_sync_issues: ${report.discordSyncIssues}`);
  console.log(`access_audit_as_actor: ${report.accessAuditAsActor}`);
  console.log(`access_audit_as_target: ${report.accessAuditAsTarget}`);
  console.log(`discord_forum_threads: ${report.forumThreads}`);
  console.log(`discord_interview_log_messages: ${report.interviewLogMessages}`);
}

function printRetentionReport(cutoff: string, report: RetentionInspectionReport): void {
  console.log("privacy_inspect: retention");
  console.log(`cutoff: ${cutoff}`);
  console.log(`finalized_applications: ${report.finalizedApplications}`);
  console.log(`active_applications: ${report.activeApplications}`);
  console.log(`interview_reports: ${report.interviewReports}`);
  console.log(`decisions: ${report.decisions}`);
  console.log(`discord_sync_issues: ${report.discordSyncIssues}`);
  console.log(`access_audit_logs: ${report.accessAuditLogs}`);
  for (const row of report.finalizedByStatus) {
    console.log(`finalized_status_${row.status}: ${row.count}`);
  }
}

function maskId(id: string): string {
  return `***${id.slice(-4)}`;
}

function printHelp(): void {
  console.log(
    [
      "Usage: npm run privacy:inspect -- --user <discord-user-id>",
      "       npm run privacy:inspect -- --older-than-days <days>",
      "       npm run privacy:inspect -- --before YYYY-MM-DD",
      "",
      "応募内容や面接メモを出さず、対象件数だけを確認します。",
    ].join("\n"),
  );
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    const message = error instanceof Error ? error.message : "プライバシー確認に失敗しました。";
    console.error(`ERROR: ${message}`);
    process.exitCode = 1;
  }
}

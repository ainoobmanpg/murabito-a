import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import type { ApplicationRepository } from "./storage";
import type {
  Application,
  ApplicationStatus,
  Decision,
  DecisionRecord,
  DiscordSyncIssue,
  DiscordSyncReason,
  DiscordSyncTarget,
  InterviewReport,
  InterviewReportWithApplication,
  ProfileInput,
  Recommendation,
  RoleAction,
  UpsertProfileResult,
} from "./types";

type SqliteDatabase = Database.Database;
const SQL_NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const LATEST_SCHEMA_VERSION = 4;
const ACCESS_AUDIT_ACTION_VALUES = ["application_find"] as const;
const ROLE_ACTION_VALUES = [
  "accepted_role_added",
  "accepted_role_already_present",
  "rejected_role_added",
  "rejected_role_already_present",
  "rejected_role_not_configured",
  "no_role_change",
  "role_add_failed",
] as const;
const DISCORD_SYNC_TARGET_VALUES = ["forum_post", "interview_log"] as const;
const DISCORD_SYNC_REASON_VALUES = [
  "forum_fetch_failed",
  "forum_update_failed",
  "interview_log_missing",
  "interview_log_update_failed",
] as const;

interface ApplicationRow {
  id: number;
  discord_user_id: string;
  cycle_number: number;
  status: ApplicationStatus;
  forum_thread_id: string | null;
  forum_starter_message_id: string | null;
  server_name: string;
  availability: string;
  referrer_or_return: string | null;
  created_at: string;
  updated_at: string;
  decided_at: string | null;
}

interface InterviewReportRow {
  id: number;
  application_id: number;
  interviewer_user_id: string;
  recommendation: Recommendation;
  memo: string;
  extra_note: string | null;
  log_channel_id: string;
  log_message_id: string;
  created_at: string;
}

interface DecisionRow {
  id: number;
  application_id: number;
  interview_report_id: number;
  decision: Decision;
  actor_user_id: string;
  reason: string | null;
  interview_log_link: string;
  role_action: RoleAction;
  manual_note: string | null;
  created_at: string;
}

interface DiscordSyncIssueRow {
  id: number;
  application_id: number;
  interview_report_id: number | null;
  target: DiscordSyncTarget;
  reason: DiscordSyncReason;
  detail: string | null;
  first_seen_at: string;
  last_seen_at: string;
  resolved_at: string | null;
}

interface AccessAuditLogRow {
  id: number;
  action: AccessAuditAction;
  actor_user_id: string;
  target_user_id: string;
  result_count: number;
  created_at: string;
}

export type AccessAuditAction = (typeof ACCESS_AUDIT_ACTION_VALUES)[number];

export interface AccessAuditLog {
  id: number;
  action: AccessAuditAction;
  actorUserId: string;
  targetUserId: string;
  resultCount: number;
  createdAt: string;
}

export interface AddInterviewReportInput {
  applicationId: string;
  interviewerUserId: string;
  recommendation: Recommendation;
  memo: string;
  extraNote: string | null;
  logChannelId: string;
  logMessageId: string;
}

export interface RecordDecisionInput {
  interviewReportId: string;
  decision: Decision;
  actorUserId: string;
  reason: string | null;
  interviewLogLink: string;
  roleAction: RoleAction;
  manualNote: string | null;
}

export interface RecordDecisionResult {
  decisionRecord: DecisionRecord;
  application: Application;
  interviewReport: InterviewReport;
}

export interface ResetApplicationForTestResult {
  application: Application;
  deletedDecisionCount: number;
  deletedInterviewReportCount: number;
}

export interface MarkDiscordSyncIssueInput {
  applicationId: string;
  interviewReportId: string | null;
  target: DiscordSyncTarget;
  reason: DiscordSyncReason;
  detail?: string | null;
}

export interface RecordAccessAuditLogInput {
  action: AccessAuditAction;
  actorUserId: string;
  targetUserId: string;
  resultCount: number;
}

function mapApplication(row: ApplicationRow): Application {
  return {
    id: String(row.id),
    discordUserId: row.discord_user_id,
    cycleNumber: row.cycle_number,
    status: row.status,
    forumThreadId: row.forum_thread_id,
    forumStarterMessageId: row.forum_starter_message_id,
    serverName: row.server_name,
    availability: row.availability,
    referrerOrReturn: row.referrer_or_return,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    decidedAt: row.decided_at,
  };
}

function mapInterviewReport(row: InterviewReportRow): InterviewReport {
  return {
    id: String(row.id),
    applicationId: String(row.application_id),
    interviewerUserId: row.interviewer_user_id,
    recommendation: row.recommendation,
    memo: row.memo,
    extraNote: row.extra_note,
    logChannelId: row.log_channel_id,
    logMessageId: row.log_message_id,
    createdAt: row.created_at,
  };
}

function mapDecision(row: DecisionRow): DecisionRecord {
  return {
    id: String(row.id),
    applicationId: String(row.application_id),
    interviewReportId: String(row.interview_report_id),
    decision: row.decision,
    actorUserId: row.actor_user_id,
    reason: row.reason,
    interviewLogLink: row.interview_log_link,
    roleAction: row.role_action,
    manualNote: row.manual_note,
    createdAt: row.created_at,
  };
}

function mapDiscordSyncIssue(row: DiscordSyncIssueRow): DiscordSyncIssue {
  return {
    id: String(row.id),
    applicationId: String(row.application_id),
    interviewReportId: row.interview_report_id === null ? null : String(row.interview_report_id),
    target: row.target,
    reason: row.reason,
    detail: row.detail,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    resolvedAt: row.resolved_at,
  };
}

function mapAccessAuditLog(row: AccessAuditLogRow): AccessAuditLog {
  return {
    id: row.id,
    action: row.action,
    actorUserId: row.actor_user_id,
    targetUserId: row.target_user_id,
    resultCount: row.result_count,
    createdAt: row.created_at,
  };
}

export function openDatabase(databasePath: string): SqliteDatabase {
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const db = new Database(databasePath);
  db.pragma("foreign_keys = ON");
  assertSupportedSchemaVersion(db);
  db.pragma("journal_mode = WAL");
  applySchema(db);
  return db;
}

export function openMemoryDatabase(): SqliteDatabase {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  applySchema(db);
  return db;
}

function applySchema(db: SqliteDatabase): void {
  assertSupportedSchemaVersion(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      discord_user_id TEXT NOT NULL,
      cycle_number INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('profile_submitted', 'interviewed', 'pending', 'passed', 'rejected')),
      forum_thread_id TEXT,
      forum_starter_message_id TEXT,
      server_name TEXT NOT NULL,
      availability TEXT NOT NULL,
      referrer_or_return TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      decided_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_applications_user_cycle
      ON applications (discord_user_id, cycle_number DESC, id DESC);

    CREATE INDEX IF NOT EXISTS idx_applications_status
      ON applications (status);

    CREATE TABLE IF NOT EXISTS profile_revisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
      discord_user_id TEXT NOT NULL,
      server_name TEXT NOT NULL,
      availability TEXT NOT NULL,
      referrer_or_return TEXT,
      submitted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );

    CREATE INDEX IF NOT EXISTS idx_profile_revisions_application
      ON profile_revisions (application_id, id DESC);

    CREATE TABLE IF NOT EXISTS interview_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
      interviewer_user_id TEXT NOT NULL,
      recommendation TEXT NOT NULL CHECK (recommendation IN ('合格寄り', '不合格寄り', '保留', '要相談')),
      memo TEXT NOT NULL,
      extra_note TEXT,
      log_channel_id TEXT NOT NULL,
      log_message_id TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE (log_channel_id, log_message_id)
    );

    CREATE INDEX IF NOT EXISTS idx_interview_reports_application
      ON interview_reports (application_id, id DESC);

    CREATE TABLE IF NOT EXISTS decisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
      interview_report_id INTEGER NOT NULL REFERENCES interview_reports(id) ON DELETE CASCADE,
      decision TEXT NOT NULL CHECK (decision IN ('passed', 'rejected', 'pending')),
      actor_user_id TEXT NOT NULL,
      reason TEXT,
      interview_log_link TEXT NOT NULL,
      role_action TEXT NOT NULL CHECK (role_action IN (${ROLE_ACTION_VALUES.map((value) => `'${value}'`).join(", ")})),
      manual_note TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );

    CREATE INDEX IF NOT EXISTS idx_decisions_application
      ON decisions (application_id, id DESC);

    CREATE TABLE IF NOT EXISTS discord_sync_issues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
      interview_report_id INTEGER REFERENCES interview_reports(id) ON DELETE CASCADE,
      target TEXT NOT NULL CHECK (target IN (${DISCORD_SYNC_TARGET_VALUES.map((value) => `'${value}'`).join(", ")})),
      reason TEXT NOT NULL CHECK (reason IN (${DISCORD_SYNC_REASON_VALUES.map((value) => `'${value}'`).join(", ")})),
      detail TEXT,
      first_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      resolved_at TEXT,
      UNIQUE (application_id, interview_report_id, target, reason, resolved_at)
    );

    CREATE INDEX IF NOT EXISTS idx_discord_sync_issues_open
      ON discord_sync_issues (application_id, resolved_at, target);

    CREATE TABLE IF NOT EXISTS access_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT NOT NULL CHECK (action IN (${ACCESS_AUDIT_ACTION_VALUES.map((value) => `'${value}'`).join(", ")})),
      actor_user_id TEXT NOT NULL,
      target_user_id TEXT NOT NULL,
      result_count INTEGER NOT NULL CHECK (result_count >= 0),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );

    CREATE INDEX IF NOT EXISTS idx_access_audit_logs_created_at
      ON access_audit_logs (created_at DESC, id DESC);

    CREATE INDEX IF NOT EXISTS idx_access_audit_logs_actor
      ON access_audit_logs (actor_user_id, created_at DESC, id DESC);
  `);
  migrateSchema(db);
}

function migrateSchema(db: SqliteDatabase): void {
  const currentVersion = getSchemaVersion(db);
  if (currentVersion < 1) {
    migrateToVersion1(db);
  }
  if (currentVersion < 2) {
    migrateToVersion2(db);
  }
  if (currentVersion < 3) {
    migrateToVersion3(db);
  }
  if (currentVersion < 4) {
    migrateToVersion4(db);
  }
}

function getSchemaVersion(db: SqliteDatabase): number {
  const row = db.pragma("user_version", { simple: true });
  return typeof row === "number" ? row : 0;
}

function assertSupportedSchemaVersion(db: SqliteDatabase): void {
  const currentVersion = getSchemaVersion(db);
  if (currentVersion > LATEST_SCHEMA_VERSION) {
    throw new Error(
      `このBotより新しいDBスキーマです。Botを更新してください: ${currentVersion} > ${LATEST_SCHEMA_VERSION}`,
    );
  }
}

function setSchemaVersion(db: SqliteDatabase, version: number): void {
  db.pragma(`user_version = ${version}`);
}

function migrateToVersion1(db: SqliteDatabase): void {
  setSchemaVersion(db, 1);
}

function migrateToVersion2(db: SqliteDatabase): void {
  const allowedRoleActions = ROLE_ACTION_VALUES.map((value) => `'${value}'`).join(", ");
  db.transaction(() => {
    db.exec(`
      CREATE TABLE decisions_next (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
        interview_report_id INTEGER NOT NULL REFERENCES interview_reports(id) ON DELETE CASCADE,
        decision TEXT NOT NULL CHECK (decision IN ('passed', 'rejected', 'pending')),
        actor_user_id TEXT NOT NULL,
        reason TEXT,
        interview_log_link TEXT NOT NULL,
        role_action TEXT NOT NULL CHECK (role_action IN (${allowedRoleActions})),
        manual_note TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      INSERT INTO decisions_next (
        id,
        application_id,
        interview_report_id,
        decision,
        actor_user_id,
        reason,
        interview_log_link,
        role_action,
        manual_note,
        created_at
      )
      SELECT
        id,
        application_id,
        interview_report_id,
        decision,
        actor_user_id,
        reason,
        interview_log_link,
        role_action,
        manual_note,
        created_at
      FROM decisions;

      DROP TABLE decisions;
      ALTER TABLE decisions_next RENAME TO decisions;

      CREATE INDEX IF NOT EXISTS idx_decisions_application
        ON decisions (application_id, id DESC);
    `);
    setSchemaVersion(db, 2);
  })();
}

function migrateToVersion3(db: SqliteDatabase): void {
  setSchemaVersion(db, 3);
}

function migrateToVersion4(db: SqliteDatabase): void {
  db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS access_audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        action TEXT NOT NULL CHECK (action IN (${ACCESS_AUDIT_ACTION_VALUES.map((value) => `'${value}'`).join(", ")})),
        actor_user_id TEXT NOT NULL,
        target_user_id TEXT NOT NULL,
        result_count INTEGER NOT NULL CHECK (result_count >= 0),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE INDEX IF NOT EXISTS idx_access_audit_logs_created_at
        ON access_audit_logs (created_at DESC, id DESC);

      CREATE INDEX IF NOT EXISTS idx_access_audit_logs_actor
        ON access_audit_logs (actor_user_id, created_at DESC, id DESC);
    `);
    setSchemaVersion(db, 4);
  })();
}

export class SqliteApplicationRepository implements ApplicationRepository {
  public constructor(private readonly db: SqliteDatabase) {}

  public close(): void {
    this.db.close();
  }

  public getApplicationById(applicationId: string): Application | null {
    const row = this.db
      .prepare("SELECT * FROM applications WHERE id = ?")
      .get(applicationId) as ApplicationRow | undefined;

    return row ? mapApplication(row) : null;
  }

  public findActiveApplication(discordUserId: string): Application | null {
    const row = this.db
      .prepare(
        `
          SELECT *
          FROM applications
          WHERE discord_user_id = ?
            AND status IN ('profile_submitted', 'interviewed', 'pending')
          ORDER BY cycle_number DESC, id DESC
          LIMIT 1
        `,
      )
      .get(discordUserId) as ApplicationRow | undefined;

    return row ? mapApplication(row) : null;
  }

  public listApplicationsForUser(discordUserId: string): Application[] {
    const rows = this.db
      .prepare(
        `
          SELECT *
          FROM applications
          WHERE discord_user_id = ?
          ORDER BY cycle_number DESC, id DESC
        `,
      )
      .all(discordUserId) as ApplicationRow[];

    return rows.map(mapApplication);
  }

  public recordAccessAuditLog(input: RecordAccessAuditLogInput): AccessAuditLog {
    const result = this.db
      .prepare(
        `
          INSERT INTO access_audit_logs (
            action,
            actor_user_id,
            target_user_id,
            result_count
          )
          VALUES (?, ?, ?, ?)
        `,
      )
      .run(input.action, input.actorUserId, input.targetUserId, input.resultCount);

    return this.requireAccessAuditLog(Number(result.lastInsertRowid));
  }

  public listRecentAccessAuditLogs(limit = 20): AccessAuditLog[] {
    const rows = this.db
      .prepare(
        `
          SELECT *
          FROM access_audit_logs
          ORDER BY created_at DESC, id DESC
          LIMIT ?
        `,
      )
      .all(limit) as AccessAuditLogRow[];

    return rows.map(mapAccessAuditLog);
  }

  public upsertProfile(discordUserId: string, input: ProfileInput): UpsertProfileResult {
    return this.db.transaction(() => {
      const active = this.findActiveApplication(discordUserId);
      if (active) {
        this.db
          .prepare(
            `
              UPDATE applications
              SET server_name = ?,
                  availability = ?,
                  referrer_or_return = ?,
                  updated_at = ${SQL_NOW}
              WHERE id = ?
            `,
          )
          .run(input.serverName, input.availability, input.referrerOrReturn, active.id);

        this.insertProfileRevision(active.id, discordUserId, input);
        const application = this.requireApplication(active.id);
        return { application, isNewApplication: false };
      }

      const maxCycleRow = this.db
        .prepare("SELECT MAX(cycle_number) AS max_cycle FROM applications WHERE discord_user_id = ?")
        .get(discordUserId) as { max_cycle: number | null } | undefined;
      const cycleNumber = (maxCycleRow?.max_cycle ?? 0) + 1;

      const result = this.db
        .prepare(
          `
            INSERT INTO applications (
              discord_user_id,
              cycle_number,
              status,
              server_name,
              availability,
              referrer_or_return
            )
            VALUES (?, ?, 'profile_submitted', ?, ?, ?)
          `,
        )
        .run(discordUserId, cycleNumber, input.serverName, input.availability, input.referrerOrReturn);

      const applicationId = String(result.lastInsertRowid);
      this.insertProfileRevision(applicationId, discordUserId, input);
      const application = this.requireApplication(applicationId);

      return { application, isNewApplication: true };
    })();
  }

  public updateForumReference(
    applicationId: string,
    forumThreadId: string,
    forumStarterMessageId: string | null,
  ): Application {
    this.db
      .prepare(
        `
          UPDATE applications
          SET forum_thread_id = ?,
              forum_starter_message_id = ?,
              updated_at = ${SQL_NOW}
          WHERE id = ?
        `,
      )
      .run(forumThreadId, forumStarterMessageId, applicationId);

    return this.requireApplication(applicationId);
  }

  public addInterviewReport(input: AddInterviewReportInput): InterviewReportWithApplication {
    return this.db.transaction(() => {
      const application = this.requireApplication(input.applicationId);
      if (application.status === "passed" || application.status === "rejected") {
        throw new Error("合否確定済みの応募には、新しい面接記録を追加できません。");
      }

      const result = this.db
        .prepare(
          `
            INSERT INTO interview_reports (
              application_id,
              interviewer_user_id,
              recommendation,
              memo,
              extra_note,
              log_channel_id,
              log_message_id
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `,
        )
        .run(
          input.applicationId,
          input.interviewerUserId,
          input.recommendation,
          input.memo,
          input.extraNote,
          input.logChannelId,
          input.logMessageId,
        );

      this.db
        .prepare(
          `
            UPDATE applications
            SET status = 'interviewed',
                updated_at = ${SQL_NOW}
            WHERE id = ?
          `,
        )
        .run(input.applicationId);

      const report = this.requireInterviewReport(String(result.lastInsertRowid));
      return {
        ...report,
        application: this.requireApplication(input.applicationId),
      };
    })();
  }

  public getInterviewReportById(interviewReportId: string): InterviewReportWithApplication | null {
    const report = this.getInterviewReportOnlyById(interviewReportId);
    if (!report) {
      return null;
    }

    return {
      ...report,
      application: this.requireApplication(report.applicationId),
    };
  }

  public getLatestInterviewReportForApplication(applicationId: string): InterviewReportWithApplication | null {
    const row = this.db
      .prepare(
        `
          SELECT *
          FROM interview_reports
          WHERE application_id = ?
          ORDER BY id DESC
          LIMIT 1
        `,
      )
      .get(applicationId) as InterviewReportRow | undefined;

    if (!row) {
      return null;
    }

    const report = mapInterviewReport(row);
    return {
      ...report,
      application: this.requireApplication(report.applicationId),
    };
  }

  public getInterviewReportByLog(
    logChannelId: string,
    logMessageId: string,
  ): InterviewReportWithApplication | null {
    const row = this.db
      .prepare(
        `
          SELECT *
          FROM interview_reports
          WHERE log_channel_id = ?
            AND log_message_id = ?
        `,
      )
      .get(logChannelId, logMessageId) as InterviewReportRow | undefined;

    if (!row) {
      return null;
    }

    const report = mapInterviewReport(row);
    return {
      ...report,
      application: this.requireApplication(report.applicationId),
    };
  }

  public getLatestDecisionForApplication(applicationId: string): DecisionRecord | null {
    const row = this.db
      .prepare(
        `
          SELECT *
          FROM decisions
          WHERE application_id = ?
          ORDER BY id DESC
          LIMIT 1
        `,
      )
      .get(applicationId) as DecisionRow | undefined;

    return row ? mapDecision(row) : null;
  }

  public markDiscordSyncIssue(input: MarkDiscordSyncIssueInput): DiscordSyncIssue {
    return this.db.transaction(() => {
      const existing = this.db
        .prepare(
          `
            SELECT *
            FROM discord_sync_issues
            WHERE application_id = ?
              AND interview_report_id IS ?
              AND target = ?
              AND reason = ?
              AND resolved_at IS NULL
            ORDER BY id DESC
            LIMIT 1
          `,
        )
        .get(input.applicationId, input.interviewReportId, input.target, input.reason) as
        | DiscordSyncIssueRow
        | undefined;

      if (existing) {
        this.db
          .prepare(
            `
              UPDATE discord_sync_issues
              SET detail = ?,
                  last_seen_at = ${SQL_NOW}
              WHERE id = ?
            `,
          )
          .run(input.detail ?? null, existing.id);
        return this.requireDiscordSyncIssue(existing.id);
      }

      const result = this.db
        .prepare(
          `
            INSERT INTO discord_sync_issues (
              application_id,
              interview_report_id,
              target,
              reason,
              detail
            )
            VALUES (?, ?, ?, ?, ?)
          `,
        )
        .run(input.applicationId, input.interviewReportId, input.target, input.reason, input.detail ?? null);

      return this.requireDiscordSyncIssue(Number(result.lastInsertRowid));
    })();
  }

  public resolveDiscordSyncIssues(
    applicationId: string,
    target: DiscordSyncTarget,
    interviewReportId?: string | null,
  ): number {
    const result = this.db
      .prepare(
        `
          UPDATE discord_sync_issues
          SET resolved_at = ${SQL_NOW},
              last_seen_at = ${SQL_NOW}
          WHERE application_id = ?
            AND target = ?
            ${interviewReportId === undefined ? "" : "AND interview_report_id IS ?"}
            AND resolved_at IS NULL
        `,
      )
      .run(...(interviewReportId === undefined ? [applicationId, target] : [applicationId, target, interviewReportId]));

    return result.changes;
  }

  public listOpenDiscordSyncIssues(applicationId?: string): DiscordSyncIssue[] {
    const sql = `
      SELECT *
      FROM discord_sync_issues
      WHERE resolved_at IS NULL
      ${applicationId === undefined ? "" : "AND application_id = ?"}
      ORDER BY last_seen_at DESC, id DESC
      LIMIT 50
    `;
    const rows =
      applicationId === undefined
        ? (this.db.prepare(sql).all() as DiscordSyncIssueRow[])
        : (this.db.prepare(sql).all(applicationId) as DiscordSyncIssueRow[]);

    return rows.map(mapDiscordSyncIssue);
  }

  public recordDecision(input: RecordDecisionInput): RecordDecisionResult {
    return this.db.transaction(() => {
      const report = this.requireInterviewReport(input.interviewReportId);
      const application = this.requireApplication(report.applicationId);
      const result = this.db
        .prepare(
          `
            INSERT INTO decisions (
              application_id,
              interview_report_id,
              decision,
              actor_user_id,
              reason,
              interview_log_link,
              role_action,
              manual_note
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `,
        )
        .run(
          application.id,
          report.id,
          input.decision,
          input.actorUserId,
          input.reason,
          input.interviewLogLink,
          input.roleAction,
          input.manualNote,
        );

      this.db
        .prepare(
          `
            UPDATE applications
            SET status = ?,
                decided_at = CASE WHEN ? = 'pending' THEN NULL ELSE ${SQL_NOW} END,
                updated_at = ${SQL_NOW}
            WHERE id = ?
          `,
        )
        .run(input.decision, input.decision, application.id);

      const decisionRecord = this.requireDecision(Number(result.lastInsertRowid));
      return {
        decisionRecord,
        interviewReport: report,
        application: this.requireApplication(application.id),
      };
    })();
  }

  public resetLatestApplicationForTest(discordUserId: string): ResetApplicationForTestResult | null {
    return this.db.transaction(() => {
      const application = this.listApplicationsForUser(discordUserId)[0];
      if (!application) {
        return null;
      }

      const decisionResult = this.db
        .prepare("DELETE FROM decisions WHERE application_id = ?")
        .run(application.id);
      const reportResult = this.db
        .prepare("DELETE FROM interview_reports WHERE application_id = ?")
        .run(application.id);

      this.db
        .prepare(
          `
            UPDATE applications
            SET status = 'profile_submitted',
                decided_at = NULL,
                updated_at = ${SQL_NOW}
            WHERE id = ?
          `,
        )
        .run(application.id);

      return {
        application: this.requireApplication(application.id),
        deletedDecisionCount: decisionResult.changes,
        deletedInterviewReportCount: reportResult.changes,
      };
    })();
  }

  private insertProfileRevision(applicationId: string, discordUserId: string, input: ProfileInput): void {
    this.db
      .prepare(
        `
          INSERT INTO profile_revisions (
            application_id,
            discord_user_id,
            server_name,
            availability,
            referrer_or_return
          )
          VALUES (?, ?, ?, ?, ?)
        `,
      )
      .run(applicationId, discordUserId, input.serverName, input.availability, input.referrerOrReturn);
  }

  private requireApplication(applicationId: string): Application {
    const application = this.getApplicationById(applicationId);
    if (!application) {
      throw new Error(`応募データが見つかりません: ${applicationId}`);
    }

    return application;
  }

  private getInterviewReportOnlyById(interviewReportId: string): InterviewReport | null {
    const row = this.db
      .prepare("SELECT * FROM interview_reports WHERE id = ?")
      .get(interviewReportId) as InterviewReportRow | undefined;

    return row ? mapInterviewReport(row) : null;
  }

  private requireInterviewReport(interviewReportId: string): InterviewReport {
    const report = this.getInterviewReportOnlyById(interviewReportId);
    if (!report) {
      throw new Error(`面接記録が見つかりません: ${interviewReportId}`);
    }

    return report;
  }

  private requireDecision(decisionId: number): DecisionRecord {
    const row = this.db.prepare("SELECT * FROM decisions WHERE id = ?").get(decisionId) as DecisionRow | undefined;
    if (!row) {
      throw new Error(`合否記録が見つかりません: ${decisionId}`);
    }

    return mapDecision(row);
  }

  private requireDiscordSyncIssue(issueId: number): DiscordSyncIssue {
    const row = this.db
      .prepare("SELECT * FROM discord_sync_issues WHERE id = ?")
      .get(issueId) as DiscordSyncIssueRow | undefined;
    if (!row) {
      throw new Error(`Discord同期課題が見つかりません: ${issueId}`);
    }

    return mapDiscordSyncIssue(row);
  }

  private requireAccessAuditLog(auditLogId: number): AccessAuditLog {
    const row = this.db
      .prepare("SELECT * FROM access_audit_logs WHERE id = ?")
      .get(auditLogId) as AccessAuditLogRow | undefined;
    if (!row) {
      throw new Error(`監査ログが見つかりません: ${auditLogId}`);
    }

    return mapAccessAuditLog(row);
  }
}

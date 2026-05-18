import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SqliteApplicationRepository, openDatabase } from "../src/db";

describe("DB schema migrations", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("migrates existing DBs to user_version 4 and preserves old decisions", () => {
    const tempDir = makeTempDir();
    const dbPath = path.join(tempDir, "bot.sqlite");
    createVersion0Database(dbPath);

    const db = openDatabase(dbPath);
    const repository = new SqliteApplicationRepository(db);

    try {
      expect(db.pragma("user_version", { simple: true })).toBe(4);
      const syncIssueTable = db
        .prepare("SELECT COUNT(*) AS count FROM sqlite_schema WHERE type = 'table' AND name = 'discord_sync_issues'")
        .get() as { count: number };
      expect(syncIssueTable.count).toBe(1);
      const auditTable = db
        .prepare("SELECT COUNT(*) AS count FROM sqlite_schema WHERE type = 'table' AND name = 'access_audit_logs'")
        .get() as { count: number };
      expect(auditTable.count).toBe(1);

      const oldDecision = repository.getLatestDecisionForApplication("1");
      expect(oldDecision?.roleAction).toBe("no_role_change");

      const report = repository.addInterviewReport({
        applicationId: "1",
        interviewerUserId: "222222222222222222",
        recommendation: "不合格寄り",
        memo: "追加の面接メモ",
        extraNote: null,
        logChannelId: "555555555555555555",
        logMessageId: "666666666666666667",
      });
      repository.recordDecision({
        interviewReportId: report.id,
        decision: "rejected",
        actorUserId: "333333333333333333",
        reason: null,
        interviewLogLink: "https://discord.com/channels/111111111111111111/555555555555555555/666666666666666667",
        roleAction: "rejected_role_added",
        manualNote: "Discordロール: 不合格ロールを付与しました。",
      });

      expect(repository.getLatestDecisionForApplication("1")?.roleAction).toBe("rejected_role_added");
    } finally {
      repository.close();
    }
  });

  it("creates new DBs at the latest schema version", () => {
    const tempDir = makeTempDir();
    const db = openDatabase(path.join(tempDir, "bot.sqlite"));

    try {
      expect(db.pragma("user_version", { simple: true })).toBe(4);
    } finally {
      db.close();
    }
  });

  it("rejects newer DB schemas before creating tables", () => {
    const tempDir = makeTempDir();
    const dbPath = path.join(tempDir, "future.sqlite");
    const db = new Database(dbPath);
    db.pragma("user_version = 999");
    db.close();

    expect(() => openDatabase(dbPath)).toThrow("このBotより新しいDBスキーマです");

    const readonlyDb = new Database(dbPath, { readonly: true, fileMustExist: true });
    try {
      const tableCount = readonlyDb
        .prepare("SELECT COUNT(*) AS count FROM sqlite_schema WHERE type = 'table' AND name = 'applications'")
        .get() as { count: number };
      expect(tableCount.count).toBe(0);
    } finally {
      readonlyDb.close();
    }
  });

  function makeTempDir(): string {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "murabito-a-db-migration-"));
    tempDirs.push(tempDir);
    return tempDir;
  }
});

function createVersion0Database(dbPath: string): void {
  const db = new Database(dbPath);
  try {
    db.pragma("foreign_keys = ON");
    db.exec(`
      CREATE TABLE applications (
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

      CREATE TABLE profile_revisions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
        discord_user_id TEXT NOT NULL,
        server_name TEXT NOT NULL,
        availability TEXT NOT NULL,
        referrer_or_return TEXT,
        submitted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE interview_reports (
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

      CREATE TABLE decisions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
        interview_report_id INTEGER NOT NULL REFERENCES interview_reports(id) ON DELETE CASCADE,
        decision TEXT NOT NULL CHECK (decision IN ('passed', 'rejected', 'pending')),
        actor_user_id TEXT NOT NULL,
        reason TEXT,
        interview_log_link TEXT NOT NULL,
        role_action TEXT NOT NULL CHECK (role_action IN ('accepted_role_added', 'accepted_role_already_present', 'no_role_change', 'role_add_failed')),
        manual_note TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      INSERT INTO applications (
        id,
        discord_user_id,
        cycle_number,
        status,
        server_name,
        availability
      )
      VALUES (1, '999999999999999999', 1, 'pending', 'Alice', 'Monday');

      INSERT INTO interview_reports (
        id,
        application_id,
        interviewer_user_id,
        recommendation,
        memo,
        log_channel_id,
        log_message_id
      )
      VALUES (1, 1, '222222222222222222', '保留', '面接メモ', '555555555555555555', '666666666666666666');

      INSERT INTO decisions (
        id,
        application_id,
        interview_report_id,
        decision,
        actor_user_id,
        reason,
        interview_log_link,
        role_action,
        manual_note
      )
      VALUES (
        1,
        1,
        1,
        'pending',
        '333333333333333333',
        NULL,
        'https://discord.com/channels/111111111111111111/555555555555555555/666666666666666666',
        'no_role_change',
        NULL
      );
    `);
  } finally {
    db.close();
  }
}

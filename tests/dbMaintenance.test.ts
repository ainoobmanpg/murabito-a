import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "../src/db";
import { backupDatabase, checkRestoreFile, pruneBackupDirectory } from "../src/scripts/dbMaintenance";

describe("DB maintenance scripts", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("backs up a SQLite DB into the requested directory", async () => {
    const tempDir = makeTempDir();
    const sourcePath = path.join(tempDir, "bot.sqlite");
    const backupDir = path.join(tempDir, "backups");
    const db = openDatabase(sourcePath);
    db.prepare(
      `
        INSERT INTO applications (discord_user_id, cycle_number, status, server_name, availability)
        VALUES (?, ?, ?, ?, ?)
      `,
    ).run("user-1", 1, "profile_submitted", "Alice", "Monday");
    db.close();

    const result = await backupDatabase({
      databasePath: sourcePath,
      out: backupDir,
      now: new Date(2026, 0, 2, 3, 4, 5),
    });

    expect(result.outputPath).toBe(path.join(backupDir, "murabito-a-20260102-030405.sqlite"));
    expect(result.sizeBytes).toBeGreaterThan(0);
    expect(result.check.ok).toBe(true);
    expect(fs.existsSync(result.outputPath)).toBe(true);
  });

  it("backs up a WAL-mode DB while another connection is open", async () => {
    const tempDir = makeTempDir();
    const sourcePath = path.join(tempDir, "bot.sqlite");
    const outputPath = path.join(tempDir, "live-backup.sqlite");
    const db = openDatabase(sourcePath);
    db.prepare(
      `
        INSERT INTO applications (discord_user_id, cycle_number, status, server_name, availability)
        VALUES (?, ?, ?, ?, ?)
      `,
    ).run("user-1", 1, "profile_submitted", "Alice", "Monday");

    try {
      const result = await backupDatabase({
        databasePath: sourcePath,
        out: outputPath,
      });

      expect(result.check.ok).toBe(true);
      expect(checkRestoreFile(outputPath).ok).toBe(true);
    } finally {
      db.close();
    }
  });

  it("accepts a backed up DB in restore check", async () => {
    const tempDir = makeTempDir();
    const sourcePath = path.join(tempDir, "bot.sqlite");
    const outputPath = path.join(tempDir, "backup.sqlite");
    openDatabase(sourcePath).close();

    await backupDatabase({
      databasePath: sourcePath,
      out: outputPath,
    });

    const result = checkRestoreFile(outputPath);

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("prunes old generated backups after a successful backup", async () => {
    const tempDir = makeTempDir();
    const sourcePath = path.join(tempDir, "bot.sqlite");
    const backupDir = path.join(tempDir, "backups");
    openDatabase(sourcePath).close();
    fs.mkdirSync(backupDir);
    fs.writeFileSync(path.join(backupDir, "murabito-a-20260101-000000.sqlite"), "old-1");
    fs.writeFileSync(path.join(backupDir, "murabito-a-20260102-000000.sqlite"), "old-2");
    fs.writeFileSync(path.join(backupDir, "manual.sqlite"), "manual");

    const result = await backupDatabase({
      databasePath: sourcePath,
      out: backupDir,
      keep: 2,
      now: new Date(2026, 0, 3, 0, 0, 0),
    });

    expect(result.prunedBackups.map((filePath) => path.basename(filePath))).toEqual([
      "murabito-a-20260101-000000.sqlite",
    ]);
    expect(fs.existsSync(path.join(backupDir, "murabito-a-20260102-000000.sqlite"))).toBe(true);
    expect(fs.existsSync(result.outputPath)).toBe(true);
    expect(fs.existsSync(path.join(backupDir, "manual.sqlite"))).toBe(true);
  });

  it("rejects invalid backup retention counts", () => {
    const tempDir = makeTempDir();

    expect(() => pruneBackupDirectory(tempDir, 0)).toThrow("--keep には1以上の整数を指定してください。");
  });

  it("accepts supported legacy DBs before migration adds new tables", () => {
    const tempDir = makeTempDir();
    const filePath = path.join(tempDir, "legacy.sqlite");
    createLegacyDatabase(filePath);

    const result = checkRestoreFile(filePath);

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("fails backup when source DB does not exist", async () => {
    const tempDir = makeTempDir();

    await expect(
      backupDatabase({
        databasePath: path.join(tempDir, "missing.sqlite"),
        out: path.join(tempDir, "backup.sqlite"),
      }),
    ).rejects.toThrow("対象DBが存在しません。");
  });

  it("fails restore check when required tables are missing", () => {
    const tempDir = makeTempDir();
    const filePath = path.join(tempDir, "empty.sqlite");
    const db = new Database(filePath);
    db.exec("CREATE TABLE unrelated (id INTEGER PRIMARY KEY)");
    db.close();

    const result = checkRestoreFile(filePath);

    expect(result.ok).toBe(false);
    expect(result.errors).toContain("必須テーブル applications がありません。");
  });

  it("does not include stored text values in restore check errors", () => {
    const tempDir = makeTempDir();
    const filePath = path.join(tempDir, "partial.sqlite");
    const db = new Database(filePath);
    db.exec(`
      CREATE TABLE applications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        discord_user_id TEXT NOT NULL,
        cycle_number INTEGER NOT NULL,
        status TEXT NOT NULL,
        forum_thread_id TEXT,
        forum_starter_message_id TEXT,
        server_name TEXT NOT NULL,
        availability TEXT NOT NULL,
        referrer_or_return TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        decided_at TEXT
      )
    `);
    db.prepare(
      `
        INSERT INTO applications (
          discord_user_id,
          cycle_number,
          status,
          server_name,
          availability,
          referrer_or_return,
          created_at,
          updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
    ).run(
      "999999999999999999",
      1,
      "profile_submitted",
      "応募者の秘密の名前",
      "秘密の日程メモ",
      "秘密の紹介情報",
      "2026-01-01T00:00:00.000Z",
      "2026-01-01T00:00:00.000Z",
    );
    db.close();

    const result = checkRestoreFile(filePath);
    const output = result.errors.join("\n");

    expect(result.ok).toBe(false);
    expect(output).not.toContain("999999999999999999");
    expect(output).not.toContain("応募者の秘密の名前");
    expect(output).not.toContain("秘密の日程メモ");
    expect(output).not.toContain("秘密の紹介情報");
  });

  function makeTempDir(): string {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "murabito-a-db-maintenance-"));
    tempDirs.push(tempDir);
    return tempDir;
  }
});

function createLegacyDatabase(filePath: string): void {
  const db = new Database(filePath);
  try {
    db.exec(`
      CREATE TABLE applications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        discord_user_id TEXT NOT NULL,
        cycle_number INTEGER NOT NULL,
        status TEXT NOT NULL,
        forum_thread_id TEXT,
        forum_starter_message_id TEXT,
        server_name TEXT NOT NULL,
        availability TEXT NOT NULL,
        referrer_or_return TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        decided_at TEXT
      );

      CREATE TABLE profile_revisions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
        discord_user_id TEXT NOT NULL,
        server_name TEXT NOT NULL,
        availability TEXT NOT NULL,
        referrer_or_return TEXT,
        submitted_at TEXT NOT NULL
      );

      CREATE TABLE interview_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
        interviewer_user_id TEXT NOT NULL,
        recommendation TEXT NOT NULL,
        memo TEXT NOT NULL,
        extra_note TEXT,
        log_channel_id TEXT NOT NULL,
        log_message_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE decisions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
        interview_report_id INTEGER NOT NULL REFERENCES interview_reports(id) ON DELETE CASCADE,
        decision TEXT NOT NULL,
        actor_user_id TEXT NOT NULL,
        reason TEXT,
        interview_log_link TEXT NOT NULL,
        role_action TEXT NOT NULL,
        manual_note TEXT,
        created_at TEXT NOT NULL
      );
    `);
  } finally {
    db.close();
  }
}

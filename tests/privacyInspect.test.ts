import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SqliteApplicationRepository, openMemoryDatabase } from "../src/db";
import { inspectRetentionCandidates, inspectUserPrivacy, isValidDateOnly } from "../src/scripts/privacyInspect";

describe("privacy inspection", () => {
  let db: Database.Database;
  let repository: SqliteApplicationRepository;

  beforeEach(() => {
    db = openMemoryDatabase();
    repository = new SqliteApplicationRepository(db);
  });

  afterEach(() => {
    repository.close();
  });

  it("reports deletion-request counts without applicant content", () => {
    const profile = repository.upsertProfile("999999999999999999", {
      serverName: "Secret Name",
      availability: "Secret Schedule",
      referrerOrReturn: "Secret Referrer",
    });
    repository.updateForumReference(profile.application.id, "222222222222222222", "333333333333333333");
    const report = repository.addInterviewReport({
      applicationId: profile.application.id,
      interviewerUserId: "111111111111111111",
      recommendation: "保留",
      memo: "Secret Memo",
      extraNote: null,
      logChannelId: "444444444444444444",
      logMessageId: "555555555555555555",
    });
    repository.recordDecision({
      interviewReportId: report.id,
      decision: "pending",
      actorUserId: "111111111111111111",
      reason: "Secret Reason",
      interviewLogLink: "https://discord.com/channels/1/444444444444444444/555555555555555555",
      roleAction: "no_role_change",
      manualNote: null,
    });
    repository.recordAccessAuditLog({
      action: "application_find",
      actorUserId: "111111111111111111",
      targetUserId: "999999999999999999",
      resultCount: 1,
    });

    const result = inspectUserPrivacy(db, "999999999999999999");

    expect(result).toMatchObject({
      userIdMasked: "***9999",
      applications: 1,
      profileRevisions: 1,
      interviewReports: 1,
      decisions: 1,
      accessAuditAsTarget: 1,
      forumThreads: 1,
      interviewLogMessages: 1,
    });
    expect(JSON.stringify(result)).not.toContain("Secret");
    expect(JSON.stringify(result)).not.toContain("999999999999999999");
  });

  it("reports retention candidates by cutoff without deleting data", () => {
    const oldProfile = repository.upsertProfile("999999999999999999", {
      serverName: "Old",
      availability: "Old date",
      referrerOrReturn: null,
    });
    const oldReport = repository.addInterviewReport({
      applicationId: oldProfile.application.id,
      interviewerUserId: "111111111111111111",
      recommendation: "合格寄り",
      memo: "Old memo",
      extraNote: null,
      logChannelId: "444444444444444444",
      logMessageId: "555555555555555555",
    });
    repository.recordDecision({
      interviewReportId: oldReport.id,
      decision: "passed",
      actorUserId: "111111111111111111",
      reason: null,
      interviewLogLink: "https://discord.com/channels/1/444444444444444444/555555555555555555",
      roleAction: "no_role_change",
      manualNote: null,
    });
    db.prepare("UPDATE applications SET decided_at = ?, updated_at = ? WHERE id = ?").run(
      "2026-01-01T00:00:00.000Z",
      "2026-01-01T00:00:00.000Z",
      oldProfile.application.id,
    );

    repository.upsertProfile("888888888888888888", {
      serverName: "Active",
      availability: "Later",
      referrerOrReturn: null,
    });
    const activeReport = repository.addInterviewReport({
      applicationId: repository.findActiveApplication("888888888888888888")!.id,
      interviewerUserId: "111111111111111111",
      recommendation: "保留",
      memo: "Active memo",
      extraNote: null,
      logChannelId: "666666666666666666",
      logMessageId: "777777777777777777",
    });
    repository.recordDecision({
      interviewReportId: activeReport.id,
      decision: "pending",
      actorUserId: "111111111111111111",
      reason: null,
      interviewLogLink: "https://discord.com/channels/1/666666666666666666/777777777777777777",
      roleAction: "no_role_change",
      manualNote: null,
    });
    db.prepare("UPDATE applications SET updated_at = ? WHERE discord_user_id = ?").run(
      "2026-01-01T00:00:00.000Z",
      "888888888888888888",
    );

    const result = inspectRetentionCandidates(db, "2026-02-01T00:00:00.000Z");

    expect(result.finalizedApplications).toBe(1);
    expect(result.activeApplications).toBe(1);
    expect(result.interviewReports).toBe(1);
    expect(result.decisions).toBe(1);
    expect(result.finalizedByStatus).toEqual([{ status: "passed", count: 1 }]);
    expect(db.prepare("SELECT COUNT(*) AS count FROM applications").get()).toEqual({ count: 2 });
  });

  it("validates retention cutoff calendar dates", () => {
    expect(isValidDateOnly("2026-02-28")).toBe(true);
    expect(isValidDateOnly("2026-02-29")).toBe(false);
    expect(isValidDateOnly("2026-13-01")).toBe(false);
    expect(isValidDateOnly("2026/02/28")).toBe(false);
  });
});

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type Database from "better-sqlite3";
import { SqliteApplicationRepository, openMemoryDatabase } from "../src/db";

describe("ApplicationRepository", () => {
  let db: Database.Database;
  let repository: SqliteApplicationRepository;

  beforeEach(() => {
    db = openMemoryDatabase();
    repository = new SqliteApplicationRepository(db);
  });

  afterEach(() => {
    repository.close();
  });

  it("creates a first application and stores profile revisions", () => {
    const result = repository.upsertProfile("user-1", {
      serverName: "Alice",
      availability: "Monday night",
      referrerOrReturn: "Bob",
    });

    expect(result.isNewApplication).toBe(true);
    expect(result.application.cycleNumber).toBe(1);
    expect(result.application.status).toBe("profile_submitted");

    const count = db
      .prepare("SELECT COUNT(*) AS count FROM profile_revisions WHERE application_id = ?")
      .get(result.application.id) as { count: number };
    expect(count.count).toBe(1);
  });

  it("updates an active application instead of creating a new cycle", () => {
    const first = repository.upsertProfile("user-1", {
      serverName: "Alice",
      availability: "Monday",
      referrerOrReturn: null,
    });
    const second = repository.upsertProfile("user-1", {
      serverName: "Alice2",
      availability: "Tuesday",
      referrerOrReturn: "returning",
    });

    expect(second.isNewApplication).toBe(false);
    expect(second.application.id).toBe(first.application.id);
    expect(second.application.cycleNumber).toBe(1);
    expect(second.application.serverName).toBe("Alice2");

    const count = db
      .prepare("SELECT COUNT(*) AS count FROM profile_revisions WHERE application_id = ?")
      .get(first.application.id) as { count: number };
    expect(count.count).toBe(2);
  });

  it("keeps pending applications active for profile resubmission", () => {
    const profile = repository.upsertProfile("user-1", {
      serverName: "Alice",
      availability: "Monday",
      referrerOrReturn: null,
    });
    const report = repository.addInterviewReport({
      applicationId: profile.application.id,
      interviewerUserId: "staff-1",
      recommendation: "保留",
      memo: "Need another talk.",
      extraNote: null,
      logChannelId: "log-channel",
      logMessageId: "message-1",
    });
    repository.recordDecision({
      interviewReportId: report.id,
      decision: "pending",
      actorUserId: "staff-1",
      reason: "Need more info.",
      interviewLogLink: "https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333",
      roleAction: "no_role_change",
      manualNote: null,
    });

    const resubmitted = repository.upsertProfile("user-1", {
      serverName: "Alice pending",
      availability: "Wednesday",
      referrerOrReturn: null,
    });

    expect(resubmitted.isNewApplication).toBe(false);
    expect(resubmitted.application.id).toBe(profile.application.id);
    expect(resubmitted.application.status).toBe("pending");
  });

  it("creates a new cycle after a final decision", () => {
    const profile = repository.upsertProfile("user-1", {
      serverName: "Alice",
      availability: "Monday",
      referrerOrReturn: null,
    });
    const report = repository.addInterviewReport({
      applicationId: profile.application.id,
      interviewerUserId: "staff-1",
      recommendation: "不合格寄り",
      memo: "Not ready.",
      extraNote: null,
      logChannelId: "log-channel",
      logMessageId: "message-1",
    });
    repository.recordDecision({
      interviewReportId: report.id,
      decision: "rejected",
      actorUserId: "staff-1",
      reason: null,
      interviewLogLink: "https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333",
      roleAction: "no_role_change",
      manualNote: null,
    });

    const next = repository.upsertProfile("user-1", {
      serverName: "Alice again",
      availability: "Friday",
      referrerOrReturn: "returning",
    });

    expect(next.isNewApplication).toBe(true);
    expect(next.application.cycleNumber).toBe(2);
    expect(next.application.id).not.toBe(profile.application.id);
  });

  it("finds an interview report by its log message", () => {
    const profile = repository.upsertProfile("user-1", {
      serverName: "Alice",
      availability: "Monday",
      referrerOrReturn: null,
    });
    const report = repository.addInterviewReport({
      applicationId: profile.application.id,
      interviewerUserId: "staff-1",
      recommendation: "合格寄り",
      memo: "Looks good.",
      extraNote: null,
      logChannelId: "log-channel",
      logMessageId: "message-1",
    });

    const found = repository.getInterviewReportByLog("log-channel", "message-1");

    expect(found?.id).toBe(report.id);
    expect(found?.application.id).toBe(profile.application.id);
  });

  it("finds the latest interview report for an application", () => {
    const profile = repository.upsertProfile("user-1", {
      serverName: "Alice",
      availability: "Monday",
      referrerOrReturn: null,
    });
    repository.addInterviewReport({
      applicationId: profile.application.id,
      interviewerUserId: "staff-1",
      recommendation: "保留",
      memo: "First report.",
      extraNote: null,
      logChannelId: "log-channel",
      logMessageId: "message-1",
    });
    const latestReport = repository.addInterviewReport({
      applicationId: profile.application.id,
      interviewerUserId: "staff-2",
      recommendation: "合格寄り",
      memo: "Second report.",
      extraNote: null,
      logChannelId: "log-channel",
      logMessageId: "message-2",
    });

    const found = repository.getLatestInterviewReportForApplication(profile.application.id);

    expect(found?.id).toBe(latestReport.id);
    expect(found?.logMessageId).toBe("message-2");
  });

  it("rejects new interview reports for finalized applications", () => {
    const profile = repository.upsertProfile("user-1", {
      serverName: "Alice",
      availability: "Monday",
      referrerOrReturn: null,
    });
    const report = repository.addInterviewReport({
      applicationId: profile.application.id,
      interviewerUserId: "staff-1",
      recommendation: "合格寄り",
      memo: "Looks good.",
      extraNote: null,
      logChannelId: "222222222222222222",
      logMessageId: "333333333333333333",
    });
    repository.recordDecision({
      interviewReportId: report.id,
      decision: "passed",
      actorUserId: "staff-1",
      reason: null,
      interviewLogLink: "https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333",
      roleAction: "accepted_role_added",
      manualNote: null,
    });

    expect(() =>
      repository.addInterviewReport({
        applicationId: profile.application.id,
        interviewerUserId: "staff-2",
        recommendation: "要相談",
        memo: "Should not be saved.",
        extraNote: null,
        logChannelId: "222222222222222222",
        logMessageId: "333333333333333334",
      }),
    ).toThrow("合否確定済みの応募には、新しい面接記録を追加できません。");
  });

  it("stores latest decision details", () => {
    const profile = repository.upsertProfile("user-1", {
      serverName: "Alice",
      availability: "Monday",
      referrerOrReturn: null,
    });
    const report = repository.addInterviewReport({
      applicationId: profile.application.id,
      interviewerUserId: "staff-1",
      recommendation: "合格寄り",
      memo: "Looks good.",
      extraNote: null,
      logChannelId: "222222222222222222",
      logMessageId: "333333333333333333",
    });
    repository.recordDecision({
      interviewReportId: report.id,
      decision: "pending",
      actorUserId: "staff-1",
      reason: "Need owner check.",
      interviewLogLink: "https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333",
      roleAction: "no_role_change",
      manualNote: null,
    });
    repository.recordDecision({
      interviewReportId: report.id,
      decision: "passed",
      actorUserId: "staff-2",
      reason: "Approved.",
      interviewLogLink: "https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333",
      roleAction: "accepted_role_already_present",
      manualNote: "Already had the role.",
    });

    const latest = repository.getLatestDecisionForApplication(profile.application.id);

    expect(latest?.decision).toBe("passed");
    expect(latest?.actorUserId).toBe("staff-2");
    expect(latest?.manualNote).toBe("Already had the role.");
  });

  it("stores rejected role action details", () => {
    const profile = repository.upsertProfile("user-1", {
      serverName: "Alice",
      availability: "Monday",
      referrerOrReturn: null,
    });
    const report = repository.addInterviewReport({
      applicationId: profile.application.id,
      interviewerUserId: "staff-1",
      recommendation: "不合格寄り",
      memo: "Not ready.",
      extraNote: null,
      logChannelId: "222222222222222222",
      logMessageId: "333333333333333333",
    });

    repository.recordDecision({
      interviewReportId: report.id,
      decision: "rejected",
      actorUserId: "staff-1",
      reason: null,
      interviewLogLink: "https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333",
      roleAction: "rejected_role_added",
      manualNote: "Discordロール: 不合格ロールを付与しました。",
    });

    expect(repository.getLatestDecisionForApplication(profile.application.id)?.roleAction).toBe("rejected_role_added");
  });

  it("resets the latest application to pre-interview state for tests", () => {
    const profile = repository.upsertProfile("user-1", {
      serverName: "Alice",
      availability: "Monday",
      referrerOrReturn: null,
    });
    const report = repository.addInterviewReport({
      applicationId: profile.application.id,
      interviewerUserId: "staff-1",
      recommendation: "合格寄り",
      memo: "Looks good.",
      extraNote: null,
      logChannelId: "222222222222222222",
      logMessageId: "333333333333333333",
    });
    repository.recordDecision({
      interviewReportId: report.id,
      decision: "passed",
      actorUserId: "staff-1",
      reason: "Approved.",
      interviewLogLink: "https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333",
      roleAction: "no_role_change",
      manualNote: null,
    });

    const reset = repository.resetLatestApplicationForTest("user-1");

    expect(reset?.application.id).toBe(profile.application.id);
    expect(reset?.application.status).toBe("profile_submitted");
    expect(reset?.application.decidedAt).toBeNull();
    expect(reset?.deletedInterviewReportCount).toBe(1);
    expect(reset?.deletedDecisionCount).toBe(1);
    expect(repository.getLatestDecisionForApplication(profile.application.id)).toBeNull();
    expect(repository.getInterviewReportByLog("222222222222222222", "333333333333333333")).toBeNull();
  });

  it("tracks and resolves Discord display sync issues", () => {
    const profile = repository.upsertProfile("user-1", {
      serverName: "Alice",
      availability: "Monday",
      referrerOrReturn: null,
    });
    const report = repository.addInterviewReport({
      applicationId: profile.application.id,
      interviewerUserId: "staff-1",
      recommendation: "合格寄り",
      memo: "Looks good.",
      extraNote: null,
      logChannelId: "222222222222222222",
      logMessageId: "333333333333333333",
    });

    const first = repository.markDiscordSyncIssue({
      applicationId: profile.application.id,
      interviewReportId: report.id,
      target: "interview_log",
      reason: "interview_log_missing",
    });
    const repeated = repository.markDiscordSyncIssue({
      applicationId: profile.application.id,
      interviewReportId: report.id,
      target: "interview_log",
      reason: "interview_log_missing",
      detail: "still missing",
    });
    repository.markDiscordSyncIssue({
      applicationId: profile.application.id,
      interviewReportId: null,
      target: "forum_post",
      reason: "forum_update_failed",
    });
    repository.markDiscordSyncIssue({
      applicationId: profile.application.id,
      interviewReportId: null,
      target: "interview_log",
      reason: "interview_log_update_failed",
      detail: "orphan log",
    });

    expect(repeated.id).toBe(first.id);
    expect(repository.listOpenDiscordSyncIssues(profile.application.id)).toHaveLength(3);

    const resolved = repository.resolveDiscordSyncIssues(profile.application.id, "interview_log", report.id);

    expect(resolved).toBe(1);
    expect(repository.resolveDiscordSyncIssues(profile.application.id, "interview_log", null)).toBe(1);
    expect(repository.listOpenDiscordSyncIssues(profile.application.id).map((issue) => issue.target)).toEqual([
      "forum_post",
    ]);
  });

  it("records application history access without applicant content", () => {
    const profile = repository.upsertProfile("999999999999999999", {
      serverName: "Alice",
      availability: "Monday",
      referrerOrReturn: "Bob",
    });

    const audit = repository.recordAccessAuditLog({
      action: "application_find",
      actorUserId: "111111111111111111",
      targetUserId: profile.application.discordUserId,
      resultCount: 1,
    });

    expect(audit.action).toBe("application_find");
    expect(audit.actorUserId).toBe("111111111111111111");
    expect(audit.targetUserId).toBe("999999999999999999");
    expect(audit.resultCount).toBe(1);
    expect(repository.listRecentAccessAuditLogs()).toEqual([audit]);
    const raw = db.prepare("SELECT * FROM access_audit_logs WHERE id = ?").get(audit.id) as Record<string, unknown>;
    expect(Object.values(raw)).not.toContain("Alice");
    expect(Object.values(raw)).not.toContain("Monday");
    expect(Object.values(raw)).not.toContain("Bob");
  });

  it("returns null when resetting a user without applications", () => {
    expect(repository.resetLatestApplicationForTest("missing-user")).toBeNull();
  });
});

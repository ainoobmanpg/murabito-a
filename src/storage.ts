import type {
  AccessAuditLog,
  AddInterviewReportInput,
  MarkDiscordSyncIssueInput,
  RecordAccessAuditLogInput,
  RecordDecisionInput,
  RecordDecisionResult,
  ResetApplicationForTestResult,
} from "./db";
import type {
  Application,
  DiscordSyncIssue,
  DiscordSyncTarget,
  InterviewReportWithApplication,
  ProfileInput,
  UpsertProfileResult,
} from "./types";

export type ApplicationStorageMode = "discord" | "sqlite";
export type Awaitable<T> = T | Promise<T>;

export interface ApplicationRepository {
  close(): Awaitable<void>;
  getApplicationById(applicationId: string): Awaitable<Application | null>;
  findActiveApplication(discordUserId: string): Awaitable<Application | null>;
  listApplicationsForUser(discordUserId: string): Awaitable<Application[]>;
  recordAccessAuditLog(input: RecordAccessAuditLogInput): Awaitable<AccessAuditLog>;
  listRecentAccessAuditLogs(limit?: number): Awaitable<AccessAuditLog[]>;
  upsertProfile(discordUserId: string, input: ProfileInput): Awaitable<UpsertProfileResult>;
  updateForumReference(
    applicationId: string,
    forumThreadId: string,
    forumStarterMessageId: string | null,
  ): Awaitable<Application>;
  addInterviewReport(input: AddInterviewReportInput): Awaitable<InterviewReportWithApplication>;
  getInterviewReportById(interviewReportId: string): Awaitable<InterviewReportWithApplication | null>;
  getLatestInterviewReportForApplication(applicationId: string): Awaitable<InterviewReportWithApplication | null>;
  getInterviewReportByLog(logChannelId: string, logMessageId: string): Awaitable<InterviewReportWithApplication | null>;
  getLatestDecisionForApplication(applicationId: string): Awaitable<RecordDecisionResult["decisionRecord"] | null>;
  markDiscordSyncIssue(input: MarkDiscordSyncIssueInput): Awaitable<DiscordSyncIssue>;
  resolveDiscordSyncIssues(
    applicationId: string,
    target: DiscordSyncTarget,
    interviewReportId?: string | null,
  ): Awaitable<number>;
  listOpenDiscordSyncIssues(applicationId?: string): Awaitable<DiscordSyncIssue[]>;
  recordDecision(input: RecordDecisionInput): Awaitable<RecordDecisionResult>;
  resetLatestApplicationForTest(discordUserId: string): Awaitable<ResetApplicationForTestResult | null>;
}

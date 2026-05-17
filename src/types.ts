export const APPLICATION_STATUSES = [
  "profile_submitted",
  "interviewed",
  "pending",
  "passed",
  "rejected",
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const RECOMMENDATIONS = ["合格寄り", "不合格寄り", "保留", "要相談"] as const;

export type Recommendation = (typeof RECOMMENDATIONS)[number];

export const DECISIONS = ["passed", "rejected", "pending"] as const;

export type Decision = (typeof DECISIONS)[number];

export type RoleAction =
  | "accepted_role_added"
  | "accepted_role_already_present"
  | "rejected_role_added"
  | "rejected_role_already_present"
  | "rejected_role_not_configured"
  | "no_role_change"
  | "role_add_failed";

export const DISCORD_SYNC_TARGETS = ["forum_post", "interview_log"] as const;

export type DiscordSyncTarget = (typeof DISCORD_SYNC_TARGETS)[number];

export const DISCORD_SYNC_REASONS = [
  "forum_fetch_failed",
  "forum_update_failed",
  "interview_log_missing",
  "interview_log_update_failed",
] as const;

export type DiscordSyncReason = (typeof DISCORD_SYNC_REASONS)[number];

export interface ProfileInput {
  serverName: string;
  availability: string;
  referrerOrReturn: string | null;
}

export interface Application extends ProfileInput {
  id: number;
  discordUserId: string;
  cycleNumber: number;
  status: ApplicationStatus;
  forumThreadId: string | null;
  forumStarterMessageId: string | null;
  createdAt: string;
  updatedAt: string;
  decidedAt: string | null;
}

export interface ProfileRevision extends ProfileInput {
  id: number;
  applicationId: number;
  discordUserId: string;
  submittedAt: string;
}

export interface InterviewReport {
  id: number;
  applicationId: number;
  interviewerUserId: string;
  recommendation: Recommendation;
  memo: string;
  extraNote: string | null;
  logChannelId: string;
  logMessageId: string;
  createdAt: string;
}

export interface InterviewReportWithApplication extends InterviewReport {
  application: Application;
}

export interface DecisionRecord {
  id: number;
  applicationId: number;
  interviewReportId: number;
  decision: Decision;
  actorUserId: string;
  reason: string | null;
  interviewLogLink: string;
  roleAction: RoleAction;
  manualNote: string | null;
  createdAt: string;
}

export interface DiscordSyncIssue {
  id: number;
  applicationId: number;
  interviewReportId: number | null;
  target: DiscordSyncTarget;
  reason: DiscordSyncReason;
  detail: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
}

export interface UpsertProfileResult {
  application: Application;
  isNewApplication: boolean;
}

import type { APIEmbed, APIEmbedField } from "discord.js";
import type {
  Application,
  ApplicationStatus,
  Decision,
  DecisionRecord,
  InterviewReportWithApplication,
  Recommendation,
  RoleAction,
} from "../types";

const METADATA_PREFIX = "murabito-a ";
const METADATA_VERSION = 1;

interface BaseMetadata {
  app: "murabito-a";
  v: typeof METADATA_VERSION;
  kind: "application" | "interview";
}

export interface ApplicationEmbedMetadata extends BaseMetadata {
  kind: "application";
  applicationId: string;
  applicantId: string;
  status: ApplicationStatus;
  cycleNumber: number;
  createdAt: string;
  updatedAt: string;
  decidedAt: string | null;
  forumThreadId: string | null;
  forumStarterMessageId: string | null;
}

export interface InterviewEmbedMetadata extends BaseMetadata {
  kind: "interview";
  interviewReportId: string;
  applicationId: string;
  applicantId: string;
  status: ApplicationStatus;
  cycleNumber: number;
  createdAt: string;
  logChannelId: string;
  logMessageId: string;
  forumThreadId: string | null;
  decision: Decision | null;
  decisionActorUserId: string | null;
  decisionReason?: string | null;
  roleAction: RoleAction | null;
  manualNote: string | null;
  decidedAt: string | null;
}

export function applicationMetadata(application: Application): ApplicationEmbedMetadata {
  return {
    app: "murabito-a",
    v: METADATA_VERSION,
    kind: "application",
    applicationId: application.id,
    applicantId: application.discordUserId,
    status: application.status,
    cycleNumber: application.cycleNumber,
    createdAt: application.createdAt,
    updatedAt: application.updatedAt,
    decidedAt: application.decidedAt,
    forumThreadId: application.forumThreadId,
    forumStarterMessageId: application.forumStarterMessageId,
  };
}

export function interviewMetadata(
  report: InterviewReportWithApplication,
  latestDecision: DecisionRecord | null,
): InterviewEmbedMetadata {
  return {
    app: "murabito-a",
    v: METADATA_VERSION,
    kind: "interview",
    interviewReportId: report.id,
    applicationId: report.application.id,
    applicantId: report.application.discordUserId,
    status: report.application.status,
    cycleNumber: report.application.cycleNumber,
    createdAt: report.createdAt,
    logChannelId: report.logChannelId,
    logMessageId: report.logMessageId,
    forumThreadId: report.application.forumThreadId,
    decision: latestDecision?.decision ?? null,
    decisionActorUserId: latestDecision?.actorUserId ?? null,
    roleAction: latestDecision?.roleAction ?? null,
    manualNote: latestDecision?.manualNote ?? null,
    decidedAt: report.application.decidedAt,
  };
}

export function encodeMetadata(metadata: ApplicationEmbedMetadata | InterviewEmbedMetadata): string {
  return `${METADATA_PREFIX}${JSON.stringify(metadata)}`;
}

export function decodeMetadata(embed: Pick<APIEmbed, "footer">): ApplicationEmbedMetadata | InterviewEmbedMetadata | null {
  const text = embed.footer?.text;
  if (!text?.startsWith(METADATA_PREFIX)) {
    return null;
  }

  try {
    const value = JSON.parse(text.slice(METADATA_PREFIX.length)) as Partial<ApplicationEmbedMetadata | InterviewEmbedMetadata>;
    if (value.app !== "murabito-a" || value.v !== METADATA_VERSION) {
      return null;
    }
    if (value.kind === "application" && value.applicationId && value.applicantId) {
      return value as ApplicationEmbedMetadata;
    }
    if (value.kind === "interview" && value.interviewReportId && value.applicationId && value.applicantId) {
      return value as InterviewEmbedMetadata;
    }
  } catch {
    return null;
  }

  return null;
}

export function fieldValue(fields: readonly APIEmbedField[] | undefined, name: string): string | null {
  return fields?.find((field) => field.name === name)?.value ?? null;
}

export function mentionUserId(value: string | null): string | null {
  const match = value?.match(/^<@!?(\d{15,25})>$/);
  return match?.[1] ?? null;
}

export function parseRecommendation(value: string | null): Recommendation | null {
  if (value === "合格寄り" || value === "不合格寄り" || value === "保留" || value === "要相談") {
    return value;
  }

  return null;
}

import {
  ChannelType,
  type APIEmbed,
  type Client,
  type ForumChannel,
  type GuildTextBasedChannel,
  type Message,
} from "discord.js";
import type { BotConfig } from "./config";
import type {
  AccessAuditLog,
  AddInterviewReportInput,
  MarkDiscordSyncIssueInput,
  RecordAccessAuditLogInput,
  RecordDecisionInput,
  RecordDecisionResult,
  ResetApplicationForTestResult,
} from "./db";
import {
  decodeMetadata,
  fieldValue,
  mentionUserId,
  parseRecommendation,
  type ApplicationEmbedMetadata,
  type InterviewEmbedMetadata,
} from "./discord/metadata";
import type { ApplicationRepository } from "./storage";
import type {
  Application,
  DecisionRecord,
  DiscordSyncIssue,
  DiscordSyncTarget,
  InterviewReportWithApplication,
  ProfileInput,
  UpsertProfileResult,
} from "./types";

export class DiscordApplicationRepository implements ApplicationRepository {
  private client: Client | null = null;
  private auditLogs: AccessAuditLog[] = [];
  private latestDecisions = new Map<string, DecisionRecord>();
  private pendingApplications = new Map<string, Application>();
  private knownApplications = new Map<string, Application>();

  public constructor(private readonly config: BotConfig) {}

  public setClient(client: Client): void {
    this.client = client;
  }

  public close(): void {
    this.auditLogs = [];
    this.latestDecisions.clear();
    this.pendingApplications.clear();
    this.knownApplications.clear();
  }

  public async getApplicationById(applicationId: string): Promise<Application | null> {
    const thread = await this.getClient().channels.fetch(applicationId).catch(() => null);
    if (thread?.isThread()) {
      const message = await thread.fetchStarterMessage().catch(() => null);
      const application = message ? applicationFromMessage(message) : null;
      if (application) {
        this.knownApplications.set(application.id, application);
      }
      return application;
    }

    const applications = await this.scanApplications();
    return applications.find((application) => application.id === applicationId) ?? null;
  }

  public async findActiveApplication(discordUserId: string): Promise<Application | null> {
    return (
      (await this.listApplicationsForUser(discordUserId)).find(
        (application) =>
          application.status === "profile_submitted" ||
          application.status === "interviewed" ||
          application.status === "pending",
      ) ?? null
    );
  }

  public async listApplicationsForUser(discordUserId: string): Promise<Application[]> {
    const applications = await this.scanApplications();
    return applications
      .filter((application) => application.discordUserId === discordUserId)
      .sort((a, b) => b.cycleNumber - a.cycleNumber || b.updatedAt.localeCompare(a.updatedAt));
  }

  public recordAccessAuditLog(input: RecordAccessAuditLogInput): AccessAuditLog {
    const log: AccessAuditLog = {
      id: this.auditLogs.length + 1,
      action: input.action,
      actorUserId: input.actorUserId,
      targetUserId: input.targetUserId,
      resultCount: input.resultCount,
      createdAt: new Date().toISOString(),
    };
    this.auditLogs.unshift(log);
    return log;
  }

  public listRecentAccessAuditLogs(limit = 20): AccessAuditLog[] {
    return this.auditLogs.slice(0, limit);
  }

  public async upsertProfile(discordUserId: string, input: ProfileInput): Promise<UpsertProfileResult> {
    const active = await this.findActiveApplication(discordUserId);
    const now = new Date().toISOString();
    if (active) {
      return {
        application: {
          ...active,
          ...input,
          updatedAt: now,
        },
        isNewApplication: false,
      };
    }

    const history = await this.listApplicationsForUser(discordUserId);
    const application: Application = {
      id: `new-${discordUserId}-${Date.now()}`,
      discordUserId,
      cycleNumber: (history[0]?.cycleNumber ?? 0) + 1,
      status: "profile_submitted",
      forumThreadId: null,
      forumStarterMessageId: null,
      createdAt: now,
      updatedAt: now,
      decidedAt: null,
      ...input,
    };
    this.pendingApplications.set(application.id, application);
    return {
      application,
      isNewApplication: true,
    };
  }

  public updateForumReference(
    applicationId: string,
    forumThreadId: string,
    forumStarterMessageId: string | null,
  ): Application {
    const now = new Date().toISOString();
    const existing =
      this.pendingApplications.get(applicationId) ??
      this.knownApplications.get(applicationId) ??
      this.latestApplicationSnapshot(applicationId);
    if (existing) {
      this.pendingApplications.delete(applicationId);
      const updated = {
        ...existing,
        id: forumThreadId,
        forumThreadId,
        forumStarterMessageId,
        updatedAt: now,
      };
      this.knownApplications.set(updated.id, updated);
      return updated;
    }

    return {
      id: forumThreadId,
      discordUserId: "0",
      cycleNumber: 1,
      status: "profile_submitted",
      forumThreadId,
      forumStarterMessageId,
      serverName: "未復元",
      availability: "未復元",
      referrerOrReturn: null,
      createdAt: now,
      updatedAt: now,
      decidedAt: null,
    };
  }

  public async addInterviewReport(input: AddInterviewReportInput): Promise<InterviewReportWithApplication> {
    const application = await this.getApplicationById(input.applicationId);
    if (!application) {
      throw new Error("応募データが見つかりません。");
    }
    if (application.status === "passed" || application.status === "rejected") {
      throw new Error("合否確定済みの応募には、新しい面接記録を追加できません。");
    }

    return {
      id: input.logMessageId,
      applicationId: application.id,
      interviewerUserId: input.interviewerUserId,
      recommendation: input.recommendation,
      memo: input.memo,
      extraNote: input.extraNote,
      logChannelId: input.logChannelId,
      logMessageId: input.logMessageId,
      createdAt: new Date().toISOString(),
      application: {
        ...application,
        status: "interviewed",
        updatedAt: new Date().toISOString(),
      },
    };
  }

  public async getInterviewReportById(interviewReportId: string): Promise<InterviewReportWithApplication | null> {
    return this.getInterviewReportByLog(this.config.interviewLogChannelId, interviewReportId);
  }

  public async getLatestInterviewReportForApplication(
    applicationId: string,
  ): Promise<InterviewReportWithApplication | null> {
    const reports = await this.scanInterviewReports();
    return (
      reports
        .filter((report) => report.application.id === applicationId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null
    );
  }

  public async getInterviewReportByLog(
    logChannelId: string,
    logMessageId: string,
  ): Promise<InterviewReportWithApplication | null> {
    const channel = await this.fetchSendableChannel(logChannelId);
    const message = await channel.messages.fetch(logMessageId).catch(() => null);
    return message ? this.interviewReportFromMessage(message) : null;
  }

  public getLatestDecisionForApplication(applicationId: string): DecisionRecord | null {
    return this.latestDecisions.get(applicationId) ?? null;
  }

  public markDiscordSyncIssue(input: MarkDiscordSyncIssueInput): DiscordSyncIssue {
    return {
      id: `discord-${Date.now()}`,
      applicationId: input.applicationId,
      interviewReportId: input.interviewReportId,
      target: input.target,
      reason: input.reason,
      detail: input.detail ?? null,
      firstSeenAt: new Date().toISOString(),
      lastSeenAt: new Date().toISOString(),
      resolvedAt: null,
    };
  }

  public resolveDiscordSyncIssues(
    _applicationId: string,
    _target: DiscordSyncTarget,
    _interviewReportId?: string | null,
  ): number {
    return 0;
  }

  public listOpenDiscordSyncIssues(_applicationId?: string): DiscordSyncIssue[] {
    return [];
  }

  public async recordDecision(input: RecordDecisionInput): Promise<RecordDecisionResult> {
    const report = await this.getInterviewReportById(input.interviewReportId);
    if (!report) {
      throw new Error("面接記録が見つかりません。");
    }

    const now = new Date().toISOString();
    const application: Application = {
      ...report.application,
      status: input.decision,
      decidedAt: input.decision === "pending" ? null : now,
      updatedAt: now,
    };
    const decisionRecord: DecisionRecord = {
      id: `decision-${input.interviewReportId}-${Date.now()}`,
      applicationId: application.id,
      interviewReportId: input.interviewReportId,
      decision: input.decision,
      actorUserId: input.actorUserId,
      reason: input.reason,
      interviewLogLink: input.interviewLogLink,
      roleAction: input.roleAction,
      manualNote: input.manualNote,
      createdAt: now,
    };
    this.latestDecisions.set(application.id, decisionRecord);

    return {
      decisionRecord,
      interviewReport: report,
      application,
    };
  }

  public resetLatestApplicationForTest(_discordUserId: string): ResetApplicationForTestResult | null {
    return null;
  }

  private latestApplicationSnapshot(_applicationId: string): Application | null {
    return null;
  }

  private async scanApplications(): Promise<Application[]> {
    const forum = await this.fetchForumChannel();
    const threads = await forum.threads.fetchActive();
    const applicationsById = new Map<string, Application>();
    for (const thread of threads.threads.values()) {
      const starter = await thread.fetchStarterMessage().catch(() => null);
      const application = starter ? applicationFromMessage(starter) : null;
      if (application) {
        this.knownApplications.set(application.id, application);
        applicationsById.set(application.id, application);
      }
    }

    let before: string | undefined;
    for (;;) {
      const archived = await forum.threads.fetchArchived({ limit: 100, before }).catch(() => null);
      if (!archived) {
        break;
      }
      let lastThreadId: string | undefined;
      for (const thread of archived.threads.values()) {
        lastThreadId = thread.id;
        const starter = await thread.fetchStarterMessage().catch(() => null);
        const application = starter ? applicationFromMessage(starter) : null;
        if (application) {
          this.knownApplications.set(application.id, application);
          applicationsById.set(application.id, application);
        }
      }
      if (!archived.hasMore || !lastThreadId || lastThreadId === before) {
        break;
      }
      before = lastThreadId;
    }

    return [...applicationsById.values()];
  }

  private async scanInterviewReports(): Promise<InterviewReportWithApplication[]> {
    const channel = await this.fetchSendableChannel(this.config.interviewLogChannelId);
    const messages = await channel.messages.fetch({ limit: 100 });
    const reports: InterviewReportWithApplication[] = [];
    for (const message of messages.values()) {
      const report = await this.interviewReportFromMessage(message);
      if (report) {
        reports.push(report);
      }
    }
    return reports;
  }

  private async interviewReportFromMessage(message: Message): Promise<InterviewReportWithApplication | null> {
    const embed = message.embeds[0]?.toJSON() as APIEmbed | undefined;
    if (!embed) {
      return null;
    }
    const metadata = decodeMetadata(embed);
    if (!metadata || metadata.kind !== "interview") {
      return null;
    }

    const application = await this.getApplicationById(metadata.applicationId);
    if (!application) {
      return null;
    }

    const applicationFromInterviewLog: Application = {
      ...application,
      status: metadata.status,
      cycleNumber: metadata.cycleNumber,
      decidedAt: metadata.decidedAt,
      updatedAt: metadata.decidedAt ?? application.updatedAt,
    };
    const report = interviewFromEmbed(embed, metadata, applicationFromInterviewLog);
    if (metadata.decision) {
      this.latestDecisions.set(applicationFromInterviewLog.id, {
        id: `decision-${metadata.interviewReportId}`,
        applicationId: applicationFromInterviewLog.id,
        interviewReportId: metadata.interviewReportId,
        decision: metadata.decision,
        actorUserId: metadata.decisionActorUserId ?? "0",
        reason: metadata.decisionReason ?? null,
        interviewLogLink: `https://discord.com/channels/${this.config.guildId}/${message.channelId}/${message.id}`,
        roleAction: metadata.roleAction ?? "no_role_change",
        manualNote: metadata.manualNote,
        createdAt: metadata.decidedAt ?? metadata.createdAt,
      });
    }

    return report;
  }

  private async fetchForumChannel(): Promise<ForumChannel> {
    const channel = await this.getClient().channels.fetch(this.config.scheduleForumChannelId);
    if (!channel || channel.type !== ChannelType.GuildForum) {
      throw new Error("SCHEDULE_FORUM_CHANNEL_ID はフォーラムチャンネルを指定してください。");
    }
    return channel as ForumChannel;
  }

  private async fetchSendableChannel(channelId: string): Promise<GuildTextBasedChannel> {
    const channel = await this.getClient().channels.fetch(channelId);
    if (!channel?.isTextBased() || channel.isDMBased()) {
      throw new Error(`通常のサーバーテキストチャンネルを指定してください: ${channelId}`);
    }
    return channel as GuildTextBasedChannel;
  }

  private getClient(): Client {
    if (!this.client) {
      throw new Error("Discordストレージが初期化されていません。");
    }
    return this.client;
  }
}

export function applicationFromMessage(message: Message): Application | null {
  const embed = message.embeds[0]?.toJSON() as APIEmbed | undefined;
  if (!embed) {
    return null;
  }
  const metadata = decodeMetadata(embed);
  if (!metadata || metadata.kind !== "application") {
    return null;
  }

  return applicationFromEmbed(embed, metadata, message.channelId, message.id);
}

function applicationFromEmbed(
  embed: APIEmbed,
  metadata: ApplicationEmbedMetadata,
  fallbackThreadId: string,
  fallbackMessageId: string,
): Application {
  return {
    id: metadata.forumThreadId ?? metadata.applicationId ?? fallbackThreadId,
    discordUserId: metadata.applicantId,
    cycleNumber: metadata.cycleNumber,
    status: metadata.status,
    forumThreadId: metadata.forumThreadId ?? fallbackThreadId,
    forumStarterMessageId: metadata.forumStarterMessageId ?? fallbackMessageId,
    serverName: fieldValue(embed.fields, "サーバーで使いたい名前") ?? "未復元",
    availability: fieldValue(embed.fields, "面談希望日程") ?? "未復元",
    referrerOrReturn: fieldValue(embed.fields, "紹介者・出戻り情報"),
    createdAt: metadata.createdAt,
    updatedAt: metadata.updatedAt,
    decidedAt: metadata.decidedAt,
  };
}

function interviewFromEmbed(
  embed: APIEmbed,
  metadata: InterviewEmbedMetadata,
  application: Application,
): InterviewReportWithApplication | null {
  const recommendation = parseRecommendation(fieldValue(embed.fields, "推薦"));
  const interviewerUserId = mentionUserId(fieldValue(embed.fields, "面接官"));
  if (!recommendation || !interviewerUserId) {
    return null;
  }

  return {
    id: metadata.interviewReportId,
    applicationId: application.id,
    interviewerUserId,
    recommendation,
    memo: fieldValue(embed.fields, "面接メモ") ?? "未復元",
    extraNote: fieldValue(embed.fields, "補足"),
    logChannelId: metadata.logChannelId,
    logMessageId: metadata.logMessageId,
    createdAt: metadata.createdAt,
    application,
  };
}

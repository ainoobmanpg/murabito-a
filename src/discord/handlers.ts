import {
  ChannelType,
  Client,
  Events,
  GatewayIntentBits,
  MessageFlags,
  ThreadAutoArchiveDuration,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type ForumChannel,
  type GuildTextBasedChannel,
  type GuildMember,
  type Interaction,
  type ModalSubmitInteraction,
  type ThreadChannel,
} from "discord.js";
import { randomUUID } from "node:crypto";
import { modalTitle, panelTitle } from "../branding";
import type { BotConfig } from "../config";
import { CUSTOM_IDS, parseOpaqueSuffix } from "../customIds";
import {
  isFinalApplicationStatus,
  normalizeAvailability,
  normalizeOptionalText,
  normalizeRecommendation,
  normalizeRequiredText,
} from "../domain/inputs";
import { canRunTestResetCommand } from "../runtimeGuards";
import type { ShutdownState } from "../shutdown";
import { beginInteraction, createShutdownState, endInteraction } from "../shutdown";
import type { ApplicationRepository } from "../storage";
import type {
  Application,
  Decision,
  DiscordSyncReason,
  InterviewReportWithApplication,
  ProfileInput,
  RoleAction,
} from "../types";
import { DECISIONS, RECOMMENDATIONS } from "../types";
import { buildDiscordMessageLink, parseDiscordMessageLink } from "../utils/messageLink";
import { logSafeError } from "../utils/safeLog";
import { truncate } from "../utils/text";
import {
  buildApplicationFindMessage,
  buildApplicationResyncResultText,
  buildDecisionConfirmationMessage,
  buildDecisionResultText,
  buildDiscordSyncStatusText,
  buildDecisionModal,
  buildDecisionPanelMessage,
  buildForumStarterMessage,
  buildInterviewLogMessage,
  buildInterviewModal,
  buildProfileModal,
  buildProfilePanelMessage,
  decisionLabel,
} from "./ui";

interface HandlerContext {
  client: Client;
  config: BotConfig;
  repository: ApplicationRepository;
  shutdownState: ShutdownState;
  pendingDecisionConfirmations: Map<string, PendingDecisionConfirmation>;
}

interface DecisionRoleResult {
  roleAction: RoleAction;
  manualNote: string | null;
}

interface PendingDecisionConfirmation {
  actorUserId: string;
  decision: Decision;
  interviewReportId: string;
  messageLink: string;
  reason: string | null;
  createdAtMs: number;
}

const PENDING_DECISION_TTL_MS = 10 * 60 * 1000;

class ForumReferenceUnavailableError extends Error {
  public constructor() {
    super("既存のフォーラム投稿を取得できませんでした。重複防止のため、新しいスレッドは作成していません。");
  }
}

export function createBotClient(
  config: BotConfig,
  repository: ApplicationRepository,
  shutdownState: ShutdownState = createShutdownState(),
): Client {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
  });

  const context: HandlerContext = {
    client,
    config,
    repository,
    shutdownState,
    pendingDecisionConfirmations: new Map(),
  };

  client.once(Events.ClientReady, (readyClient) => {
    console.log(`Discordにログインしました: ${readyClient.user.tag}`);
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!beginInteraction(shutdownState)) {
      await safeEphemeralReply(interaction, "メンテナンス中のため、現在は新しい操作を受け付けていません。");
      return;
    }

    try {
      await handleInteraction(context, interaction);
    } catch (error) {
      logSafeError("interaction", error);
      await safeEphemeralReply(interaction, "処理を完了できませんでした。設定やBot権限を確認してください。");
    } finally {
      endInteraction(shutdownState);
    }
  });

  return client;
}

async function handleInteraction(context: HandlerContext, interaction: Interaction): Promise<void> {
  if (interaction.isChatInputCommand()) {
    await handleCommand(context, interaction);
    return;
  }

  if (interaction.isButton()) {
    await handleButton(context, interaction);
    return;
  }

  if (interaction.isModalSubmit()) {
    await handleModal(context, interaction);
  }
}

async function handleCommand(context: HandlerContext, interaction: ChatInputCommandInteraction): Promise<void> {
  if (!(await ensureStaff(context, interaction))) {
    return;
  }

  switch (interaction.commandName) {
    case "setup-profile-panel": {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const channel = await fetchSendableChannel(context, context.config.profileEntryChannelId);
      const result = await upsertPanelMessage(
        context,
        channel,
        buildProfilePanelMessage(context.config.appName),
        modalTitle(context.config.appName, "プロフィール入力"),
      );
      await interaction.editReply(
        result === "updated"
          ? "既存のプロフィール入力パネルを更新しました。"
          : "プロフィール入力パネルを投稿しました。",
      );
      return;
    }

    case "setup-decision-panel": {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const channel = await fetchSendableChannel(context, context.config.decisionPanelChannelId);
      const result = await upsertPanelMessage(
        context,
        channel,
        buildDecisionPanelMessage(context.config.appName),
        panelTitle(context.config.appName, "合否操作パネル"),
      );
      await interaction.editReply(
        result === "updated" ? "既存の合否操作パネルを更新しました。" : "合否操作パネルを投稿しました。",
      );
      return;
    }

    case "application-find": {
      const user = interaction.options.getUser("user", true);
      const applications = await context.repository.listApplicationsForUser(user.id);
      await context.repository.recordAccessAuditLog({
        action: "application_find",
        actorUserId: interaction.user.id,
        targetUserId: user.id,
        resultCount: applications.length,
      });
      if (context.config.applicationStorage === "discord" && context.config.applicationAuditChannelId) {
        const auditChannel = await fetchSendableChannel(context, context.config.applicationAuditChannelId);
        await auditChannel.send(
          [
            "応募履歴検索を実行しました。",
            `操作: <@${interaction.user.id}>`,
            `対象: <@${user.id}>`,
            `結果件数: ${applications.length}`,
          ].join("\n"),
        );
      }
      await interaction.reply({
        ...buildApplicationFindMessage(applications, context.config.guildId),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    case "application-resync": {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      if (context.config.applicationStorage === "discord") {
        await interaction.editReply(
          "DBなしモードでは /application-resync は未対応です。フォーラム投稿と面接ログを直接確認してください。",
        );
        return;
      }
      await handleApplicationResync(context, interaction);
      return;
    }

    case "application-sync-status": {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      if (context.config.applicationStorage === "discord") {
        await interaction.editReply(
          "DBなしモードでは /application-sync-status は未対応です。フォーラム投稿と面接ログを直接確認してください。",
        );
        return;
      }
      await handleApplicationSyncStatus(context, interaction);
      return;
    }

    case "test-reset-application": {
      if (context.config.applicationStorage === "discord") {
        await interaction.reply({
          content: "DBなしモードでは /test-reset-application は未対応です。テスト用のDiscord投稿を手動で確認してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      if (!canRunTestResetCommand(context.config)) {
        await interaction.reply({
          content: "テスト用コマンドは現在の環境では実行できません。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const user = interaction.options.getUser("user", true);
      const result = await context.repository.resetLatestApplicationForTest(user.id);
      if (!result) {
        await interaction.editReply("このユーザーの応募データは見つかりませんでした。");
        return;
      }

      await updateForumThreadForApplication(context, result.application);
      await interaction.editReply(
        [
          `<@${user.id}> の最新応募を面接前の状態に戻しました。`,
          `削除した面接記録: ${result.deletedInterviewReportCount}`,
          `削除した合否記録: ${result.deletedDecisionCount}`,
        ].join("\n"),
      );
      return;
    }

    default:
      await interaction.reply({ content: "未対応のコマンドです。", flags: MessageFlags.Ephemeral });
  }
}

async function handleButton(context: HandlerContext, interaction: ButtonInteraction): Promise<void> {
  if (interaction.customId === CUSTOM_IDS.profileStart) {
    await interaction.showModal(buildProfileModal(context.config.appName));
    return;
  }

  const applicationId = parseOpaqueSuffix(interaction.customId, CUSTOM_IDS.interviewCreatePrefix);
  if (applicationId) {
    if (!(await ensureStaff(context, interaction))) {
      return;
    }

    const application = await context.repository.getApplicationById(applicationId);
    if (!application) {
      await interaction.reply({ content: "応募データが見つかりませんでした。", flags: MessageFlags.Ephemeral });
      return;
    }
    if (isFinalApplicationStatus(application.status)) {
      await interaction.reply({
        content: "この応募はすでに合否確定済みです。再応募の場合は新しいプロフィール入力を待ってください。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.showModal(buildInterviewModal(applicationId, context.config.appName));
    return;
  }

  const decisionConfirmNonce = parseOpaqueSuffix(interaction.customId, CUSTOM_IDS.decisionConfirmPrefix);
  if (decisionConfirmNonce) {
    if (!(await ensureStaff(context, interaction))) {
      return;
    }

    await handleDecisionConfirm(context, interaction, decisionConfirmNonce);
    return;
  }

  const decisionCancelNonce = parseOpaqueSuffix(interaction.customId, CUSTOM_IDS.decisionCancelPrefix);
  if (decisionCancelNonce) {
    if (!(await ensureStaff(context, interaction))) {
      return;
    }

    await handleDecisionCancel(context, interaction, decisionCancelNonce);
    return;
  }

  const decision = parseDecisionButton(interaction.customId);
  if (decision) {
    if (!(await ensureStaff(context, interaction))) {
      return;
    }

    await interaction.showModal(buildDecisionModal(decision, context.config.appName));
  }
}

async function handleModal(context: HandlerContext, interaction: ModalSubmitInteraction): Promise<void> {
  if (interaction.customId === CUSTOM_IDS.profileSubmit) {
    await handleProfileSubmit(context, interaction);
    return;
  }

  const applicationId = parseOpaqueSuffix(interaction.customId, CUSTOM_IDS.interviewSubmitPrefix);
  if (applicationId) {
    if (!(await ensureStaff(context, interaction))) {
      return;
    }
    await handleInterviewSubmit(context, interaction, applicationId);
    return;
  }

  const decision = parseDecisionSubmit(interaction.customId);
  if (decision) {
    if (!(await ensureStaff(context, interaction))) {
      return;
    }
    await handleDecisionSubmit(context, interaction, decision);
  }
}

async function handleProfileSubmit(context: HandlerContext, interaction: ModalSubmitInteraction): Promise<void> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const serverName = normalizeRequiredText(interaction.fields.getTextInputValue("serverName"));
  const availability = normalizeAvailability(interaction.fields.getTextInputValue("availability"));
  if (!serverName || !availability) {
    await interaction.editReply(
      "名前と面談希望日程は空白以外で入力してください。日程は複数候補、曜日、時間帯、未定も使えます。",
    );
    return;
  }

  const input: ProfileInput = {
    serverName,
    availability,
    referrerOrReturn: normalizeOptionalText(interaction.fields.getTextInputValue("referrerOrReturn")),
  };

  const result = await context.repository.upsertProfile(interaction.user.id, input);
  try {
    const application = await syncForumThread(context, result.application);
    await context.repository.resolveDiscordSyncIssues(application.id, "forum_post");
  } catch (error) {
    logSafeError("profile_forum_update", error, "warn");
    await recordForumSyncIssue(context, result.application.id, error);
    if (context.config.applicationStorage === "discord") {
      await interaction.editReply(
        "プロフィールを保存できませんでした。スタッフ用フォーラムへ投稿できていないため、時間を置いてもう一度入力してください。",
      );
      return;
    }
    await interaction.editReply(
      result.isNewApplication
        ? "プロフィールを受け付けましたが、スタッフ用フォーラム投稿に失敗しました。スタッフが確認します。"
        : "プロフィールを更新しましたが、スタッフ用フォーラム更新に失敗しました。スタッフが確認します。",
    );
    return;
  }

  await interaction.editReply(
    result.isNewApplication
      ? "プロフィールを受け付けました。スタッフ用フォーラムに投稿しました。"
      : "プロフィールを更新しました。スタッフ用フォーラムも更新しました。",
  );
}

async function handleApplicationResync(
  context: HandlerContext,
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const user = interaction.options.getUser("user", false);
  const interviewLogLink = interaction.options.getString("interview-log-link", false)?.trim() ?? null;
  if ((!user && !interviewLogLink) || (user && interviewLogLink)) {
    await interaction.editReply("応募者または面接ログリンクのどちらか一方を指定してください。");
    return;
  }

  let application: Application;
  let interviewReport: InterviewReportWithApplication | null = null;

  if (interviewLogLink) {
    const parsedLink = parseDiscordMessageLink(interviewLogLink);
    if (!parsedLink) {
      await interaction.editReply("メッセージリンクの形式が正しくありません。");
      return;
    }
    if (parsedLink.guildId !== context.config.guildId || parsedLink.channelId !== context.config.interviewLogChannelId) {
      await interaction.editReply("面接ログチャンネルのメッセージリンクを入力してください。");
      return;
    }

    interviewReport = await context.repository.getInterviewReportByLog(parsedLink.channelId, parsedLink.messageId);
    if (!interviewReport) {
      await interaction.editReply("この面接ログは記録として見つかりませんでした。リンクが正しいか確認してください。");
      return;
    }
    application = interviewReport.application;
  } else if (user) {
    const latestApplication = (await context.repository.listApplicationsForUser(user.id))[0];
    if (!latestApplication) {
      await interaction.editReply("このユーザーの応募データは見つかりませんでした。");
      return;
    }
    application = latestApplication;
    interviewReport = await context.repository.getLatestInterviewReportForApplication(application.id);
  } else {
    await interaction.editReply("応募者または面接ログリンクのどちらか一方を指定してください。");
    return;
  }

  const notes: string[] = [];
  let forumSynced = false;
  let interviewLogSynced = false;

  try {
    application = await updateForumThreadForApplication(context, application, { createIfMissing: false });
    forumSynced = true;
    await context.repository.resolveDiscordSyncIssues(application.id, "forum_post");
  } catch (error) {
    logSafeError("application_resync_forum_update", error, "warn");
    await recordForumSyncIssue(context, application.id, error);
    notes.push(
      error instanceof ForumReferenceUnavailableError
        ? "既存フォーラム投稿を取得できませんでした"
        : "フォーラム表示の更新に失敗しました",
    );
  }

  if (interviewReport) {
    try {
      interviewLogSynced = await updateInterviewLogMessage(context, {
        ...interviewReport,
        application,
      });
      if (interviewLogSynced) {
        await context.repository.resolveDiscordSyncIssues(application.id, "interview_log", interviewReport.id);
      } else {
        await recordInterviewLogSyncIssue(context, application.id, interviewReport.id, "interview_log_missing");
        notes.push("面接ログメッセージが見つかりませんでした");
      }
    } catch (error) {
      logSafeError("application_resync_interview_log_update", error, "warn");
      await recordInterviewLogSyncIssue(context, application.id, interviewReport.id, "interview_log_update_failed");
      notes.push("面接ログ表示の更新に失敗しました");
    }
  } else {
    const resolvedOrphanLogIssues = await context.repository.resolveDiscordSyncIssues(
      application.id,
      "interview_log",
      null,
    );
    notes.push("面接記録はまだありません");
    if (resolvedOrphanLogIssues > 0) {
      notes.push("DB未保存の面接ログ確認記録を解消しました");
    }
  }

  await interaction.editReply(
    buildApplicationResyncResultText({
      application,
      forumSynced,
      interviewLogSynced,
      notes,
    }),
  );
}

async function handleApplicationSyncStatus(
  context: HandlerContext,
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const user = interaction.options.getUser("user", false);
  const applications = user ? await context.repository.listApplicationsForUser(user.id) : [];
  const issues = user
    ? (
        await Promise.all(
          applications.map((application) => context.repository.listOpenDiscordSyncIssues(application.id)),
        )
      ).flat()
    : await context.repository.listOpenDiscordSyncIssues();
  const applicationsById = new Map<string, Application>();

  for (const application of applications) {
    applicationsById.set(application.id, application);
  }
  for (const issue of issues) {
    if (!applicationsById.has(issue.applicationId)) {
      const application = await context.repository.getApplicationById(issue.applicationId);
      if (application) {
        applicationsById.set(issue.applicationId, application);
      }
    }
  }

  await interaction.editReply(
    buildDiscordSyncStatusText({
      applicationsById,
      issues,
      showingAll: !user,
    }),
  );
}

async function handleInterviewSubmit(
  context: HandlerContext,
  interaction: ModalSubmitInteraction,
  applicationId: string,
): Promise<void> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const application = await context.repository.getApplicationById(applicationId);
  if (!application) {
    await interaction.editReply("応募データが見つかりませんでした。");
    return;
  }
  if (isFinalApplicationStatus(application.status)) {
    await interaction.editReply("この応募はすでに合否確定済みです。新しい面接記録は作成しませんでした。");
    return;
  }

  const recommendation = normalizeRecommendation(interaction.fields.getTextInputValue("recommendation"));
  if (!recommendation) {
    await interaction.editReply(
      `推薦は ${RECOMMENDATIONS.join(" / ")} のどれかで入力してください。短縮入力なら「合格」「不合格」「保留」「相談」も使えます。`,
    );
    return;
  }

  const memo = normalizeRequiredText(interaction.fields.getTextInputValue("memo"));
  if (!memo) {
    await interaction.editReply("面接メモは、空白だけではなく内容を入力してください。");
    return;
  }
  const extraNote = normalizeOptionalText(interaction.fields.getTextInputValue("extraNote"));
  const logChannel = await fetchSendableChannel(context, context.config.interviewLogChannelId);
  const preliminaryReport: InterviewReportWithApplication = {
    id: "pending",
    applicationId: application.id,
    interviewerUserId: interaction.user.id,
    recommendation,
    memo,
    extraNote,
    logChannelId: context.config.interviewLogChannelId,
    logMessageId: "pending",
    createdAt: new Date().toISOString(),
    application,
  };

  const logMessage = await logChannel.send(buildInterviewLogMessage(preliminaryReport, context.config.guildId));
  let report: InterviewReportWithApplication;
  try {
    report = await context.repository.addInterviewReport({
      applicationId: application.id,
      interviewerUserId: interaction.user.id,
      recommendation,
      memo,
      extraNote,
      logChannelId: logMessage.channelId,
      logMessageId: logMessage.id,
    });
  } catch (error) {
    const deleted = await logMessage.delete().then(
      () => true,
      () => false,
    );
    if (!deleted) {
      await context.repository.markDiscordSyncIssue({
        applicationId: application.id,
        interviewReportId: null,
        target: "interview_log",
        reason: "interview_log_update_failed",
        detail: "面接ログ投稿後にDB保存へ失敗し、ログ削除も失敗しました。",
      });
    }
    logSafeError("interview_report_db_save", error, "warn");
    await interaction.editReply(
      deleted
        ? "面接ログ投稿後にDB保存へ失敗しました。投稿済みログは削除しました。応募状態を確認してからもう一度試してください。"
        : "面接ログ投稿後にDB保存へ失敗しました。面接ログが残った可能性があります。面接ログチャンネルと /application-sync-status を確認してください。",
    );
    return;
  }

  const discordUpdateNotes: string[] = [];
  try {
    await logMessage.edit(buildInterviewLogMessage(report, context.config.guildId));
    await context.repository.resolveDiscordSyncIssues(report.application.id, "interview_log", report.id);
  } catch (error) {
    logSafeError("interview_log_initial_edit", error, "warn");
    await recordInterviewLogSyncIssue(context, report.application.id, report.id, "interview_log_update_failed");
    if (context.config.applicationStorage === "discord") {
      await logMessage.delete().catch(() => undefined);
      await interaction.editReply(
        "面接記録を保存できませんでした。面接ログへ復元用metadataを書き込めていないため、時間を置いてもう一度作成してください。",
      );
      return;
    }
    discordUpdateNotes.push("面接ログ表示の更新に失敗しました");
  }
  try {
    await updateForumThreadForApplication(context, report.application);
    await context.repository.resolveDiscordSyncIssues(report.application.id, "forum_post");
  } catch (error) {
    logSafeError("interview_forum_update", error, "warn");
    await recordForumSyncIssue(context, report.application.id, error);
    discordUpdateNotes.push("フォーラム表示の更新に失敗しました");
  }

  await interaction.editReply(
    appendDiscordUpdateWarning(
      `面接記録を保存しました。面接ログ: ${buildDiscordMessageLink(
        context.config.guildId,
        logMessage.channelId,
        logMessage.id,
      )}`,
      discordUpdateNotes,
    ),
  );
}

async function handleDecisionSubmit(
  context: HandlerContext,
  interaction: ModalSubmitInteraction,
  decision: Decision,
): Promise<void> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const messageLink = interaction.fields.getTextInputValue("messageLink").trim();
  const reason = normalizeOptionalText(interaction.fields.getTextInputValue("reason"));
  const parsedLink = parseDiscordMessageLink(messageLink);
  if (!parsedLink) {
    await interaction.editReply("メッセージリンクの形式が正しくありません。");
    return;
  }
  if (parsedLink.guildId !== context.config.guildId || parsedLink.channelId !== context.config.interviewLogChannelId) {
    await interaction.editReply("面接ログチャンネルのメッセージリンクを入力してください。");
    return;
  }

  const report = await context.repository.getInterviewReportByLog(parsedLink.channelId, parsedLink.messageId);
  if (!report) {
    await interaction.editReply("この面接ログは記録として見つかりませんでした。リンクが正しいか確認してください。");
    return;
  }

  prunePendingDecisionConfirmations(context);
  const nonce = randomUUID();
  context.pendingDecisionConfirmations.set(nonce, {
    actorUserId: interaction.user.id,
    decision,
    interviewReportId: report.id,
    messageLink,
    reason,
    createdAtMs: Date.now(),
  });

  await interaction.editReply(
    buildDecisionConfirmationMessage({
      report,
      decision,
      guildId: context.config.guildId,
      nonce,
      reason,
    }),
  );
}

async function handleDecisionConfirm(
  context: HandlerContext,
  interaction: ButtonInteraction,
  nonce: string,
): Promise<void> {
  prunePendingDecisionConfirmations(context);
  const pending = context.pendingDecisionConfirmations.get(nonce);
  if (!pending) {
    await interaction.reply({
      content: "確認の有効期限が切れました。合否操作パネルからもう一度やり直してください。",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (pending.actorUserId !== interaction.user.id) {
    await interaction.reply({
      content: "この確認は、リンクを入力したスタッフだけが確定できます。",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  context.pendingDecisionConfirmations.delete(nonce);
  await interaction.deferUpdate();

  const report = await context.repository.getInterviewReportById(pending.interviewReportId);
  if (!report) {
    await interaction.editReply({
      content: "対象の面接記録が見つかりませんでした。面接ログと応募状態を確認してください。",
      embeds: [],
      components: [],
    });
    return;
  }

  if (isFinalApplicationStatus(report.application.status)) {
    await interaction.editReply({
      content: "この応募はすでに合否確定済みです。応募履歴と面接ログを確認してください。",
      embeds: [],
      components: [],
    });
    return;
  }

  await recordConfirmedDecision(context, interaction, pending, report);
}

async function handleDecisionCancel(
  context: HandlerContext,
  interaction: ButtonInteraction,
  nonce: string,
): Promise<void> {
  prunePendingDecisionConfirmations(context);
  const pending = context.pendingDecisionConfirmations.get(nonce);
  if (!pending) {
    await interaction.reply({
      content: "確認の有効期限が切れています。",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (pending.actorUserId !== interaction.user.id) {
    await interaction.reply({
      content: "この確認は、リンクを入力したスタッフだけがキャンセルできます。",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  context.pendingDecisionConfirmations.delete(nonce);
  await interaction.update({
    content: "合否操作をキャンセルしました。",
    embeds: [],
    components: [],
  });
}

async function recordConfirmedDecision(
  context: HandlerContext,
  interaction: ButtonInteraction,
  pending: PendingDecisionConfirmation,
  report: InterviewReportWithApplication,
): Promise<void> {
  if (context.config.applicationStorage === "discord") {
    await recordConfirmedDecisionDiscord(context, interaction, pending, report);
    return;
  }

  const guild = await context.client.guilds.fetch(context.config.guildId);
  const member = await guild.members.fetch(report.application.discordUserId).catch(() => null);
  const { roleAction, manualNote } = await applyDecisionRoles(context, pending.decision, member, interaction.user.tag);

  const result = await context.repository.recordDecision({
    interviewReportId: report.id,
    decision: pending.decision,
    actorUserId: interaction.user.id,
    reason: pending.reason,
    interviewLogLink: pending.messageLink,
    roleAction,
    manualNote,
  });

  const discordUpdateNotes: string[] = [];
  try {
    await updateForumThreadForApplication(context, result.application);
    await context.repository.resolveDiscordSyncIssues(result.application.id, "forum_post");
  } catch (error) {
    logSafeError("decision_forum_update", error, "warn");
    await recordForumSyncIssue(context, result.application.id, error);
    discordUpdateNotes.push("フォーラム表示の更新に失敗しました");
  }
  try {
    const updated = await updateInterviewLogMessage(context, {
      ...report,
      application: result.application,
    });
    if (!updated) {
      await recordInterviewLogSyncIssue(context, result.application.id, report.id, "interview_log_missing");
      discordUpdateNotes.push("面接ログメッセージが見つかりませんでした");
    } else {
      await context.repository.resolveDiscordSyncIssues(result.application.id, "interview_log", report.id);
    }
  } catch (error) {
    logSafeError("decision_interview_log_update", error, "warn");
    await recordInterviewLogSyncIssue(context, result.application.id, report.id, "interview_log_update_failed");
    discordUpdateNotes.push("面接ログ表示の更新に失敗しました");
  }

  await interaction.editReply({
    content: appendDiscordUpdateWarning(
      buildDecisionResultText({
        decision: pending.decision,
        status: result.application.status,
        manualNote,
      }),
      discordUpdateNotes,
    ),
    embeds: [],
    components: [],
  });
}

async function recordConfirmedDecisionDiscord(
  context: HandlerContext,
  interaction: ButtonInteraction,
  pending: PendingDecisionConfirmation,
  report: InterviewReportWithApplication,
): Promise<void> {
  const preliminaryResult = await context.repository.recordDecision({
    interviewReportId: report.id,
    decision: pending.decision,
    actorUserId: interaction.user.id,
    reason: pending.reason,
    interviewLogLink: pending.messageLink,
    roleAction: "no_role_change",
    manualNote: null,
  });

  try {
    const saved = await updateInterviewLogMessage(context, {
      ...report,
      application: preliminaryResult.application,
    });
    if (!saved) {
      throw new Error("InterviewLogMessageMissing");
    }
  } catch (error) {
    logSafeError("decision_interview_log_persist", error, "warn");
    await interaction.editReply({
      content: "合否操作を保存できませんでした。面接ログへ復元用metadataを書き込めていないため、ロール変更は行っていません。",
      embeds: [],
      components: [],
    });
    return;
  }

  const guild = await context.client.guilds.fetch(context.config.guildId);
  const member = await guild.members.fetch(report.application.discordUserId).catch(() => null);
  const { roleAction, manualNote } = await applyDecisionRoles(context, pending.decision, member, interaction.user.tag);
  const result = await context.repository.recordDecision({
    interviewReportId: report.id,
    decision: pending.decision,
    actorUserId: interaction.user.id,
    reason: pending.reason,
    interviewLogLink: pending.messageLink,
    roleAction,
    manualNote,
  });

  const discordUpdateNotes: string[] = [];
  try {
    const saved = await updateInterviewLogMessage(context, {
      ...report,
      application: result.application,
    });
    if (!saved) {
      discordUpdateNotes.push("面接ログメッセージが見つかりませんでした");
    }
  } catch (error) {
    logSafeError("decision_interview_log_role_result_update", error, "warn");
    discordUpdateNotes.push("面接ログのロール確認表示更新に失敗しました");
  }

  try {
    await updateForumThreadForApplication(context, result.application);
  } catch (error) {
    logSafeError("decision_forum_update", error, "warn");
    await recordForumSyncIssue(context, result.application.id, error);
    discordUpdateNotes.push("フォーラム表示の更新に失敗しました");
  }

  await interaction.editReply({
    content: appendDiscordStorageUpdateWarning(
      buildDecisionResultText({
        decision: pending.decision,
        status: result.application.status,
        manualNote,
      }),
      discordUpdateNotes,
    ),
    embeds: [],
    components: [],
  });
}

function prunePendingDecisionConfirmations(context: HandlerContext, nowMs = Date.now()): void {
  for (const [nonce, pending] of context.pendingDecisionConfirmations) {
    if (nowMs - pending.createdAtMs > PENDING_DECISION_TTL_MS) {
      context.pendingDecisionConfirmations.delete(nonce);
    }
  }
}

export function appendDiscordUpdateWarning(reply: string, discordUpdateNotes: string[]): string {
  if (discordUpdateNotes.length === 0) {
    return reply;
  }

  return [
    reply,
    `注意: DBには記録済みですが、Discord表示更新に失敗しました。/application-sync-status と /application-resync で確認してください。${discordUpdateNotes.join("。")}。`,
  ].join("\n");
}

function appendDiscordStorageUpdateWarning(reply: string, discordUpdateNotes: string[]): string {
  if (discordUpdateNotes.length === 0) {
    return reply;
  }

  return [
    reply,
    `注意: 合否は面接ログへ記録済みですが、Discord表示更新の一部に失敗しました。フォーラム投稿と面接ログを確認してください。${discordUpdateNotes.join("。")}。`,
  ].join("\n");
}

async function recordForumSyncIssue(context: HandlerContext, applicationId: string, error: unknown): Promise<void> {
  await context.repository.markDiscordSyncIssue({
    applicationId,
    interviewReportId: null,
    target: "forum_post",
    reason: error instanceof ForumReferenceUnavailableError ? "forum_fetch_failed" : "forum_update_failed",
  });
}

async function recordInterviewLogSyncIssue(
  context: HandlerContext,
  applicationId: string,
  interviewReportId: string,
  reason: DiscordSyncReason,
): Promise<void> {
  await context.repository.markDiscordSyncIssue({
    applicationId,
    interviewReportId,
    target: "interview_log",
    reason,
  });
}

async function applyDecisionRoles(
  context: HandlerContext,
  decision: Decision,
  member: GuildMember | null,
  actorTag: string,
): Promise<DecisionRoleResult> {
  if (decision === "pending") {
    if (member?.roles.cache.has(context.config.acceptedRoleId)) {
      return {
        roleAction: "no_role_change",
        manualNote:
          "応募状態とフォーラムタグは保留に更新しましたが、Discordの合格ロールは変更していません。必要なら手動で確認してください。",
      };
    }
    if (context.config.rejectedRoleId && member?.roles.cache.has(context.config.rejectedRoleId)) {
      return {
        roleAction: "no_role_change",
        manualNote:
          "応募状態とフォーラムタグは保留に更新しましたが、Discordの不合格ロールは変更していません。必要なら手動で確認してください。",
      };
    }

    return { roleAction: "no_role_change", manualNote: null };
  }

  if (context.config.testSkipAcceptedRole) {
    return {
      roleAction: "no_role_change",
      manualNote: "テスト設定のため、合否ロール変更は省略しました。",
    };
  }

  if (!member) {
    return {
      roleAction: "role_add_failed",
      manualNote:
        decision === "passed"
          ? "対象者がサーバー内に見つからないため、合格ロールを付与できませんでした。"
          : "対象者がサーバー内に見つからないため、不合格ロールへ切り替えできませんでした。",
    };
  }

  const reason = `${context.config.appName}: 合否操作 (${actorTag})`;
  try {
    return decision === "passed"
      ? await applyPassedRoles(context, member, reason)
      : await applyRejectedRoles(context, member, reason);
  } catch {
    return {
      roleAction: "role_add_failed",
      manualNote: "合否ロール変更に失敗しました。Botのロール位置と権限を確認してください。",
    };
  }
}

async function applyPassedRoles(
  context: HandlerContext,
  member: GuildMember,
  reason: string,
): Promise<DecisionRoleResult> {
  const notes: string[] = [];

  if (context.config.rejectedRoleId && member.roles.cache.has(context.config.rejectedRoleId)) {
    await member.roles.remove(context.config.rejectedRoleId, reason);
    notes.push("不合格ロールを外しました");
  }

  if (member.roles.cache.has(context.config.acceptedRoleId)) {
    if (notes.length > 0) {
      notes.push("合格ロールは既に付いています");
    }
    return {
      roleAction: "accepted_role_already_present",
      manualNote: formatRoleNote(notes),
    };
  }

  await member.roles.add(context.config.acceptedRoleId, reason);
  notes.push("合格ロールを付与しました");
  return {
    roleAction: "accepted_role_added",
    manualNote: formatRoleNote(notes),
  };
}

async function applyRejectedRoles(
  context: HandlerContext,
  member: GuildMember,
  reason: string,
): Promise<DecisionRoleResult> {
  const notes: string[] = [];

  if (member.roles.cache.has(context.config.acceptedRoleId)) {
    await member.roles.remove(context.config.acceptedRoleId, reason);
    notes.push("合格ロールを外しました");
  }

  if (!context.config.rejectedRoleId) {
    notes.push("不合格ロールIDが未設定のため、不合格ロールは付与していません");
    return {
      roleAction: "rejected_role_not_configured",
      manualNote: formatRoleNote(notes),
    };
  }

  if (member.roles.cache.has(context.config.rejectedRoleId)) {
    notes.push("不合格ロールは既に付いています");
    return {
      roleAction: "rejected_role_already_present",
      manualNote: formatRoleNote(notes),
    };
  } else {
    await member.roles.add(context.config.rejectedRoleId, reason);
    notes.push("不合格ロールを付与しました");
  }

  return {
    roleAction: "rejected_role_added",
    manualNote: formatRoleNote(notes),
  };
}

function formatRoleNote(notes: string[]): string | null {
  return notes.length > 0 ? `Discordロール: ${notes.join("。")}。` : null;
}

async function syncForumThread(context: HandlerContext, application: Application): Promise<Application> {
  if (application.forumThreadId) {
    return updateForumThreadForApplication(context, application);
  }

  return createForumThread(context, application);
}

async function createForumThread(context: HandlerContext, application: Application): Promise<Application> {
  const forum = await fetchForumChannel(context);
  const thread = await forum.threads.create({
    name: truncate(`面談-${application.serverName}-${application.discordUserId}`, 90),
    autoArchiveDuration: ThreadAutoArchiveDuration.OneWeek,
    appliedTags: [forumTagForStatus(context, application.status)],
    message: buildForumStarterMessage(application),
  });
  const starterMessage = await thread.fetchStarterMessage().catch(() => null);
  const updatedApplication = await context.repository.updateForumReference(
    application.id,
    thread.id,
    starterMessage?.id ?? null,
  );

  if (starterMessage) {
    await starterMessage.edit(buildForumStarterMessage(updatedApplication));
  }

  return updatedApplication;
}

async function updateForumThreadForApplication(
  context: HandlerContext,
  application: Application,
  options: { createIfMissing?: boolean } = {},
): Promise<Application> {
  const createIfMissing = options.createIfMissing ?? true;
  if (!application.forumThreadId) {
    return createForumThread(context, application);
  }

  const channel = await context.client.channels.fetch(application.forumThreadId).catch(() => {
    if (createIfMissing) {
      return null;
    }
    throw new ForumReferenceUnavailableError();
  });
  if (!channel?.isThread()) {
    if (createIfMissing) {
      return createForumThread(context, application);
    }
    throw new ForumReferenceUnavailableError();
  }

  const thread = channel as ThreadChannel;
  if (thread.archived) {
    await thread.setArchived(false, `${context.config.appName}: 応募フォーラム投稿を更新`);
  }

  await thread.setAppliedTags([forumTagForStatus(context, application.status)]);

  const message =
    application.forumStarterMessageId
      ? await thread.messages.fetch(application.forumStarterMessageId).catch(() => null)
      : await thread.fetchStarterMessage().catch(() => null);

  if (message) {
    await message.edit(buildForumStarterMessage(application));
    return application;
  } else {
    const newMessage = await thread.send(buildForumStarterMessage(application));
    return await context.repository.updateForumReference(application.id, thread.id, newMessage.id);
  }
}

async function updateInterviewLogMessage(
  context: HandlerContext,
  report: InterviewReportWithApplication,
): Promise<boolean> {
  const channel = await fetchSendableChannel(context, report.logChannelId);
  const message = await channel.messages.fetch(report.logMessageId).catch(() => null);
  if (!message) {
    logSafeError("interview_log_message_missing", new Error("MessageNotFound"), "warn");
    return false;
  }

  const latestDecision = await context.repository.getLatestDecisionForApplication(report.application.id);
  await message.edit(buildInterviewLogMessage(report, context.config.guildId, latestDecision));
  return true;
}

async function fetchForumChannel(context: HandlerContext): Promise<ForumChannel> {
  const channel = await context.client.channels.fetch(context.config.scheduleForumChannelId);
  if (!channel || channel.type !== ChannelType.GuildForum) {
    throw new Error("SCHEDULE_FORUM_CHANNEL_ID はフォーラムチャンネルを指定してください。");
  }

  return channel as ForumChannel;
}

async function fetchSendableChannel(context: HandlerContext, channelId: string): Promise<GuildTextBasedChannel> {
  const channel = await context.client.channels.fetch(channelId);
  if (!channel?.isTextBased() || channel.isDMBased()) {
    throw new Error(`通常のサーバーテキストチャンネルを指定してください: ${channelId}`);
  }

  return channel as GuildTextBasedChannel;
}

type PanelUpsertResult = "created" | "updated";
type PanelMessageOptions = ReturnType<typeof buildProfilePanelMessage> | ReturnType<typeof buildDecisionPanelMessage>;
interface PanelMessageCandidate {
  author: { id: string };
  embeds: readonly { title: string | null }[];
}

async function upsertPanelMessage(
  context: HandlerContext,
  channel: GuildTextBasedChannel,
  message: PanelMessageOptions,
  title: string,
): Promise<PanelUpsertResult> {
  const botUserId = context.client.user?.id;
  if (botUserId) {
    const recentMessages = await channel.messages.fetch({ limit: 50 });
    const existing = recentMessages.find((candidate) => isBotPanelMessage(candidate, botUserId, title));
    if (existing) {
      await existing.edit(message);
      return "updated";
    }
  }

  await channel.send(message);
  return "created";
}

export function isBotPanelMessage(message: PanelMessageCandidate, botUserId: string, title: string): boolean {
  return message.author.id === botUserId && message.embeds.some((embed) => embed.title === title);
}

async function ensureStaff(
  context: HandlerContext,
  interaction: ChatInputCommandInteraction | ButtonInteraction | ModalSubmitInteraction,
): Promise<boolean> {
  if (!interaction.inCachedGuild()) {
    await interaction.reply({ content: "サーバー内でのみ使えます。", flags: MessageFlags.Ephemeral });
    return false;
  }

  if (context.config.testAllowAllStaff) {
    return true;
  }

  const member = interaction.member as GuildMember;
  const allowed = context.config.staffRoleIds.some((roleId) => member.roles.cache.has(roleId));
  if (!allowed) {
    await interaction.reply({ content: "この操作はスタッフのみ使えます。", flags: MessageFlags.Ephemeral });
    return false;
  }

  return true;
}

function parseDecisionButton(customId: string): Decision | null {
  if (!customId.startsWith(CUSTOM_IDS.decisionPrefix)) {
    return null;
  }

  const value = customId.slice(CUSTOM_IDS.decisionPrefix.length);
  return DECISIONS.includes(value as Decision) ? (value as Decision) : null;
}

function parseDecisionSubmit(customId: string): Decision | null {
  if (!customId.startsWith(CUSTOM_IDS.decisionSubmitPrefix)) {
    return null;
  }

  const value = customId.slice(CUSTOM_IDS.decisionSubmitPrefix.length);
  return DECISIONS.includes(value as Decision) ? (value as Decision) : null;
}

function forumTagForStatus(context: HandlerContext, status: Application["status"]): string {
  switch (status) {
    case "profile_submitted":
      return context.config.forumTagUninterviewedId;
    case "interviewed":
      return context.config.forumTagInterviewedId;
    case "passed":
      return context.config.forumTagPassedId;
    case "rejected":
      return context.config.forumTagRejectedId;
    case "pending":
      return context.config.forumTagPendingId;
  }
}

async function safeEphemeralReply(interaction: Interaction, content: string): Promise<void> {
  if (!interaction.isRepliable()) {
    return;
  }

  if (interaction.deferred || interaction.replied) {
    await interaction.editReply(content).catch(() => undefined);
    return;
  }

  await interaction.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => undefined);
}

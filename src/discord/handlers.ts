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
import type { BotConfig } from "../config";
import { CUSTOM_IDS, parseNumericSuffix } from "../customIds";
import {
  isFinalApplicationStatus,
  normalizeAvailabilityDate,
  normalizeOptionalText,
  normalizeRecommendation,
  normalizeRequiredText,
} from "../domain/inputs";
import type { ApplicationRepository } from "../db";
import type { Application, Decision, InterviewReportWithApplication, ProfileInput, RoleAction } from "../types";
import { DECISIONS, RECOMMENDATIONS } from "../types";
import { buildDiscordMessageLink, parseDiscordMessageLink } from "../utils/messageLink";
import { truncate } from "../utils/text";
import {
  buildApplicationFindMessage,
  buildDecisionModal,
  buildDecisionPanelMessage,
  buildForumStarterMessage,
  buildInterviewLogMessage,
  buildInterviewModal,
  buildProfileModal,
  buildProfilePanelMessage,
  decisionLabel,
  statusLabel,
} from "./ui";

interface HandlerContext {
  client: Client;
  config: BotConfig;
  repository: ApplicationRepository;
}

export function createBotClient(config: BotConfig, repository: ApplicationRepository): Client {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
  });

  const context: HandlerContext = { client, config, repository };

  client.once(Events.ClientReady, (readyClient) => {
    console.log(`Logged in as ${readyClient.user.tag}`);
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    try {
      await handleInteraction(context, interaction);
    } catch (error) {
      console.error(error);
      await safeEphemeralReply(interaction, "処理中にエラーが起きました。設定やBot権限を確認してください。");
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
      await channel.send(buildProfilePanelMessage(context.config.appName));
      await interaction.editReply("プロフィール入力パネルを投稿しました。");
      return;
    }

    case "setup-decision-panel": {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const channel = await fetchSendableChannel(context, context.config.decisionPanelChannelId);
      await channel.send(buildDecisionPanelMessage(context.config.appName));
      await interaction.editReply("合否操作パネルを投稿しました。");
      return;
    }

    case "application-find": {
      const user = interaction.options.getUser("user", true);
      const applications = context.repository.listApplicationsForUser(user.id);
      await interaction.reply({
        ...buildApplicationFindMessage(applications, context.config.guildId),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    case "test-reset-application": {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const user = interaction.options.getUser("user", true);
      const result = context.repository.resetLatestApplicationForTest(user.id);
      if (!result) {
        await interaction.editReply("このユーザーの応募データは見つかりませんでした。");
        return;
      }

      await updateForumThreadForApplication(context, result.application);
      await interaction.editReply(
        [
          `<@${user.id}> の最新応募を面接前の状態に戻しました。`,
          `Application ID: ${result.application.id}`,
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

  const applicationId = parseNumericSuffix(interaction.customId, CUSTOM_IDS.interviewCreatePrefix);
  if (applicationId) {
    if (!(await ensureStaff(context, interaction))) {
      return;
    }

    const application = context.repository.getApplicationById(applicationId);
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

  const applicationId = parseNumericSuffix(interaction.customId, CUSTOM_IDS.interviewSubmitPrefix);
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
  const availability = normalizeAvailabilityDate(interaction.fields.getTextInputValue("availability"));
  if (!serverName || !availability) {
    await interaction.editReply(
      "名前は空白以外で、面談希望日程は日付として入力してください。例: 2026/09/02、2026年9月2日、9月2日",
    );
    return;
  }

  const input: ProfileInput = {
    serverName,
    availability,
    referrerOrReturn: normalizeOptionalText(interaction.fields.getTextInputValue("referrerOrReturn")),
  };

  const result = context.repository.upsertProfile(interaction.user.id, input);
  const syncedApplication = await syncForumThread(context, result.application);

  await interaction.editReply(
    result.isNewApplication
      ? `プロフィールを受け付けました。スタッフ用フォーラムに投稿しました。Application ID: ${syncedApplication.id}`
      : `プロフィールを更新しました。スタッフ用フォーラムも更新しました。Application ID: ${syncedApplication.id}`,
  );
}

async function handleInterviewSubmit(
  context: HandlerContext,
  interaction: ModalSubmitInteraction,
  applicationId: number,
): Promise<void> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const application = context.repository.getApplicationById(applicationId);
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
    id: 0,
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
    report = context.repository.addInterviewReport({
      applicationId: application.id,
      interviewerUserId: interaction.user.id,
      recommendation,
      memo,
      extraNote,
      logChannelId: logMessage.channelId,
      logMessageId: logMessage.id,
    });
  } catch (error) {
    await logMessage.delete().catch(() => undefined);
    throw error;
  }

  await logMessage.edit(buildInterviewLogMessage(report, context.config.guildId));
  await updateForumThreadForApplication(context, report.application);

  await interaction.editReply(
    `面接記録を保存しました。面接ログ: ${buildDiscordMessageLink(
      context.config.guildId,
      logMessage.channelId,
      logMessage.id,
    )}`,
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
    await interaction.editReply("このBotが管理する面接ログチャンネルのリンクを入力してください。");
    return;
  }

  const report = context.repository.getInterviewReportByLog(parsedLink.channelId, parsedLink.messageId);
  if (!report) {
    await interaction.editReply("DBに登録されている面接ログが見つかりませんでした。");
    return;
  }

  const guild = await context.client.guilds.fetch(context.config.guildId);
  const member = await guild.members.fetch(report.application.discordUserId).catch(() => null);
  let roleAction: RoleAction = decision === "passed" ? "role_add_failed" : "no_role_change";
  let manualNote: string | null = null;

  if (decision === "passed") {
    if (context.config.testSkipAcceptedRole) {
      roleAction = "no_role_change";
      manualNote = "テスト設定のため、合格ロール付与は省略しました。";
    } else if (!member) {
      manualNote = "対象者がサーバー内に見つからないため、合格ロールを付与できませんでした。";
    } else if (member.roles.cache.has(context.config.acceptedRoleId)) {
      roleAction = "accepted_role_already_present";
    } else {
      try {
        await member.roles.add(context.config.acceptedRoleId, `Interview decision by ${interaction.user.tag}`);
        roleAction = "accepted_role_added";
      } catch {
        roleAction = "role_add_failed";
        manualNote = "合格ロール付与に失敗しました。Botのロール位置と権限を確認してください。";
      }
    }
  } else if (member?.roles.cache.has(context.config.acceptedRoleId)) {
    manualNote = "対象者には既に合格ロールが付与されています。必要なら手動で確認してください。";
  }

  const result = context.repository.recordDecision({
    interviewReportId: report.id,
    decision,
    actorUserId: interaction.user.id,
    reason,
    interviewLogLink: messageLink,
    roleAction,
    manualNote,
  });

  await updateForumThreadForApplication(context, result.application);
  await updateInterviewLogMessage(context, {
    ...report,
    application: result.application,
  });

  const extra = manualNote ? `\n注意: ${manualNote}` : "";
  await interaction.editReply(
    `${decisionLabel(decision)}として記録しました。現在の状態: ${statusLabel(result.application.status)}${extra}`,
  );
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
  const updatedApplication = context.repository.updateForumReference(application.id, thread.id, starterMessage?.id ?? null);

  if (starterMessage) {
    await starterMessage.edit(buildForumStarterMessage(updatedApplication));
  }

  return updatedApplication;
}

async function updateForumThreadForApplication(context: HandlerContext, application: Application): Promise<Application> {
  if (!application.forumThreadId) {
    return createForumThread(context, application);
  }

  const channel = await context.client.channels.fetch(application.forumThreadId).catch(() => null);
  if (!channel?.isThread()) {
    return createForumThread(context, application);
  }

  const thread = channel as ThreadChannel;
  if (thread.archived) {
    await thread.setArchived(false, "Updating interview application thread");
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
    return context.repository.updateForumReference(application.id, thread.id, newMessage.id);
  }
}

async function updateInterviewLogMessage(
  context: HandlerContext,
  report: InterviewReportWithApplication,
): Promise<void> {
  const channel = await fetchSendableChannel(context, report.logChannelId);
  const message = await channel.messages.fetch(report.logMessageId).catch(() => null);
  if (!message) {
    return;
  }

  const latestDecision = context.repository.getLatestDecisionForApplication(report.application.id);
  await message.edit(buildInterviewLogMessage(report, context.config.guildId, latestDecision));
}

async function fetchForumChannel(context: HandlerContext): Promise<ForumChannel> {
  const channel = await context.client.channels.fetch(context.config.scheduleForumChannelId);
  if (!channel || channel.type !== ChannelType.GuildForum) {
    throw new Error("SCHEDULE_FORUM_CHANNEL_ID must point to a forum channel.");
  }

  return channel as ForumChannel;
}

async function fetchSendableChannel(context: HandlerContext, channelId: string): Promise<GuildTextBasedChannel> {
  const channel = await context.client.channels.fetch(channelId);
  if (!channel?.isTextBased() || channel.isDMBased()) {
    throw new Error(`Channel is not a guild text channel: ${channelId}`);
  }

  return channel as GuildTextBasedChannel;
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

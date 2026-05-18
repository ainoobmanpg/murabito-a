import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type APIEmbedField,
} from "discord.js";
import { modalTitle, panelTitle } from "../branding";
import {
  CUSTOM_IDS,
  decisionButtonId,
  decisionCancelId,
  decisionConfirmId,
  decisionSubmitId,
  interviewCreateId,
  interviewSubmitId,
} from "../customIds";
import type {
  Application,
  Decision,
  DecisionRecord,
  DiscordSyncIssue,
  DiscordSyncReason,
  DiscordSyncTarget,
  InterviewReportWithApplication,
} from "../types";
import { RECOMMENDATIONS } from "../types";
import { buildDiscordMessageLink } from "../utils/messageLink";
import { truncate } from "../utils/text";
import { applicationMetadata, encodeMetadata, interviewMetadata } from "./metadata";

export function statusLabel(status: Application["status"]): string {
  switch (status) {
    case "profile_submitted":
      return "未面接";
    case "interviewed":
      return "面接済";
    case "pending":
      return "保留";
    case "passed":
      return "合格";
    case "rejected":
      return "不合格";
  }
}

export function decisionLabel(decision: Decision): string {
  switch (decision) {
    case "passed":
      return "合格";
    case "rejected":
      return "不合格";
    case "pending":
      return "保留";
  }
}

export function buildDecisionResultText(options: {
  decision: Decision;
  status: Application["status"];
  manualNote: string | null;
}): string {
  const lines = [
    `${decisionLabel(options.decision)}として記録しました。応募状態: ${statusLabel(options.status)}`,
  ];

  if (options.manualNote) {
    lines.push(formatManualNote(options.manualNote));
  }

  return lines.join("\n");
}

export function buildApplicationResyncResultText(options: {
  application: Application;
  forumSynced: boolean;
  interviewLogSynced: boolean;
  notes: string[];
}): string {
  const lines = [
    `<@${options.application.discordUserId}> の応募を再同期しました。`,
    `応募状態: ${statusLabel(options.application.status)}`,
    `フォーラム投稿: ${options.forumSynced ? "更新済み" : "未更新"}`,
    `面接ログ: ${options.interviewLogSynced ? "更新済み" : "未更新"}`,
  ];

  if (options.notes.length > 0) {
    lines.push(`確認: ${options.notes.join("。")}。`);
  }

  return lines.join("\n");
}

export function buildDiscordSyncStatusText(options: {
  applicationsById: Map<string, Application>;
  issues: DiscordSyncIssue[];
  showingAll: boolean;
}): string {
  if (options.issues.length === 0) {
    return options.showingAll
      ? "Discord表示の未同期記録はありません。"
      : "この応募者のDiscord表示未同期記録はありません。";
  }

  const lines = [
    options.showingAll
      ? "Discord表示の未同期記録です。最新50件まで表示します。"
      : "この応募者のDiscord表示未同期記録です。",
  ];

  for (const issue of options.issues.slice(0, 10)) {
    const application = options.applicationsById.get(issue.applicationId);
    const applicant = application ? `<@${application.discordUserId}> #${application.cycleNumber}` : "応募データ未取得";
    lines.push(
      [
        `- ${applicant}`,
        `対象: ${syncTargetLabel(issue.target)}`,
        `理由: ${syncReasonLabel(issue.reason)}`,
        `最終検知: ${issue.lastSeenAt}`,
      ].join(" / "),
    );
  }

  if (options.issues.length > 10) {
    lines.push(`ほか ${options.issues.length - 10} 件があります。`);
  }

  lines.push("復旧: /application-resync を実行し、権限や削除済み投稿を確認してください。");
  return lines.join("\n");
}

export function buildDecisionConfirmationMessage(options: {
  report: InterviewReportWithApplication;
  decision: Decision;
  guildId: string;
  nonce: string;
  reason: string | null;
}) {
  const { report } = options;
  const embed = new EmbedBuilder()
    .setTitle(`${decisionLabel(options.decision)}の確定前確認`)
    .setDescription("対象を確認してから確定してください。")
    .setColor(decisionColor(options.decision))
    .addFields(
      { name: "応募者", value: `<@${report.application.discordUserId}>`, inline: true },
      { name: "現在状態", value: statusLabel(report.application.status), inline: true },
      { name: "推薦", value: report.recommendation, inline: true },
      { name: "面接官", value: `<@${report.interviewerUserId}>`, inline: true },
      { name: "面談希望日程", value: truncate(report.application.availability, 1024), inline: true },
      { name: "サーバーで使いたい名前", value: truncate(report.application.serverName, 1024), inline: false },
      {
        name: "面接ログ",
        value: buildDiscordMessageLink(options.guildId, report.logChannelId, report.logMessageId),
        inline: false,
      },
      { name: "理由・メモ", value: truncate(options.reason ?? "未入力", 1024), inline: false },
    );

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(decisionConfirmId(options.nonce))
      .setLabel("この対象で確定")
      .setStyle(decisionButtonStyle(options.decision)),
    new ButtonBuilder().setCustomId(decisionCancelId(options.nonce)).setLabel("キャンセル").setStyle(ButtonStyle.Secondary),
  );

  return { embeds: [embed], components: [row] };
}

function formatManualNote(manualNote: string): string {
  const rolePrefix = "Discordロール:";
  if (manualNote.startsWith(rolePrefix)) {
    return `ロール確認: ${manualNote.slice(rolePrefix.length).trim()}`;
  }

  return `注意: ${manualNote}`;
}

function syncTargetLabel(target: DiscordSyncTarget): string {
  switch (target) {
    case "forum_post":
      return "フォーラム投稿";
    case "interview_log":
      return "面接ログ";
  }
}

function syncReasonLabel(reason: DiscordSyncReason): string {
  switch (reason) {
    case "forum_fetch_failed":
      return "既存フォーラム参照を取得できません";
    case "forum_update_failed":
      return "フォーラム更新に失敗";
    case "interview_log_missing":
      return "面接ログメッセージなし";
    case "interview_log_update_failed":
      return "面接ログ更新に失敗";
  }
}

function statusColor(status: Application["status"]): number {
  switch (status) {
    case "passed":
      return 0x2ecc71;
    case "rejected":
      return 0xe74c3c;
    case "pending":
      return 0xf1c40f;
    case "interviewed":
      return 0x3498db;
    case "profile_submitted":
      return 0x95a5a6;
  }
}

function decisionColor(decision: Decision): number {
  switch (decision) {
    case "passed":
      return 0x2ecc71;
    case "rejected":
      return 0xe74c3c;
    case "pending":
      return 0xf1c40f;
  }
}

function decisionButtonStyle(decision: Decision): ButtonStyle {
  switch (decision) {
    case "passed":
      return ButtonStyle.Success;
    case "rejected":
      return ButtonStyle.Danger;
    case "pending":
      return ButtonStyle.Primary;
  }
}

function finalApplication(application: Application): boolean {
  return application.status === "passed" || application.status === "rejected";
}

export function buildProfilePanelMessage(appName: string) {
  const embed = new EmbedBuilder()
    .setTitle(modalTitle(appName, "プロフィール入力"))
    .setDescription(
      "面談希望の方は、下のボタンからプロフィールと希望日程を入力してください。住所、電話番号、本名、認証情報は入力しないでください。",
    )
    .setColor(0x5865f2);

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(CUSTOM_IDS.profileStart)
      .setLabel("プロフィールを入力")
      .setStyle(ButtonStyle.Primary),
  );

  return { embeds: [embed], components: [row] };
}

export function buildDecisionPanelMessage(appName: string) {
  const embed = new EmbedBuilder()
    .setTitle(panelTitle(appName, "合否操作パネル"))
    .setDescription("面接ログのメッセージリンクを使って、合格・不合格・保留を確定します。")
    .setColor(0x2b2d31);

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(decisionButtonId("passed")).setLabel("合格").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(decisionButtonId("rejected")).setLabel("不合格").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(decisionButtonId("pending")).setLabel("保留").setStyle(ButtonStyle.Secondary),
  );

  return { embeds: [embed], components: [row] };
}

export function buildProfileModal(appName: string): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(CUSTOM_IDS.profileSubmit)
    .setTitle(panelTitle(appName, "プロフィール入力"))
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId("serverName")
          .setLabel("サーバーで使いたい名前")
          .setRequired(true)
          .setMaxLength(80)
          .setStyle(TextInputStyle.Short),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId("availability")
          .setLabel("面談希望日程")
          .setPlaceholder("例: 9/2 20時、土日夜、未定")
          .setRequired(true)
          .setMaxLength(200)
          .setStyle(TextInputStyle.Short),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId("referrerOrReturn")
          .setLabel("紹介者、または出戻りかどうか")
          .setPlaceholder("住所、電話番号、本名、認証情報は書かないでください")
          .setRequired(false)
          .setMaxLength(500)
          .setStyle(TextInputStyle.Paragraph),
      ),
    );
}

export function buildInterviewModal(applicationId: string, appName: string): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(interviewSubmitId(applicationId))
    .setTitle(modalTitle(appName, "面接記録"))
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId("recommendation")
          .setLabel("推薦")
          .setPlaceholder(RECOMMENDATIONS.join(" / "))
          .setRequired(true)
          .setMaxLength(20)
          .setStyle(TextInputStyle.Short),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId("memo")
          .setLabel("面接メモ")
          .setRequired(true)
          .setMaxLength(2000)
          .setStyle(TextInputStyle.Paragraph),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId("extraNote")
          .setLabel("補足")
          .setRequired(false)
          .setMaxLength(1000)
          .setStyle(TextInputStyle.Paragraph),
      ),
    );
}

export function buildDecisionModal(decision: Decision, appName: string): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(decisionSubmitId(decision))
    .setTitle(modalTitle(appName, `${decisionLabel(decision)} 操作`))
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId("messageLink")
          .setLabel("面接ログのメッセージリンク")
          .setRequired(true)
          .setMaxLength(200)
          .setStyle(TextInputStyle.Short),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId("reason")
          .setLabel("理由・メモ")
          .setRequired(false)
          .setMaxLength(1000)
          .setStyle(TextInputStyle.Paragraph),
      ),
    );
}

export function buildForumStarterMessage(application: Application) {
  const fields: APIEmbedField[] = [
    { name: "応募者", value: `<@${application.discordUserId}>`, inline: true },
    { name: "応募サイクル", value: String(application.cycleNumber), inline: true },
    { name: "状態", value: statusLabel(application.status), inline: true },
    { name: "サーバーで使いたい名前", value: truncate(application.serverName, 1024), inline: false },
    { name: "面談希望日程", value: truncate(application.availability, 1024), inline: false },
  ];

  if (application.referrerOrReturn) {
    fields.push({
      name: "紹介者・出戻り情報",
      value: truncate(application.referrerOrReturn, 1024),
      inline: false,
    });
  }

  const embed = new EmbedBuilder()
    .setTitle(`応募プロフィール: ${application.serverName}`)
    .setColor(statusColor(application.status))
    .addFields(fields)
    .setFooter({ text: encodeMetadata(applicationMetadata(application)) })
    .setTimestamp(new Date(application.updatedAt));

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(interviewCreateId(application.id))
      .setLabel("面接記録を作成")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(finalApplication(application)),
  );

  return { embeds: [embed], components: [row] };
}

export function buildInterviewLogMessage(
  report: InterviewReportWithApplication,
  guildId: string,
  latestDecision: DecisionRecord | null = null,
) {
  const application = report.application;
  const forumLink = application.forumThreadId
    ? `https://discord.com/channels/${guildId}/${application.forumThreadId}`
    : null;

  const fields: APIEmbedField[] = [
    { name: "応募者", value: `<@${application.discordUserId}>`, inline: true },
    { name: "面接官", value: `<@${report.interviewerUserId}>`, inline: true },
    { name: "推薦", value: report.recommendation, inline: true },
    { name: "現在の状態", value: statusLabel(application.status), inline: true },
    { name: "サーバーで使いたい名前", value: truncate(application.serverName, 1024), inline: false },
    { name: "面談希望日程", value: truncate(application.availability, 1024), inline: false },
    { name: "面接メモ", value: truncate(report.memo, 1024), inline: false },
  ];

  if (application.referrerOrReturn) {
    fields.push({
      name: "紹介者・出戻り情報",
      value: truncate(application.referrerOrReturn, 1024),
      inline: false,
    });
  }

  if (report.extraNote) {
    fields.push({ name: "補足", value: truncate(report.extraNote, 1024), inline: false });
  }

  if (forumLink) {
    fields.push({ name: "フォーラム投稿", value: forumLink, inline: false });
  }

  if (latestDecision) {
    fields.push({
      name: "最新の合否操作",
      value: [
        `結果: ${decisionLabel(latestDecision.decision)}`,
        `操作: <@${latestDecision.actorUserId}>`,
        latestDecision.reason ? `理由: ${truncate(latestDecision.reason, 600)}` : null,
        latestDecision.manualNote ? truncate(formatManualNote(latestDecision.manualNote), 600) : null,
      ]
        .filter(Boolean)
        .join("\n"),
      inline: false,
    });
  }

  const embed = new EmbedBuilder()
    .setTitle(`面接ログ: ${application.serverName}`)
    .setColor(statusColor(application.status))
    .addFields(fields)
    .setFooter({ text: encodeMetadata(interviewMetadata(report, latestDecision)) })
    .setTimestamp(new Date(report.createdAt));

  return { embeds: [embed] };
}

export function buildApplicationFindMessage(applications: Application[], guildId: string) {
  if (applications.length === 0) {
    return {
      embeds: [
        new EmbedBuilder()
          .setTitle("応募履歴")
          .setDescription("このユーザーの応募履歴は見つかりませんでした。")
          .setColor(0x95a5a6),
      ],
    };
  }

  const description = applications
    .slice(0, 10)
    .map((application) => {
      const thread = application.forumThreadId
        ? `https://discord.com/channels/${guildId}/${application.forumThreadId}`
        : "未作成";
      return [
        `#${application.cycleNumber} / ${statusLabel(application.status)}`,
        `名前: ${application.serverName}`,
        `希望: ${truncate(application.availability, 120)}`,
        `フォーラム: ${thread}`,
      ].join("\n");
    })
    .join("\n\n");

  return {
    embeds: [
      new EmbedBuilder()
        .setTitle("応募履歴")
        .setDescription(description)
        .setColor(0x5865f2),
    ],
  };
}

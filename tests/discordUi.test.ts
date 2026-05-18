import { describe, expect, it } from "vitest";
import {
  CUSTOM_IDS,
  decisionCancelId,
  decisionConfirmId,
  parseOpaqueSuffix,
} from "../src/customIds";
import { appendDiscordUpdateWarning, isBotPanelMessage } from "../src/discord/handlers";
import { decodeMetadata } from "../src/discord/metadata";
import {
  buildApplicationResyncResultText,
  buildDecisionConfirmationMessage,
  buildDecisionResultText,
  buildDiscordSyncStatusText,
  buildForumStarterMessage,
  buildInterviewLogMessage,
  buildProfilePanelMessage,
} from "../src/discord/ui";
import type { Application, DecisionRecord, DiscordSyncIssue, InterviewReportWithApplication } from "../src/types";

describe("buildDecisionResultText", () => {
  it("labels the application status separately from warnings", () => {
    expect(
      buildDecisionResultText({
        decision: "rejected",
        status: "rejected",
        manualNote:
          "応募状態とフォーラムタグは不合格に更新しましたが、Discordの合格ロールは自動では外していません。対象者には合格ロールが残っています。必要なら手動で外してください。",
      }),
    ).toBe(
      [
        "不合格として記録しました。応募状態: 不合格",
        "注意: 応募状態とフォーラムタグは不合格に更新しましたが、Discordの合格ロールは自動では外していません。対象者には合格ロールが残っています。必要なら手動で外してください。",
      ].join("\n"),
    );
  });

  it("labels role replacement notes as role checks", () => {
    expect(
      buildDecisionResultText({
        decision: "rejected",
        status: "rejected",
        manualNote: "Discordロール: 合格ロールを外しました。不合格ロールを付与しました。",
      }),
    ).toBe(
      [
        "不合格として記録しました。応募状態: 不合格",
        "ロール確認: 合格ロールを外しました。不合格ロールを付与しました。",
      ].join("\n"),
    );
  });

  it("omits the note line when no manual action is needed", () => {
    expect(
      buildDecisionResultText({
        decision: "passed",
        status: "passed",
        manualNote: null,
      }),
    ).toBe("合格として記録しました。応募状態: 合格");
  });

  it("adds a manual confirmation warning when Discord display updates fail after DB recording", () => {
    expect(appendDiscordUpdateWarning("合格として記録しました。応募状態: 合格", ["面接ログ表示の更新に失敗しました"])).toBe(
      [
        "合格として記録しました。応募状態: 合格",
        "注意: DBには記録済みですが、Discord表示更新に失敗しました。/application-sync-status と /application-resync で確認してください。面接ログ表示の更新に失敗しました。",
      ].join("\n"),
    );
  });
});

describe("buildDecisionConfirmationMessage", () => {
  it("shows the target application details before the final decision button", () => {
    const report = buildInterviewReport();
    const message = buildDecisionConfirmationMessage({
      report,
      decision: "rejected",
      guildId: "777777777777777777",
      nonce: "confirm-123",
      reason: "今回は見送り",
    });

    const embed = message.embeds[0].toJSON();
    expect(embed.title).toBe("不合格の確定前確認");
    expect(JSON.stringify(embed)).toContain("<@111111111111111111>");
    expect(JSON.stringify(embed)).toContain("面接済");
    expect(JSON.stringify(embed)).toContain("合格寄り");
    expect(JSON.stringify(embed)).toContain("<@444444444444444444>");
    expect(JSON.stringify(embed)).toContain("2026/09/02");
    expect(JSON.stringify(embed)).toContain("今回は見送り");
    expect(JSON.stringify(embed)).toContain(
      "https://discord.com/channels/777777777777777777/555555555555555555/666666666666666666",
    );

    const componentJson = JSON.stringify(message.components[0].toJSON());
    expect(componentJson).toContain(decisionConfirmId("confirm-123"));
    expect(componentJson).toContain(decisionCancelId("confirm-123"));
  });

  it("parses only bounded confirmation nonces", () => {
    expect(parseOpaqueSuffix(decisionConfirmId("abc-123"), CUSTOM_IDS.decisionConfirmPrefix)).toBe("abc-123");
    expect(parseOpaqueSuffix(decisionConfirmId(""), CUSTOM_IDS.decisionConfirmPrefix)).toBeNull();
    expect(parseOpaqueSuffix(`${CUSTOM_IDS.decisionConfirmPrefix}../secret`, CUSTOM_IDS.decisionConfirmPrefix)).toBeNull();
  });
});

describe("buildApplicationResyncResultText", () => {
  it("summarizes successful and failed resync targets without internal IDs", () => {
    expect(
      buildApplicationResyncResultText({
        application: buildApplication(),
        forumSynced: true,
        interviewLogSynced: false,
        notes: ["面接記録はまだありません"],
      }),
    ).toBe(
      [
        "<@111111111111111111> の応募を再同期しました。",
        "応募状態: 面接済",
        "フォーラム投稿: 更新済み",
        "面接ログ: 未更新",
        "確認: 面接記録はまだありません。",
      ].join("\n"),
    );
  });
});

describe("buildDiscordSyncStatusText", () => {
  it("lists pending Discord sync issues without profile text or internal issue IDs", () => {
    const application = buildApplication();
    const issue: DiscordSyncIssue = {
      id: "987",
      applicationId: application.id,
      interviewReportId: "456",
      target: "interview_log",
      reason: "interview_log_missing",
      detail: "internal detail",
      firstSeenAt: "2026-05-16T00:00:00.000Z",
      lastSeenAt: "2026-05-16T01:00:00.000Z",
      resolvedAt: null,
    };

    const text = buildDiscordSyncStatusText({
      applicationsById: new Map([[application.id, application]]),
      issues: [issue],
      showingAll: true,
    });

    expect(text).toContain("<@111111111111111111> #1");
    expect(text).toContain("面接ログ");
    expect(text).toContain("面接ログメッセージなし");
    expect(text).not.toContain("987");
    expect(text).not.toContain("テストユーザー");
    expect(text).not.toContain("internal detail");
  });
});

describe("Discord embeds", () => {
  const application: Application = {
    id: "123",
    discordUserId: "111111111111111111",
    cycleNumber: 1,
    status: "interviewed",
    forumThreadId: "222222222222222222",
    forumStarterMessageId: "333333333333333333",
    serverName: "テストユーザー",
    availability: "2026/09/02",
    referrerOrReturn: null,
    createdAt: "2026-05-16T00:00:00.000Z",
    updatedAt: "2026-05-16T00:00:00.000Z",
    decidedAt: null,
  };

  it("stores machine-readable application metadata on forum posts", () => {
    const embed = buildForumStarterMessage(application).embeds[0].toJSON();

    const metadata = decodeMetadata(embed);
    expect(metadata?.kind).toBe("application");
    expect(metadata).toMatchObject({
      applicationId: "123",
      applicantId: "111111111111111111",
      status: "interviewed",
      cycleNumber: 1,
    });
    expect(JSON.stringify(embed)).not.toContain("Application ID");
  });

  it("warns applicants not to enter sensitive personal information", () => {
    const embed = buildProfilePanelMessage("村人A").embeds[0].toJSON();

    expect(embed.description).toContain("住所");
    expect(embed.description).toContain("電話番号");
    expect(embed.description).toContain("認証情報");
  });

  it("stores machine-readable interview metadata on interview logs", () => {
    const report = buildInterviewReport(application);

    const embed = buildInterviewLogMessage(report, "777777777777777777").embeds[0].toJSON();

    const metadata = decodeMetadata(embed);
    expect(metadata?.kind).toBe("interview");
    expect(metadata).toMatchObject({
      interviewReportId: "456",
      applicationId: "123",
      applicantId: "111111111111111111",
    });
    expect(JSON.stringify(embed)).not.toContain("Interview Report ID");
    expect(JSON.stringify(embed)).not.toContain("Application ID");
  });

  it("keeps free-form decision reasons out of interview footer metadata", () => {
    const report = buildInterviewReport({ ...application, status: "passed", decidedAt: "2026-05-17T00:00:00.000Z" });
    const decision: DecisionRecord = {
      id: "decision-1",
      applicationId: application.id,
      interviewReportId: report.id,
      decision: "passed",
      actorUserId: "999999999999999999",
      reason: '"'.repeat(1000),
      interviewLogLink: "https://discord.com/channels/777777777777777777/555555555555555555/666666666666666666",
      roleAction: "accepted_role_added",
      manualNote: "Discordロール: 合格ロールを付与しました。",
      createdAt: "2026-05-17T00:00:00.000Z",
    };

    const embed = buildInterviewLogMessage(report, "777777777777777777", decision).embeds[0].toJSON();
    const footerText = embed.footer?.text ?? "";

    expect(footerText.length).toBeLessThanOrEqual(2048);
    expect(footerText).not.toContain(decision.reason);
    expect(JSON.stringify(embed)).toContain("理由:");
    expect(decodeMetadata(embed)).toMatchObject({
      kind: "interview",
      decision: "passed",
      decisionActorUserId: "999999999999999999",
    });
  });

  it("matches existing bot panel messages by title", () => {
    expect(
      isBotPanelMessage(
        {
          author: { id: "bot-user" },
          embeds: [{ title: "村人A - プロフィール入力" }, { title: "別の表示" }],
        },
        "bot-user",
        "村人A - プロフィール入力",
      ),
    ).toBe(true);

    expect(
      isBotPanelMessage(
        {
          author: { id: "other-user" },
          embeds: [{ title: "村人A - プロフィール入力" }],
        },
        "bot-user",
        "村人A - プロフィール入力",
      ),
    ).toBe(false);
  });
});

function buildInterviewReport(application: Application = buildApplication()): InterviewReportWithApplication {
  return {
    id: "456",
    applicationId: application.id,
    interviewerUserId: "444444444444444444",
    recommendation: "合格寄り",
    memo: "面接メモ",
    extraNote: null,
    logChannelId: "555555555555555555",
    logMessageId: "666666666666666666",
    createdAt: "2026-05-16T00:00:00.000Z",
    application,
  };
}

function buildApplication(): Application {
  return {
    id: "123",
    discordUserId: "111111111111111111",
    cycleNumber: 1,
    status: "interviewed",
    forumThreadId: "222222222222222222",
    forumStarterMessageId: "333333333333333333",
    serverName: "テストユーザー",
    availability: "2026/09/02",
    referrerOrReturn: null,
    createdAt: "2026-05-16T00:00:00.000Z",
    updatedAt: "2026-05-16T00:00:00.000Z",
    decidedAt: null,
  };
}

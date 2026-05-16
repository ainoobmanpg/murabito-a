import { describe, expect, it } from "vitest";
import {
  buildDecisionResultText,
  buildForumStarterMessage,
  buildInterviewLogMessage,
} from "../src/discord/ui";
import type { Application, InterviewReportWithApplication } from "../src/types";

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
});

describe("Discord embeds", () => {
  const application: Application = {
    id: 123,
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

  it("does not show the internal application ID on forum posts", () => {
    const embed = buildForumStarterMessage(application).embeds[0].toJSON();

    expect(embed.footer).toBeUndefined();
    expect(JSON.stringify(embed)).not.toContain("Application ID");
  });

  it("does not show internal IDs on interview logs", () => {
    const report: InterviewReportWithApplication = {
      id: 456,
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

    const embed = buildInterviewLogMessage(report, "777777777777777777").embeds[0].toJSON();

    expect(embed.footer).toBeUndefined();
    expect(JSON.stringify(embed)).not.toContain("Interview Report ID");
    expect(JSON.stringify(embed)).not.toContain("Application ID");
  });
});

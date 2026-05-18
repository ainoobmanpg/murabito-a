import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";

const ENV_KEYS = [
  "DISCORD_TOKEN",
  "CLIENT_ID",
  "GUILD_ID",
  "PROFILE_ENTRY_CHANNEL_ID",
  "SCHEDULE_FORUM_CHANNEL_ID",
  "INTERVIEW_LOG_CHANNEL_ID",
  "DECISION_PANEL_CHANNEL_ID",
  "APPLICATION_STORAGE",
  "APPLICATION_AUDIT_CHANNEL_ID",
  "STAFF_ROLE_IDS",
  "TEST_ALLOW_ALL_STAFF",
  "TEST_SKIP_ACCEPTED_ROLE",
  "NODE_ENV",
  "ACCEPTED_ROLE_ID",
  "REJECTED_ROLE_ID",
  "FORUM_TAG_UNINTERVIEWED_ID",
  "FORUM_TAG_INTERVIEWED_ID",
  "FORUM_TAG_PASSED_ID",
  "FORUM_TAG_REJECTED_ID",
  "FORUM_TAG_PENDING_ID",
  "DATABASE_PATH",
] as const;

const originalEnv = { ...process.env };

function resetEnv(): void {
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
  Object.assign(process.env, originalEnv);
}

function setValidEnv(): void {
  process.env.DISCORD_TOKEN = "token";
  process.env.CLIENT_ID = "111111111111111111";
  process.env.GUILD_ID = "222222222222222222";
  process.env.PROFILE_ENTRY_CHANNEL_ID = "333333333333333333";
  process.env.SCHEDULE_FORUM_CHANNEL_ID = "444444444444444444";
  process.env.INTERVIEW_LOG_CHANNEL_ID = "555555555555555555";
  process.env.DECISION_PANEL_CHANNEL_ID = "666666666666666666";
  process.env.APPLICATION_AUDIT_CHANNEL_ID = "666666666666666667";
  process.env.STAFF_ROLE_IDS = "777777777777777777,888888888888888888";
  process.env.TEST_ALLOW_ALL_STAFF = "false";
  process.env.TEST_SKIP_ACCEPTED_ROLE = "false";
  process.env.ACCEPTED_ROLE_ID = "999999999999999999";
  process.env.FORUM_TAG_UNINTERVIEWED_ID = "111111111111111112";
  process.env.FORUM_TAG_INTERVIEWED_ID = "111111111111111113";
  process.env.FORUM_TAG_PASSED_ID = "111111111111111114";
  process.env.FORUM_TAG_REJECTED_ID = "111111111111111115";
  process.env.FORUM_TAG_PENDING_ID = "111111111111111116";
}

describe("loadConfig", () => {
  afterEach(() => {
    resetEnv();
  });

  it("loads a valid configuration", () => {
    setValidEnv();

    const config = loadConfig();

    expect(config.appName).toBe("村人A");
    expect(config.isProduction).toBe(false);
    expect(config.guildId).toBe("222222222222222222");
    expect(config.applicationStorage).toBe("discord");
    expect(config.applicationAuditChannelId).toBe("666666666666666667");
    expect(config.staffRoleIds).toEqual(["777777777777777777", "888888888888888888"]);
    expect(config.testAllowAllStaff).toBe(false);
    expect(config.testSkipAcceptedRole).toBe(false);
    expect(config.rejectedRoleId).toBeNull();
  });

  it("loads an optional rejected role ID", () => {
    setValidEnv();
    process.env.REJECTED_ROLE_ID = "999999999999999998";

    const config = loadConfig();

    expect(config.rejectedRoleId).toBe("999999999999999998");
  });

  it("uses discord storage by default and requires an audit channel", () => {
    setValidEnv();
    delete process.env.APPLICATION_STORAGE;

    expect(loadConfig().applicationStorage).toBe("discord");

    delete process.env.APPLICATION_AUDIT_CHANNEL_ID;
    expect(() => loadConfig()).toThrow("APPLICATION_STORAGE=discord では APPLICATION_AUDIT_CHANNEL_ID が必須です。");
  });

  it("keeps DATABASE_PATH optional for sqlite storage", () => {
    setValidEnv();
    process.env.APPLICATION_STORAGE = "sqlite";
    delete process.env.APPLICATION_AUDIT_CHANNEL_ID;

    const config = loadConfig();

    expect(config.applicationStorage).toBe("sqlite");
    expect(config.applicationAuditChannelId).toBeNull();
    expect(config.databasePath).toContain("data");
  });

  it("rejects invalid storage modes", () => {
    setValidEnv();
    process.env.APPLICATION_STORAGE = "memory";

    expect(() => loadConfig()).toThrow("APPLICATION_STORAGE は discord または sqlite を指定してください。");
  });

  it("allows role checks and accepted role assignment to be bypassed for test servers", () => {
    setValidEnv();
    process.env.TEST_ALLOW_ALL_STAFF = "true";
    process.env.TEST_SKIP_ACCEPTED_ROLE = "true";

    const config = loadConfig();

    expect(config.testAllowAllStaff).toBe(true);
    expect(config.testSkipAcceptedRole).toBe(true);
  });

  it("rejects test staff bypasses in production", () => {
    setValidEnv();
    process.env.NODE_ENV = "production";
    process.env.TEST_ALLOW_ALL_STAFF = "true";

    expect(() => loadConfig()).toThrow("本番環境ではテスト用設定を有効にできません");
  });

  it("rejects skipped role changes in production", () => {
    setValidEnv();
    process.env.NODE_ENV = "production";
    process.env.TEST_SKIP_ACCEPTED_ROLE = "true";

    expect(() => loadConfig()).toThrow("本番環境ではテスト用設定を有効にできません");
  });

  it("allows the app name to be changed without code edits", () => {
    setValidEnv();
    process.env.APP_NAME = "仮の新名称";

    const config = loadConfig();

    expect(config.appName).toBe("仮の新名称");
  });

  it("rejects missing required values", () => {
    for (const key of ENV_KEYS) {
      delete process.env[key];
    }

    expect(() => loadConfig()).toThrow("必須の環境変数が未設定です");
  });

  it("rejects invalid Discord IDs", () => {
    setValidEnv();
    process.env.GUILD_ID = "not-a-snowflake";

    expect(() => loadConfig()).toThrow("GUILD_ID はDiscordのID形式で設定してください。");
  });

  it("rejects the same accepted and rejected role ID", () => {
    setValidEnv();
    process.env.REJECTED_ROLE_ID = process.env.ACCEPTED_ROLE_ID;

    expect(() => loadConfig()).toThrow("REJECTED_ROLE_ID は ACCEPTED_ROLE_ID と別のロールIDを指定してください。");
  });
});

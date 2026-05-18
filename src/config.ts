import "dotenv/config";
import path from "node:path";
import { DEFAULT_APP_NAME } from "./branding";
import { assertProductionSafeConfig, isProductionEnv, parseEnvBoolean } from "./runtimeGuards";
import type { ApplicationStorageMode } from "./storage";

export interface BotConfig {
  appName: string;
  isProduction: boolean;
  applicationStorage: ApplicationStorageMode;
  discordToken: string;
  clientId: string;
  guildId: string;
  profileEntryChannelId: string;
  scheduleForumChannelId: string;
  interviewLogChannelId: string;
  decisionPanelChannelId: string;
  applicationAuditChannelId: string | null;
  staffRoleIds: string[];
  testAllowAllStaff: boolean;
  testSkipAcceptedRole: boolean;
  acceptedRoleId: string;
  rejectedRoleId: string | null;
  forumTagUninterviewedId: string;
  forumTagInterviewedId: string;
  forumTagPassedId: string;
  forumTagRejectedId: string;
  forumTagPendingId: string;
  databasePath: string;
}

const REQUIRED_ENV = [
  "DISCORD_TOKEN",
  "CLIENT_ID",
  "GUILD_ID",
  "PROFILE_ENTRY_CHANNEL_ID",
  "SCHEDULE_FORUM_CHANNEL_ID",
  "INTERVIEW_LOG_CHANNEL_ID",
  "DECISION_PANEL_CHANNEL_ID",
  "STAFF_ROLE_IDS",
  "ACCEPTED_ROLE_ID",
  "FORUM_TAG_UNINTERVIEWED_ID",
  "FORUM_TAG_INTERVIEWED_ID",
  "FORUM_TAG_PASSED_ID",
  "FORUM_TAG_REJECTED_ID",
  "FORUM_TAG_PENDING_ID",
] as const;

function requireEnv(name: (typeof REQUIRED_ENV)[number]): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`必須の環境変数が未設定です: ${name}`);
  }
  return value;
}

function parseCsvIds(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function validateSnowflake(name: string, value: string): void {
  if (!/^\d{15,25}$/.test(value)) {
    throw new Error(`${name} はDiscordのID形式で設定してください。`);
  }
}

function requireSnowflake(name: (typeof REQUIRED_ENV)[number]): string {
  const value = requireEnv(name);
  validateSnowflake(name, value);
  return value;
}

function optionalSnowflake(name: string): string | null {
  const value = process.env[name]?.trim();
  if (!value) {
    return null;
  }

  validateSnowflake(name, value);
  return value;
}

function parseApplicationStorage(): ApplicationStorageMode {
  const value = process.env.APPLICATION_STORAGE?.trim() || "discord";
  if (value !== "discord" && value !== "sqlite") {
    throw new Error("APPLICATION_STORAGE は discord または sqlite を指定してください。");
  }

  return value;
}

export function loadConfig(): BotConfig {
  const missing = REQUIRED_ENV.filter((name) => !process.env[name]?.trim());
  if (missing.length > 0) {
    throw new Error(`必須の環境変数が未設定です: ${missing.join(", ")}`);
  }

  const staffRoleIds = parseCsvIds(requireEnv("STAFF_ROLE_IDS"));
  if (staffRoleIds.length === 0) {
    throw new Error("STAFF_ROLE_IDS にはスタッフロールIDを1つ以上入れてください。");
  }
  for (const roleId of staffRoleIds) {
    validateSnowflake("STAFF_ROLE_IDS", roleId);
  }
  const acceptedRoleId = requireSnowflake("ACCEPTED_ROLE_ID");
  const rejectedRoleId = optionalSnowflake("REJECTED_ROLE_ID");
  if (rejectedRoleId === acceptedRoleId) {
    throw new Error("REJECTED_ROLE_ID は ACCEPTED_ROLE_ID と別のロールIDを指定してください。");
  }

  const applicationStorage = parseApplicationStorage();
  const applicationAuditChannelId = optionalSnowflake("APPLICATION_AUDIT_CHANNEL_ID");
  if (applicationStorage === "discord" && !applicationAuditChannelId) {
    throw new Error("APPLICATION_STORAGE=discord では APPLICATION_AUDIT_CHANNEL_ID が必須です。");
  }

  const config: BotConfig = {
    appName: process.env.APP_NAME?.trim() || DEFAULT_APP_NAME,
    isProduction: isProductionEnv(),
    applicationStorage,
    discordToken: requireEnv("DISCORD_TOKEN"),
    clientId: requireSnowflake("CLIENT_ID"),
    guildId: requireSnowflake("GUILD_ID"),
    profileEntryChannelId: requireSnowflake("PROFILE_ENTRY_CHANNEL_ID"),
    scheduleForumChannelId: requireSnowflake("SCHEDULE_FORUM_CHANNEL_ID"),
    interviewLogChannelId: requireSnowflake("INTERVIEW_LOG_CHANNEL_ID"),
    decisionPanelChannelId: requireSnowflake("DECISION_PANEL_CHANNEL_ID"),
    applicationAuditChannelId,
    staffRoleIds,
    testAllowAllStaff: parseEnvBoolean(process.env.TEST_ALLOW_ALL_STAFF),
    testSkipAcceptedRole: parseEnvBoolean(process.env.TEST_SKIP_ACCEPTED_ROLE),
    acceptedRoleId,
    rejectedRoleId,
    forumTagUninterviewedId: requireSnowflake("FORUM_TAG_UNINTERVIEWED_ID"),
    forumTagInterviewedId: requireSnowflake("FORUM_TAG_INTERVIEWED_ID"),
    forumTagPassedId: requireSnowflake("FORUM_TAG_PASSED_ID"),
    forumTagRejectedId: requireSnowflake("FORUM_TAG_REJECTED_ID"),
    forumTagPendingId: requireSnowflake("FORUM_TAG_PENDING_ID"),
    databasePath: process.env.DATABASE_PATH?.trim()
      ? path.resolve(process.env.DATABASE_PATH.trim())
      : path.resolve("data", "bot.sqlite"),
  };
  assertProductionSafeConfig(config);
  return config;
}

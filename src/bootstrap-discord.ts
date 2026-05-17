import "dotenv/config";
import {
  ChannelType,
  Client,
  GatewayIntentBits,
  PermissionFlagsBits,
  type CategoryChannel,
  type ForumChannel,
  type Guild,
  type GuildBasedChannel,
  type Role,
  type TextChannel,
} from "discord.js";
import { DEFAULT_APP_NAME } from "./branding";
import { logSafeError } from "./utils/safeLog";

const PROFILE_CHANNEL_NAME = "応募プロフィール";
const SCHEDULE_FORUM_NAME = "面談調整";
const INTERVIEW_LOG_CHANNEL_NAME = "面接ログ";
const DECISION_PANEL_CHANNEL_NAME = "合否操作";
const STAFF_ROLE_NAME = "スタッフ";
const ACCEPTED_ROLE_NAME = "合格";
const REJECTED_ROLE_NAME = "不合格";
const FORUM_TAG_NAMES = ["未面接", "面接済", "合格", "不合格", "保留"] as const;

function requireEnv(name: "DISCORD_TOKEN" | "GUILD_ID"): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`必須の環境変数が未設定です: ${name}`);
  }
  return value;
}

function optionalEnv(name: "BOOTSTRAP_CATEGORY_ID"): string | undefined {
  const value = process.env[name]?.trim();
  return value || undefined;
}

async function findOrCreateRole(guild: Guild, name: string): Promise<Role> {
  await guild.roles.fetch();
  const existing = guild.roles.cache.find((role) => role.name === name);
  if (existing) {
    return existing;
  }

  return guild.roles.create({
    name,
    reason: `${DEFAULT_APP_NAME}: 初期設定`,
  });
}

function findChannelByName(
  guild: Guild,
  name: string,
  type: ChannelType,
  parentId: string | undefined,
): GuildBasedChannel | null {
  return (
    guild.channels.cache.find(
      (channel) =>
        channel.name === name &&
        channel.type === type &&
        (!parentId || ("parentId" in channel && channel.parentId === parentId)),
    ) ?? null
  );
}

async function findOrCreatePublicTextChannel(
  guild: Guild,
  name: string,
  parent: CategoryChannel | null,
): Promise<TextChannel> {
  const existing = findChannelByName(guild, name, ChannelType.GuildText, parent?.id);
  if (existing?.type === ChannelType.GuildText) {
    return existing;
  }

  return guild.channels.create({
    name,
    type: ChannelType.GuildText,
    parent: parent?.id,
    reason: `${DEFAULT_APP_NAME}: 初期設定`,
  });
}

async function findOrCreateStaffTextChannel(
  guild: Guild,
  name: string,
  staffRole: Role,
  parent: CategoryChannel | null,
): Promise<TextChannel> {
  const existing = findChannelByName(guild, name, ChannelType.GuildText, parent?.id);
  if (existing?.type === ChannelType.GuildText) {
    return existing;
  }

  const botMember = await guild.members.fetchMe();
  return guild.channels.create({
    name,
    type: ChannelType.GuildText,
    parent: parent?.id,
    permissionOverwrites: [
      {
        id: guild.roles.everyone.id,
        deny: [PermissionFlagsBits.ViewChannel],
      },
      {
        id: staffRole.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      },
      {
        id: botMember.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      },
    ],
    reason: `${DEFAULT_APP_NAME}: 初期設定`,
  });
}

async function findOrCreateStaffForum(
  guild: Guild,
  name: string,
  staffRole: Role,
  parent: CategoryChannel | null,
): Promise<ForumChannel> {
  const existing = findChannelByName(guild, name, ChannelType.GuildForum, parent?.id);
  if (existing?.type === ChannelType.GuildForum) {
    return ensureForumTags(existing);
  }

  const botMember = await guild.members.fetchMe();
  const forum = await guild.channels.create({
    name,
    type: ChannelType.GuildForum,
    parent: parent?.id,
    availableTags: FORUM_TAG_NAMES.map((tagName) => ({ name: tagName, moderated: false })),
    permissionOverwrites: [
      {
        id: guild.roles.everyone.id,
        deny: [PermissionFlagsBits.ViewChannel],
      },
      {
        id: staffRole.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.CreatePublicThreads,
          PermissionFlagsBits.ManageThreads,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      },
      {
        id: botMember.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.CreatePublicThreads,
          PermissionFlagsBits.ManageThreads,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      },
    ],
    reason: `${DEFAULT_APP_NAME}: 初期設定`,
  });

  return forum;
}

async function ensureForumTags(forum: ForumChannel): Promise<ForumChannel> {
  const existingTagNames = new Set(forum.availableTags.map((tag) => tag.name));
  const missing = FORUM_TAG_NAMES.filter((tagName) => !existingTagNames.has(tagName));
  if (missing.length === 0) {
    return forum;
  }

  await forum.edit({
    availableTags: [
      ...forum.availableTags.map((tag) => ({
        id: tag.id,
        name: tag.name,
        moderated: tag.moderated,
        emoji: tag.emoji,
      })),
      ...missing.map((tagName) => ({ name: tagName, moderated: false })),
    ],
    reason: `${DEFAULT_APP_NAME}: フォーラムタグ初期設定`,
  });

  return forum;
}

async function main(): Promise<void> {
  const token = requireEnv("DISCORD_TOKEN");
  const guildId = requireEnv("GUILD_ID");
  const categoryId = optionalEnv("BOOTSTRAP_CATEGORY_ID");
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });

  await client.login(token);

  try {
    const guild = await client.guilds.fetch(guildId);
    await guild.channels.fetch();
    const parent = categoryId ? await guild.channels.fetch(categoryId) : null;
    if (categoryId && parent?.type !== ChannelType.GuildCategory) {
      throw new Error(`BOOTSTRAP_CATEGORY_ID はカテゴリチャンネルを指定してください: ${categoryId}`);
    }

    const staffRole = await findOrCreateRole(guild, STAFF_ROLE_NAME);
    const acceptedRole = await findOrCreateRole(guild, ACCEPTED_ROLE_NAME);
    const rejectedRole = await findOrCreateRole(guild, REJECTED_ROLE_NAME);
    const profileChannel = await findOrCreatePublicTextChannel(guild, PROFILE_CHANNEL_NAME, parent as CategoryChannel | null);
    const scheduleForum = await findOrCreateStaffForum(guild, SCHEDULE_FORUM_NAME, staffRole, parent as CategoryChannel | null);
    const interviewLogChannel = await findOrCreateStaffTextChannel(
      guild,
      INTERVIEW_LOG_CHANNEL_NAME,
      staffRole,
      parent as CategoryChannel | null,
    );
    const decisionPanelChannel = await findOrCreateStaffTextChannel(
      guild,
      DECISION_PANEL_CHANNEL_NAME,
      staffRole,
      parent as CategoryChannel | null,
    );

    const tagIds = new Map(scheduleForum.availableTags.map((tag) => [tag.name, tag.id]));

    console.log("Discordの初期設定が完了しました。.env に次の値を追記してください:");
    console.log("");
    console.log(`PROFILE_ENTRY_CHANNEL_ID=${profileChannel.id}`);
    console.log(`SCHEDULE_FORUM_CHANNEL_ID=${scheduleForum.id}`);
    console.log(`INTERVIEW_LOG_CHANNEL_ID=${interviewLogChannel.id}`);
    console.log(`DECISION_PANEL_CHANNEL_ID=${decisionPanelChannel.id}`);
    console.log(`STAFF_ROLE_IDS=${staffRole.id}`);
    console.log(`ACCEPTED_ROLE_ID=${acceptedRole.id}`);
    console.log(`REJECTED_ROLE_ID=${rejectedRole.id}`);
    console.log(`FORUM_TAG_UNINTERVIEWED_ID=${tagIds.get("未面接") ?? ""}`);
    console.log(`FORUM_TAG_INTERVIEWED_ID=${tagIds.get("面接済") ?? ""}`);
    console.log(`FORUM_TAG_PASSED_ID=${tagIds.get("合格") ?? ""}`);
    console.log(`FORUM_TAG_REJECTED_ID=${tagIds.get("不合格") ?? ""}`);
    console.log(`FORUM_TAG_PENDING_ID=${tagIds.get("保留") ?? ""}`);
    console.log("");
    console.log("次に、あなたのDiscordユーザーへスタッフロールを付けてから npm run preflight を実行してください。");
    console.log("ロール変更に失敗する場合は、Discordのロール設定でBotのロールを合格/不合格ロールより上に移動してください。");
  } finally {
    client.destroy();
  }
}

main().catch((error) => {
  logSafeError("bootstrap_discord", error);
  process.exitCode = 1;
});

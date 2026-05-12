import {
  ChannelType,
  Client,
  GatewayIntentBits,
  PermissionsBitField,
  type GuildBasedChannel,
  type GuildMember,
} from "discord.js";
import { loadConfig } from "./config";

interface CheckResult {
  name: string;
  ok: boolean;
  message: string;
}

function pass(name: string, message = "OK"): CheckResult {
  return { name, ok: true, message };
}

function fail(name: string, message: string): CheckResult {
  return { name, ok: false, message };
}

const PERMISSION_NAMES = new Map<bigint, string>(
  Object.entries(PermissionsBitField.Flags).map(([name, value]) => [value, name]),
);

function formatPermissions(bits: bigint[]): string {
  return bits.map((bit) => PERMISSION_NAMES.get(bit) ?? String(bit)).join(", ");
}

function checkChannelPermissions(
  name: string,
  channel: GuildBasedChannel,
  botMember: GuildMember,
  required: bigint[],
): CheckResult {
  const permissions = channel.permissionsFor(botMember);
  if (!permissions) {
    return fail(name, "Bot権限を計算できませんでした。");
  }

  const missing = required.filter((permission) => !permissions.has(permission));
  if (missing.length > 0) {
    return fail(name, `不足権限: ${formatPermissions(missing)}`);
  }

  return pass(name);
}

async function main(): Promise<void> {
  const config = loadConfig();
  const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });
  const results: CheckResult[] = [];

  await client.login(config.discordToken);

  try {
    const guild = await client.guilds.fetch(config.guildId);
    const botMember = await guild.members.fetchMe();
    results.push(pass("Guild", `${guild.name} (${guild.id})`));

    await guild.roles.fetch();
    const acceptedRole = guild.roles.cache.get(config.acceptedRoleId);
    results.push(acceptedRole ? pass("Accepted role", acceptedRole.name) : fail("Accepted role", "合格ロールが見つかりません。"));

    for (const staffRoleId of config.staffRoleIds) {
      const role = guild.roles.cache.get(staffRoleId);
      results.push(role ? pass(`Staff role ${staffRoleId}`, role.name) : fail(`Staff role ${staffRoleId}`, "スタッフロールが見つかりません。"));
    }

    if (acceptedRole && botMember.roles.highest.position <= acceptedRole.position) {
      results.push(fail("Role hierarchy", "Botの最上位ロールを合格ロールより上に置いてください。"));
    } else {
      results.push(pass("Role hierarchy"));
    }

    const guildMissing = [PermissionsBitField.Flags.ManageRoles].filter(
      (permission) => !botMember.permissions.has(permission),
    );
    if (guildMissing.length > 0) {
      results.push(fail("Guild permissions", `不足権限: ${formatPermissions(guildMissing)}`));
    } else {
      results.push(pass("Guild permissions"));
    }

    const profileChannel = await guild.channels.fetch(config.profileEntryChannelId);
    if (!profileChannel || !profileChannel.isTextBased() || profileChannel.isDMBased()) {
      results.push(fail("Profile entry channel", "通常のサーバーテキストチャンネルを指定してください。"));
    } else {
      results.push(pass("Profile entry channel", profileChannel.name));
      results.push(
        checkChannelPermissions("Profile entry permissions", profileChannel, botMember, [
          PermissionsBitField.Flags.ViewChannel,
          PermissionsBitField.Flags.SendMessages,
          PermissionsBitField.Flags.EmbedLinks,
        ]),
      );
    }

    const decisionChannel = await guild.channels.fetch(config.decisionPanelChannelId);
    if (!decisionChannel || !decisionChannel.isTextBased() || decisionChannel.isDMBased()) {
      results.push(fail("Decision panel channel", "通常のサーバーテキストチャンネルを指定してください。"));
    } else {
      results.push(pass("Decision panel channel", decisionChannel.name));
      results.push(
        checkChannelPermissions("Decision panel permissions", decisionChannel, botMember, [
          PermissionsBitField.Flags.ViewChannel,
          PermissionsBitField.Flags.SendMessages,
          PermissionsBitField.Flags.EmbedLinks,
        ]),
      );
    }

    const logChannel = await guild.channels.fetch(config.interviewLogChannelId);
    if (!logChannel || !logChannel.isTextBased() || logChannel.isDMBased()) {
      results.push(fail("Interview log channel", "通常のサーバーテキストチャンネルを指定してください。"));
    } else {
      results.push(pass("Interview log channel", logChannel.name));
      results.push(
        checkChannelPermissions("Interview log permissions", logChannel, botMember, [
          PermissionsBitField.Flags.ViewChannel,
          PermissionsBitField.Flags.SendMessages,
          PermissionsBitField.Flags.EmbedLinks,
          PermissionsBitField.Flags.ReadMessageHistory,
        ]),
      );
    }

    const forumChannel = await guild.channels.fetch(config.scheduleForumChannelId);
    if (!forumChannel || forumChannel.type !== ChannelType.GuildForum) {
      results.push(fail("Schedule forum channel", "フォーラムチャンネルを指定してください。"));
    } else {
      results.push(pass("Schedule forum channel", forumChannel.name));
      results.push(
        checkChannelPermissions("Schedule forum permissions", forumChannel, botMember, [
          PermissionsBitField.Flags.ViewChannel,
          PermissionsBitField.Flags.SendMessages,
          PermissionsBitField.Flags.SendMessagesInThreads,
          PermissionsBitField.Flags.CreatePublicThreads,
          PermissionsBitField.Flags.ManageThreads,
          PermissionsBitField.Flags.EmbedLinks,
          PermissionsBitField.Flags.ReadMessageHistory,
        ]),
      );

      const availableTagIds = new Set(forumChannel.availableTags.map((tag) => tag.id));
      for (const [name, tagId] of [
        ["未面接", config.forumTagUninterviewedId],
        ["面接済", config.forumTagInterviewedId],
        ["合格", config.forumTagPassedId],
        ["不合格", config.forumTagRejectedId],
        ["保留", config.forumTagPendingId],
      ] as const) {
        results.push(
          availableTagIds.has(tagId)
            ? pass(`Forum tag ${name}`, tagId)
            : fail(`Forum tag ${name}`, "フォーラムチャンネル内にタグIDが見つかりません。"),
        );
      }
    }
  } finally {
    client.destroy();
  }

  for (const result of results) {
    const mark = result.ok ? "OK" : "NG";
    console.log(`[${mark}] ${result.name}: ${result.message}`);
  }

  if (results.some((result) => !result.ok)) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

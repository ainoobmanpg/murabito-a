import {
  ChannelType,
  Client,
  GatewayIntentBits,
  PermissionsBitField,
  type GuildBasedChannel,
  type GuildMember,
  type Role,
} from "discord.js";
import { loadConfig } from "./config";
import { logSafeError } from "./utils/safeLog";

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
    return fail(name, `不足しているBot権限: ${formatPermissions(missing)}`);
  }

  return pass(name);
}

export function checkPrivateChannelAccess(
  name: string,
  channel: Pick<GuildBasedChannel, "permissionsFor">,
  everyoneRole: Role,
  staffRoles: Role[],
): CheckResult[] {
  const results: CheckResult[] = [];
  const everyonePermissions = channel.permissionsFor(everyoneRole);
  if (!everyonePermissions) {
    results.push(fail(`${name}の@everyone閲覧制限`, "@everyone の権限を計算できませんでした。"));
  } else if (everyonePermissions.has(PermissionsBitField.Flags.ViewChannel)) {
    results.push(fail(`${name}の@everyone閲覧制限`, "@everyone が閲覧可能です。閲覧を拒否してください。"));
  } else {
    results.push(pass(`${name}の@everyone閲覧制限`));
  }

  for (const role of staffRoles) {
    const permissions = channel.permissionsFor(role);
    if (!permissions) {
      results.push(fail(`${name}のスタッフ閲覧権限 ${role.id}`, "スタッフロールの権限を計算できませんでした。"));
    } else if (!permissions.has(PermissionsBitField.Flags.ViewChannel)) {
      results.push(fail(`${name}のスタッフ閲覧権限 ${role.id}`, "スタッフロールが閲覧できません。"));
    } else {
      results.push(pass(`${name}のスタッフ閲覧権限 ${role.id}`, role.name));
    }
  }

  return results;
}

export async function main(): Promise<void> {
  const config = loadConfig();
  const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });
  const results: CheckResult[] = [];

  await client.login(config.discordToken);

  try {
    const guild = await client.guilds.fetch(config.guildId);
    const botMember = await guild.members.fetchMe();
    results.push(pass("サーバー", guild.name));

    await guild.roles.fetch();
    const acceptedRole = guild.roles.cache.get(config.acceptedRoleId);
    results.push(acceptedRole ? pass("合格ロール", acceptedRole.name) : fail("合格ロール", "合格ロールが見つかりません。"));
    const rejectedRole = config.rejectedRoleId ? guild.roles.cache.get(config.rejectedRoleId) : null;
    if (config.rejectedRoleId) {
      results.push(
        rejectedRole ? pass("不合格ロール", rejectedRole.name) : fail("不合格ロール", "不合格ロールが見つかりません。"),
      );
    } else {
      results.push(pass("不合格ロール", "未設定。不合格ロールへの切り替えは省略されます。"));
    }

    const staffRoles: Role[] = [];
    for (const staffRoleId of config.staffRoleIds) {
      const role = guild.roles.cache.get(staffRoleId);
      if (role) {
        staffRoles.push(role);
      }
      results.push(
        role
          ? pass(`スタッフロール ${staffRoleId}`, role.name)
          : fail(`スタッフロール ${staffRoleId}`, "スタッフロールが見つかりません。"),
      );
    }

    if (acceptedRole && botMember.roles.highest.position <= acceptedRole.position) {
      results.push(fail("ロール順", "Botの最上位ロールを合格ロールより上に置いてください。"));
    } else if (rejectedRole && botMember.roles.highest.position <= rejectedRole.position) {
      results.push(fail("ロール順", "Botの最上位ロールを不合格ロールより上に置いてください。"));
    } else {
      results.push(pass("ロール順"));
    }

    const guildMissing = [PermissionsBitField.Flags.ManageRoles].filter(
      (permission) => !botMember.permissions.has(permission),
    );
    if (guildMissing.length > 0) {
      results.push(fail("サーバー全体のBot権限", `不足しているBot権限: ${formatPermissions(guildMissing)}`));
    } else {
      results.push(pass("サーバー全体のBot権限"));
    }

    const profileChannel = await guild.channels.fetch(config.profileEntryChannelId);
    if (!profileChannel || !profileChannel.isTextBased() || profileChannel.isDMBased()) {
      results.push(fail("応募者向けチャンネル", "通常のサーバーテキストチャンネルを指定してください。"));
    } else {
      results.push(pass("応募者向けチャンネル", profileChannel.name));
      results.push(
        checkChannelPermissions("応募者向けチャンネルのBot権限", profileChannel, botMember, [
          PermissionsBitField.Flags.ViewChannel,
          PermissionsBitField.Flags.SendMessages,
          PermissionsBitField.Flags.EmbedLinks,
        ]),
      );
    }

    const decisionChannel = await guild.channels.fetch(config.decisionPanelChannelId);
    if (!decisionChannel || !decisionChannel.isTextBased() || decisionChannel.isDMBased()) {
      results.push(fail("合否操作チャンネル", "通常のサーバーテキストチャンネルを指定してください。"));
    } else {
      results.push(pass("合否操作チャンネル", decisionChannel.name));
      results.push(
        checkChannelPermissions("合否操作チャンネルのBot権限", decisionChannel, botMember, [
          PermissionsBitField.Flags.ViewChannel,
          PermissionsBitField.Flags.SendMessages,
          PermissionsBitField.Flags.EmbedLinks,
        ]),
      );
      results.push(...checkPrivateChannelAccess("合否操作チャンネル", decisionChannel, guild.roles.everyone, staffRoles));
    }

    if (config.applicationStorage === "discord") {
      const auditChannel = config.applicationAuditChannelId
        ? await guild.channels.fetch(config.applicationAuditChannelId)
        : null;
      if (!auditChannel || !auditChannel.isTextBased() || auditChannel.isDMBased()) {
        results.push(fail("応募検索監査チャンネル", "通常のサーバーテキストチャンネルを指定してください。"));
      } else {
        results.push(pass("応募検索監査チャンネル", auditChannel.name));
        results.push(
          checkChannelPermissions("応募検索監査チャンネルのBot権限", auditChannel, botMember, [
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.EmbedLinks,
            PermissionsBitField.Flags.ReadMessageHistory,
          ]),
        );
        results.push(...checkPrivateChannelAccess("応募検索監査チャンネル", auditChannel, guild.roles.everyone, staffRoles));
      }
    }

    const logChannel = await guild.channels.fetch(config.interviewLogChannelId);
    if (!logChannel || !logChannel.isTextBased() || logChannel.isDMBased()) {
      results.push(fail("面接ログチャンネル", "通常のサーバーテキストチャンネルを指定してください。"));
    } else {
      results.push(pass("面接ログチャンネル", logChannel.name));
      results.push(
        checkChannelPermissions("面接ログチャンネルのBot権限", logChannel, botMember, [
          PermissionsBitField.Flags.ViewChannel,
          PermissionsBitField.Flags.SendMessages,
          PermissionsBitField.Flags.EmbedLinks,
          PermissionsBitField.Flags.ReadMessageHistory,
        ]),
      );
      results.push(...checkPrivateChannelAccess("面接ログチャンネル", logChannel, guild.roles.everyone, staffRoles));
    }

    const forumChannel = await guild.channels.fetch(config.scheduleForumChannelId);
    if (!forumChannel || forumChannel.type !== ChannelType.GuildForum) {
      results.push(fail("スタッフ用フォーラム", "フォーラムチャンネルを指定してください。"));
    } else {
      results.push(pass("スタッフ用フォーラム", forumChannel.name));
      results.push(
        checkChannelPermissions("スタッフ用フォーラムのBot権限", forumChannel, botMember, [
          PermissionsBitField.Flags.ViewChannel,
          PermissionsBitField.Flags.SendMessages,
          PermissionsBitField.Flags.SendMessagesInThreads,
          PermissionsBitField.Flags.CreatePublicThreads,
          PermissionsBitField.Flags.ManageThreads,
          PermissionsBitField.Flags.EmbedLinks,
          PermissionsBitField.Flags.ReadMessageHistory,
        ]),
      );
      results.push(...checkPrivateChannelAccess("スタッフ用フォーラム", forumChannel, guild.roles.everyone, staffRoles));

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
            ? pass(`フォーラムタグ ${name}`, tagId)
            : fail(`フォーラムタグ ${name}`, "フォーラムチャンネル内にタグIDが見つかりません。"),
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

if (require.main === module) {
  main().catch((error) => {
    logSafeError("preflight", error);
    process.exitCode = 1;
  });
}

import {
  PermissionFlagsBits,
  SlashCommandBuilder,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from "discord.js";

const STAFF_COMMAND_DEFAULT_PERMISSIONS = PermissionFlagsBits.ManageGuild;

function staffCommandBuilder(): SlashCommandBuilder {
  return new SlashCommandBuilder()
    .setDMPermission(false)
    .setDefaultMemberPermissions(STAFF_COMMAND_DEFAULT_PERMISSIONS);
}

const productionCommandBuilders = [
  staffCommandBuilder()
    .setName("setup-profile-panel")
    .setDescription("プロフィール入力パネルを応募者向けチャンネルへ投稿します。"),
  staffCommandBuilder()
    .setName("setup-decision-panel")
    .setDescription("合否操作パネルをスタッフ向けチャンネルへ投稿します。"),
  staffCommandBuilder()
    .setName("application-find")
    .setDescription("指定ユーザーの応募履歴を確認します。")
    .addUserOption((option) =>
      option.setName("user").setDescription("確認したい応募者").setRequired(true),
    ),
  staffCommandBuilder()
    .setName("application-resync")
    .setDescription("応募フォーラムと面接ログのDiscord表示を再同期します。")
    .addUserOption((option) =>
      option.setName("user").setDescription("最新応募を再同期する応募者").setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("interview-log-link")
        .setDescription("再同期する面接ログのメッセージリンク")
        .setRequired(false),
    ),
  staffCommandBuilder()
    .setName("application-sync-status")
    .setDescription("Discord表示の未同期記録を確認します。")
    .addUserOption((option) =>
      option.setName("user").setDescription("確認したい応募者。未指定なら全体の最新50件").setRequired(false),
    ),
];

const testCommandBuilders = [
  staffCommandBuilder()
    .setName("test-reset-application")
    .setDescription("テスト用: 指定ユーザーの最新応募を面接前の状態に戻します。")
    .addUserOption((option) =>
      option.setName("user").setDescription("リセットしたい応募者").setRequired(true),
    ),
];

export function buildCommandData(options: {
  includeTestCommands?: boolean;
} = {}): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
  const builders = options.includeTestCommands
    ? [...productionCommandBuilders, ...testCommandBuilders]
    : productionCommandBuilders;

  return builders.map((command) => command.toJSON());
}

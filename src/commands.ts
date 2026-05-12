import { SlashCommandBuilder, type RESTPostAPIChatInputApplicationCommandsJSONBody } from "discord.js";

const productionCommandBuilders = [
  new SlashCommandBuilder()
    .setName("setup-profile-panel")
    .setDescription("プロフィール入力パネルを応募者向けチャンネルへ投稿します。"),
  new SlashCommandBuilder()
    .setName("setup-decision-panel")
    .setDescription("合否操作パネルをスタッフ向けチャンネルへ投稿します。"),
  new SlashCommandBuilder()
    .setName("application-find")
    .setDescription("指定ユーザーの応募履歴を確認します。")
    .addUserOption((option) =>
      option.setName("user").setDescription("確認したい応募者").setRequired(true),
    ),
];

const testCommandBuilders = [
  new SlashCommandBuilder()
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

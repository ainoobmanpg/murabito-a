import { REST, Routes } from "discord.js";
import { loadConfig } from "./config";
import { buildCommandData } from "./commands";
import { assertTestCommandsCanRegister, parseEnvBoolean } from "./runtimeGuards";
import { logSafeError } from "./utils/safeLog";

async function main(): Promise<void> {
  const config = loadConfig();
  assertTestCommandsCanRegister(config);
  const rest = new REST({ version: "10" }).setToken(config.discordToken);
  const includeTestCommands = parseEnvBoolean(process.env.REGISTER_TEST_COMMANDS);
  const commandData = buildCommandData({ includeTestCommands });

  await rest.put(Routes.applicationGuildCommands(config.clientId, config.guildId), {
    body: commandData,
  });

  console.log(
    includeTestCommands
      ? "スラッシュコマンドを登録しました。テスト用コマンドも含まれています。"
      : "スラッシュコマンドを登録しました。テスト用コマンドは含めていません。",
  );
}

main().catch((error) => {
  logSafeError("deploy_commands", error);
  process.exitCode = 1;
});

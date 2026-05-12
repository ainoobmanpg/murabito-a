import { REST, Routes } from "discord.js";
import { loadConfig } from "./config";
import { buildCommandData } from "./commands";

function parseBoolean(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === "true";
}

async function main(): Promise<void> {
  const config = loadConfig();
  const rest = new REST({ version: "10" }).setToken(config.discordToken);
  const includeTestCommands = parseBoolean(process.env.REGISTER_TEST_COMMANDS);
  const commandData = buildCommandData({ includeTestCommands });

  await rest.put(Routes.applicationGuildCommands(config.clientId, config.guildId), {
    body: commandData,
  });

  console.log(
    includeTestCommands
      ? "Slash commands deployed with test commands."
      : "Slash commands deployed without test commands.",
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

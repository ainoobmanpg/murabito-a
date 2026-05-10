import { REST, Routes } from "discord.js";
import { loadConfig } from "./config";
import { commandData } from "./commands";

async function main(): Promise<void> {
  const config = loadConfig();
  const rest = new REST({ version: "10" }).setToken(config.discordToken);

  await rest.put(Routes.applicationGuildCommands(config.clientId, config.guildId), {
    body: commandData,
  });

  console.log("Slash commands deployed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

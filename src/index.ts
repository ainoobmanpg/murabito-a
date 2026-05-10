import { loadConfig } from "./config";
import { ApplicationRepository, openDatabase } from "./db";
import { createBotClient } from "./discord/handlers";

async function main(): Promise<void> {
  const config = loadConfig();
  const db = openDatabase(config.databasePath);
  const repository = new ApplicationRepository(db);
  const client = createBotClient(config, repository);

  const shutdown = async () => {
    console.log("Shutting down...");
    client.destroy();
    repository.close();
  };

  process.once("SIGINT", () => {
    void shutdown().finally(() => process.exit(0));
  });
  process.once("SIGTERM", () => {
    void shutdown().finally(() => process.exit(0));
  });

  await client.login(config.discordToken);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

import { loadConfig } from "./config";
import { SqliteApplicationRepository, openDatabase } from "./db";
import { DiscordApplicationRepository } from "./discordStorage";
import { createBotClient } from "./discord/handlers";
import { createShutdownState, stopAcceptingAndDrain } from "./shutdown";
import { logSafeError } from "./utils/safeLog";

async function main(): Promise<void> {
  const config = loadConfig();
  const repository =
    config.applicationStorage === "sqlite"
      ? new SqliteApplicationRepository(openDatabase(config.databasePath))
      : new DiscordApplicationRepository(config);
  const shutdownState = createShutdownState();
  const client = createBotClient(config, repository, shutdownState);
  if (repository instanceof DiscordApplicationRepository) {
    repository.setClient(client);
  }

  const shutdown = async () => {
    console.log("終了処理を開始します...");
    const drained = await stopAcceptingAndDrain(shutdownState, 5000);
    if (!drained) {
      console.log("進行中の処理が残っています。DBを閉じて終了します。");
    }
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
  logSafeError("startup", error);
  process.exitCode = 1;
});

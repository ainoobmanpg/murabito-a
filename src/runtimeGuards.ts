import type { BotConfig } from "./config";

export function parseEnvBoolean(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === "true";
}

export function isProductionEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV?.trim().toLowerCase() === "production";
}

export function assertProductionSafeConfig(config: Pick<BotConfig, "isProduction" | "testAllowAllStaff" | "testSkipAcceptedRole">): void {
  if (!config.isProduction) {
    return;
  }

  const unsafeFlags = [
    config.testAllowAllStaff ? "TEST_ALLOW_ALL_STAFF=true" : null,
    config.testSkipAcceptedRole ? "TEST_SKIP_ACCEPTED_ROLE=true" : null,
  ].filter(Boolean);

  if (unsafeFlags.length > 0) {
    throw new Error(`本番環境ではテスト用設定を有効にできません: ${unsafeFlags.join(", ")}`);
  }
}

export function assertTestCommandsCanRegister(
  config: Pick<BotConfig, "isProduction">,
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (config.isProduction && parseEnvBoolean(env.REGISTER_TEST_COMMANDS)) {
    throw new Error("本番環境では REGISTER_TEST_COMMANDS=true のままスラッシュコマンドを登録できません。");
  }
}

export function canRunTestResetCommand(
  config: Pick<BotConfig, "isProduction">,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return !config.isProduction && parseEnvBoolean(env.REGISTER_TEST_COMMANDS);
}

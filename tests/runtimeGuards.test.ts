import { describe, expect, it } from "vitest";
import { assertTestCommandsCanRegister, canRunTestResetCommand, isProductionEnv } from "../src/runtimeGuards";

describe("runtimeGuards", () => {
  it("detects production from NODE_ENV", () => {
    expect(isProductionEnv({ NODE_ENV: "production" })).toBe(true);
    expect(isProductionEnv({ NODE_ENV: "test" })).toBe(false);
  });

  it("rejects test command registration in production", () => {
    expect(() =>
      assertTestCommandsCanRegister({ isProduction: true }, { REGISTER_TEST_COMMANDS: "true" }),
    ).toThrow("本番環境では REGISTER_TEST_COMMANDS=true");
  });

  it("allows test reset only outside production with registration flag enabled", () => {
    expect(canRunTestResetCommand({ isProduction: false }, { REGISTER_TEST_COMMANDS: "true" })).toBe(true);
    expect(canRunTestResetCommand({ isProduction: false }, { REGISTER_TEST_COMMANDS: "false" })).toBe(false);
    expect(canRunTestResetCommand({ isProduction: true }, { REGISTER_TEST_COMMANDS: "true" })).toBe(false);
  });
});

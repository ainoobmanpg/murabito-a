import { PermissionFlagsBits } from "discord.js";
import { describe, expect, it } from "vitest";
import { buildCommandData } from "../src/commands";

describe("buildCommandData", () => {
  it("excludes test commands by default", () => {
    const names = buildCommandData().map((command) => command.name);

    expect(names).toEqual(["setup-profile-panel", "setup-decision-panel", "application-find"]);
  });

  it("includes test commands when explicitly requested", () => {
    const names = buildCommandData({ includeTestCommands: true }).map((command) => command.name);

    expect(names).toContain("test-reset-application");
  });

  it("sets Discord-side default permissions on staff commands", () => {
    const commands = buildCommandData({ includeTestCommands: true });

    for (const command of commands) {
      expect(command.dm_permission).toBe(false);
      expect(command.default_member_permissions).toBe(PermissionFlagsBits.ManageGuild.toString());
    }
  });
});

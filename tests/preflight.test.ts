import { PermissionsBitField } from "discord.js";
import { describe, expect, it } from "vitest";
import { checkPrivateChannelAccess } from "../src/preflight";

function role(id: string, name: string) {
  return { id, name };
}

function channelWithPermissions(entries: Map<string, bigint>) {
  return {
    permissionsFor(target: { id: string }) {
      const bits = entries.get(target.id);
      return bits === undefined ? null : new PermissionsBitField(bits);
    },
  };
}

describe("checkPrivateChannelAccess", () => {
  const everyone = role("everyone", "@everyone");
  const staff = role("staff", "スタッフ");

  it("passes when everyone cannot view and staff can view", () => {
    const results = checkPrivateChannelAccess(
      "面接ログチャンネル",
      channelWithPermissions(new Map([[everyone.id, 0n], [staff.id, PermissionsBitField.Flags.ViewChannel]])) as never,
      everyone as never,
      [staff as never],
    );

    expect(results.every((result) => result.ok)).toBe(true);
  });

  it("fails when everyone can view", () => {
    const results = checkPrivateChannelAccess(
      "面接ログチャンネル",
      channelWithPermissions(
        new Map([
          [everyone.id, PermissionsBitField.Flags.ViewChannel],
          [staff.id, PermissionsBitField.Flags.ViewChannel],
        ]),
      ) as never,
      everyone as never,
      [staff as never],
    );

    expect(results.some((result) => !result.ok && result.message.includes("@everyone が閲覧可能"))).toBe(true);
  });

  it("fails when staff cannot view", () => {
    const results = checkPrivateChannelAccess(
      "面接ログチャンネル",
      channelWithPermissions(new Map([[everyone.id, 0n], [staff.id, 0n]])) as never,
      everyone as never,
      [staff as never],
    );

    expect(results.some((result) => !result.ok && result.message.includes("スタッフロールが閲覧できません"))).toBe(true);
  });
});

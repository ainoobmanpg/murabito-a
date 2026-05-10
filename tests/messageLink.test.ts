import { describe, expect, it } from "vitest";
import { buildDiscordMessageLink, parseDiscordMessageLink } from "../src/utils/messageLink";

describe("message link utilities", () => {
  it("parses a normal discord.com message link", () => {
    expect(parseDiscordMessageLink("https://discord.com/channels/111/222/333")).toEqual({
      guildId: "111",
      channelId: "222",
      messageId: "333",
    });
  });

  it("parses canary and discordapp links", () => {
    expect(parseDiscordMessageLink("https://canary.discordapp.com/channels/1/2/3")).toEqual({
      guildId: "1",
      channelId: "2",
      messageId: "3",
    });
  });

  it("rejects invalid links", () => {
    expect(parseDiscordMessageLink("https://example.com/channels/1/2/3")).toBeNull();
    expect(parseDiscordMessageLink("not-a-link")).toBeNull();
  });

  it("builds canonical message links", () => {
    expect(buildDiscordMessageLink("111", "222", "333")).toBe("https://discord.com/channels/111/222/333");
  });
});

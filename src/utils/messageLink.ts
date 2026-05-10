export interface DiscordMessageLink {
  guildId: string;
  channelId: string;
  messageId: string;
}

const MESSAGE_LINK_RE =
  /^https:\/\/(?:canary\.|ptb\.)?(?:discord\.com|discordapp\.com)\/channels\/(?<guildId>\d+)\/(?<channelId>\d+)\/(?<messageId>\d+)\/?$/;

export function parseDiscordMessageLink(link: string): DiscordMessageLink | null {
  const match = MESSAGE_LINK_RE.exec(link.trim());
  if (!match?.groups) {
    return null;
  }

  return {
    guildId: match.groups.guildId,
    channelId: match.groups.channelId,
    messageId: match.groups.messageId,
  };
}

export function buildDiscordMessageLink(guildId: string, channelId: string, messageId: string): string {
  return `https://discord.com/channels/${guildId}/${channelId}/${messageId}`;
}

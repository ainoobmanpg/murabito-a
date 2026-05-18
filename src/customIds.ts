import type { Decision } from "./types";

export const CUSTOM_IDS = {
  profileStart: "profile:start",
  profileSubmit: "profile:submit",
  interviewCreatePrefix: "interview:create:",
  interviewSubmitPrefix: "interview:submit:",
  decisionPrefix: "decision:",
  decisionSubmitPrefix: "decision:submit:",
  decisionConfirmPrefix: "decision:confirm:",
  decisionCancelPrefix: "decision:cancel:",
} as const;

export function interviewCreateId(applicationId: string): string {
  return `${CUSTOM_IDS.interviewCreatePrefix}${applicationId}`;
}

export function interviewSubmitId(applicationId: string): string {
  return `${CUSTOM_IDS.interviewSubmitPrefix}${applicationId}`;
}

export function decisionButtonId(decision: Decision): string {
  return `${CUSTOM_IDS.decisionPrefix}${decision}`;
}

export function decisionSubmitId(decision: Decision): string {
  return `${CUSTOM_IDS.decisionSubmitPrefix}${decision}`;
}

export function decisionConfirmId(nonce: string): string {
  return `${CUSTOM_IDS.decisionConfirmPrefix}${nonce}`;
}

export function decisionCancelId(nonce: string): string {
  return `${CUSTOM_IDS.decisionCancelPrefix}${nonce}`;
}

export function parseOpaqueSuffix(customId: string, prefix: string): string | null {
  if (!customId.startsWith(prefix)) {
    return null;
  }

  const value = customId.slice(prefix.length);
  return /^[0-9A-Za-z-]{1,64}$/.test(value) ? value : null;
}

import type { Decision } from "./types";

export const CUSTOM_IDS = {
  profileStart: "profile:start",
  profileSubmit: "profile:submit",
  interviewCreatePrefix: "interview:create:",
  interviewSubmitPrefix: "interview:submit:",
  decisionPrefix: "decision:",
  decisionSubmitPrefix: "decision:submit:",
} as const;

export function interviewCreateId(applicationId: number): string {
  return `${CUSTOM_IDS.interviewCreatePrefix}${applicationId}`;
}

export function interviewSubmitId(applicationId: number): string {
  return `${CUSTOM_IDS.interviewSubmitPrefix}${applicationId}`;
}

export function decisionButtonId(decision: Decision): string {
  return `${CUSTOM_IDS.decisionPrefix}${decision}`;
}

export function decisionSubmitId(decision: Decision): string {
  return `${CUSTOM_IDS.decisionSubmitPrefix}${decision}`;
}

export function parseNumericSuffix(customId: string, prefix: string): number | null {
  if (!customId.startsWith(prefix)) {
    return null;
  }

  const value = Number(customId.slice(prefix.length));
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

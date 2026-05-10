import type { Application, Recommendation } from "../types";

const RECOMMENDATION_ALIASES = new Map<string, Recommendation>([
  ["合格寄り", "合格寄り"],
  ["合格", "合格寄り"],
  ["通過", "合格寄り"],
  ["pass", "合格寄り"],
  ["passed", "合格寄り"],
  ["ok", "合格寄り"],
  ["不合格寄り", "不合格寄り"],
  ["不合格", "不合格寄り"],
  ["落選", "不合格寄り"],
  ["reject", "不合格寄り"],
  ["rejected", "不合格寄り"],
  ["ng", "不合格寄り"],
  ["保留", "保留"],
  ["pending", "保留"],
  ["hold", "保留"],
  ["要相談", "要相談"],
  ["相談", "要相談"],
  ["要確認", "要相談"],
  ["consult", "要相談"],
]);

export function isFinalApplicationStatus(status: Application["status"]): boolean {
  return status === "passed" || status === "rejected";
}

export function normalizeRequiredText(value: string): string | null {
  const normalized = value.normalize("NFKC").trim();
  return normalized.length > 0 ? normalized : null;
}

export function normalizeOptionalText(value: string | null | undefined): string | null {
  if (value == null) {
    return null;
  }

  return normalizeRequiredText(value);
}

export function normalizeAvailabilityDate(value: string): string | null {
  const normalized = value.normalize("NFKC").trim();
  if (!/^\d{8}$/.test(normalized)) {
    return null;
  }

  const year = Number(normalized.slice(0, 4));
  const month = Number(normalized.slice(4, 6));
  const day = Number(normalized.slice(6, 8));
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return normalized;
}

export function normalizeRecommendation(value: string): Recommendation | null {
  const normalized = value.normalize("NFKC").trim().toLowerCase();
  return RECOMMENDATION_ALIASES.get(normalized) ?? null;
}

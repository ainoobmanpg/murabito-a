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

const MAX_AVAILABILITY_LENGTH = 200;

function formatDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return `${String(year).padStart(4, "0")}/${String(month).padStart(2, "0")}/${String(day).padStart(2, "0")}`;
}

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

export function normalizeAvailability(value: string, baseDate = new Date()): string | null {
  const normalized = value.normalize("NFKC").trim();
  if (normalized.length === 0 || normalized.length > MAX_AVAILABILITY_LENGTH) {
    return null;
  }

  const fullDateMatch =
    normalized.match(/^(\d{4})(\d{2})(\d{2})$/) ??
    normalized.match(/^(\d{4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})$/) ??
    normalized.match(/^(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日?$/);
  if (fullDateMatch) {
    return formatDate(Number(fullDateMatch[1]), Number(fullDateMatch[2]), Number(fullDateMatch[3]));
  }

  const partialDateMatch =
    normalized.match(/^(\d{1,2})[\/.\-](\d{1,2})$/) ??
    normalized.match(/^(\d{1,2})月\s*(\d{1,2})日?$/);
  if (!partialDateMatch) {
    return normalized;
  }

  const month = Number(partialDateMatch[1]);
  const day = Number(partialDateMatch[2]);
  const currentYear = baseDate.getFullYear();
  const thisYear = formatDate(currentYear, month, day);
  if (!thisYear) {
    return null;
  }

  const today = formatDate(baseDate.getFullYear(), baseDate.getMonth() + 1, baseDate.getDate());
  return today && thisYear < today ? formatDate(currentYear + 1, month, day) : thisYear;
}

export function normalizeRecommendation(value: string): Recommendation | null {
  const normalized = value.normalize("NFKC").trim().toLowerCase();
  return RECOMMENDATION_ALIASES.get(normalized) ?? null;
}

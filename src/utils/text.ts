export function truncate(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, Math.max(0, maxLength - 1))}…`;
}

export function emptyToNull(value: string | null | undefined): string | null {
  const trimmed = value?.normalize("NFKC").trim();
  return trimmed ? trimmed : null;
}

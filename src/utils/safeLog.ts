type LogLevel = "error" | "warn";

interface SafeErrorDetails {
  type: string;
  code?: string;
}

function safeErrorDetails(error: unknown): SafeErrorDetails {
  if (error instanceof Error) {
    return { type: error.name || "Error" };
  }

  if (typeof error === "object" && error !== null) {
    const record = error as { name?: unknown; code?: unknown };
    return {
      type: typeof record.name === "string" && record.name.trim() ? record.name : "ObjectError",
      code: typeof record.code === "string" && /^[A-Z0-9_ -]{1,80}$/i.test(record.code) ? record.code : undefined,
    };
  }

  return { type: typeof error };
}

export function formatSafeError(operation: string, error: unknown): string {
  const details = safeErrorDetails(error);
  const code = details.code ? ` code=${details.code}` : "";
  return `[${operation}] failed: ${details.type}${code}`;
}

export function logSafeError(operation: string, error: unknown, level: LogLevel = "error"): void {
  console[level](formatSafeError(operation, error));
}

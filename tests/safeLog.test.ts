import { describe, expect, it } from "vitest";
import { formatSafeError } from "../src/utils/safeLog";

describe("formatSafeError", () => {
  it("does not include error messages that may contain private text", () => {
    const formatted = formatSafeError(
      "profile_submit",
      new Error("住所: 東京都 / 電話番号: 090-0000-0000 / token=secret"),
    );

    expect(formatted).toContain("profile_submit");
    expect(formatted).toContain("Error");
    expect(formatted).not.toContain("東京都");
    expect(formatted).not.toContain("090-0000-0000");
    expect(formatted).not.toContain("secret");
  });
});

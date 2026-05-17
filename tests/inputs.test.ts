import { describe, expect, it } from "vitest";
import {
  normalizeAvailability,
  normalizeOptionalText,
  normalizeRecommendation,
  normalizeRequiredText,
} from "../src/domain/inputs";

describe("input normalization", () => {
  it("rejects blank required text after normalization", () => {
    expect(normalizeRequiredText("   ")).toBeNull();
    expect(normalizeRequiredText("　　")).toBeNull();
  });

  it("normalizes full-width text", () => {
    expect(normalizeRequiredText("　Ａｌｉｃｅ　")).toBe("Alice");
    expect(normalizeOptionalText("　")).toBeNull();
  });

  it("accepts recommendation aliases", () => {
    expect(normalizeRecommendation("合格")).toBe("合格寄り");
    expect(normalizeRecommendation("不合格")).toBe("不合格寄り");
    expect(normalizeRecommendation("相談")).toBe("要相談");
    expect(normalizeRecommendation("PENDING")).toBe("保留");
  });

  it("rejects unknown recommendation values", () => {
    expect(normalizeRecommendation("maybe")).toBeNull();
  });

  it("accepts common Japanese availability date formats", () => {
    const baseDate = new Date(2026, 4, 10);

    expect(normalizeAvailability("20260510", baseDate)).toBe("2026/05/10");
    expect(normalizeAvailability("２０２６０５１０", baseDate)).toBe("2026/05/10");
    expect(normalizeAvailability("2026/9/2", baseDate)).toBe("2026/09/02");
    expect(normalizeAvailability("2026-09-02", baseDate)).toBe("2026/09/02");
    expect(normalizeAvailability("2026.9.2", baseDate)).toBe("2026/09/02");
    expect(normalizeAvailability("2026年9月2日", baseDate)).toBe("2026/09/02");
    expect(normalizeAvailability("9月2日", baseDate)).toBe("2026/09/02");
    expect(normalizeAvailability("5月1日", baseDate)).toBe("2027/05/01");
  });

  it("rejects invalid availability dates", () => {
    expect(normalizeAvailability("20260230")).toBeNull();
    expect(normalizeAvailability("20261301")).toBeNull();
    expect(normalizeAvailability("13月1日")).toBeNull();
  });

  it("accepts flexible availability text for production scheduling", () => {
    expect(normalizeAvailability("9/2 20時、9/3 21時、土日なら終日")).toBe(
      "9/2 20時、9/3 21時、土日なら終日",
    );
    expect(normalizeAvailability("来週の日曜 夜")).toBe("来週の日曜 夜");
    expect(normalizeAvailability("未定。スタッフと相談したい")).toBe("未定。スタッフと相談したい");
  });

  it("rejects overly long availability text", () => {
    expect(normalizeAvailability("あ".repeat(201))).toBeNull();
  });
});

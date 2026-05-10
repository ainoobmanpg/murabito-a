import { describe, expect, it } from "vitest";
import {
  normalizeAvailabilityDate,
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

  it("accepts valid YYYYMMDD availability dates", () => {
    expect(normalizeAvailabilityDate("20260510")).toBe("20260510");
    expect(normalizeAvailabilityDate("２０２６０５１０")).toBe("20260510");
  });

  it("rejects invalid availability dates", () => {
    expect(normalizeAvailabilityDate("2026-05-10")).toBeNull();
    expect(normalizeAvailabilityDate("20260230")).toBeNull();
    expect(normalizeAvailabilityDate("20261301")).toBeNull();
  });
});

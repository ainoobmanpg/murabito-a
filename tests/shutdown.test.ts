import { describe, expect, it } from "vitest";
import { beginInteraction, createShutdownState, endInteraction, stopAcceptingAndDrain } from "../src/shutdown";

describe("shutdown state", () => {
  it("rejects new interactions after shutdown starts and drains active work", async () => {
    const state = createShutdownState();

    expect(beginInteraction(state)).toBe(true);
    const drained = stopAcceptingAndDrain(state, 100);
    expect(beginInteraction(state)).toBe(false);
    endInteraction(state);

    await expect(drained).resolves.toBe(true);
  });
});

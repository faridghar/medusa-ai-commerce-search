import { describe, it, expect, vi } from "vitest";

describe("order subscriber", () => {
  it("should have correct config", async () => {
    const { config } = await import("./order");
    expect(config.event).toBe("order.placed");
  });
});

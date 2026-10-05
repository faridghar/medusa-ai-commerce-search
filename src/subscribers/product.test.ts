import { describe, it, expect, vi } from "vitest";

describe("product subscriber", () => {
  it("should have correct config", async () => {
    const { config } = await import("./product");
    expect(config.event).toContain("product.created");
  });
});

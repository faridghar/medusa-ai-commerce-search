import { describe, it, expect, vi } from "vitest";

vi.mock("@medusajs/framework/workflows-sdk", () => ({
  createWorkflow: vi.fn().mockImplementation((name, fn) => {
    return fn;
  }),
  createStep: vi.fn().mockImplementation((name, fn) => {
    return fn;
  }),
  WorkflowResponse: class {},
  StepResponse: class {}
}));

describe("sync-product workflow", () => {
  it("should exist", async () => {
    const { syncProductToAiSearchWorkflow } = await import("./sync-product");
    expect(syncProductToAiSearchWorkflow).toBeDefined();
  });
});

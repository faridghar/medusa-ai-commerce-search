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

describe("catalog-import workflow", () => {
  it("should exist", async () => {
    const { initialCatalogImportWorkflow } = await import("./catalog-import");
    expect(initialCatalogImportWorkflow).toBeDefined();
  });
});

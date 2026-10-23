import { describe, it, expect, vi } from "vitest";
import { Modules } from "@medusajs/framework/utils";
import { PRODUCT_GRAPH_FIELDS } from "./sync-product";

const mocks = vi.hoisted(() => ({
  stepFn: null as any,
}));

vi.mock("@medusajs/framework/workflows-sdk", () => ({
  createWorkflow: vi.fn().mockImplementation((name, fn) => {
    return (input: any) => fn(input);
  }),
  createStep: vi.fn().mockImplementation((name, fn) => {
    mocks.stepFn = fn;
    return fn;
  }),
  WorkflowResponse: class {
    result: any;
    constructor(result: any) {
      this.result = result;
    }
  },
  StepResponse: class {
    output: any;
    constructor(output: any) {
      this.output = output;
    }
  },
}));

describe("catalog-import workflow", () => {
  it("should export PRODUCT_GRAPH_FIELDS with category hierarchy and collection metadata", () => {
    expect(PRODUCT_GRAPH_FIELDS).toContain("categories.parent_category.id");
    expect(PRODUCT_GRAPH_FIELDS).toContain("categories.parent_category.name");
    expect(PRODUCT_GRAPH_FIELDS).toContain("collection.id");
    expect(PRODUCT_GRAPH_FIELDS).toContain("collection.title");
    expect(PRODUCT_GRAPH_FIELDS).toContain("collection.handle");
  });

  it("should query graph using shared PRODUCT_GRAPH_FIELDS during catalog import", async () => {
    await import("./catalog-import");

    const mockGraph = vi.fn().mockResolvedValue({
      data: [
        {
          id: "prod_1",
          title: "Product 1",
          categories: [{ id: "cat_1", name: "Cat" }],
        },
      ],
    });

    const mockUpsertDocuments = vi.fn().mockResolvedValue({});
    const mockSearchService = {
      upsertDocuments: mockUpsertDocuments,
    };

    const container = {
      resolve: vi.fn((key: string) => {
        if (key === Modules.SEARCH) return mockSearchService;
        if (key === "query") return { graph: mockGraph };
        if (key === "logger") return { info: vi.fn(), warn: vi.fn() };
        return null;
      }),
    };

    const result = await mocks.stepFn({ batchSize: 50 }, { container });

    expect(mockGraph).toHaveBeenCalledWith(
      expect.objectContaining({
        entity: "product",
        fields: PRODUCT_GRAPH_FIELDS,
        pagination: expect.objectContaining({
          take: 50,
          skip: 0,
        }),
      })
    );
    expect(mockUpsertDocuments).toHaveBeenCalledWith({
      index: "product",
      documents: [expect.objectContaining({ id: "prod_1" })],
    });
    expect(result.output).toEqual({ status: "completed", products: 1 });
  });
});

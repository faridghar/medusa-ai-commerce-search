import { describe, it, expect, vi, beforeEach } from "vitest";
import { Modules } from "@medusajs/framework/utils";
import { PRODUCT_GRAPH_FIELDS } from "./sync-product";

const mocks = vi.hoisted(() => ({
  stepFn: null as any,
  workflowRunFn: null as any,
}));

vi.mock("@medusajs/framework/workflows-sdk", () => ({
  createWorkflow: vi.fn().mockImplementation((name, fn) => {
    const wfConstructor = (container: any) => ({
      run: vi.fn(async (args?: any) => {
        if (mocks.workflowRunFn) {
          return mocks.workflowRunFn(container, args);
        }
        const res = fn(args?.input);
        return { result: res?.result ?? res };
      }),
    });
    return wfConstructor;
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
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.workflowRunFn = null;
  });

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

  describe("executeCatalogImport direct execution", () => {
    it("should paginate through products until batch has fewer than batchSize items", async () => {
      const { executeCatalogImport } = await import("./catalog-import");

      const mockGraph = vi
        .fn()
        .mockResolvedValueOnce({
          data: [{ id: "prod_1" }, { id: "prod_2" }],
        })
        .mockResolvedValueOnce({
          data: [{ id: "prod_3" }],
        });

      const mockUpsertDocuments = vi.fn().mockResolvedValue({});
      const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

      const container = {
        resolve: vi.fn((key: string) => {
          if (key === Modules.SEARCH) return { upsertDocuments: mockUpsertDocuments };
          if (key === "query") return { graph: mockGraph };
          if (key === "logger") return logger;
          return null;
        }),
      };

      const result = await executeCatalogImport(container, { batchSize: 2 });

      expect(result).toEqual({ status: "completed", products: 3 });
      expect(mockGraph).toHaveBeenCalledTimes(2);
      expect(mockGraph).toHaveBeenNthCalledWith(1, {
        entity: "product",
        fields: PRODUCT_GRAPH_FIELDS,
        pagination: { take: 2, skip: 0, order: { id: "ASC" } },
      });
      expect(mockGraph).toHaveBeenNthCalledWith(2, {
        entity: "product",
        fields: PRODUCT_GRAPH_FIELDS,
        pagination: { take: 2, skip: 2, order: { id: "ASC" } },
      });
      expect(mockUpsertDocuments).toHaveBeenCalledTimes(2);
      expect(logger.info).toHaveBeenCalledWith(
        expect.stringContaining("Bulk catalog import completed: 3 total products synced.")
      );
    });

    it("should support searchService.addDocuments when upsertDocuments is unavailable", async () => {
      const { executeCatalogImport } = await import("./catalog-import");

      const mockGraph = vi.fn().mockResolvedValue({
        data: [{ id: "prod_1" }],
      });
      const mockAddDocuments = vi.fn().mockResolvedValue({});

      const container = {
        resolve: vi.fn((key: string) => {
          if (key === Modules.SEARCH) return { addDocuments: mockAddDocuments };
          if (key === "query") return { graph: mockGraph };
          if (key === "logger") return { info: vi.fn() };
          return null;
        }),
      };

      const result = await executeCatalogImport(container, { batchSize: 10 });
      expect(result).toEqual({ status: "completed", products: 1 });
      expect(mockAddDocuments).toHaveBeenCalledWith("product", [{ id: "prod_1" }], "products");
    });

    it("should handle empty product catalog gracefully", async () => {
      const { executeCatalogImport } = await import("./catalog-import");

      const mockGraph = vi.fn().mockResolvedValue({ data: [] });
      const mockUpsertDocuments = vi.fn();

      const container = {
        resolve: vi.fn((key: string) => {
          if (key === Modules.SEARCH) return { upsertDocuments: mockUpsertDocuments };
          if (key === "query") return { graph: mockGraph };
          if (key === "logger") return { info: vi.fn() };
          return null;
        }),
      };

      const result = await executeCatalogImport(container);
      expect(result).toEqual({ status: "completed", products: 0 });
      expect(mockUpsertDocuments).not.toHaveBeenCalled();
    });

    it("should fallback to console if logger cannot be resolved", async () => {
      const { executeCatalogImport } = await import("./catalog-import");

      const consoleSpy = vi.spyOn(console, "info").mockImplementation(() => {});
      const mockGraph = vi.fn().mockResolvedValue({ data: [] });

      const container = {
        resolve: vi.fn((key: string) => {
          if (key === "logger") throw new Error("Logger not registered");
          if (key === Modules.SEARCH) return { upsertDocuments: vi.fn() };
          if (key === "query") return { graph: mockGraph };
          return null;
        }),
      };

      const result = await executeCatalogImport(container);
      expect(result).toEqual({ status: "completed", products: 0 });
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining("Starting bulk catalog import")
      );
      consoleSpy.mockRestore();
    });
  });

  describe("importCatalog CLI script & Awilix container roll-up fallback", () => {
    it("should succeed normally when workflow runs without error", async () => {
      const importCatalog = (await import("../scripts/import-catalog")).default;

      const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
      const container = {
        resolve: vi.fn((key: string) => {
          if (key === "logger") return logger;
          return null;
        }),
      };

      mocks.workflowRunFn = vi.fn().mockResolvedValue({
        result: { status: "completed", products: 42 },
      });

      const res = await importCatalog({ container } as any);
      expect(res).toEqual({ status: "completed", products: 42 });
      expect(logger.info).toHaveBeenCalledWith(
        expect.stringContaining("Bulk import completed successfully")
      );
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it("should fall back to executeCatalogImport on parentContainer[ROLL_UP_REGISTRATIONS] error", async () => {
      const importCatalog = (await import("../scripts/import-catalog")).default;

      const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
      const mockGraph = vi.fn().mockResolvedValue({
        data: [{ id: "prod_1" }],
      });
      const mockUpsertDocuments = vi.fn().mockResolvedValue({});

      const container = {
        resolve: vi.fn((key: string) => {
          if (key === "logger") return logger;
          if (key === Modules.SEARCH) return { upsertDocuments: mockUpsertDocuments };
          if (key === "query") return { graph: mockGraph };
          return null;
        }),
      };

      mocks.workflowRunFn = vi.fn().mockRejectedValue(
        new TypeError("parentContainer[ROLL_UP_REGISTRATIONS] is not a function")
      );

      const res = await importCatalog({ container } as any);

      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining(
          "Workflow execution encountered container roll-up error (parentContainer[ROLL_UP_REGISTRATIONS] is not a function). Falling back to direct executeCatalogImport execution..."
        )
      );
      expect(logger.info).toHaveBeenCalledWith(
        expect.stringContaining("Direct bulk import completed successfully")
      );
      expect(res).toEqual({ status: "completed", products: 1 });
      expect(mockUpsertDocuments).toHaveBeenCalledWith({
        index: "product",
        documents: [expect.objectContaining({ id: "prod_1" })],
      });
    });

    it("should fall back to executeCatalogImport on container scope mismatch error", async () => {
      const importCatalog = (await import("../scripts/import-catalog")).default;

      const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
      const mockGraph = vi.fn().mockResolvedValue({ data: [] });

      const container = {
        resolve: vi.fn((key: string) => {
          if (key === "logger") return logger;
          if (key === Modules.SEARCH) return { upsertDocuments: vi.fn() };
          if (key === "query") return { graph: mockGraph };
          return null;
        }),
      };

      mocks.workflowRunFn = vi.fn().mockRejectedValue(
        new Error("Awilix container scope mismatch: child container could not be initialized")
      );

      const res = await importCatalog({ container } as any);

      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining("Workflow execution encountered container roll-up error")
      );
      expect(res).toEqual({ status: "completed", products: 0 });
    });

    it("should not fall back on non-container errors and rethrow", async () => {
      const importCatalog = (await import("../scripts/import-catalog")).default;

      const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
      const container = {
        resolve: vi.fn((key: string) => {
          if (key === "logger") return logger;
          return null;
        }),
      };

      const dbError = new Error("Connection to postgres failed");
      mocks.workflowRunFn = vi.fn().mockRejectedValue(dbError);

      await expect(importCatalog({ container } as any)).rejects.toThrow("Connection to postgres failed");
      expect(logger.warn).not.toHaveBeenCalled();
      expect(logger.error).toHaveBeenCalledWith(
        expect.stringContaining("Bulk import failed: Connection to postgres failed"),
        dbError
      );
    });

    it("should rethrow if fallback execution also encounters an error", async () => {
      const importCatalog = (await import("../scripts/import-catalog")).default;

      const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
      const container = {
        resolve: vi.fn((key: string) => {
          if (key === "logger") return logger;
          if (key === "query") {
            return {
              graph: vi.fn().mockRejectedValue(new Error("Graph query failed")),
            };
          }
          if (key === Modules.SEARCH) return { upsertDocuments: vi.fn() };
          return null;
        }),
      };

      mocks.workflowRunFn = vi.fn().mockRejectedValue(
        new Error("parentContainer[ROLL_UP_REGISTRATIONS] is not a function")
      );

      await expect(importCatalog({ container } as any)).rejects.toThrow("Graph query failed");
      expect(logger.warn).toHaveBeenCalled();
      expect(logger.error).toHaveBeenCalledWith(
        expect.stringContaining("Direct bulk import fallback failed: Graph query failed"),
        expect.any(Error)
      );
    });
  });
});

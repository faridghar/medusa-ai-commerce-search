import { describe, it, expect, vi } from "vitest";
import { POST } from "./route";
import { Modules } from "@medusajs/framework/utils";

describe("POST /ai-search/search route", () => {
  it("should extract facets, facetSpecs, enableDynamicFacets, and filters from req.body and forward to search_options", async () => {
    const mockSearchResults = {
      hits: [],
      estimatedTotalHits: 0,
      attributionToken: "tok",
      facets: [{ key: "categories", values: [{ value: "Shoes", count: 10 }] }],
    };

    const mockSearchService = {
      search: vi.fn().mockResolvedValue(mockSearchResults),
    };

    const req: any = {
      scope: {
        resolve: vi.fn((key: string) => {
          if (key === Modules.SEARCH) return mockSearchService;
          return null;
        }),
      },
      body: {
        query: "shoes",
        facets: ["categories", "brands"],
        facetSpecs: [{ facetKey: { key: "brands" }, limit: 5 }],
        enableDynamicFacets: true,
        filters: { categories: ["Shoes"], price: { min: 20 } },
        visitorId: "v_123",
      },
    };

    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const res: any = { status, json };

    await POST(req, res);

    expect(mockSearchService.search).toHaveBeenCalledWith(
      expect.objectContaining({
        q: "shoes",
        search_options: expect.objectContaining({
          visitorId: "v_123",
          facets: ["categories", "brands"],
          facetSpecs: [{ facetKey: { key: "brands" }, limit: 5 }],
          enableDynamicFacets: true,
          filters: { categories: ["Shoes"], price: { min: 20 } },
        }),
      })
    );
    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith(mockSearchResults);
  });

  it("should extract facets, facetSpecs, enableDynamicFacets, and filters from req.body.options when nested", async () => {
    const mockSearchResults = {
      hits: [],
      estimatedTotalHits: 0,
      attributionToken: "tok",
      facets: [],
    };

    const mockSearchService = {
      search: vi.fn().mockResolvedValue(mockSearchResults),
    };

    const req: any = {
      scope: {
        resolve: vi.fn((key: string) => {
          if (key === Modules.SEARCH) return mockSearchService;
          return null;
        }),
      },
      body: {
        q: "jacket",
        options: {
          facets: ["materials"],
          facetSpecs: [{ facetKey: { key: "materials" } }],
          enableDynamicFacets: false,
          filters: { materials: ["Leather"] },
          visitorId: "v_456",
          take: 10,
          skip: 5,
        },
      },
    };

    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const res: any = { status, json };

    await POST(req, res);

    expect(mockSearchService.search).toHaveBeenCalledWith(
      expect.objectContaining({
        q: "jacket",
        search_options: expect.objectContaining({
          visitorId: "v_456",
          facets: ["materials"],
          facetSpecs: [{ facetKey: { key: "materials" } }],
          enableDynamicFacets: false,
          filters: { materials: ["Leather"] },
        }),
        pagination: {
          skip: 5,
          take: 10,
        },
      })
    );
    expect(status).toHaveBeenCalledWith(200);
  });

  it("should handle service errors with a 500 status", async () => {
    const mockSearchService = {
      search: vi.fn().mockRejectedValue(new Error("Retail API Error")),
    };

    const req: any = {
      scope: {
        resolve: vi.fn().mockReturnValue(mockSearchService),
      },
      body: { query: "fail" },
    };

    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const res: any = { status, json };

    await POST(req, res);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({ error: "Retail API Error" });
  });
});

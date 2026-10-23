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
        filters: expect.objectContaining({
          q: "shoes",
          categories: ["Shoes"],
          price: { min: 20 },
        }),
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
        filters: expect.objectContaining({
          q: "jacket",
          materials: ["Leather"],
        }),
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

  it("should forward filters: { q: 'socks' } alongside q: 'socks' and support pageSize", async () => {
    const mockSearchResults = {
      hits: [],
      estimatedTotalHits: 0,
      attributionToken: "tok_socks",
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
        q: "socks",
        pageSize: 15,
      },
    };

    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const res: any = { status, json };

    await POST(req, res);

    expect(mockSearchService.search).toHaveBeenCalledWith(
      expect.objectContaining({
        q: "socks",
        filters: expect.objectContaining({
          q: "socks",
        }),
        pagination: {
          skip: 0,
          take: 15,
        },
      })
    );
    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith(mockSearchResults);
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

  it("should normalize retail facets object array to facetSpecs when facetSpecs is omitted", async () => {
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
        query: "shoes",
        facets: [{ key: "categories" }, { key: "attributes.color" }],
      },
    };

    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const res: any = { status, json };

    await POST(req, res);

    expect(mockSearchService.search).toHaveBeenCalledWith(
      expect.objectContaining({
        search_options: expect.objectContaining({
          facetSpecs: [
            { facetKey: { key: "categories" } },
            { facetKey: { key: "attributes.color" } },
          ],
        }),
      })
    );
    const searchOptions = mockSearchService.search.mock.calls[0][0].search_options;
    expect(searchOptions.facets).toBeUndefined();
    expect(status).toHaveBeenCalledWith(200);
  });

  it("should normalize retail facets string array to facetSpecs when facetSpecs is omitted", async () => {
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
        query: "shoes",
        facets: ["categories", "attributes.brand"],
      },
    };

    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const res: any = { status, json };

    await POST(req, res);

    expect(mockSearchService.search).toHaveBeenCalledWith(
      expect.objectContaining({
        search_options: expect.objectContaining({
          facetSpecs: [
            { facetKey: { key: "categories" } },
            { facetKey: { key: "attributes.brand" } },
          ],
        }),
      })
    );
    const searchOptions = mockSearchService.search.mock.calls[0][0].search_options;
    expect(searchOptions.facets).toBeUndefined();
    expect(status).toHaveBeenCalledWith(200);
  });

  it("should forward orderBy, queryExpansionSpec, queryExpansionCondition, and enableQueryExpansion from body into search_options", async () => {
    const mockSearchService = {
      search: vi.fn().mockResolvedValue({ hits: [], estimatedTotalHits: 0 }),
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
        orderBy: "price desc",
        queryExpansionSpec: { condition: "AUTO" },
        queryExpansionCondition: "AUTO",
        enableQueryExpansion: true,
      },
    };

    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const res: any = { status, json };

    await POST(req, res);

    expect(mockSearchService.search).toHaveBeenCalledWith(
      expect.objectContaining({
        search_options: expect.objectContaining({
          orderBy: "price desc",
          queryExpansionSpec: { condition: "AUTO" },
          queryExpansionCondition: "AUTO",
          enableQueryExpansion: true,
        }),
      })
    );
    expect(status).toHaveBeenCalledWith(200);
  });

  it("should forward orderBy, queryExpansionSpec, queryExpansionCondition, and enableQueryExpansion from options into search_options", async () => {
    const mockSearchService = {
      search: vi.fn().mockResolvedValue({ hits: [], estimatedTotalHits: 0 }),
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
        options: {
          orderBy: "title asc",
          queryExpansionCondition: "DISABLED",
          enableQueryExpansion: true,
        },
      },
    };

    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const res: any = { status, json };

    await POST(req, res);

    expect(mockSearchService.search).toHaveBeenCalledWith(
      expect.objectContaining({
        search_options: expect.objectContaining({
          orderBy: "title asc",
          queryExpansionCondition: "DISABLED",
          enableQueryExpansion: true,
        }),
      })
    );
  });

  it("should forward pageToken and top-level offset to searchService", async () => {
    const mockSearchService = {
      search: vi.fn().mockResolvedValue({ hits: [], estimatedTotalHits: 0, nextPageToken: "token_next" }),
    };

    const req: any = {
      scope: {
        resolve: vi.fn((key: string) => {
          if (key === Modules.SEARCH) return mockSearchService;
          return null;
        }),
      },
      body: {
        query: "boots",
        pageToken: "token_abc_123",
        offset: 40,
      },
    };

    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const res: any = { status, json };

    await POST(req, res);

    expect(mockSearchService.search).toHaveBeenCalledWith(
      expect.objectContaining({
        search_options: expect.objectContaining({
          pageToken: "token_abc_123",
        }),
        pagination: expect.objectContaining({
          skip: 40,
        }),
      })
    );
    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith({ hits: [], estimatedTotalHits: 0, nextPageToken: "token_next" });
  });

  it("should support pageToken from nested options", async () => {
    const mockSearchService = {
      search: vi.fn().mockResolvedValue({ hits: [], estimatedTotalHits: 0 }),
    };

    const req: any = {
      scope: {
        resolve: vi.fn((key: string) => {
          if (key === Modules.SEARCH) return mockSearchService;
          return null;
        }),
      },
      body: {
        query: "sandals",
        options: {
          pageToken: "options_token_456",
        },
      },
    };

    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const res: any = { status, json };

    await POST(req, res);

    expect(mockSearchService.search).toHaveBeenCalledWith(
      expect.objectContaining({
        search_options: expect.objectContaining({
          pageToken: "options_token_456",
        }),
      })
    );
  });
});

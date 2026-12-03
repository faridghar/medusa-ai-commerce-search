import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import AiSearchService from "../ai-search";
import AiUserEventsService, { clearUserEventsServiceCache } from "../ai-user-events";
import AiRecommendationsService, { clearRecommendationsServiceCache } from "../ai-recommendations";

/**
 * Layer 2 — Offline Google Cloud Retail SDK Contract Suite.
 *
 * Unlike the Layer 1 unit tests (which `vi.mock("@google-cloud/retail")` away),
 * this suite instantiates the REAL `@google-cloud/retail` GAPIC clients
 * (`SearchServiceClient`, `ProductServiceClient`, `UserEventServiceClient`,
 * `PredictionServiceClient`), intercepts only the low-level gRPC channel stub
 * (`_gaxGrpc.createStub`) so zero network or ADC credential calls ever leave
 * the process, and validates every outgoing request + recorded Vertex AI Search
 * for Commerce fixture response through:
 *   1. Real `@grpc/grpc-js` method `requestSerialize` -> `requestDeserialize`
 *      binary protobuf wire round-trips (enforcing protobuf message schemas,
 *      enum values, and wrapper types like `google.protobuf.Int32Value`),
 *   2. Real `x-goog-request-params` and `x-goog-api-client` metadata headers, and
 *   3. Real `responseSerialize` -> `responseDeserialize` + `google-gax`
 *      `PageDescriptor` / unary response unwrapping.
 */

type GrpcMethodDefinition = {
  requestSerialize: (value: unknown) => Buffer;
  requestDeserialize: (bytes: Buffer) => any;
  responseSerialize: (value: unknown) => Buffer;
  responseDeserialize: (bytes: Buffer) => any;
};

interface CapturedGrpcCall<TReq = any> {
  rawRequest: TReq;
  wireDecodedRequest: any;
  wireBytesLength: number;
  routingHeader: string;
  apiClientHeader: string;
}

function loadFixture<T = any>(filename: string): T {
  const fixturePath = path.join(__dirname, "fixtures", filename);
  return JSON.parse(fs.readFileSync(fixturePath, "utf8")) as T;
}

function createGrpcError(code: number, statusName: string, details: string): Error & { code: number; details: string } {
  const err = new Error(`${code} ${statusName}: ${details}`) as Error & {
    code: number;
    details: string;
  };
  err.code = code;
  err.details = details;
  return err;
}

function attachOfflineGrpcStub(
  gapicClient: any,
  serviceName: "SearchService" | "UserEventService" | "PredictionService" | "ProductService",
  handlers: Record<
    string,
    {
      rpcMethodName: string;
      respond: (ctx: {
        attempt: number;
        rawRequest: any;
        wireDecodedRequest: any;
        encodeWireResponse: (fixture: unknown) => any;
      }) => unknown;
    }
  >
): { calls: Record<string, CapturedGrpcCall[]> } {
  const calls: Record<string, CapturedGrpcCall[]> = {};
  const attempts: Record<string, number> = {};
  const grpcServiceDef = gapicClient._protos.google.cloud.retail.v2beta[serviceName].service as Record<
    string,
    GrpcMethodDefinition
  >;

  gapicClient._gaxGrpc.createStub = async () => {
    const stub: Record<string, (...args: any[]) => void> = {};

    for (const [stubMethodName, spec] of Object.entries(handlers)) {
      calls[stubMethodName] = [];
      attempts[stubMethodName] = 0;
      const methodDef = grpcServiceDef[spec.rpcMethodName];
      if (!methodDef) {
        throw new Error(`Missing gRPC method definition ${serviceName}.${spec.rpcMethodName} in @google-cloud/retail`);
      }

      stub[stubMethodName] = (...args: any[]) => {
        const rawRequest = args[0];
        const metadata = args[1];
        const callback = args[args.length - 1] as (err: Error | null, response?: unknown) => void;

        let wireBytes: Buffer;
        let wireDecodedRequest: any;
        try {
          wireBytes = methodDef.requestSerialize(rawRequest);
          wireDecodedRequest = methodDef.requestDeserialize(wireBytes);
        } catch (serializeErr: any) {
          callback(
            createGrpcError(3, "INVALID_ARGUMENT", `Protobuf requestSerialize failed: ${serializeErr.message}`)
          );
          return;
        }

        const getHeader = (key: string): string => {
          if (metadata && typeof metadata.get === "function") {
            const vals = metadata.get(key);
            return Array.isArray(vals) && vals.length > 0 ? String(vals[0]) : "";
          }
          return "";
        };

        calls[stubMethodName].push({
          rawRequest,
          wireDecodedRequest,
          wireBytesLength: wireBytes.length,
          routingHeader: getHeader("x-goog-request-params"),
          apiClientHeader: getHeader("x-goog-api-client"),
        });

        attempts[stubMethodName] += 1;
        try {
          const responsePayload = spec.respond({
            attempt: attempts[stubMethodName],
            rawRequest,
            wireDecodedRequest,
            encodeWireResponse: (fixture: unknown) => {
              const respBytes = methodDef.responseSerialize(fixture);
              return methodDef.responseDeserialize(respBytes);
            },
          });
          callback(null, responsePayload);
        } catch (rpcErr: any) {
          callback(rpcErr);
        }
      };
    }

    return stub;
  };

  return { calls };
}

describe("Google Cloud Retail SDK Offline Contract Suite (@google-cloud/retail)", () => {
  const savedEnv: Record<string, string | undefined> = {};
  const envKeysToIsolate = [
    "GOOGLE_APPLICATION_CREDENTIALS",
    "GCP_RETAIL_KEY_PATH",
    "GCP_RETAIL_PROJECT_ID",
    "GOOGLE_CLOUD_PROJECT_ID",
  ];

  beforeEach(() => {
    for (const key of envKeysToIsolate) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    clearUserEventsServiceCache();
    clearRecommendationsServiceCache();
  });

  afterEach(() => {
    for (const key of envKeysToIsolate) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  });

  describe("SearchServiceClient contract (AiSearchService.search)", () => {
    it("serializes faceted/filtered/expanded SearchRequest over protobuf wire and parses recorded Vertex AI Search response", async () => {
      const fixture = loadFixture("search-faceted-paginated.json");
      const service = new AiSearchService(
        {},
        {
          projectId: "acme-commerce-prod",
          location: "us-central1",
          catalogId: "default_catalog",
          servingConfigs: { search: "default_search" },
        }
      );

      const searchClient = (service as any).searchClient;
      expect(searchClient._opts.servicePath).toBe("us-central1-retail.googleapis.com");
      expect(searchClient._providedCustomServicePath).toBe(true);

      const { calls } = attachOfflineGrpcStub(searchClient, "SearchService", {
        search: {
          rpcMethodName: "Search",
          respond: ({ encodeWireResponse }) => encodeWireResponse(fixture),
        },
      });

      const response = await service.search("products", "merino hoodie", {
        visitorId: "vis_contract_01",
        limit: 12,
        offset: 0,
        orderBy: "price asc",
        enableDynamicFacets: true,
        enableQueryExpansion: true,
        filters: {
          categories: ["Apparel > Outerwear > Hoodies"],
          brands: ["Nordic Loom", "Summit Works"],
          price: { min: 40, max: 250 },
          attributes: { collection: ["Winter Essentials"] },
        },
        facetSpecs: [
          { facetKey: { key: "categories" }, limit: 20 },
          {
            facetKey: {
              key: "price",
              intervals: [
                { minimum: 0, maximum: 100 },
                { minimum: 100, maximum: 250 },
              ],
            },
          },
        ],
      });

      expect(calls.search).toHaveLength(1);
      const call = calls.search[0];
      expect(call.wireBytesLength).toBeGreaterThan(0);
      expect(call.apiClientHeader).toContain("gapic/");
      expect(decodeURIComponent(call.routingHeader)).toBe(
        "placement=projects/acme-commerce-prod/locations/us-central1/catalogs/default_catalog/servingConfigs/default_search"
      );

      // Verify wire-decoded protobuf SearchRequest matches Vertex AI Search contract
      expect(call.wireDecodedRequest.placement).toBe(
        "projects/acme-commerce-prod/locations/us-central1/catalogs/default_catalog/servingConfigs/default_search"
      );
      expect(call.wireDecodedRequest.query).toBe("merino hoodie");
      expect(call.wireDecodedRequest.visitorId).toBe("vis_contract_01");
      expect(call.wireDecodedRequest.pageSize).toBe(12);
      // Trailing "asc" must be stripped so Retail API does not reject with INVALID_ARGUMENT
      expect(call.wireDecodedRequest.orderBy).toBe("price");
      expect(call.wireDecodedRequest.filter).toBe(
        '(categories: ANY("Apparel > Outerwear > Hoodies")) AND ' +
          '(brands: ANY("Nordic Loom", "Summit Works")) AND ' +
          "(price >= 40 AND price <= 250) AND " +
          '(attributes.collection: ANY("Winter Essentials"))'
      );
      expect(call.wireDecodedRequest.dynamicFacetSpec).toEqual({ mode: "ENABLED" });
      expect(call.wireDecodedRequest.queryExpansionSpec).toEqual({
        condition: "AUTO",
        pinUnexpandedResults: false,
      });
      expect(call.wireDecodedRequest.facetSpecs).toHaveLength(2);
      expect(call.wireDecodedRequest.facetSpecs[0].facetKey.key).toBe("categories");
      expect(call.wireDecodedRequest.facetSpecs[1].facetKey.intervals).toHaveLength(2);

      // Verify parsed SearchResponse normalizes int64 string counts, intervals, dynamic facets, and ID fallbacks
      expect(response.estimatedTotalHits).toBe(33);
      expect(response.attributionToken).toBe("Chd2ZXJ0ZXhfc2VhcmNoX2F0dHJfMDAx");
      expect(response.nextPageToken).toBe("CAE6GnBhZ2VfdG9rZW5fY3Vyc29yXzAwMg==");
      expect(response.hits).toHaveLength(2);
      expect(response.hits[0].id).toBe("prod_01J9MERINOHOODIE");
      expect(response.hits[0].title).toBe("Merino Wool Zip Hoodie");
      expect(response.hits[0].priceInfo.price).toBe(148);
      expect(response.hits[0].document.id).toBe("prod_01J9MERINOHOODIE");
      // Second fixture item omits top-level SearchResult.id and Product.id; must fall back to resource name suffix
      expect(response.hits[1].id).toBe("prod_01J9ALPINEPULLOVER");
      expect(response.hits[1].title).toBe("Alpine Fleece Quarter-Zip");

      expect(response.facets).toHaveLength(3);
      expect(response.facets?.[0]).toMatchObject({
        key: "categories",
        dynamicFacet: false,
        values: [
          { value: "Apparel > Outerwear > Hoodies", count: 24 },
          { value: "Apparel > Knitwear", count: 9 },
        ],
      });
      expect(response.facets?.[1]).toMatchObject({
        key: "price",
        dynamicFacet: false,
        values: [
          { interval: { minimum: 0, maximum: 100 }, count: 6, minValue: 45, maxValue: 92 },
          { interval: { minimum: 100, maximum: 250 }, count: 27, minValue: 110, maxValue: 240 },
        ],
      });
      expect(response.facets?.[2]).toMatchObject({
        key: "attributes.collection",
        dynamicFacet: true,
        values: [{ value: "Winter Essentials", count: 14 }],
      });
    });

    it("round-trips continuation pageToken into final empty page response via GAPIC PageDescriptor", async () => {
      const page1Fixture = loadFixture("search-faceted-paginated.json");
      const page2Fixture = loadFixture("search-empty-final-page.json");

      const service = new AiSearchService({}, { projectId: "acme-commerce-prod" });
      const searchClient = (service as any).searchClient;

      const { calls } = attachOfflineGrpcStub(searchClient, "SearchService", {
        search: {
          rpcMethodName: "Search",
          respond: ({ wireDecodedRequest, encodeWireResponse }) =>
            wireDecodedRequest.pageToken
              ? encodeWireResponse(page2Fixture)
              : encodeWireResponse(page1Fixture),
        },
      });

      const firstPage = await service.search("products", "merino hoodie", { limit: 2 });
      expect(firstPage.nextPageToken).toBe("CAE6GnBhZ2VfdG9rZW5fY3Vyc29yXzAwMg==");

      const secondPage = await service.search("products", "merino hoodie", {
        limit: 2,
        pageToken: firstPage.nextPageToken,
      });

      expect(calls.search).toHaveLength(2);
      expect(calls.search[1].wireDecodedRequest.pageToken).toBe("CAE6GnBhZ2VfdG9rZW5fY3Vyc29yXzAwMg==");
      expect(secondPage).toEqual({
        hits: [],
        estimatedTotalHits: 0,
        attributionToken: "Chd2ZXJ0ZXhfc2VhcmNoX2F0dHJfMDAy",
        facets: [],
        nextPageToken: "",
      });
    });

    it("falls back to empty results on PERMISSION_DENIED, UNAUTHENTICATED, and NOT_FOUND but surfaces INVALID_ARGUMENT", async () => {
      const recoverableErrors = [
        createGrpcError(7, "PERMISSION_DENIED", "Retail API has not been used in project"),
        createGrpcError(16, "UNAUTHENTICATED", "Request had invalid authentication credentials"),
        createGrpcError(5, "NOT_FOUND", "ServingConfig default_search not found"),
      ];

      for (const grpcErr of recoverableErrors) {
        const service = new AiSearchService({}, { projectId: "acme-commerce-prod" });
        attachOfflineGrpcStub((service as any).searchClient, "SearchService", {
          search: {
            rpcMethodName: "Search",
            respond: () => {
              throw grpcErr;
            },
          },
        });

        const fallback = await service.search("products", "hoodie", {});
        expect(fallback).toEqual({
          hits: [],
          estimatedTotalHits: 0,
          attributionToken: "",
          facets: [],
          nextPageToken: "",
        });
      }

      // Non-recoverable client/filter error must NOT be swallowed as empty hits
      const badFilterService = new AiSearchService({}, { projectId: "acme-commerce-prod" });
      attachOfflineGrpcStub((badFilterService as any).searchClient, "SearchService", {
        search: {
          rpcMethodName: "Search",
          respond: () => {
            throw createGrpcError(3, "INVALID_ARGUMENT", "Invalid filter syntax near 'unknownField'");
          },
        },
      });

      await expect(badFilterService.search("products", "hoodie", { filter: "bad((filter" })).rejects.toThrow(
        /INVALID_ARGUMENT/
      );
    });

    it("automatically retries transient gRPC UNAVAILABLE via GAPIC idempotent retry policy", async () => {
      const fixture = loadFixture("search-empty-final-page.json");
      const service = new AiSearchService({}, { projectId: "acme-commerce-prod" });

      const { calls } = attachOfflineGrpcStub((service as any).searchClient, "SearchService", {
        search: {
          rpcMethodName: "Search",
          respond: ({ attempt, encodeWireResponse }) => {
            if (attempt === 1) {
              throw createGrpcError(14, "UNAVAILABLE", "Socket closed transiently");
            }
            return encodeWireResponse(fixture);
          },
        },
      });

      const result = await service.search("products", "hoodie", {});
      expect(calls.search).toHaveLength(2);
      expect(result.attributionToken).toBe("Chd2ZXJ0ZXhfc2VhcmNoX2F0dHJfMDAy");
    });
  });

  describe("UserEventServiceClient contract (AiUserEventsService.writeUserEvent)", () => {
    it("coerces Medusa line-item quantities to protobuf Int32Value, normalizes orderBy, and decodes UserEvent response", async () => {
      const fixture = loadFixture("user-event-write-response.json");
      const service = new AiUserEventsService(
        {},
        {
          projectId: "acme-commerce-prod",
          location: "global",
          catalogId: "default_catalog",
        }
      );

      const { calls } = attachOfflineGrpcStub((service as any).userEventClient, "UserEventService", {
        writeUserEvent: {
          rpcMethodName: "WriteUserEvent",
          respond: ({ encodeWireResponse }) => encodeWireResponse(fixture),
        },
      });

      const response: any = await service.writeUserEvent({
        eventType: "purchase-complete",
        visitorId: "vis_9f8e7d6c5b4a",
        orderBy: "rating desc, price asc",
        productDetails: [
          { product: { id: "var_01J9MERINOHOODIE_M" }, quantity: 2 },
          { product: { id: "var_01J9ALPINEPULLOVER_L" }, quantity: { numeric: 3 } },
        ],
        purchaseTransaction: {
          id: "order_01J9CHECKOUT99",
          revenue: 572,
          tax: 45.76,
          currencyCode: "USD",
        },
        userInfo: {
          userId: "cus_01J9SHOPPER42",
        },
      });

      expect(calls.writeUserEvent).toHaveLength(1);
      const call = calls.writeUserEvent[0];
      expect(decodeURIComponent(call.routingHeader)).toBe(
        "parent=projects/acme-commerce-prod/locations/global/catalogs/default_catalog"
      );
      expect(call.wireDecodedRequest.parent).toBe(
        "projects/acme-commerce-prod/locations/global/catalogs/default_catalog"
      );
      expect(call.wireDecodedRequest.userEvent.orderBy).toBe("rating desc, price");
      expect(call.wireDecodedRequest.userEvent.productDetails).toHaveLength(2);
      expect(call.wireDecodedRequest.userEvent.productDetails[0].quantity).toEqual({ value: 2 });
      expect(call.wireDecodedRequest.userEvent.productDetails[1].quantity).toEqual({ value: 3 });

      expect(response.eventType).toBe("purchase-complete");
      expect(response.visitorId).toBe("vis_9f8e7d6c5b4a");
      expect(response.purchaseTransaction.id).toBe("order_01J9CHECKOUT99");
      expect(response.purchaseTransaction.currencyCode).toBe("USD");
      expect(response.productDetails[0].quantity).toEqual({ value: 2 });
    });

    it("propagates gRPC INVALID_ARGUMENT when Retail API rejects an invalid UserEvent", async () => {
      const service = new AiUserEventsService({}, { projectId: "acme-commerce-prod" });

      attachOfflineGrpcStub((service as any).userEventClient, "UserEventService", {
        writeUserEvent: {
          rpcMethodName: "WriteUserEvent",
          respond: () => {
            throw createGrpcError(3, "INVALID_ARGUMENT", "UserEvent.visitor_id must be specified");
          },
        },
      });

      await expect(
        service.writeUserEvent({
          eventType: "detail-page-view",
          visitorId: "",
        })
      ).rejects.toThrow(/INVALID_ARGUMENT.*visitor_id/);
    });
  });

  describe("PredictionServiceClient contract (AiRecommendationsService.getRecommendations)", () => {
    it("resolves servingConfigs alias, serializes PredictRequest over wire, and maps PredictResponse results", async () => {
      const fixture = loadFixture("predict-recommendations-response.json");
      const service = new AiRecommendationsService(
        {},
        {
          projectId: "acme-commerce-prod",
          location: "global",
          catalogId: "default_catalog",
          servingConfigs: {
            recommendations: "frequently_bought_together",
            "recently-viewed": "recently_viewed_default",
          },
        }
      );

      const { calls } = attachOfflineGrpcStub((service as any).predictionClient, "PredictionService", {
        predict: {
          rpcMethodName: "Predict",
          respond: ({ encodeWireResponse }) => encodeWireResponse(fixture),
        },
      });

      const result = await service.getRecommendations("recommendations", {
        eventType: "shopping-cart-page-view",
        visitorId: "vis_9f8e7d6c5b4a",
        productDetails: [{ product: { id: "prod_01J9MERINOHOODIE" }, quantity: { value: 1 } }],
      });

      expect(calls.predict).toHaveLength(1);
      const call = calls.predict[0];
      expect(decodeURIComponent(call.routingHeader)).toBe(
        "placement=projects/acme-commerce-prod/locations/global/catalogs/default_catalog/servingConfigs/frequently_bought_together"
      );
      expect(call.wireDecodedRequest.placement).toBe(
        "projects/acme-commerce-prod/locations/global/catalogs/default_catalog/servingConfigs/frequently_bought_together"
      );
      expect(call.wireDecodedRequest.userEvent.eventType).toBe("shopping-cart-page-view");
      expect(call.wireDecodedRequest.userEvent.visitorId).toBe("vis_9f8e7d6c5b4a");

      expect(result).toEqual({
        results: [
          { id: "prod_01J9MERINOBEANIE", product: undefined },
          { id: "prod_01J9MERINOSOCKS", product: undefined },
        ],
        attributionToken: "Chd2ZXJ0ZXhfcHJlZGljdF9hdHRyXzc3Nw==",
      });
    });

    it("handles empty PredictResponse results and propagates NOT_FOUND on unknown placement", async () => {
      const emptyService = new AiRecommendationsService({}, { projectId: "acme-commerce-prod" });
      attachOfflineGrpcStub((emptyService as any).predictionClient, "PredictionService", {
        predict: {
          rpcMethodName: "Predict",
          respond: ({ encodeWireResponse }) =>
            encodeWireResponse({
              results: [],
              attributionToken: "Chd2ZXJ0ZXhfcHJlZGljdF9lbXB0eQ==",
              missingIds: ["prod_archived_1"],
              validateOnly: false,
            }),
        },
      });

      const emptyResult = await emptyService.getRecommendations("recently_viewed_default", {
        eventType: "home-page-view",
        visitorId: "vis_fresh_visitor",
      });
      expect(emptyResult).toEqual({
        results: [],
        attributionToken: "Chd2ZXJ0ZXhfcHJlZGljdF9lbXB0eQ==",
      });

      const missingPlacementService = new AiRecommendationsService({}, { projectId: "acme-commerce-prod" });
      attachOfflineGrpcStub((missingPlacementService as any).predictionClient, "PredictionService", {
        predict: {
          rpcMethodName: "Predict",
          respond: () => {
            throw createGrpcError(5, "NOT_FOUND", "ServingConfig nonexistent_model does not exist");
          },
        },
      });

      await expect(
        missingPlacementService.getRecommendations("nonexistent_model", {
          eventType: "home-page-view",
          visitorId: "vis_fresh_visitor",
        })
      ).rejects.toThrow(/NOT_FOUND.*nonexistent_model/);
    });
  });

  describe("ProductServiceClient contract (AiSearchService.addDocuments)", () => {
    it("produces protobuf-valid UpdateProductRequest for PRIMARY and VARIANT catalog items", async () => {
      const service = new AiSearchService(
        {},
        {
          projectId: "acme-commerce-prod",
          location: "global",
          catalogId: "default_catalog",
          branchId: "0",
          updateDebounceMs: 1,
        }
      );

      const { calls } = attachOfflineGrpcStub((service as any).productClient, "ProductService", {
        updateProduct: {
          rpcMethodName: "UpdateProduct",
          respond: ({ rawRequest, encodeWireResponse }) => encodeWireResponse(rawRequest.product),
        },
      });

      await service.addDocuments(
        "products",
        [
          {
            id: "prod_01J9MERINOHOODIE",
            title: "Merino Wool Zip Hoodie",
            handle: "merino-wool-zip-hoodie",
            categories: [{ name: "Hoodies", parent_category: { name: "Apparel" } }],
            collection: { id: "col_winter", title: "Winter Essentials", handle: "winter-essentials" },
            variants: [
              {
                id: "var_01J9MERINOHOODIE_M",
                title: "Navy / M",
                inventory_quantity: 12,
                prices: [{ amount: 148, currency_code: "usd" }],
                options: [
                  { option: { title: "Color" }, value: "Navy" },
                  { option: { title: "Size" }, value: "M" },
                ],
              },
            ],
          },
        ],
        "products"
      );

      expect(calls.updateProduct).toHaveLength(2);
      const primaryWire = calls.updateProduct[0].wireDecodedRequest;
      const variantWire = calls.updateProduct[1].wireDecodedRequest;

      expect(primaryWire.allowMissing).toBe(true);
      expect(primaryWire.product.type).toBe("PRIMARY");
      expect(primaryWire.product.categories).toEqual(["Apparel > Hoodies"]);
      expect(primaryWire.product.priceInfo).toMatchObject({ price: 148, currencyCode: "USD" });

      expect(variantWire.product.type).toBe("VARIANT");
      expect(variantWire.product.primaryProductId).toBe("prod_01J9MERINOHOODIE");
      expect(variantWire.product.sizes).toEqual(["M"]);
      expect(variantWire.product.colorInfo.colorFamilies).toEqual(["Navy"]);
    });
  });
});

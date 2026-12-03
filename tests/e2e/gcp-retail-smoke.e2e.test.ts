import { describe, it, expect, beforeAll, afterAll } from "vitest";
import AiSearchService from "../../src/services/ai-search";
import AiUserEventsService from "../../src/services/ai-user-events";
import AiRecommendationsService from "../../src/services/ai-recommendations";
import { AiSearchModuleOptions } from "../../src/types";
import { GcpSmokeConfig, resolveGcpSmokeConfig, verifyGcpSmokeCredentials } from "./preflight";

/**
 * Layer 3 — Gated Live Google Cloud Retail API Smoke Suite (`npm run test:e2e:gcp`).
 *
 * Excluded from `npm test` / `vitest.config.ts` so pull-request CI stays 100%
 * offline and $0. Executes 3 minimal, low-cost live RPCs (1 Search, 1 WriteUserEvent,
 * 1 Predict) against a real Vertex AI Search for Commerce catalog on demand.
 */
describe("Google Cloud Retail API Live Smoke Suite", () => {
  let config: GcpSmokeConfig;
  let searchService: AiSearchService;
  let userEventsService: AiUserEventsService;
  let recommendationsService: AiRecommendationsService;
  const smokeVisitorId = `ci-live-smoke-${Date.now()}`;

  beforeAll(async () => {
    config = resolveGcpSmokeConfig(process.env);

    const options: AiSearchModuleOptions = {
      projectId: config.projectId,
      location: config.location,
      catalogId: config.catalogId,
      keyFilename: config.keyFilename,
      servingConfigs: {
        search: config.servingConfigId,
        recommendations: config.recommendationsServingConfigId,
      },
    };

    searchService = new AiSearchService({}, options);
    userEventsService = new AiUserEventsService({}, options);
    recommendationsService = new AiRecommendationsService({}, options);

    await verifyGcpSmokeCredentials((searchService as any).searchClient.auth, config.projectId);
  });

  afterAll(async () => {
    const clients = [
      (searchService as any)?.searchClient,
      (searchService as any)?.productClient,
      (userEventsService as any)?.userEventClient,
      (recommendationsService as any)?.predictionClient,
    ];
    await Promise.allSettled(
      clients
        .filter((client) => client && typeof client.close === "function")
        .map((client) => client.close())
    );
  });

  it("executes 1 minimal search call via SearchServiceClient", async () => {
    const response = await searchService.search("products", "smoke-check", {
      limit: 1,
      visitorId: smokeVisitorId,
    });

    expect(Array.isArray(response.hits)).toBe(true);
    expect(typeof response.estimatedTotalHits).toBe("number");
    expect(response.estimatedTotalHits).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(response.facets)).toBe(true);
    expect(
      response.attributionToken,
      `Expected non-empty attributionToken from Retail Search placement "${config.servingConfigId}" in project "${config.projectId}". ` +
        "An empty attributionToken indicates AiSearchService.search hit its PERMISSION_DENIED / UNAUTHENTICATED / NOT_FOUND fallback; " +
        "verify IAM role roles/retail.admin, Retail Data Use Terms acceptance, and GCP_SERVING_CONFIG_ID."
    ).toBeTruthy();
  });

  it("executes 1 minimal writeUserEvent call via UserEventServiceClient", async () => {
    const response: any = await userEventsService.writeUserEvent({
      eventType: "home-page-view",
      visitorId: smokeVisitorId,
      uri: "/_live-smoke-check",
    });

    expect(response).toBeDefined();
    expect(response.eventType).toBe("home-page-view");
    expect(response.visitorId).toBe(smokeVisitorId);
  });

  it("executes 1 minimal predict call via PredictionServiceClient", async () => {
    const response = await recommendationsService.getRecommendations("recommendations", {
      eventType: "home-page-view",
      visitorId: smokeVisitorId,
    });

    expect(Array.isArray(response.results)).toBe(true);
    expect(typeof response.attributionToken).toBe("string");
  });
});

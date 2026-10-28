import { PredictionServiceClient } from "@google-cloud/retail";
import { Modules } from "@medusajs/framework/utils";
import { AiSearchModuleOptions } from "../types";

const recommendationsServiceCache = new Map<string, AiRecommendationsService>();

export function getCachedRecommendationsService(options: AiSearchModuleOptions): AiRecommendationsService {
  const cacheKey = JSON.stringify({
    projectId: options.projectId,
    location: options.location,
    catalogId: options.catalogId,
    branchId: options.branchId,
    apiEndpoint: options.apiEndpoint,
    servingConfigs: options.servingConfigs,
    hasCredentials: Boolean(options.credentials),
    keyFilename: options.keyFilename,
  });
  let instance = recommendationsServiceCache.get(cacheKey);
  if (!instance) {
    instance = new AiRecommendationsService({}, options);
    recommendationsServiceCache.set(cacheKey, instance);
  }
  return instance;
}

export function clearRecommendationsServiceCache(): void {
  recommendationsServiceCache.clear();
}

export function resolveAiRecommendationsService(scopeOrContainer: any): AiRecommendationsService {
  if (scopeOrContainer && typeof scopeOrContainer.resolve === "function") {
    try {
      const resolved = scopeOrContainer.resolve("aiRecommendationsService");
      if (resolved) {
        return resolved;
      }
    } catch {
      // Fall through to Modules.SEARCH resolution
    }

    try {
      const searchService = scopeOrContainer.resolve(Modules.SEARCH);
      const searchOptions = typeof searchService?.getOptions === "function" ? searchService.getOptions() : undefined;
      if (searchOptions && typeof searchOptions === "object") {
        const fullOptions: AiSearchModuleOptions = {
          projectId: searchOptions.projectId || process.env.GCP_RETAIL_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT_ID || "demo-project",
          location: searchOptions.location || process.env.MEDUSA_AI_LOCATION || "global",
          catalogId: searchOptions.catalogId || process.env.GOOGLE_CLOUD_CATALOG_ID || "default_catalog",
          branchId: searchOptions.branchId || process.env.GOOGLE_CLOUD_BRANCH_ID || "0",
          servingConfigs: searchOptions.servingConfigs,
          credentials: searchOptions.credentials,
          keyFilename: searchOptions.keyFilename || process.env.GCP_RETAIL_KEY_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS,
          apiEndpoint: searchOptions.apiEndpoint,
        };
        return getCachedRecommendationsService(fullOptions);
      }
    } catch {
      // Fall through to env fallback
    }
  }

  const defaultOptions: AiSearchModuleOptions = {
    projectId: process.env.GCP_RETAIL_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT_ID || "demo-project",
    location: process.env.MEDUSA_AI_LOCATION || "global",
    catalogId: process.env.GOOGLE_CLOUD_CATALOG_ID || "default_catalog",
    branchId: process.env.GOOGLE_CLOUD_BRANCH_ID || "0",
    keyFilename: process.env.GCP_RETAIL_KEY_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS,
  };
  return getCachedRecommendationsService(defaultOptions);
}

export default class AiRecommendationsService {
  static identifier = "ai-recommendations";
  identifier = "ai-recommendations";
  protected options_: AiSearchModuleOptions;
  protected predictionClient: PredictionServiceClient;

  constructor(cradle: any = {}, options: AiSearchModuleOptions) {
    this.options_ = options;
    const clientOptions: any = {};
    if (options?.projectId) {
      clientOptions.projectId = options.projectId;
      clientOptions.quotaProjectId = options.projectId;
    }
    if (options.credentials) {
      clientOptions.credentials = options.credentials;
    } else if (options.keyFilename) {
      clientOptions.keyFilename = options.keyFilename;
    }
    if (options.apiEndpoint) {
      clientOptions.apiEndpoint = options.apiEndpoint;
    } else if (options.location && options.location !== "global") {
      clientOptions.apiEndpoint = `${options.location}-retail.googleapis.com`;
    }
    this.predictionClient = new PredictionServiceClient(clientOptions);
  }

  /**
   * Retrieves product recommendations based on a serving configuration and user event.
   * @param {string} servingConfigId - The ID of the serving configuration to use for recommendations (e.g., "frequently_bought_together").
   * @param {object} userEvent - The user event data to base recommendations on.
   * @returns {Promise<object>} An object containing recommendation results and an attribution token.
   */
  async getRecommendations(servingConfigId: string, userEvent: any) {
    const configName = this.options_.servingConfigs?.[servingConfigId] || servingConfigId;
    const servingConfig = `projects/${this.options_.projectId}/locations/${this.options_.location || "global"}/catalogs/${this.options_.catalogId || "default_catalog"}/servingConfigs/${configName}`;
    
    const [response]: any = await this.predictionClient.predict({
      placement: servingConfig,
      userEvent: userEvent
    });

    return {
      results: response.results?.map((r: any) => ({ id: r.id, product: r.product })) || [],
      attributionToken: response.attributionToken
    };
  }
}

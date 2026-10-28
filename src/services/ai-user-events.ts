import { UserEventServiceClient } from "@google-cloud/retail";
import { Modules } from "@medusajs/framework/utils";
import { AiSearchModuleOptions } from "../types";

const userEventsServiceCache = new Map<string, AiUserEventsService>();

function normalizeOrderBy(orderBy: string): string {
  return orderBy
    .split(",")
    .map((clause) => clause.trim().replace(/\s+asc$/i, "").trim())
    .filter((clause) => clause.length > 0)
    .join(", ");
}

export function getCachedUserEventsService(options: AiSearchModuleOptions): AiUserEventsService {
  const cacheKey = JSON.stringify({
    projectId: options.projectId,
    location: options.location,
    catalogId: options.catalogId,
    branchId: options.branchId,
    apiEndpoint: options.apiEndpoint,
    hasCredentials: Boolean(options.credentials),
    keyFilename: options.keyFilename,
  });
  let instance = userEventsServiceCache.get(cacheKey);
  if (!instance) {
    instance = new AiUserEventsService({}, options);
    userEventsServiceCache.set(cacheKey, instance);
  }
  return instance;
}

export function clearUserEventsServiceCache(): void {
  userEventsServiceCache.clear();
}

export function resolveAiUserEventsService(scopeOrContainer: any): AiUserEventsService {
  if (scopeOrContainer && typeof scopeOrContainer.resolve === "function") {
    try {
      const resolved = scopeOrContainer.resolve("aiUserEventsService");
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
        return getCachedUserEventsService(fullOptions);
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
  return getCachedUserEventsService(defaultOptions);
}

export default class AiUserEventsService {
  static identifier = "ai-user-events";
  identifier = "ai-user-events";
  protected options_: AiSearchModuleOptions;
  protected userEventClient: UserEventServiceClient;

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
    this.userEventClient = new UserEventServiceClient(clientOptions);
  }

  /**
   * Writes a user event to the Google Cloud Retail API.
   * User events are used for personalization and recommendations.
   * @param {object} userEvent - The user event object to write.
   * @returns {Promise<object>} The response from the Retail API.
   */
  async writeUserEvent(userEvent: any) {
    const parent = `projects/${this.options_.projectId}/locations/${this.options_.location || "global"}/catalogs/${this.options_.catalogId || "default_catalog"}`;
    
    // Google Cloud Retail protobuf expects Int32Value ({ value: number }) for ProductDetail.quantity
    const formattedEvent = { ...userEvent };
    if (typeof formattedEvent.orderBy === "string" && formattedEvent.orderBy.trim().length > 0) {
      const normalizedOrderBy = normalizeOrderBy(formattedEvent.orderBy);
      if (normalizedOrderBy.length > 0) {
        formattedEvent.orderBy = normalizedOrderBy;
      } else {
        delete formattedEvent.orderBy;
      }
    }
    if (Array.isArray(userEvent?.productDetails)) {
      formattedEvent.productDetails = userEvent.productDetails.map((pd: any) => {
        if (pd.quantity !== undefined && pd.quantity !== null) {
          const rawQty =
            typeof pd.quantity === "object"
              ? (pd.quantity.numeric ?? pd.quantity.value ?? pd.quantity.raw?.value ?? pd.quantity)
              : pd.quantity;
          const numQty =
            typeof rawQty === "string" && rawQty.trim() === ""
              ? NaN
              : Number(rawQty);
          if (Number.isFinite(numQty)) {
            return {
              ...pd,
              quantity: { value: numQty },
            };
          }
        }
        return pd;
      });
    }

    const [response] = await this.userEventClient.writeUserEvent({
      parent,
      userEvent: formattedEvent,
    });
    return response;
  }
}

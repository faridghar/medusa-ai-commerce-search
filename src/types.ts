export interface AiSearchModuleOptions {
  /**
   * The Google Cloud Project ID.
   */
  projectId: string;
  /**
   * The Google Cloud location for the Retail API (e.g., "global", "us-central1"). Defaults to "global".
   */
  location?: string; // default "global"
  /**
   * The ID of the catalog in Google Retail API. Defaults to "default_catalog".
   */
  catalogId?: string; // default "default_catalog"
  /**
   * The branch ID for the catalog. Defaults to "0".
   */
  branchId?: string; // default "0"
  /**
   * Custom API endpoint for the Retail API. If not provided, it's derived from `location`.
   */
  apiEndpoint?: string;
  /**
   * A map of serving config IDs for different recommendation/search placements.
   * For example: `{ search: "default_search", recommendations: "frequently_bought_together" }`
   */
  servingConfigs?: Record<string, string>;
  /**
   * Google Cloud credentials as an object. Mutually exclusive with `keyFilename`.
   */
  credentials?: {
    client_email: string;
    private_key: string;
  };
  /**
   * Path to a Google Cloud credentials file. Mutually exclusive with `credentials`.
   */
  keyFilename?: string;
  /**
   * Toggles for disabling specific product events from being processed.
   */
  eventToggles?: {
    disableProductCreated?: boolean;
    disableProductUpdated?: boolean;
    disableProductDeleted?: boolean;
  };
  /**
   * Coalesce / debounce delay in milliseconds for individual product updates.
   * Debounces bursts of updateProduct calls for the same product to respect Google Cloud Retail API's 1 update/sec limit.
   * Defaults to 1000ms.
   */
  updateDebounceMs?: number;
}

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

export interface SearchFacetValue {
  value?: string;
  count: number;
  interval?: {
    minimum?: number;
    maximum?: number;
  };
  minValue?: number;
  maxValue?: number;
}

export interface SearchFacet {
  key: string;
  values: SearchFacetValue[];
  dynamicFacet?: boolean;
}

export interface FacetSpec {
  facetKey: {
    key: string;
    intervals?: Array<{ minimum?: number; maximum?: number }>;
    restrictedValues?: string[];
    prefixes?: string[];
    contains?: string[];
    caseInsensitive?: boolean;
    orderBy?: string;
  };
  limit?: number;
  excludedFilterKeys?: string[];
}

export interface StructuredFacetFilters {
  categories?: string[];
  brands?: string[];
  sizes?: string[];
  colorFamilies?: string[];
  materials?: string[];
  patterns?: string[];
  conditions?: string[];
  price?: { min?: number; max?: number };
  attributes?: Record<string, string[] | string>;
  [key: string]: any;
}

export interface SearchResponse {
  hits: any[];
  estimatedTotalHits: number;
  attributionToken?: string;
  facets?: SearchFacet[];
  nextPageToken?: string;
}


export interface RetailTrackerOptions {
  /**
   * The base URL of your Medusa backend (e.g. 'http://localhost:9000' or 'https://api.mystore.com')
   */
  backendUrl: string;

  /**
   * The Medusa publishable API key (pk_...)
   */
  publishableKey?: string;

  /**
   * Custom function to resolve the visitorId (e.g. from cookies or localStorage).
   * If omitted, a persistent 1-year '_medusa_vid' cookie is automatically managed.
   */
  getVisitorId?: () => string | Promise<string>;

  /**
   * Custom function to resolve the authenticated customer userId (e.g. from session or auth state).
   * If omitted, the Medusa backend will resolve this automatically from the authenticated session.
   */
  getUserId?: () => string | undefined | Promise<string | undefined>;

  /**
   * Enable console debugging of emitted events.
   */
  debug?: boolean;

  /**
   * Optional custom fetch implementation (defaults to globalThis.fetch).
   */
  fetch?: typeof fetch;
}

export interface ProductDetailItem {
  productId: string;
  variantId?: string;
  quantity?: number;
  price?: number;
  currencyCode?: string;
}

export interface SearchEventInput {
  query: string;
  attributionToken?: string;
  pageCategories?: string[];
  filter?: string;
  orderBy?: string;
  offset?: number;
  productDetails?: Array<{ product: { id: string }; quantity?: number }>;
  products?: Array<{ id: string; quantity?: number } | string>;
  uri?: string;
}

export interface DetailPageViewEventInput {
  productId: string;
  variantId?: string;
  uri?: string;
}

export interface AddToCartEventInput {
  productId: string;
  variantId?: string;
  quantity?: number;
  price?: number;
  currencyCode?: string;
  cartId?: string;
  uri?: string;
}

export interface RemoveFromCartEventInput {
  productId: string;
  variantId?: string;
  quantity?: number;
  cartId?: string;
}

export interface CategoryPageViewEventInput {
  category: string | string[];
  filter?: string;
  uri?: string;
}

export interface HomePageViewEventInput {
  uri?: string;
}

export interface ShoppingCartPageViewEventInput {
  cartId?: string;
  items?: ProductDetailItem[];
  uri?: string;
}

export interface PurchaseCompleteEventInput {
  orderId: string;
  revenue: number;
  currencyCode: string;
  tax?: number;
  cost?: number;
  items: ProductDetailItem[];
}

export interface GoogleRetailUserEvent {
  eventType:
    | "search"
    | "detail-page-view"
    | "add-to-cart"
    | "remove-from-cart"
    | "category-page-view"
    | "home-page-view"
    | "shopping-cart-page-view"
    | "purchase-complete";
  visitorId: string;
  userInfo?: {
    userId?: string;
    ipAddress?: string;
    userAgent?: string;
  };
  attributionToken?: string;
  searchQuery?: string;
  pageCategories?: string[];
  productDetails?: Array<{
    product: {
      id: string;
    };
    quantity?: number;
  }>;
  cartId?: string;
  purchaseTransaction?: {
    id: string;
    revenue: number;
    tax?: number;
    cost?: number;
    currencyCode: string;
  };
  filter?: string;
  orderBy?: string;
  offset?: number;
  uri?: string;
  referrerUri?: string;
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


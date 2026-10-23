import {
  RetailTrackerOptions,
  GoogleRetailUserEvent,
  SearchEventInput,
  DetailPageViewEventInput,
  AddToCartEventInput,
  RemoveFromCartEventInput,
  CategoryPageViewEventInput,
  HomePageViewEventInput,
  ShoppingCartPageViewEventInput,
  PurchaseCompleteEventInput,
} from "./types";
import { getBrowserVisitorId } from "./visitor";

export class RetailTracker {
  private options: RetailTrackerOptions;
  private fetchFn: typeof fetch;

  constructor(options: RetailTrackerOptions) {
    if (!options.backendUrl) {
      throw new Error("RetailTracker requires 'backendUrl' in options.");
    }
    this.options = options;
    this.fetchFn = options.fetch || globalThis.fetch.bind(globalThis);
  }

  /**
   * Dispatches a search query event to Google AI Search.
   * Only search events receive the attributionToken.
   */
  async search(input: SearchEventInput): Promise<any> {
    let productDetails = input.productDetails;
    if (!productDetails && input.products) {
      productDetails = input.products.map((item) => {
        if (typeof item === "string") {
          return { product: { id: item } };
        }
        return {
          product: { id: item.id },
          ...(item.quantity !== undefined ? { quantity: item.quantity } : {}),
        };
      });
    }

    return this.emit({
      eventType: "search",
      searchQuery: input.query,
      attributionToken: input.attributionToken,
      pageCategories: input.pageCategories,
      filter: input.filter,
      orderBy: input.orderBy,
      offset: input.offset,
      ...(productDetails ? { productDetails } : {}),
      uri: input.uri,
    });
  }

  /**
   * Dispatches a product detail page (PDP) view event.
   */
  async detailPageView(input: DetailPageViewEventInput): Promise<any> {
    return this.emit({
      eventType: "detail-page-view",
      productDetails: [{ product: { id: input.productId } }],
      uri: input.uri,
    });
  }

  /**
   * Dispatches an add-to-cart event.
   */
  async addToCart(input: AddToCartEventInput): Promise<any> {
    return this.emit({
      eventType: "add-to-cart",
      productDetails: [
        {
          product: { id: input.variantId || input.productId },
          quantity: input.quantity || 1,
        },
      ],
      cartId: input.cartId,
      uri: input.uri,
    });
  }

  /**
   * Dispatches a remove-from-cart event.
   */
  async removeFromCart(input: RemoveFromCartEventInput): Promise<any> {
    return this.emit({
      eventType: "remove-from-cart",
      productDetails: [
        {
          product: { id: input.variantId || input.productId },
          quantity: input.quantity || 1,
        },
      ],
      cartId: input.cartId,
    });
  }

  /**
   * Dispatches a category or collection page view event.
   */
  async categoryPageView(input: CategoryPageViewEventInput): Promise<any> {
    const categories = Array.isArray(input.category)
      ? input.category
      : [input.category];

    return this.emit({
      eventType: "category-page-view",
      pageCategories: categories,
      filter: input.filter,
      uri: input.uri,
    });
  }

  /**
   * Dispatches a homepage view event.
   */
  async homePageView(input?: HomePageViewEventInput): Promise<any> {
    return this.emit({
      eventType: "home-page-view",
      uri: input?.uri,
    });
  }

  /**
   * Dispatches a shopping cart page or drawer view event.
   */
  async shoppingCartPageView(input: ShoppingCartPageViewEventInput): Promise<any> {
    const productDetails = input.items?.map((item) => ({
      product: { id: item.productId },
      quantity: item.quantity || 1,
    }));

    return this.emit({
      eventType: "shopping-cart-page-view",
      cartId: input.cartId,
      productDetails,
      uri: input.uri,
    });
  }

  /**
   * Dispatches a purchase complete event.
   */
  async purchaseComplete(input: PurchaseCompleteEventInput): Promise<any> {
    const productDetails = input.items.map((item) => ({
      product: { id: item.productId },
      quantity: item.quantity || 1,
    }));

    return this.emit({
      eventType: "purchase-complete",
      purchaseTransaction: {
        id: input.orderId,
        revenue: input.revenue,
        currencyCode: input.currencyCode,
        tax: input.tax,
        cost: input.cost,
      },
      productDetails,
    });
  }

  /**
   * Low-level method to enrich and send a user event to the Medusa backend.
   */
  async emit(event: Omit<GoogleRetailUserEvent, "visitorId"> & { visitorId?: string }): Promise<any> {
    try {
      const visitorId =
        event.visitorId ||
        (await this.options.getVisitorId?.()) ||
        getBrowserVisitorId();

      const resolvedUserId = await this.options.getUserId?.();
      const userInfo = resolvedUserId
        ? { userId: resolvedUserId }
        : event.userInfo;

      const uri =
        event.uri ||
        (typeof window !== "undefined" ? window.location.pathname : undefined);

      const referrerUri =
        event.referrerUri ||
        (typeof document !== "undefined" && document.referrer
          ? document.referrer
          : undefined);

      const payload: GoogleRetailUserEvent = {
        ...event,
        visitorId,
        userInfo,
        uri,
        referrerUri,
      };

      if (this.options.debug) {
        console.log("[RetailTracker] Emitting event:", payload);
      }

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };

      if (this.options.publishableKey) {
        headers["x-publishable-api-key"] = this.options.publishableKey;
      }

      const baseUrl = this.options.backendUrl.replace(/\/$/, "");
      const res = await this.fetchFn(`${baseUrl}/store/ai-search/events`, {
        method: "POST",
        headers,
        body: JSON.stringify({ userEvent: payload }),
        credentials: "include",
      });

      if (!res.ok) {
        const errorText = await res.text().catch(() => "");
        if (this.options.debug) {
          console.warn(
            `[RetailTracker] Server responded with status ${res.status}:`,
            errorText
          );
        }
        return null;
      }

      return await res.json().catch(() => ({ success: true }));
    } catch (err) {
      if (this.options.debug) {
        console.warn("[RetailTracker] Failed to emit user event:", err);
      }
      return null;
    }
  }
}

/**
 * Creates and returns a new RetailTracker instance.
 */
export function createRetailTracker(options: RetailTrackerOptions): RetailTracker {
  return new RetailTracker(options);
}

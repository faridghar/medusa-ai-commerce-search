import { describe, it, expect, vi, beforeEach } from "vitest";
import { createRetailTracker } from "./tracker";

describe("RetailTracker Client", () => {
  let mockFetch: any;

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ eventTime: { seconds: "12345" } }),
    });
  });

  it("emits search event with query, attributionToken and visitorId", async () => {
    const tracker = createRetailTracker({
      backendUrl: "http://localhost:9000",
      publishableKey: "pk_test",
      getVisitorId: () => "test-visitor-123",
      fetch: mockFetch,
    });

    await tracker.search({
      query: "merino hoodie",
      attributionToken: "token-abc-123",
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, options] = mockFetch.mock.calls[0];
    expect(url).toBe("http://localhost:9000/store/ai-search/events");
    expect(options.headers["x-publishable-api-key"]).toBe("pk_test");

    const body = JSON.parse(options.body);
    expect(body.userEvent.eventType).toBe("search");
    expect(body.userEvent.searchQuery).toBe("merino hoodie");
    expect(body.userEvent.attributionToken).toBe("token-abc-123");
    expect(body.userEvent.visitorId).toBe("test-visitor-123");
  });

  it("emits search event with normalized products array and uri", async () => {
    const tracker = createRetailTracker({
      backendUrl: "http://localhost:9000",
      getVisitorId: () => "test-visitor-123",
      fetch: mockFetch,
    });

    await tracker.search({
      query: "wool jacket",
      products: [
        "prod_string_id",
        { id: "prod_obj_1", quantity: 2 },
        { id: "prod_obj_2" },
      ],
      uri: "/search?q=wool+jacket",
    });

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.userEvent.eventType).toBe("search");
    expect(body.userEvent.searchQuery).toBe("wool jacket");
    expect(body.userEvent.uri).toBe("/search?q=wool+jacket");
    expect(body.userEvent.productDetails).toEqual([
      { product: { id: "prod_string_id" } },
      { product: { id: "prod_obj_1" }, quantity: 2 },
      { product: { id: "prod_obj_2" } },
    ]);
  });

  it("emits search event with direct productDetails and uri", async () => {
    const tracker = createRetailTracker({
      backendUrl: "http://localhost:9000",
      getVisitorId: () => "test-visitor-123",
      fetch: mockFetch,
    });

    await tracker.search({
      query: "sneakers",
      productDetails: [
        { product: { id: "prod_snk" }, quantity: 1 },
      ],
      uri: "/search?q=sneakers",
    });

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.userEvent.eventType).toBe("search");
    expect(body.userEvent.searchQuery).toBe("sneakers");
    expect(body.userEvent.uri).toBe("/search?q=sneakers");
    expect(body.userEvent.productDetails).toEqual([
      { product: { id: "prod_snk" }, quantity: 1 },
    ]);
  });

  it("emits detailPageView without attributionToken", async () => {
    const tracker = createRetailTracker({
      backendUrl: "http://localhost:9000",
      getVisitorId: () => "test-visitor-123",
      fetch: mockFetch,
    });

    await tracker.detailPageView({
      productId: "prod_sweatshirt_1",
    });

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.userEvent.eventType).toBe("detail-page-view");
    expect(body.userEvent.productDetails).toEqual([
      { product: { id: "prod_sweatshirt_1" } },
    ]);
    expect(body.userEvent.attributionToken).toBeUndefined();
    expect(body.userEvent.visitorId).toBe("test-visitor-123");
  });

  it("emits addToCart with product and cart details", async () => {
    const tracker = createRetailTracker({
      backendUrl: "http://localhost:9000",
      getVisitorId: () => "test-visitor-123",
      fetch: mockFetch,
    });

    await tracker.addToCart({
      productId: "prod_1",
      quantity: 2,
      cartId: "cart_999",
    });

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.userEvent.eventType).toBe("add-to-cart");
    expect(body.userEvent.cartId).toBe("cart_999");
    expect(body.userEvent.productDetails).toEqual([
      { product: { id: "prod_1" }, quantity: 2 },
    ]);
  });

  it("emits removeFromCart with product and cart details", async () => {
    const tracker = createRetailTracker({
      backendUrl: "http://localhost:9000",
      getVisitorId: () => "test-visitor-123",
      fetch: mockFetch,
    });

    await tracker.removeFromCart({
      productId: "prod_1",
      quantity: 1,
      cartId: "cart_999",
    });

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.userEvent.eventType).toBe("remove-from-cart");
    expect(body.userEvent.cartId).toBe("cart_999");
    expect(body.userEvent.productDetails).toEqual([
      { product: { id: "prod_1" }, quantity: 1 },
    ]);
  });

  it("emits categoryPageView with normalized pageCategories array", async () => {
    const tracker = createRetailTracker({
      backendUrl: "http://localhost:9000",
      getVisitorId: () => "test-visitor-123",
      fetch: mockFetch,
    });

    await tracker.categoryPageView({
      category: "Apparel > Hoodies",
    });

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.userEvent.eventType).toBe("category-page-view");
    expect(body.userEvent.pageCategories).toEqual(["Apparel > Hoodies"]);
  });

  it("emits homePageView without pageCategories", async () => {
    const tracker = createRetailTracker({
      backendUrl: "http://localhost:9000",
      getVisitorId: () => "test-visitor-123",
      fetch: mockFetch,
    });

    await tracker.homePageView();

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.userEvent.eventType).toBe("home-page-view");
    expect(body.userEvent.pageCategories).toBeUndefined();
  });

  it("emits shoppingCartPageView with items array", async () => {
    const tracker = createRetailTracker({
      backendUrl: "http://localhost:9000",
      getVisitorId: () => "test-visitor-123",
      fetch: mockFetch,
    });

    await tracker.shoppingCartPageView({
      cartId: "cart_123",
      items: [
        { productId: "prod_1", quantity: 1 },
        { productId: "prod_2", quantity: 3 },
      ],
    });

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.userEvent.eventType).toBe("shopping-cart-page-view");
    expect(body.userEvent.cartId).toBe("cart_123");
    expect(body.userEvent.productDetails).toEqual([
      { product: { id: "prod_1" }, quantity: 1 },
      { product: { id: "prod_2" }, quantity: 3 },
    ]);
  });

  it("emits purchaseComplete with transaction details and line items", async () => {
    const tracker = createRetailTracker({
      backendUrl: "http://localhost:9000",
      getVisitorId: () => "test-visitor-123",
      getUserId: () => "cus_customer_77",
      fetch: mockFetch,
    });

    await tracker.purchaseComplete({
      orderId: "order_abc",
      revenue: 145.5,
      currencyCode: "EUR",
      items: [{ productId: "prod_1", quantity: 2 }],
    });

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.userEvent.eventType).toBe("purchase-complete");
    expect(body.userEvent.userInfo).toEqual({ userId: "cus_customer_77" });
    expect(body.userEvent.purchaseTransaction).toEqual({
      id: "order_abc",
      revenue: 145.5,
      currencyCode: "EUR",
      tax: undefined,
      cost: undefined,
    });
    expect(body.userEvent.productDetails).toEqual([
      { product: { id: "prod_1" }, quantity: 2 },
    ]);
  });
});

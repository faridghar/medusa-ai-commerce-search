import { describe, it, expect, vi, beforeEach } from "vitest";
import { createRetailTracker } from "../tracker";

describe("RetailTracker Client - variantId Support in Cart Events", () => {
  let mockFetch: any;

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ eventTime: { seconds: "12345" } }),
    });
  });

  describe("addToCart", () => {
    it("should prefer variantId over productId in productDetails when variantId is provided", async () => {
      const tracker = createRetailTracker({
        backendUrl: "http://localhost:9000",
        getVisitorId: () => "test-visitor-1",
        fetch: mockFetch,
      });

      await tracker.addToCart({
        productId: "prod_parent",
        variantId: "variant_child",
        quantity: 2,
        cartId: "cart_1",
      });

      expect(mockFetch).toHaveBeenCalledTimes(1);
      const body = JSON.parse(mockFetch.mock.calls[0][1].body);
      expect(body.userEvent.eventType).toBe("add-to-cart");
      expect(body.userEvent.productDetails).toEqual([
        {
          product: { id: "variant_child" },
          quantity: 2,
        },
      ]);
    });

    it("should fall back to productId in productDetails when variantId is omitted", async () => {
      const tracker = createRetailTracker({
        backendUrl: "http://localhost:9000",
        getVisitorId: () => "test-visitor-1",
        fetch: mockFetch,
      });

      await tracker.addToCart({
        productId: "prod_parent_only",
        quantity: 1,
      });

      const body = JSON.parse(mockFetch.mock.calls[0][1].body);
      expect(body.userEvent.productDetails).toEqual([
        {
          product: { id: "prod_parent_only" },
          quantity: 1,
        },
      ]);
    });
  });

  describe("removeFromCart", () => {
    it("should prefer variantId over productId in productDetails when variantId is provided", async () => {
      const tracker = createRetailTracker({
        backendUrl: "http://localhost:9000",
        getVisitorId: () => "test-visitor-2",
        fetch: mockFetch,
      });

      await tracker.removeFromCart({
        productId: "prod_parent_2",
        variantId: "variant_child_2",
        quantity: 1,
        cartId: "cart_2",
      });

      expect(mockFetch).toHaveBeenCalledTimes(1);
      const body = JSON.parse(mockFetch.mock.calls[0][1].body);
      expect(body.userEvent.eventType).toBe("remove-from-cart");
      expect(body.userEvent.productDetails).toEqual([
        {
          product: { id: "variant_child_2" },
          quantity: 1,
        },
      ]);
    });

    it("should fall back to productId in productDetails when variantId is omitted", async () => {
      const tracker = createRetailTracker({
        backendUrl: "http://localhost:9000",
        getVisitorId: () => "test-visitor-2",
        fetch: mockFetch,
      });

      await tracker.removeFromCart({
        productId: "prod_parent_only_2",
        quantity: 1,
      });

      const body = JSON.parse(mockFetch.mock.calls[0][1].body);
      expect(body.userEvent.productDetails).toEqual([
        {
          product: { id: "prod_parent_only_2" },
          quantity: 1,
        },
      ]);
    });
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import AiUserEventsService, { clearUserEventsServiceCache } from "../ai-user-events";
import orderPlacedHandler from "../../subscribers/order";

const mockGrpcWriteUserEvent = vi.fn().mockResolvedValue([{ success: true }]);
vi.mock("@google-cloud/retail", () => {
  class MockUserEventClient {
    writeUserEvent = mockGrpcWriteUserEvent;
  }
  return {
    UserEventServiceClient: MockUserEventClient,
  };
});

describe("AiUserEventsService & Order Subscriber - Quantity Coercion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearUserEventsServiceCache();
  });

  describe("AiUserEventsService.writeUserEvent", () => {
    it("should coerce number quantity into { value: number }", async () => {
      const service = new AiUserEventsService({}, { projectId: "test-project" });
      await service.writeUserEvent({
        eventType: "detail-page-view",
        productDetails: [{ product: { id: "p1" }, quantity: 3 }],
      });

      expect(mockGrpcWriteUserEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          userEvent: expect.objectContaining({
            productDetails: [{ product: { id: "p1" }, quantity: { value: 3 } }],
          }),
        })
      );
    });

    it("should coerce numeric string quantity into { value: number }", async () => {
      const service = new AiUserEventsService({}, { projectId: "test-project" });
      await service.writeUserEvent({
        eventType: "detail-page-view",
        productDetails: [{ product: { id: "p1" }, quantity: "4" as any }],
      });

      expect(mockGrpcWriteUserEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          userEvent: expect.objectContaining({
            productDetails: [{ product: { id: "p1" }, quantity: { value: 4 } }],
          }),
        })
      );
    });

    it("should coerce object quantity with value { value: 5 } into { value: 5 }", async () => {
      const service = new AiUserEventsService({}, { projectId: "test-project" });
      await service.writeUserEvent({
        eventType: "add-to-cart",
        productDetails: [{ product: { id: "p1" }, quantity: { value: 5 } as any }],
      });

      expect(mockGrpcWriteUserEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          userEvent: expect.objectContaining({
            productDetails: [{ product: { id: "p1" }, quantity: { value: 5 } }],
          }),
        })
      );
    });

    it("should coerce object quantity with string value { value: '6' } into { value: 6 }", async () => {
      const service = new AiUserEventsService({}, { projectId: "test-project" });
      await service.writeUserEvent({
        eventType: "add-to-cart",
        productDetails: [{ product: { id: "p1" }, quantity: { value: "6" } as any }],
      });

      expect(mockGrpcWriteUserEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          userEvent: expect.objectContaining({
            productDetails: [{ product: { id: "p1" }, quantity: { value: 6 } }],
          }),
        })
      );
    });

    it("should coerce BigNumber object quantities ({ numeric } and { raw: { value } }) into { value: number }", async () => {
      const service = new AiUserEventsService({}, { projectId: "test-project" });
      await service.writeUserEvent({
        eventType: "purchase-complete",
        productDetails: [
          { product: { id: "p1" }, quantity: { numeric: 5 } as any },
          { product: { id: "p2" }, quantity: { raw: { value: "7" } } as any },
        ],
      });

      expect(mockGrpcWriteUserEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          userEvent: expect.objectContaining({
            productDetails: [
              { product: { id: "p1" }, quantity: { value: 5 } },
              { product: { id: "p2" }, quantity: { value: 7 } },
            ],
          }),
        })
      );
    });

    it("should reject blank strings and non-finite object values instead of coercing to 0 or NaN", async () => {
      const service = new AiUserEventsService({}, { projectId: "test-project" });
      await service.writeUserEvent({
        eventType: "add-to-cart",
        productDetails: [
          { product: { id: "p1" }, quantity: "" as any },
          { product: { id: "p2" }, quantity: "   " as any },
          { product: { id: "p3" }, quantity: { value: "invalid" } as any },
        ],
      });

      expect(mockGrpcWriteUserEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          userEvent: expect.objectContaining({
            productDetails: [
              { product: { id: "p1" }, quantity: "" },
              { product: { id: "p2" }, quantity: "   " },
              { product: { id: "p3" }, quantity: { value: "invalid" } },
            ],
          }),
        })
      );
    });

    it("should leave undefined or null quantity untouched", async () => {
      const service = new AiUserEventsService({}, { projectId: "test-project" });
      await service.writeUserEvent({
        eventType: "detail-page-view",
        productDetails: [{ product: { id: "p1" } }],
      });

      expect(mockGrpcWriteUserEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          userEvent: expect.objectContaining({
            productDetails: [{ product: { id: "p1" } }],
          }),
        })
      );
    });

    it("should normalize ascending orderBy clauses in writeUserEvent", async () => {
      const service = new AiUserEventsService({}, { projectId: "test-project" });

      await service.writeUserEvent({
        eventType: "search",
        searchQuery: "shoes",
        orderBy: "price asc",
      });
      expect(mockGrpcWriteUserEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          userEvent: expect.objectContaining({
            orderBy: "price",
          }),
        })
      );

      mockGrpcWriteUserEvent.mockClear();
      await service.writeUserEvent({
        eventType: "search",
        searchQuery: "shoes",
        orderBy: "rating desc, price asc",
      });
      expect(mockGrpcWriteUserEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          userEvent: expect.objectContaining({
            orderBy: "rating desc, price",
          }),
        })
      );

      mockGrpcWriteUserEvent.mockClear();
      await service.writeUserEvent({
        eventType: "search",
        searchQuery: "shoes",
        orderBy: "price desc",
      });
      expect(mockGrpcWriteUserEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          userEvent: expect.objectContaining({
            orderBy: "price desc",
          }),
        })
      );

      mockGrpcWriteUserEvent.mockClear();
      await service.writeUserEvent({
        eventType: "search",
        searchQuery: "shoes",
        orderBy: "price",
      });
      expect(mockGrpcWriteUserEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          userEvent: expect.objectContaining({
            orderBy: "price",
          }),
        })
      );
    });
  });

  describe("orderPlacedSubscriber line-item quantity handling", () => {
    it("should correctly coerce various line-item quantity formats (numbers, numeric strings, BigNumber objects)", async () => {
      const mockWriteUserEvent = vi.fn().mockResolvedValue({ success: true });
      const mockUserEventsService = { writeUserEvent: mockWriteUserEvent };

      const mockGraph = vi.fn().mockResolvedValue({
        data: [
          {
            id: "order_qty_test",
            customer_id: "cus_123",
            email: "test@example.com",
            total: 200,
            currency_code: "usd",
            items: [
              {
                id: "item_num",
                variant_id: "var_1",
                quantity: 2,
              },
              {
                id: "item_str",
                variant_id: "var_2",
                quantity: "3",
              },
              {
                id: "item_bignum_numeric",
                variant_id: "var_3",
                quantity: { numeric: 5 },
              },
              {
                id: "item_bignum_value",
                variant_id: "var_4",
                quantity: { value: "4" },
              },
              {
                id: "item_bignum_raw",
                variant_id: "var_7",
                quantity: { raw: { value: "8" } },
              },
              {
                id: "item_zero",
                variant_id: "var_5",
                quantity: 0,
              },
              {
                id: "item_undefined",
                variant_id: "var_6",
              },
            ],
          },
        ],
      });

      const container = {
        resolve: vi.fn((key) => {
          if (key === "aiUserEventsService") return mockUserEventsService;
          if (key === "query") return { graph: mockGraph };
          throw new Error(`Unexpected resolve key: ${key}`);
        }),
      };

      await orderPlacedHandler({
        event: { data: { id: "order_qty_test" } },
        container: container as any,
      } as any);

      expect(mockWriteUserEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: "purchase-complete",
          productDetails: [
            { product: { id: "var_1" }, quantity: 2 },
            { product: { id: "var_2" }, quantity: 3 },
            { product: { id: "var_3" }, quantity: 5 },
            { product: { id: "var_4" }, quantity: 4 },
            { product: { id: "var_7" }, quantity: 8 },
            { product: { id: "var_5" }, quantity: 1 }, // 0 falls back to 1
            { product: { id: "var_6" }, quantity: 1 }, // undefined falls back to 1
          ],
        })
      );
    });
  });
});

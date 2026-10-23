import { describe, it, expect, vi, beforeEach } from "vitest";
import orderPlacedHandler, { config } from "./order";
import { Modules } from "@medusajs/framework/utils";
import { clearUserEventsServiceCache } from "../services/ai-user-events";

const mockGrpcWriteUserEvent = vi.fn().mockResolvedValue([{ success: true }]);
vi.mock("@google-cloud/retail", () => {
  class MockUserEventClient {
    writeUserEvent = mockGrpcWriteUserEvent;
  }
  return {
    UserEventServiceClient: MockUserEventClient,
  };
});

describe("order subscriber", () => {
  beforeEach(() => {
    clearUserEventsServiceCache();
  });

  it("should have correct config", () => {
    expect(config.event).toBe("order.placed");
  });

  it("should query graph with required fields, prefer metadata.visitor_id, include userInfo and productDetails", async () => {
    const mockWriteUserEvent = vi.fn().mockResolvedValue({ success: true });
    const mockUserEventsService = { writeUserEvent: mockWriteUserEvent };
    const mockGraph = vi.fn().mockResolvedValue({
      data: [
        {
          id: "order_123",
          customer_id: "cus_456",
          email: "customer@example.com",
          total: 15000,
          currency_code: "usd",
          metadata: {
            visitor_id: "vid_meta_123",
            visitorId: "vid_ignored",
          },
          items: [
            {
              id: "item_1",
              variant_id: "var_10",
              quantity: 2,
            },
            {
              id: "item_2",
              product_id: "prod_20",
              quantity: 1,
            },
            {
              id: "item_3",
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
      event: { data: { id: "order_123" } },
      container: container as any,
    } as any);

    expect(mockGraph).toHaveBeenCalledWith({
      entity: "order",
      fields: ["id", "customer_id", "email", "total", "currency_code", "metadata", "items.*"],
      filters: { id: "order_123" },
    });

    expect(mockWriteUserEvent).toHaveBeenCalledWith({
      eventType: "purchase-complete",
      visitorId: "vid_meta_123",
      userInfo: {
        userId: "cus_456",
      },
      purchaseTransaction: {
        id: "order_123",
        revenue: 15000,
        currencyCode: "usd",
      },
      productDetails: [
        { product: { id: "var_10" }, quantity: 2 },
        { product: { id: "prod_20" }, quantity: 1 },
        { product: { id: "item_3" }, quantity: 1 },
      ],
    });
  });

  it("should prefer metadata.visitorId when metadata.visitor_id is not set", async () => {
    const mockWriteUserEvent = vi.fn().mockResolvedValue({ success: true });
    const mockGraph = vi.fn().mockResolvedValue({
      data: [
        {
          id: "order_abc",
          customer_id: null,
          email: "test@example.com",
          total: 50,
          currency_code: "eur",
          metadata: {
            visitorId: "vid_camel_case",
          },
          items: [],
        },
      ],
    });

    const container = {
      resolve: vi.fn((key) => {
        if (key === "aiUserEventsService") return { writeUserEvent: mockWriteUserEvent };
        if (key === "query") return { graph: mockGraph };
        throw new Error(`Key not found: ${key}`);
      }),
    };

    await orderPlacedHandler({
      event: { data: { id: "order_abc" } },
      container: container as any,
    } as any);

    expect(mockWriteUserEvent).toHaveBeenCalledWith({
      eventType: "purchase-complete",
      visitorId: "vid_camel_case",
      purchaseTransaction: {
        id: "order_abc",
        revenue: 50,
        currencyCode: "eur",
      },
    });
  });

  it("should fall back to customer_id, email, or unknown-visitor", async () => {
    const mockWriteUserEvent = vi.fn().mockResolvedValue({ success: true });
    let currentOrder: any = {};
    const mockGraph = vi.fn().mockImplementation(() => Promise.resolve({ data: [currentOrder] }));

    const container = {
      resolve: vi.fn((key) => {
        if (key === "aiUserEventsService") return { writeUserEvent: mockWriteUserEvent };
        if (key === "query") return { graph: mockGraph };
        throw new Error(`Key not found: ${key}`);
      }),
    };

    // Fallback to customer_id
    currentOrder = { id: "o1", customer_id: "cus_only", total: 10 };
    await orderPlacedHandler({ event: { data: { id: "o1" } }, container: container as any } as any);
    expect(mockWriteUserEvent).toHaveBeenLastCalledWith(expect.objectContaining({ visitorId: "cus_only" }));

    // Fallback to email
    currentOrder = { id: "o2", email: "guest@store.com", total: 10 };
    await orderPlacedHandler({ event: { data: { id: "o2" } }, container: container as any } as any);
    expect(mockWriteUserEvent).toHaveBeenLastCalledWith(expect.objectContaining({ visitorId: "guest@store.com" }));

    // Fallback to unknown-visitor
    currentOrder = { id: "o3", total: 10 };
    await orderPlacedHandler({ event: { data: { id: "o3" } }, container: container as any } as any);
    expect(mockWriteUserEvent).toHaveBeenLastCalledWith(expect.objectContaining({ visitorId: "unknown-visitor" }));
  });

  it("should resolve aiUserEventsService via Modules.SEARCH options fallback when not in container", async () => {
    const mockWriteUserEvent = vi.fn().mockResolvedValue({ success: true });
    const mockSearchService = {
      getOptions: vi.fn().mockReturnValue({
        projectId: "fallback-search-proj",
      }),
    };

    const mockGraph = vi.fn().mockResolvedValue({
      data: [{ id: "order_fallback", total: 100, currency_code: "usd", email: "buyer@test.com" }],
    });

    const container = {
      resolve: vi.fn((key) => {
        if (key === "aiUserEventsService") throw new Error("aiUserEventsService not found");
        if (key === Modules.SEARCH) return mockSearchService;
        if (key === "query") return { graph: mockGraph };
        throw new Error(`Key not found: ${key}`);
      }),
    };

    await orderPlacedHandler({
      event: { data: { id: "order_fallback" } },
      container: container as any,
    } as any);

    expect(mockSearchService.getOptions).toHaveBeenCalled();
  });
});

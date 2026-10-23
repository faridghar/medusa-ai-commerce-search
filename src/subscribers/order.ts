import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework";
import { resolveAiUserEventsService } from "../services/ai-user-events";

export default async function orderPlacedHandler({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  const aiUserEventsService = resolveAiUserEventsService(container);
  const query = container.resolve("query");
  
  const { data: orders } = await query.graph({
    entity: "order",
    fields: ["id", "customer_id", "email", "total", "currency_code", "metadata", "items.*"],
    filters: { id: data.id }
  });

  if (!orders || orders.length === 0) return;
  const order = orders[0];

  const visitorId =
    order.metadata?.visitor_id ||
    order.metadata?.visitorId ||
    order.customer_id ||
    order.email ||
    "unknown-visitor";

  const productDetails =
    Array.isArray(order.items) && order.items.length > 0
      ? order.items.map((item: any) => {
          const rawQty =
            typeof item.quantity === "object" && item.quantity !== null
              ? (item.quantity.numeric ?? item.quantity.value ?? item.quantity.raw?.value ?? item.quantity)
              : item.quantity;
          const qty =
            typeof rawQty === "string" && rawQty.trim() === ""
              ? NaN
              : Number(rawQty);
          return {
            product: { id: item.variant_id || item.product_id || item.id },
            quantity: Number.isFinite(qty) && qty > 0 ? qty : 1,
          };
        })
      : undefined;

  const payload: any = {
    eventType: "purchase-complete",
    visitorId,
    purchaseTransaction: {
      id: order.id,
      revenue: order.total || 0,
      currencyCode: order.currency_code || "USD",
    },
  };

  if (productDetails) {
    payload.productDetails = productDetails;
  }

  if (order.customer_id) {
    payload.userInfo = { userId: order.customer_id };
  }

  await aiUserEventsService.writeUserEvent(payload);
}

export const config: SubscriberConfig = {
  event: "order.placed",
};

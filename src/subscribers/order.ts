import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework";
import { Modules } from "@medusajs/framework/utils";

export default async function orderPlacedHandler({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  const aiUserEventsService = container.resolve("aiUserEventsService") as any;
  const query = container.resolve("query");
  
  const { data: orders } = await query.graph({
    entity: "order",
    fields: ["id", "customer_id", "email", "total", "currency_code", "items.*"],
    filters: { id: data.id }
  });

  if (!orders || orders.length === 0) return;
  const order = orders[0];

  const visitorId = order.customer_id || order.email || "unknown-visitor";

  await aiUserEventsService.writeUserEvent({
    eventType: "purchase-complete",
    visitorId,
    purchaseTransaction: {
      id: order.id,
      revenue: order.total || 0,
      currencyCode: order.currency_code || "USD"
    }
  });
}

export const config: SubscriberConfig = {
  event: "order.placed",
};

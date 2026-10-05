import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework";

export default async function orderPlacedHandler({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  const aiUserEventsService = container.resolve("aiUserEventsService") as any;
  
  // Example stub for sending purchase-complete event
  await aiUserEventsService.writeUserEvent({
    eventType: "purchase-complete",
    visitorId: "unknown",
    purchaseTransaction: {
      id: data.id,
      revenue: 0,
      currencyCode: "USD"
    }
  });
}

export const config: SubscriberConfig = {
  event: "order.placed",
};

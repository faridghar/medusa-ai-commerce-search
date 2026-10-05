import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework";
import { syncProductToAiSearchWorkflow } from "../workflows/sync-product";

export default async function productUpdateHandler({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  await syncProductToAiSearchWorkflow(container).run({
    input: { id: data.id }
  });
}

export const config: SubscriberConfig = {
  event: [
    "product.created",
    "product.updated",
    "product.deleted",
    "product_variant.created",
    "product_variant.updated",
    "product_variant.deleted",
    "inventory_level.updated",
    "price_set.updated"
  ],
};

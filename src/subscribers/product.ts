import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework";
import { syncProductToAiSearchWorkflow } from "../workflows/sync-product";

import { Modules } from "@medusajs/framework/utils";

export default async function productUpdateHandler({
  event: { name, data },
  container,
}: SubscriberArgs<{ id: string }>) {
  const searchService = container.resolve(Modules.SEARCH) as any;
  const options = typeof searchService?.getOptions === "function" ? searchService.getOptions() : {};

  if (name === "product.created" && options.eventToggles?.disableProductCreated) return;
  if (name === "product.updated" && options.eventToggles?.disableProductUpdated) return;
  if (name === "product.deleted" && options.eventToggles?.disableProductDeleted) return;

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

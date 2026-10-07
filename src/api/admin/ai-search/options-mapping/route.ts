import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { Modules } from "@medusajs/framework/utils";

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const query = req.scope.resolve("query");
  
  const { data: stores } = await query.graph({
    entity: "store",
    fields: ["id", "metadata"]
  });

  const mapping = stores[0]?.metadata?.ai_search_options_mapping || {};

  const { data: options } = await query.graph({
    entity: "product_option",
    fields: ["title"]
  });

  const available_options = [...new Set(options.map((o: any) => o.title?.trim().toLowerCase()).filter(Boolean))];

  res.json({ mapping, available_options });
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const query = req.scope.resolve("query");
  const storeModuleService = req.scope.resolve(Modules.STORE);
  
  const { mapping } = req.body as { mapping: Record<string, string> };

  if (!mapping || typeof mapping !== "object") {
    res.status(400).json({ message: "Invalid mapping payload" });
    return;
  }

  const { data: stores } = await query.graph({
    entity: "store",
    fields: ["id", "metadata"]
  });

  const storeId = stores[0]?.id;
  const currentMetadata = stores[0]?.metadata || {};

  await storeModuleService.updateStores(storeId, {
    metadata: {
      ...currentMetadata,
      ai_search_options_mapping: mapping
    }
  });

  res.json({ mapping });
}

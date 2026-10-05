import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { Modules } from "@medusajs/framework/utils";

export const POST = async (
  req: MedusaRequest,
  res: MedusaResponse
) => {
  const searchService = req.scope.resolve(Modules.SEARCH) as any;
  const { query, options, entity } = (req.body || {}) as any;

  try {
    const results = await searchService.search({
      entity: entity || "product",
      q: query || "",
      ...(options || {}),
    });
    res.status(200).json(results);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
};

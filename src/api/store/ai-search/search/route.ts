import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { Modules } from "@medusajs/framework/utils";

export const POST = async (
  req: MedusaRequest,
  res: MedusaResponse
) => {
  const searchService = req.scope.resolve(Modules.SEARCH) as any;
  const { query, q, options, entity, visitorId } = (req.body || {}) as any;
  const searchQuery = query ?? q ?? "";

  try {
    const results = await searchService.search({
      entity: entity || "product",
      q: searchQuery,
      filters: { q: searchQuery, ...(options?.filters || {}) },
      search_options: {
        visitorId: visitorId || options?.visitorId || "default-visitor",
        ...(options || {}),
      },
      pagination: {
        skip: options?.offset ?? options?.skip ?? 0,
        take: options?.limit ?? options?.take ?? 20,
      },
    });
    res.status(200).json(results);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
};

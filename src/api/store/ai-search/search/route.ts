import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { Modules } from "@medusajs/framework/utils";

/**
 * Handles AI search requests.
 * @route POST /ai-search/search
 * @param {object} req - MedusaRequest object.
 * @param {object} req.body - Request body.
 * @param {string} [req.body.query] - The search query string (alternative to `q`).
 * @param {string} [req.body.q] - The search query string.
 * @param {string} [req.body.entity='product'] - The entity to search within (e.g., 'product').
 * @param {string} [req.body.visitorId='default-visitor'] - A unique ID for the visitor for personalization.
 * @param {object} [req.body.options] - General options for the search.
 * @param {object} [req.body.options.filters] - Filters to apply to the search results.
 * @param {number} [req.body.options.offset=0] - Number of items to skip for pagination (alternative to `skip`).
 * @param {number} [req.body.options.skip=0] - Number of items to skip for pagination.
 * @param {number} [req.body.options.limit=20] - Maximum number of items to return for pagination (alternative to `take`).
 * @param {number} [req.body.options.take=20] - Maximum number of items to return for pagination.
 * @param {MedusaResponse} res - MedusaResponse object.
 * @returns {Promise<void>}
 */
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

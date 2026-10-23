import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { Modules } from "@medusajs/framework/utils";

/**
 * Handles AI search requests.
 * @route POST /store/ai-search/search
 * @param {object} req - MedusaRequest object.
 * @param {object} req.body - Request body.
 * @param {string} [req.body.query] - The search query string (alternative to `q`).
 * @param {string} [req.body.q] - The search query string.
 * @param {string} [req.body.entity='product'] - The entity to search within (e.g., 'product').
 * @param {string} [req.body.visitorId='default-visitor'] - A unique ID for the visitor for personalization.
 * @param {string} [req.body.orderBy] - Ordering expression string (e.g., 'price desc').
 * @param {object} [req.body.queryExpansionSpec] - Query expansion specification object (e.g., `{ condition: 'AUTO' }`).
 * @param {string} [req.body.queryExpansionCondition] - Query expansion condition string (e.g., 'AUTO', 'DISABLED').
 * @param {boolean} [req.body.enableQueryExpansion] - Whether to automatically enable query expansion (`{ condition: 'AUTO' }`).
 * @param {object} [req.body.options] - General options for the search.
 * @param {object|string} [req.body.options.filters] - Filters to apply to the search results.
 * @param {Array<string|{key?: string, field?: string}>} [req.body.facets] - Facet keys or Retail facet objects to compute facets for; Retail-style facets are normalized to `facetSpecs` when `facetSpecs` is omitted.
 * @param {object[]} [req.body.facetSpecs] - Specific facet specifications.
 * @param {boolean} [req.body.enableDynamicFacets] - Whether to enable dynamic facets.
 * @param {object|string} [req.body.filters] - Filters to apply to the search results.
 * @param {string} [req.body.pageToken] - Continuation token (`nextPageToken`) for fetching the next page of results (also accepted via `options.pageToken`).
 * @param {number} [req.body.offset=0] - Number of items to skip for pagination (fallback to `options.offset` or `options.skip`).
 * @param {number} [req.body.options.offset=0] - Number of items to skip for pagination (alternative to `skip`).
 * @param {number} [req.body.options.skip=0] - Number of items to skip for pagination.
 * @param {number} [req.body.options.limit=20] - Maximum number of items to return for pagination (alternative to `take`).
 * @param {number} [req.body.options.take=20] - Maximum number of items to return for pagination.
 * @param {number} [req.body.pageSize=20] - Maximum number of items to return for pagination (fallback for limit/take).
 * @param {MedusaResponse} res - MedusaResponse object.
 * @returns {Promise<void>}
 */
export const POST = async (
  req: MedusaRequest,
  res: MedusaResponse
) => {
  const searchService = req.scope.resolve(Modules.SEARCH) as any;
  const body = (req.body || {}) as any;
  const { query, q, options, entity, visitorId } = body;
  const searchQuery = query ?? q ?? "";

  let facets = body.facets ?? options?.facets;
  let facetSpecs = body.facetSpecs ?? options?.facetSpecs;
  const enableDynamicFacets = body.enableDynamicFacets ?? options?.enableDynamicFacets;
  const orderBy = body.orderBy ?? options?.orderBy;
  const queryExpansionSpec = body.queryExpansionSpec ?? options?.queryExpansionSpec;
  const queryExpansionCondition = body.queryExpansionCondition ?? options?.queryExpansionCondition;
  const enableQueryExpansion = body.enableQueryExpansion ?? options?.enableQueryExpansion;
  const filters = body.filters ?? options?.filters;
  const filter = body.filter ?? options?.filter;
  const pageToken = body.pageToken ?? options?.pageToken;

  // Normalize retail facets to facetSpecs if passed under facets to prevent Medusa search validator crash
  if (Array.isArray(facets) && facetSpecs === undefined) {
    const hasKeyObjects = facets.some(
      (f: any) =>
        typeof f === "object" && f !== null && ("key" in f || "field" in f)
    );
    if (
      hasKeyObjects ||
      facets.some(
        (f: any) =>
          typeof f === "string" && (f.includes(".") || f === "categories")
      )
    ) {
      facetSpecs = facets.map((f: any) => ({
        facetKey: {
          key:
            typeof f === "object" && f !== null ? (f.key ?? f.field) : String(f),
        },
      }));
      facets = undefined;
      if (options && "facets" in options) {
        delete options.facets;
      }
    }
  }

  try {
    const results = await searchService.search({
      entity: entity || "product",
      q: searchQuery,
      filters: {
        ...(typeof filters === "object" && filters !== null ? filters : {}),
        ...(searchQuery ? { q: searchQuery } : {}),
      },
      search_options: {
        visitorId: visitorId || options?.visitorId || "default-visitor",
        ...(options || {}),
        ...(pageToken !== undefined ? { pageToken } : {}),
        ...(facets !== undefined ? { facets } : {}),
        ...(facetSpecs !== undefined ? { facetSpecs } : {}),
        ...(enableDynamicFacets !== undefined ? { enableDynamicFacets } : {}),
        ...(orderBy !== undefined ? { orderBy } : {}),
        ...(queryExpansionSpec !== undefined ? { queryExpansionSpec } : {}),
        ...(queryExpansionCondition !== undefined ? { queryExpansionCondition } : {}),
        ...(enableQueryExpansion !== undefined ? { enableQueryExpansion } : {}),
        ...(filters !== undefined ? { filters } : {}),
        ...(filter !== undefined ? { filter } : {}),
      },
      pagination: {
        skip: body.offset ?? options?.offset ?? options?.skip ?? 0,
        take: options?.limit ?? options?.take ?? body.pageSize ?? 20,
      },
    });
    res.status(200).json(results);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
};

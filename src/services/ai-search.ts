import { SearchServiceClient, ProductServiceClient } from "@google-cloud/retail";
import { AiSearchModuleOptions } from "../types";

export default class AiSearchService {
  static identifier = "google-ai-search";
  identifier = "google-ai-search";
  protected options_: AiSearchModuleOptions;
  protected searchClient: SearchServiceClient;
  protected productClient: ProductServiceClient;

  constructor(cradle: any = {}, options: AiSearchModuleOptions = {} as any) {
    this.options_ = options;
    const clientOptions: any = {};
    if (options?.credentials) {
      clientOptions.credentials = options.credentials;
    } else if (options?.keyFilename) {
      clientOptions.keyFilename = options.keyFilename;
    }
    if (options?.apiEndpoint) {
      clientOptions.apiEndpoint = options.apiEndpoint;
    } else if (options?.location && options.location !== "global") {
      clientOptions.apiEndpoint = `${options.location}-retail.googleapis.com`;
    }

    this.searchClient = new SearchServiceClient(clientOptions);
    this.productClient = new ProductServiceClient(clientOptions);
  }

  getOptions(): AiSearchModuleOptions {
    return this.options_;
  }

  // Medusa v2 search provider interface
  async upsertIndex(input: any): Promise<any> {
    return { index: input?.index?.physical_name || input, status: "succeeded" };
  }

  async deleteIndex(input: any): Promise<any> {
    return { index: input?.index || input, status: "succeeded" };
  }

  async listIndexes(): Promise<any[]> {
    return [];
  }

  async upsertDocuments(input: any): Promise<any> {
    const documents = input?.documents || [];
    const index = input?.index || "";
    await this.addDocuments(index, documents, "products");
    return { index, status: "succeeded" };
  }

  async deleteDocuments(input: any): Promise<any> {
    const filters = input?.filters;
    const index = input?.index || "";
    if (filters?.id && Array.isArray(filters.id)) {
      for (const id of filters.id) {
        await this.deleteDocument(index, id);
      }
    }
    return { index, status: "succeeded" };
  }

  async clearIndex(input: any): Promise<any> {
    const index = input?.index || "";
    await this.deleteAllDocuments(index);
    return { index, status: "succeeded" };
  }

  async createIndex(indexName: string, options: any): Promise<void> {
    // Indexes are catalogs/branches in Retail API, managed in GCP. No-op here.
  }

  async getIndex(indexName: string): Promise<any> {
    return {}; // No-op
  }

  /**
   * Adds or updates documents in the AI Search index. This method performs an upsert operation.
   * It includes retry logic for 'Too frequent update' errors.
   * @param {string} indexName - The name of the index.
   * @param {any[]} documents - An array of documents to add or update.
   * @param {string} type - The type of documents (e.g., 'products', 'variants').
   * @returns {Promise<void>}
   */
  async addDocuments(indexName: string, documents: any[], type: string): Promise<void> {
    const parent = `projects/${this.options_.projectId}/locations/${this.options_.location || "global"}/catalogs/${this.options_.catalogId || "default_catalog"}/branches/${this.options_.branchId || "0"}`;
    
    for (const doc of documents) {
      const rawCategories = doc.categories?.map((c: any) => (typeof c === "string" ? c : c?.name || c?.title)).filter(Boolean) || [];
      const categories = rawCategories.length > 0 ? rawCategories : ["Default"];
      const name = `${parent}/products/${doc.id}`;

      const product = {
        name,
        id: doc.id,
        title: doc.title || doc.name || "Product",
        type: type === "variants" ? "VARIANT" : "PRIMARY",
        primaryProductId: type === "variants" ? doc.product_id : undefined,
        categories,
        brands: doc.brand ? [doc.brand] : (doc.brands || []),
        description: doc.description || undefined,
        availability: (doc.inventory_quantity !== undefined && doc.inventory_quantity <= 0) ? "OUT_OF_STOCK" : "IN_STOCK",
        priceInfo: doc.price ? { price: doc.price, currencyCode: doc.currency_code || "USD" } : undefined,
      };

      try {
        await this.productClient.updateProduct({
          product: product as any,
          allowMissing: true,
        });
      } catch (err: any) {
        if (err.code === 8 || err.message?.includes("Too frequent update")) {
          await new Promise((resolve) => setTimeout(resolve, 1100));
          await this.productClient.updateProduct({
            product: product as any,
            allowMissing: true,
          });
        } else {
          throw err;
        }
      }
    }
  }

  /**
   * Replaces documents in the AI Search index. This method delegates to `addDocuments`,
   * effectively performing an upsert.
   * @param {string} indexName - The name of the index.
   * @param {any[]} documents - An array of documents to replace.
   * @param {string} type - The type of documents.
   * @returns {Promise<void>}
   */
  async replaceDocuments(indexName: string, documents: any[], type: string): Promise<void> {
    await this.addDocuments(indexName, documents, type);
  }

  /**
   * Deletes a single document from the AI Search index.
   * Handles `NOT_FOUND` errors gracefully.
   * @param {string} indexName - The name of the index.
   * @param {string} documentId - The ID of the document to delete.
   * @returns {Promise<void>}
   */
  async deleteDocument(indexName: string, documentId: string): Promise<void> {
    const name = `projects/${this.options_.projectId}/locations/${this.options_.location || "global"}/catalogs/${this.options_.catalogId || "default_catalog"}/branches/${this.options_.branchId || "0"}/products/${documentId}`;
    try {
      await this.productClient.deleteProduct({ name });
    } catch (err: any) {
      if (err.code === 5 || err.message?.includes("NOT_FOUND")) {
        return;
      }
      throw err;
    }
  }

  async deleteAllDocuments(indexName: string): Promise<void> {
    // There is no bulk delete endpoint in Retail API. Typically requires deleting the branch.
    console.warn("deleteAllDocuments is not directly supported by Google Cloud Retail API without branch deletion.");
  }

  /**
   * Performs a search query against the AI Search service.
   * The logic for parsing the Google Retail API response has been enhanced to handle various result structures.
   * @param {any} indexOrInput - Either the index name (string) or an object containing search parameters.
   * @param {string} [query] - The search query string (if `indexOrInput` is an index name).
   * @param {any} [options] - Options for the search, including pagination, filters, and visitorId.
   * @returns {Promise<any>} - The search results, including hits, estimated total hits, and attribution token.
   */
  async search(indexOrInput: any, query?: string, options?: any): Promise<any> {
    let q: string;
    let opts: any;

    if (typeof indexOrInput === "object" && indexOrInput !== null) {
      q = indexOrInput.q ?? indexOrInput.query ?? indexOrInput.filters?.q ?? query ?? "";
      opts = indexOrInput.options ?? indexOrInput.search_options ?? options ?? {};
      if (indexOrInput.pagination) {
        opts.limit = opts.limit ?? indexOrInput.pagination.take;
        opts.offset = opts.offset ?? indexOrInput.pagination.skip;
      }
    } else {
      q = query || "";
      opts = options || {};
    }

    const configName = this.options_?.servingConfigs?.search || "default_search";
    const placement = `projects/${this.options_?.projectId}/locations/${this.options_?.location || "global"}/catalogs/${this.options_?.catalogId || "default_catalog"}/servingConfigs/${configName}`;
    
    try {
      const [results, , rawResponse]: any = await this.searchClient.search(
        {
          placement,
          query: q,
          visitorId: opts.visitorId || "default-visitor",
          pageSize: opts.limit || opts.take || 20,
          offset: opts.offset || opts.skip || 0,
          filter: opts.filter || "",
        },
        { autoPaginate: false }
      );

      let items: any[];
      let totalHits: number;
      let token: string = "";

      if (rawResponse) {
        items = Array.isArray(results) ? results : (rawResponse.results || []);
        totalHits = rawResponse.totalSize ?? items.length;
        token = rawResponse.attributionToken || "";
      } else if (results && typeof results === "object") {
        if (Array.isArray(results)) {
          if (results.length === 1 && results[0] && typeof results[0] === "object" && ("attributionToken" in results[0] || "results" in results[0])) {
            items = results[0].results || [];
            totalHits = results[0].totalSize ?? items.length;
            token = results[0].attributionToken || "";
          } else {
            items = results;
            totalHits = results.length;
          }
        } else {
          items = (results as any).results || [];
          totalHits = (results as any).totalSize ?? items.length;
          token = (results as any).attributionToken || "";
        }
      } else {
        items = [];
        totalHits = 0;
      }

      const hits = items.map((r: any) => {
        const product = r.product || r;
        const productId = r.id || product.id || product.name?.split("/").pop() || "";
        return {
          ...product,
          document: product,
          id: productId,
        };
      });

      return {
        hits,
        estimatedTotalHits: totalHits,
        attributionToken: token,
      };
    } catch (err: any) {
      if (err.message?.includes("PERMISSION_DENIED") || err.message?.includes("UNAUTHENTICATED") || err.message?.includes("NOT_FOUND")) {
        console.warn(`[AiSearchService] Retail API call failed (${err.message}). Returning empty results.`);
        return {
          hits: [],
          estimatedTotalHits: 0,
          attributionToken: "",
        };
      }
      throw err;
    }
  }

  async updateSettings(indexName: string, settings: any): Promise<void> {}
}

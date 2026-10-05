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

  async addDocuments(indexName: string, documents: any[], type: string): Promise<void> {
    const parent = `projects/${this.options_.projectId}/locations/${this.options_.location || "global"}/catalogs/${this.options_.catalogId || "default_catalog"}/branches/${this.options_.branchId || "0"}`;
    
    // Process in batches if necessary, but here we just loop and add
    for (const doc of documents) {
      const product = {
        id: doc.id,
        title: doc.title,
        type: type === "variants" ? "VARIANT" : "PRIMARY",
        primaryProductId: type === "variants" ? doc.product_id : undefined,
        categories: doc.categories?.map((c: any) => c.name) || [],
        brands: doc.brand ? [doc.brand] : [],
        description: doc.description,
        availability: doc.inventory_quantity > 0 ? "IN_STOCK" : "OUT_OF_STOCK",
        priceInfo: doc.price ? { price: doc.price, currencyCode: doc.currency_code || "USD" } : undefined,
      };

      await this.productClient.createProduct({
        parent,
        product: product as any,
        productId: doc.id
      });
    }
  }

  async replaceDocuments(indexName: string, documents: any[], type: string): Promise<void> {
    for (const doc of documents) {
      const name = `projects/${this.options_.projectId}/locations/${this.options_.location || "global"}/catalogs/${this.options_.catalogId || "default_catalog"}/branches/${this.options_.branchId || "0"}/products/${doc.id}`;
      
      const product = {
        name,
        id: doc.id,
        title: doc.title,
        type: type === "variants" ? "VARIANT" : "PRIMARY",
        primaryProductId: type === "variants" ? doc.product_id : undefined,
        categories: doc.categories?.map((c: any) => c.name) || [],
        brands: doc.brand ? [doc.brand] : [],
        description: doc.description,
        availability: doc.inventory_quantity > 0 ? "IN_STOCK" : "OUT_OF_STOCK",
        priceInfo: doc.price ? { price: doc.price, currencyCode: doc.currency_code || "USD" } : undefined,
      };

      await this.productClient.updateProduct({
        product: product as any
      });
    }
  }

  async deleteDocument(indexName: string, documentId: string): Promise<void> {
    const name = `projects/${this.options_.projectId}/locations/${this.options_.location || "global"}/catalogs/${this.options_.catalogId || "default_catalog"}/branches/${this.options_.branchId || "0"}/products/${documentId}`;
    await this.productClient.deleteProduct({ name });
  }

  async deleteAllDocuments(indexName: string): Promise<void> {
    // There is no bulk delete endpoint in Retail API. Typically requires deleting the branch.
    console.warn("deleteAllDocuments is not directly supported by Google Cloud Retail API without branch deletion.");
  }

  async search(indexOrInput: any, query?: string, options?: any): Promise<any> {
    let q: string;
    let opts: any;

    if (typeof indexOrInput === "object" && indexOrInput !== null && ("q" in indexOrInput || "index" in indexOrInput)) {
      q = indexOrInput.q || "";
      opts = indexOrInput.options || {};
    } else {
      q = query || "";
      opts = options || {};
    }

    const configName = this.options_?.servingConfigs?.search || "default_search";
    const placement = `projects/${this.options_?.projectId}/locations/${this.options_?.location || "global"}/catalogs/${this.options_?.catalogId || "default_catalog"}/placements/${configName}`;
    
    try {
      const [response]: any = await this.searchClient.search({
        placement,
        query: q,
        visitorId: opts.visitorId || "default-visitor",
        pageSize: opts.limit || 20,
        offset: opts.offset || 0,
        filter: opts.filter || "",
      });

      return {
        hits: response.results?.map((r: any) => r.product) || [],
        estimatedTotalHits: response.totalSize || 0,
        attributionToken: response.attributionToken,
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

import { SearchServiceClient, ProductServiceClient } from "@google-cloud/retail";
import { AiSearchModuleOptions } from "../types";

export default class AiSearchService {
  protected options_: AiSearchModuleOptions;
  protected searchClient: SearchServiceClient;
  protected productClient: ProductServiceClient;

  constructor({}, options: AiSearchModuleOptions) {
    this.options_ = options;
    const clientOptions: any = {};
    if (options.credentials) {
      clientOptions.credentials = options.credentials;
    } else if (options.keyFilename) {
      clientOptions.keyFilename = options.keyFilename;
    }

    this.searchClient = new SearchServiceClient(clientOptions);
    this.productClient = new ProductServiceClient(clientOptions);
  }

  getOptions(): AiSearchModuleOptions {
    return this.options_;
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

  async search(indexName: string, query: string, options: any): Promise<any> {
    const configName = this.options_.servingConfigs?.search || "default_search";
    const placement = `projects/${this.options_.projectId}/locations/${this.options_.location || "global"}/catalogs/${this.options_.catalogId || "default_catalog"}/placements/${configName}`;
    
    const [response]: any = await this.searchClient.search({
      placement,
      query,
      visitorId: options.visitorId || "default-visitor",
      pageSize: options.limit || 20,
      offset: options.offset || 0,
      filter: options.filter || "",
    });

    return {
      hits: response.results?.map((r: any) => r.product) || [],
      estimatedTotalHits: response.totalSize || 0,
      attributionToken: response.attributionToken,
    };
  }

  async updateSettings(indexName: string, settings: any): Promise<void> {}
}

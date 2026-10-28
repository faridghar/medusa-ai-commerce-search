import { SearchServiceClient, ProductServiceClient } from "@google-cloud/retail";
import {
  AiSearchModuleOptions,
  SearchFacet,
  SearchFacetValue,
  FacetSpec,
  StructuredFacetFilters,
  SearchResponse,
} from "../types";

/**
 * Builds a Google Cloud Retail API filter string from a string or structured filter object.
 *
 * - If string: returns trimmed string.
 * - If structured object:
 *   - String array fields (e.g. categories, brands, sizes, colorFamilies, materials, patterns, conditions):
 *     format as `(<field>: ANY("val1", "val2"))`.
 *   - Price range `{ min, max }`: format as `(price >= <min> AND price <= <max>)` or `(price >= <min>)` / `(price <= <max>)`.
 *   - Attributes `{ <key>: val | [vals] }`: format as `(attributes.<key>: ANY("val"))`.
 *   - Join all active clauses with ` AND `.
 */
export function buildRetailFilter(filters?: string | StructuredFacetFilters): string {
  if (!filters) {
    return "";
  }
  if (typeof filters === "string") {
    return filters.trim();
  }
  if (typeof filters !== "object") {
    return "";
  }

  const clauses: string[] = [];

  for (const [key, value] of Object.entries(filters)) {
    if (key === "q" || value === undefined || value === null) {
      continue;
    }

    if (key === "price" && typeof value === "object") {
      const { min, max } = value;
      const hasMin = typeof min === "number" && !isNaN(min);
      const hasMax = typeof max === "number" && !isNaN(max);
      if (hasMin && hasMax) {
        clauses.push(`(price >= ${min} AND price <= ${max})`);
      } else if (hasMin) {
        clauses.push(`(price >= ${min})`);
      } else if (hasMax) {
        clauses.push(`(price <= ${max})`);
      }
    } else if (key === "attributes" && typeof value === "object") {
      for (const [attrKey, attrVal] of Object.entries(value)) {
        if (attrVal === undefined || attrVal === null) {
          continue;
        }
        if (Array.isArray(attrVal)) {
          const items = attrVal
            .filter((v) => typeof v === "string" && v.trim().length > 0)
            .map((v) => `"${v.trim().replace(/"/g, '\\"')}"`);
          if (items.length > 0) {
            clauses.push(`(attributes.${attrKey}: ANY(${items.join(", ")}))`);
          }
        } else if (typeof attrVal === "string" && attrVal.trim().length > 0) {
          clauses.push(`(attributes.${attrKey}: ANY("${attrVal.trim().replace(/"/g, '\\"')}"))`);
        }
      }
    } else if (Array.isArray(value)) {
      const items = value
        .filter((v) => typeof v === "string" && v.trim().length > 0)
        .map((v) => `"${v.trim().replace(/"/g, '\\"')}"`);
      if (items.length > 0) {
        clauses.push(`(${key}: ANY(${items.join(", ")}))`);
      }
    } else if (typeof value === "string" && value.trim().length > 0) {
      clauses.push(`(${key}: ANY("${value.trim().replace(/"/g, '\\"')}"))`);
    }
  }

  return clauses.join(" AND ");
}

/**
 * Normalizes a Google Cloud Retail API `orderBy` expression string.
 * Google Cloud Retail API defaults to ascending order using the bare field name
 * (e.g. `"price"`) and rejects trailing `"asc"` with `INVALID_ARGUMENT`.
 */
export function normalizeOrderBy(orderBy: string): string {
  return orderBy
    .split(",")
    .map((clause) => clause.trim().replace(/\s+asc$/i, "").trim())
    .filter((clause) => clause.length > 0)
    .join(", ");
}

interface PendingProductUpdate {
  product: any;
  resolvers: Array<() => void>;
  rejecters: Array<(err: any) => void>;
  timer?: NodeJS.Timeout;
  inFlight: boolean;
  retries: number;
}

export default class AiSearchService {
  static identifier = "google-ai-search";
  identifier = "google-ai-search";
  protected options_: AiSearchModuleOptions;
  protected query_: any;
  protected searchClient: SearchServiceClient;
  protected productClient: ProductServiceClient;
  private pendingUpdates = new Map<string, PendingProductUpdate>();
  private lastUpdateTimestamps = new Map<string, number>();
  private cleanupTimers = new Map<string, NodeJS.Timeout>();

  constructor(cradle: any = {}, options: AiSearchModuleOptions = {} as any) {
    this.options_ = options;
    this.query_ = cradle.query;
    const clientOptions: any = {};
    const effectiveProjectId = options?.projectId || process.env.GCP_RETAIL_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT_ID;
    if (effectiveProjectId) {
      clientOptions.projectId = effectiveProjectId;
      clientOptions.quotaProjectId = effectiveProjectId;
      if (!this.options_.projectId) {
        this.options_.projectId = effectiveProjectId;
      }
    }
    const effectiveKeyFilename = options?.keyFilename || process.env.GCP_RETAIL_KEY_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS;
    if (options?.credentials) {
      clientOptions.credentials = options.credentials;
    } else if (effectiveKeyFilename) {
      clientOptions.keyFilename = effectiveKeyFilename;
      if (!this.options_.keyFilename) {
        this.options_.keyFilename = effectiveKeyFilename;
      }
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

  private buildCategoryBreadcrumbs(categories: any[]): string[] {
    if (!categories || !categories.length) return ["Default"];
    
    const breadcrumbs: string[] = [];
    for (const c of categories) {
      if (typeof c === "string") {
        breadcrumbs.push(c);
        continue;
      }
      
      const path: string[] = [];
      let current = c;
      while (current) {
        if (current.name) {
          path.unshift(current.name);
        }
        current = current.parent_category;
      }
      if (path.length > 0) {
        breadcrumbs.push(path.join(" > "));
      }
    }
    return breadcrumbs.length > 0 ? breadcrumbs : ["Default"];
  }

  private sanitizeAttributeKey(key: string): string {
    let clean = key.trim().replace(/[^a-zA-Z0-9_]/g, "_");
    if (!clean) clean = "attr";
    if (!/^[a-zA-Z0-9]/.test(clean)) clean = "a_" + clean;
    return clean.slice(0, 128);
  }

  private transformProductAndVariants(doc: any, parent: string, optionsMapping: Record<string, string> = {}): any[] {
    const categories = this.buildCategoryBreadcrumbs(doc.categories);
    const brands = doc.brand ? [doc.brand] : (doc.brands || []);
    const rawTags = doc.tags?.map((t: any) => (typeof t === "string" ? t : t?.value)).filter(Boolean) || [];
    
    // Images
    const rawImages = doc.images?.map((img: any) => (typeof img === "string" ? { uri: img } : { uri: img.url || img.uri })).filter((img: any) => Boolean(img.uri)) || [];
    if (doc.thumbnail && !rawImages.some((i: any) => i.uri === doc.thumbnail)) {
      rawImages.unshift({ uri: doc.thumbnail });
    }

    // Attributes for primary
    const attributes: Record<string, any> = {};
    if (doc.collection) {
      const colTitle = typeof doc.collection === "string" ? doc.collection : doc.collection.title;
      if (colTitle) {
        attributes["collection"] = { text: [String(colTitle).slice(0, 256)] };
      }
      const colId = typeof doc.collection === "string" ? doc.collection : doc.collection.id;
      if (colId) {
        attributes["collection_id"] = { text: [String(colId).slice(0, 256)] };
      }
      const colHandle = typeof doc.collection === "string" ? undefined : doc.collection.handle;
      if (colHandle) {
        attributes["collection_handle"] = { text: [String(colHandle).slice(0, 256)] };
      }
    }
    if (!attributes["collection_id"] && doc.collection_id) {
       attributes["collection_id"] = { text: [String(doc.collection_id).slice(0, 256)] };
    }
    if (doc.handle) {
      attributes["handle"] = { text: [String(doc.handle).slice(0, 256)] };
    }

    const variants = Array.isArray(doc.variants) ? doc.variants : [];
    const hasInStock = variants.length === 0 
      ? (doc.inventory_quantity === undefined || doc.inventory_quantity > 0)
      : variants.some((v: any) => v.inventory_quantity === undefined || v.inventory_quantity > 0);

    // Primary price
    let primaryPrice: number | undefined = doc.price;
    let primaryCurrency = doc.currency_code || "EUR";
    if (primaryPrice === undefined && variants.length > 0) {
      const prices = variants
        .map((v: any) => v.prices?.[0]?.amount ?? v.price ?? v.calculated_price?.calculated_amount)
        .filter((p: any) => typeof p === "number");
      if (prices.length > 0) {
        primaryPrice = Math.min(...prices);
        primaryCurrency = (variants[0].prices?.[0]?.currency_code ?? variants[0].calculated_price?.currency_code ?? primaryCurrency).toUpperCase();
      }
    }

    const primaryProduct: any = {
      name: `${parent}/products/${doc.id}`,
      id: doc.id,
      title: doc.title || doc.name || "Product",
      type: "PRIMARY",
      categories,
      brands: brands.length > 0 ? brands : undefined,
      tags: rawTags.length > 0 ? rawTags : undefined,
      description: doc.description || undefined,
      uri: doc.handle ? `/products/${doc.handle}` : undefined,
      availability: hasInStock ? "IN_STOCK" : "OUT_OF_STOCK",
      priceInfo: primaryPrice !== undefined ? { price: primaryPrice, currencyCode: primaryCurrency } : undefined,
      images: rawImages.length > 0 ? rawImages : undefined,
      attributes: Object.keys(attributes).length > 0 ? attributes : undefined,
    };

    const variantProducts: any[] = [];
    for (const v of variants) {
      const vSizes: string[] = [];
      const vColors: string[] = [];
      const vMaterials: string[] = [];
      const vAttributes: Record<string, any> = { ...attributes };

      const vPatterns: string[] = [];
      const vConditions: string[] = [];
      const vBrands: string[] = [...(brands || [])];
      
      const processOption = (optTitleRaw: string, optVal: string) => {
        const optTitle = optTitleRaw.trim().toLowerCase();
        const mappedTarget = optionsMapping[optTitle];
        
        if (mappedTarget) {
          if (mappedTarget === "ignore") return;
          if (mappedTarget === "sizes") vSizes.push(optVal);
          else if (mappedTarget === "colorInfo") vColors.push(optVal);
          else if (mappedTarget === "materials") vMaterials.push(optVal);
          else if (mappedTarget === "patterns") vPatterns.push(optVal);
          else if (mappedTarget === "conditions") vConditions.push(optVal);
          else if (mappedTarget === "brands") vBrands.push(optVal);
          else if (mappedTarget.startsWith("attributes.")) {
            const attrKey = mappedTarget.replace("attributes.", "");
            if (!vAttributes[attrKey]) vAttributes[attrKey] = { text: [] };
            vAttributes[attrKey].text.push(optVal.slice(0, 256));
          }
        } else {
          if (optTitle === "size") vSizes.push(optVal);
          else if (optTitle === "color") vColors.push(optVal);
          else if (optTitle === "material") vMaterials.push(optVal);
          else {
            const attrKey = this.sanitizeAttributeKey(optTitle);
            if (!vAttributes[attrKey]) vAttributes[attrKey] = { text: [] };
            vAttributes[attrKey].text.push(optVal.slice(0, 256));
          }
        }
      };

      if (Array.isArray(v.options)) {
        for (const opt of v.options) {
          const optTitleRaw = opt.option?.title || opt.title || "";
          const optVal = String(opt.value || "").trim();
          if (!optVal || !optTitleRaw) continue;
          processOption(optTitleRaw, optVal);
        }
      } else if (v.options && typeof v.options === "object") {
        for (const [key, val] of Object.entries(v.options)) {
          const optTitleRaw = key;
          const optVal = String(val).trim();
          if (!optVal) continue;
          processOption(optTitleRaw, optVal);
        }
      }

      const vPrice = v.prices?.[0]?.amount ?? v.price ?? v.calculated_price?.calculated_amount ?? primaryPrice;
      const vCurrency = (v.prices?.[0]?.currency_code ?? v.calculated_price?.currency_code ?? primaryCurrency).toUpperCase();

      const variantProduct: any = {
        name: `${parent}/products/${v.id}`,
        id: v.id,
        title: `${doc.title || "Product"} - ${v.title || v.sku || v.id}`,
        type: "VARIANT",
        primaryProductId: doc.id,
        categories,
        brands: vBrands.length > 0 ? vBrands : undefined,
        tags: rawTags.length > 0 ? rawTags : undefined,
        sizes: vSizes.length > 0 ? vSizes : undefined,
        colorInfo: vColors.length > 0 ? { colorFamilies: vColors, colors: vColors } : undefined,
        materials: vMaterials.length > 0 ? vMaterials : undefined,
        patterns: vPatterns.length > 0 ? vPatterns : undefined,
        conditions: vConditions.length > 0 ? vConditions : undefined,
        attributes: Object.keys(vAttributes).length > 0 ? vAttributes : undefined,
        availability: (v.inventory_quantity !== undefined && v.inventory_quantity <= 0) ? "OUT_OF_STOCK" : "IN_STOCK",
        priceInfo: vPrice !== undefined ? { price: vPrice, currencyCode: vCurrency } : undefined,
        images: rawImages.length > 0 ? rawImages : undefined,
        uri: doc.handle ? `/products/${doc.handle}?variant=${v.id}` : undefined,
        gtin: v.barcode || v.ean || v.upc || undefined,
      };

      variantProducts.push(variantProduct);
    }

    return [primaryProduct, ...variantProducts];
  }

  /**
   * Coalesces and queues updates for a specific product ID.
   * Debounces multiple updates arriving within the debounce window into a single atomic update.
   * Guarantees at least 1100ms spacing between consecutive updateProduct calls to Google Retail API
   * for the same product to respect the 1 update/sec limit.
   */
  protected queueProductUpdate(product: any): Promise<void> {
    const productId = product.id || product.name;
    const debounceMs = this.options_.updateDebounceMs ?? 1000;

    return new Promise((resolve, reject) => {
      let pending = this.pendingUpdates.get(productId);

      if (pending) {
        pending.product = product;
        pending.resolvers.push(resolve);
        pending.rejecters.push(reject);

        if (!pending.inFlight && pending.timer) {
          clearTimeout(pending.timer);
          const lastTime = this.lastUpdateTimestamps.get(productId) || 0;
          const timeSinceLast = Date.now() - lastTime;
          const delay = Math.max(debounceMs, 1100 - timeSinceLast);
          pending.timer = setTimeout(() => {
            this.flushProductUpdate(productId);
          }, delay);
        }
      } else {
        const lastTime = this.lastUpdateTimestamps.get(productId) || 0;
        const timeSinceLast = Date.now() - lastTime;
        const delay = Math.max(debounceMs, 1100 - timeSinceLast);

        pending = {
          product,
          resolvers: [resolve],
          rejecters: [reject],
          inFlight: false,
          retries: 0,
        };

        pending.timer = setTimeout(() => {
          this.flushProductUpdate(productId);
        }, delay);

        this.pendingUpdates.set(productId, pending);
      }
    });
  }

  protected async flushProductUpdate(productId: string): Promise<void> {
    const pending = this.pendingUpdates.get(productId);
    if (!pending) return;

    const lastTime = this.lastUpdateTimestamps.get(productId) || 0;
    const timeSinceLast = Date.now() - lastTime;
    if (timeSinceLast < 1100) {
      const waitRemaining = 1100 - timeSinceLast;
      pending.timer = setTimeout(() => {
        this.flushProductUpdate(productId);
      }, waitRemaining);
      return;
    }

    pending.inFlight = true;
    pending.timer = undefined;

    try {
      await this.productClient.updateProduct({
        product: pending.product,
        allowMissing: true,
      });

      this.lastUpdateTimestamps.set(productId, Date.now());

      const resolvers = [...pending.resolvers];
      this.pendingUpdates.delete(productId);

      for (const res of resolvers) {
        res();
      }

      if (this.cleanupTimers.has(productId)) {
        clearTimeout(this.cleanupTimers.get(productId)!);
      }
      this.cleanupTimers.set(
        productId,
        setTimeout(() => {
          this.lastUpdateTimestamps.delete(productId);
          this.cleanupTimers.delete(productId);
        }, 30000)
      );
    } catch (err: any) {
      const isRateLimit =
        err.code === 8 ||
        err.status === 8 ||
        err.message?.includes("Too frequent update") ||
        err.message?.includes("RESOURCE_EXHAUSTED");

      const isPrimaryNotFound =
        (err.code === 3 || err.status === 3) &&
        err.message?.includes("cannot be found");

      if ((isRateLimit || isPrimaryNotFound) && pending.retries < 3) {
        pending.retries++;
        pending.inFlight = false;
        const backoffMs = isRateLimit
          ? Math.round(1200 * Math.pow(1.5, pending.retries - 1) + Math.random() * 500)
          : 1500;
        console.warn(
          `[AI Commerce Search] ${isRateLimit ? "Rate limit (429)" : "Primary product pending propagation"} for product ${productId}. Retrying in ${backoffMs}ms (attempt ${pending.retries}/3)...`
        );
        pending.timer = setTimeout(() => {
          this.flushProductUpdate(productId);
        }, backoffMs);
        return;
      }

      const rejecters = [...pending.rejecters];
      this.pendingUpdates.delete(productId);
      for (const rej of rejecters) {
        rej(err);
      }
    }
  }

  /**
   * Adds or updates documents in the AI Search index. This method performs an upsert operation.
   * For bulk updates (>5 products), it uses importProducts with reconciliationMode INCREMENTAL.
   * For smaller updates or event bursts, it coalesces and debounces updates per-product.
   * Primary products are always upserted before their child variants so primaryProductId resolves.
   * @param {string} indexName - The name of the index.
   * @param {any[]} documents - An array of documents to add or update.
   * @param {string} type - The type of documents (e.g., 'products', 'variants').
   * @returns {Promise<void>}
   */
  async addDocuments(indexName: string, documents: any[], type: string): Promise<void> {
    const parent = `projects/${this.options_.projectId}/locations/${this.options_.location || "global"}/catalogs/${this.options_.catalogId || "default_catalog"}/branches/${this.options_.branchId || "0"}`;
    
    let optionsMapping: Record<string, string> = {};
    if (this.query_) {
      try {
        const { data: stores } = await this.query_.graph({
          entity: "store",
          fields: ["metadata"]
        });
        if (stores && stores.length > 0) {
          optionsMapping = stores[0].metadata?.ai_search_options_mapping || {};
        }
      } catch (err) {
        // ignore
      }
    }
    
    const allProducts: any[] = [];
    for (const doc of documents) {
      if (type === "variants") {
        const name = `${parent}/products/${doc.id}`;
        const vPrice = doc.prices?.[0]?.amount ?? doc.price ?? doc.calculated_price?.calculated_amount;
        const vCurrency = (doc.prices?.[0]?.currency_code ?? doc.calculated_price?.currency_code ?? "EUR").toUpperCase();
        allProducts.push({
          name,
          id: doc.id,
          title: doc.title || "Variant",
          type: "VARIANT",
          primaryProductId: doc.product_id,
          availability: (doc.inventory_quantity !== undefined && doc.inventory_quantity <= 0) ? "OUT_OF_STOCK" : "IN_STOCK",
          priceInfo: vPrice !== undefined ? { price: vPrice, currencyCode: vCurrency } : undefined,
        });
      } else {
        const transformed = this.transformProductAndVariants(doc, parent, optionsMapping);
        allProducts.push(...transformed);
      }
    }

    if (allProducts.length === 0) {
      return;
    }

    if (allProducts.length > 5 && typeof this.productClient?.importProducts === "function") {
      try {
        const CHUNK_SIZE = 100;
        for (let i = 0; i < allProducts.length; i += CHUNK_SIZE) {
          const chunk = allProducts.slice(i, i + CHUNK_SIZE);
          const [operation] = await this.productClient.importProducts({
            parent,
            inputConfig: {
              productInlineSource: {
                products: chunk,
              },
            },
            reconciliationMode: "INCREMENTAL",
          });
          if (typeof operation?.promise === "function") {
            const [response] = await operation.promise();
            if (response?.errorSamples && response.errorSamples.length > 0) {
              console.warn(
                `[AI Commerce Search] importProducts completed with warnings:`,
                response.errorSamples[0]?.message || response.errorSamples[0]
              );
            }
          }
        }
        return;
      } catch (err: any) {
        console.warn("[AI Commerce Search] importProducts failed, falling back to coalesced individual updates:", err.message);
      }
    }

    const primaries = allProducts.filter((p) => p.type === "PRIMARY");
    const variants = allProducts.filter((p) => p.type !== "PRIMARY");

    // Upsert primary products first to ensure the parent entity exists in Retail API
    if (primaries.length > 0) {
      await Promise.all(primaries.map((product) => this.queueProductUpdate(product)));
    }

    // Then upsert variant products so primaryProductId is guaranteed to exist
    if (variants.length > 0) {
      await Promise.all(variants.map((product) => this.queueProductUpdate(product)));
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
   * Cancels any pending coalesced update for this document before deleting.
   * For PRIMARY products, cascades deletion to child variants first to satisfy Retail API constraints.
   * Handles `NOT_FOUND` errors gracefully.
   * @param {string} indexName - The name of the index.
   * @param {string} documentId - The ID of the document to delete.
   * @returns {Promise<void>}
   */
  async deleteDocument(indexName: string, documentId: string): Promise<void> {
    const pending = this.pendingUpdates.get(documentId);
    if (pending) {
      if (pending.timer) clearTimeout(pending.timer);
      this.pendingUpdates.delete(documentId);
    }

    const branch = `projects/${this.options_.projectId}/locations/${this.options_.location || "global"}/catalogs/${this.options_.catalogId || "default_catalog"}/branches/${this.options_.branchId || "0"}`;
    const name = `${branch}/products/${documentId}`;

    try {
      // First, inspect if this product exists and has child variants that must be deleted first
      try {
        const [existing] = await this.productClient.getProduct({ name });
        if (existing?.variants && existing.variants.length > 0) {
          for (const variant of existing.variants) {
            const vId = variant.id || variant.name?.split("/").pop();
            if (vId) {
              const vPending = this.pendingUpdates.get(vId);
              if (vPending) {
                if (vPending.timer) clearTimeout(vPending.timer);
                this.pendingUpdates.delete(vId);
              }
            }
            try {
              const vName = variant.name || `${branch}/products/${vId}`;
              await this.productClient.deleteProduct({ name: vName });
            } catch (vErr: any) {
              if (vErr.code !== 5 && !vErr.message?.includes("NOT_FOUND")) {
                console.warn(`[AI Commerce Search] Failed to delete child variant ${variant.name}:`, vErr.message);
              }
            }
          }
        }
      } catch (getErr: any) {
        if (getErr.code === 5 || getErr.message?.includes("NOT_FOUND")) {
          return;
        }
      }

      await this.productClient.deleteProduct({ name });
    } catch (err: any) {
      if (err.code === 5 || err.message?.includes("NOT_FOUND")) {
        return;
      }
      // If error indicates remaining variants (e.g. race condition), parse and delete them
      if ((err.code === 3 || err.status === 3) && err.message?.includes("has variants:")) {
        const matches = err.message.match(/projects\/[^,\]\s]+/g);
        if (matches && matches.length > 0) {
          for (const variantName of matches) {
            try {
              await this.productClient.deleteProduct({ name: variantName });
            } catch (e) {}
          }
          await this.productClient.deleteProduct({ name });
          return;
        }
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
   * @param {any} [options] - Options for the search, including pagination (`limit`/`take`, `offset`/`skip`, `pageToken`), filters, sorting (`orderBy`), query expansion (`queryExpansionSpec`, `queryExpansionCondition`, `enableQueryExpansion`), and `visitorId`.
   * @returns {Promise<SearchResponse>} - The search results, including hits, estimated total hits, attribution token, facets, and `nextPageToken`.
   */
  async search(indexOrInput: any, query?: string, options?: any): Promise<SearchResponse> {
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
    
    const filterInput = opts.filter ?? opts.filters ?? (typeof indexOrInput === "object" ? (indexOrInput.filter ?? indexOrInput.filters) : undefined);
    const filterString = buildRetailFilter(filterInput);

    const searchRequest: any = {
      placement,
      query: q,
      visitorId: opts.visitorId || "default-visitor",
      pageSize: opts.limit || opts.take || 20,
      offset: opts.offset || opts.skip || 0,
      filter: filterString,
    };

    const pageToken = opts.pageToken ?? (typeof indexOrInput === "object" ? indexOrInput.pageToken : undefined);
    if (typeof pageToken === "string" && pageToken.trim().length > 0) {
      searchRequest.pageToken = pageToken.trim();
    }

    const facetSpecs = opts.facetSpecs ?? (typeof indexOrInput === "object" ? indexOrInput.facetSpecs : undefined);
    if (facetSpecs !== undefined) {
      searchRequest.facetSpecs = facetSpecs;
    } else {
      const facets = opts.facets ?? (typeof indexOrInput === "object" ? indexOrInput.facets : undefined);
      if (Array.isArray(facets)) {
        searchRequest.facetSpecs = facets.map((key: string) => ({
          facetKey: { key },
        }));
      }
    }

    const enableDynamic = opts.enableDynamicFacets ?? (typeof indexOrInput === "object" ? indexOrInput.enableDynamicFacets : undefined);
    if (enableDynamic) {
      searchRequest.dynamicFacetSpec = { mode: "ENABLED" };
    }

    const orderBy = opts.orderBy ?? (typeof indexOrInput === "object" ? indexOrInput.orderBy : undefined);
    if (typeof orderBy === "string" && orderBy.trim().length > 0) {
      const normalizedOrderBy = normalizeOrderBy(orderBy);
      if (normalizedOrderBy.length > 0) {
        searchRequest.orderBy = normalizedOrderBy;
      }
    }

    const queryExpansionSpec = opts.queryExpansionSpec ?? (typeof indexOrInput === "object" ? indexOrInput.queryExpansionSpec : undefined);
    const queryExpansionCondition = opts.queryExpansionCondition ?? (typeof indexOrInput === "object" ? indexOrInput.queryExpansionCondition : undefined);
    const enableQueryExpansion = opts.enableQueryExpansion ?? (typeof indexOrInput === "object" ? indexOrInput.enableQueryExpansion : undefined);
    if (queryExpansionSpec) {
      searchRequest.queryExpansionSpec = queryExpansionSpec;
    } else if (queryExpansionCondition) {
      searchRequest.queryExpansionSpec = { condition: queryExpansionCondition };
    } else if (enableQueryExpansion) {
      searchRequest.queryExpansionSpec = { condition: "AUTO" };
    }

    try {
      const [results, , rawResponse]: any = await this.searchClient.search(
        searchRequest,
        { autoPaginate: false }
      );

      let items: any[];
      let totalHits: number;
      let token: string = "";
      let nextPageToken: string = "";

      if (rawResponse) {
        items = Array.isArray(results) ? results : (rawResponse.results || []);
        totalHits = rawResponse.totalSize ?? items.length;
        token = rawResponse.attributionToken || "";
        nextPageToken = rawResponse.nextPageToken || "";
      } else if (results && typeof results === "object") {
        if (Array.isArray(results)) {
          if (results.length === 1 && results[0] && typeof results[0] === "object" && ("attributionToken" in results[0] || "results" in results[0])) {
            items = results[0].results || [];
            totalHits = results[0].totalSize ?? items.length;
            token = results[0].attributionToken || "";
            nextPageToken = results[0].nextPageToken || "";
          } else {
            items = results;
            totalHits = results.length;
            if (results[0] && typeof results[0] === "object") {
              nextPageToken = results[0].nextPageToken || "";
            }
          }
        } else {
          items = (results as any).results || [];
          totalHits = (results as any).totalSize ?? items.length;
          token = (results as any).attributionToken || "";
          nextPageToken = (results as any).nextPageToken || "";
        }
      } else {
        items = [];
        totalHits = 0;
      }

      let rawFacets: any[] = [];
      if (rawResponse?.facets) {
        rawFacets = rawResponse.facets;
      } else if (Array.isArray(results) && results[0]?.facets) {
        rawFacets = results[0].facets;
      } else if ((results as any)?.facets) {
        rawFacets = (results as any).facets;
      }

      const facets: SearchFacet[] = Array.isArray(rawFacets)
        ? rawFacets.map((f: any) => {
            const facet: SearchFacet = {
              key: f.key || "",
              values: Array.isArray(f.values)
                ? f.values.map((v: any) => {
                    const val: SearchFacetValue = {
                      count: typeof v.count === "string" ? parseInt(v.count, 10) : (Number(v.count) || 0),
                    };
                    if (v.value !== undefined && v.value !== null) {
                      val.value = String(v.value);
                    }
                    if (v.interval) {
                      val.interval = {
                        minimum: v.interval.minimum !== undefined ? Number(v.interval.minimum) : undefined,
                        maximum: v.interval.maximum !== undefined ? Number(v.interval.maximum) : undefined,
                      };
                    }
                    if (v.minValue !== undefined) {
                      val.minValue = Number(v.minValue);
                    }
                    if (v.maxValue !== undefined) {
                      val.maxValue = Number(v.maxValue);
                    }
                    return val;
                  })
                : [],
            };
            if (f.dynamicFacet !== undefined) {
              facet.dynamicFacet = Boolean(f.dynamicFacet);
            }
            return facet;
          })
        : [];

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
        facets,
        nextPageToken,
      };
    } catch (err: any) {
      if (err.message?.includes("PERMISSION_DENIED") || err.message?.includes("UNAUTHENTICATED") || err.message?.includes("NOT_FOUND")) {
        console.warn(`[AiSearchService] Retail API call failed (${err.message}). Returning empty results.`);
        return {
          hits: [],
          estimatedTotalHits: 0,
          attributionToken: "",
          facets: [],
          nextPageToken: "",
        };
      }
      throw err;
    }
  }

  async updateSettings(indexName: string, settings: any): Promise<void> {}
}

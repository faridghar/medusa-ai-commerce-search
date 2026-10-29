# medusa-ai-commerce-search

Google AI Commerce Search (Google Cloud Retail API / Vertex AI Search for Retail) module provider and client SDK for Medusa v2.

This package provides enterprise AI-powered search, product recommendations, real-time catalog synchronization, and user event tracking for Medusa v2 e-commerce platforms.

---

## Table of Contents

- [Features](#features)
- [Installation](#installation)
- [Automated Onboarding (1-Command GCP Setup)](#automated-onboarding-1-command-gcp-setup)
- [Configuration](#configuration)
  - [Google Cloud Retail API Credentials](#google-cloud-retail-api-credentials)
  - [medusa-config.ts](#medusa-configts)
  - [Module Options](#module-options)
- [Initial Catalog Ingestion](#initial-catalog-ingestion)
- [Store & Admin API Endpoints](#store--admin-api-endpoints)
  - [Store Search (`POST /store/ai-search/search`)](#store-search-post-storeai-searchsearch)
  - [Store Events (`POST /store/ai-search/events`)](#store-events-post-storeai-searchevents)
  - [Store Recommendations (`POST /store/ai-search/recommendations`)](#store-recommendations-post-storeai-searchrecommendations)
  - [Admin Options Mapping (`GET` & `POST /admin/ai-search/options-mapping`)](#admin-options-mapping-get--post-adminai-searchoptions-mapping)
  - [Admin Bulk Ingest (`POST /admin/ai-search/catalog/import`)](#admin-bulk-ingest-post-adminai-searchcatalogimport)
- [Storefront Client SDK (`medusa-ai-commerce-search-client`)](#storefront-client-sdk-medusa-ai-commerce-search-client)
- [Real-Time Event Subscribers](#real-time-event-subscribers)
- [Admin UI: Option Mapping](#admin-ui-option-mapping)
- [Limitations](#limitations)
- [License](#license)

---

## Features

- **Semantic & AI Search**: Natural language understanding, auto-correction, query expansion, and faceted filtering powered by Google Cloud Retail API.
- **Personalized Recommendations**: Frequently-bought-together, similar items, recommended for you, and custom serving configs.
- **Hierarchical Catalog Ingestion**: Full parent-category hierarchies (`parent_category...`), breadcrumbs, and collection metadata (`collection.id`, `collection.title`, `collection.handle`).
- **Real-Time Streaming Sync**: Automatic product indexing, debounced coalescing for high-frequency updates, and cascading variant deletion.
- **Conversion & Event Tracking**: Automated server-side purchase-complete tracking and client-side browsing event analytics.
- **Admin Option Mapping**: Map Medusa product options (e.g. `Color`, `Size`, `Material`) directly to Google Retail system attributes or custom attributes via the Medusa Admin UI.

---

## Installation

Install the backend plugin and search provider in your Medusa backend:

```bash
npm install medusa-ai-commerce-search
```

For your storefront (Next.js, Remix, Astro, or vanilla JS), install the companion client tracker:

```bash
npm install medusa-ai-commerce-search-client
```

---

## Automated Onboarding (1-Command GCP Setup)

[![Open in Cloud Shell](https://gstatic.com/cloudssh/images/open-btn.svg)](https://shell.cloud.google.com/cloudshell/open?cloudshell_git_repo=https://github.com/faridghar/medusa-ai-commerce-search.git)

You can provision and configure all required Google Cloud Retail API resources with a single automated CLI setup wizard:

```bash
npx medusa-ai-commerce-search setup
```

### What the Setup Wizard Automates:
1. **Google Cloud Authentication**: Detects your active `gcloud` account or guides you through logging in with `gcloud auth login`.
2. **Project Selection / Creation**: Selects an existing Google Cloud project from your account or provisions a new one with smart auto-generated unique project IDs and conflict retry handling.
3. **Billing Verification & Linkage**: Inspects project billing status and links an active Google Cloud Billing account (`gcloud billing projects link`).
4. **API Enablement**: Automatically enables `retail.googleapis.com` and `serviceusage.googleapis.com`.
5. **Dedicated Service Account**: Creates a dedicated service account `medusa-retail-search` and grants it `roles/retail.admin`, with automated retries and exponential backoff to handle Google Cloud IAM eventual consistency and replication delays.
6. **Credential Export & Security**: Exports the service account key JSON to `./gcp-retail-key.json` with strict file permissions (`0600`) and automatically adds it to `.gitignore`.
7. **Environment Configuration**: Safely appends or updates required variables in your `.env`:
   - `GCP_RETAIL_PROJECT_ID`: Your target Google Cloud project ID.
   - `GCP_RETAIL_KEY_PATH`: Path to your exported credentials key JSON.
8. **Catalog Verification & Terms Activation**: Checks whether the Google Cloud Retail Data Use Terms have been accepted. If unaccepted, displays the direct Cloud Console activation link and prompts to accept them before verifying and initializing the default catalog branch (`branches/0`) so search, recommendations, and sync endpoints are immediately ready to serve queries.

### Zero-Install via Google Cloud Shell
Click the **Open in Cloud Shell** button above to launch an interactive cloud environment directly in your browser. Google Cloud Shell provides a browser-based terminal with Node.js and `gcloud` pre-installed and pre-authenticated to your Google account. In the Cloud Shell terminal, simply run:

```bash
npx medusa-ai-commerce-search setup
```

### Non-Interactive & CI/CD Provisioning
To automate setup inside CI/CD pipelines, Docker environments, or scripted developer bootstrapping, pass non-interactive flags:

```bash
npx medusa-ai-commerce-search setup \
  --project-id my-ecommerce-project \
  --billing-account 012345-6789AB-CDEF01 \
  --key-path ./gcp-retail-key.json \
  --yes
```

#### CLI Options & Flags:
| Option | Alias | Default | Description |
|---|---|---|---|
| `--project-id <id>` | `-p` | Prompted | Target Google Cloud Project ID (creates if non-existent) |
| `--billing-account <id>` | `-b` | Prompted | Billing account ID to link to the project |
| `--key-path <path>` | `-k` | `./gcp-retail-key.json` | Destination path for the service account key JSON |
| `--env-file <path>` | | `./.env` | Destination `.env` file to update |
| `--service-account <name>` | `-s` | `medusa-retail-search` | Dedicated service account name |
| `--location <loc>` | `-l` | `global` | Google Cloud Retail API location |
| `--catalog-id <id>` | | `default_catalog` | Catalog ID |
| `--branch-id <id>` | | `0` | Branch ID |
| `--yes` | `-y` | `false` | Non-interactive mode (auto-accept prompts and defaults) |
| `--dry-run` | | `false` | Simulate provisioning actions without altering GCP resources |
| `--skip-catalog-verify` | | `false` | Skip Retail API catalog branch verification |
| `--help` | `-h` | | Show usage help |

---

## Configuration

### Google Cloud Retail API Credentials

Ensure you have a Google Cloud Project with the **Retail API** (or Vertex AI Search for Retail) enabled.
You can authenticate via:
1. **Automated Setup (Recommended)**: Run `npx medusa-ai-commerce-search setup` as described above to automate credentials and project setup.
2. **Application Default Credentials (ADC)**: When running in Google Cloud or with `GOOGLE_APPLICATION_CREDENTIALS` configured, `projectId` and `quotaProjectId` are automatically forwarded to Retail API clients.
3. **Service Account Key File**: Specify `keyFilename: process.env.GCP_RETAIL_KEY_PATH || "./gcp-retail-key.json"`.
4. **Explicit Credentials Object**: Pass `{ client_email: "...", private_key: "..." }`.

#### Manual GCP Console Configuration Reference
If you prefer configuring resources manually in the Google Cloud Console rather than running the CLI wizard:
1. Open the [Google Cloud Console](https://console.cloud.google.com/).
2. Create or select a Google Cloud project and ensure billing is enabled.
3. Enable the **Retail API** under **APIs & Services > Library**.
4. Navigate to **IAM & Admin > Service Accounts**, create a service account named `medusa-retail-search`, and assign the `Retail Admin` (`roles/retail.admin`) role.
5. Create and download a JSON key for the service account.
6. Save the key file to your Medusa project root as `gcp-retail-key.json` (ensure it is added to `.gitignore`).
7. Add `GCP_RETAIL_PROJECT_ID` and `GCP_RETAIL_KEY_PATH` to your `.env` file.

### medusa-config.ts

Configure `medusa-ai-commerce-search` in `medusa-config.ts` under both `modules` (as the `Modules.SEARCH` search provider) and `plugins` (to register API routes, event subscribers, and Medusa Admin extensions):

```typescript
import { defineConfig, Modules } from "@medusajs/framework/utils";

export default defineConfig({
  projectConfig: {
    // ...
  },
  modules: [
    {
      resolve: "@medusajs/medusa/search",
      options: {
        providers: [
          {
            resolve: "medusa-ai-commerce-search",
            id: "google-ai-search",
            options: {
              projectId: process.env.GCP_RETAIL_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT_ID || "my-gcp-project",
              location: process.env.MEDUSA_AI_LOCATION || "global",
              catalogId: process.env.GOOGLE_CLOUD_CATALOG_ID || "default_catalog",
              branchId: process.env.GOOGLE_CLOUD_BRANCH_ID || "0",
              servingConfigs: {
                search: "default_search",
                recommendations: "frequently_bought_together",
                "similar-items": "similar_items",
              },
              keyFilename: process.env.GCP_RETAIL_KEY_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS,
              updateDebounceMs: 1000,
            },
          },
        ],
      },
    },
  ],
  plugins: [
    {
      resolve: "medusa-ai-commerce-search",
      options: {},
    },
  ],
});
```

### Module Options

| Option | Type | Default | Description |
|---|---|---|---|
| `projectId` | `string` | **Required** | Google Cloud Project ID. Sets `projectId` and `quotaProjectId` for ADC. |
| `location` | `string` | `"global"` | Google Cloud Retail API location (`"global"`, `"us-central1"`, etc.). |
| `catalogId` | `string` | `"default_catalog"` | Catalog ID in Google Retail API. |
| `branchId` | `string` | `"0"` | Branch ID for product operations (`"0"` is default). |
| `servingConfigs` | `Record<string, string>` | `{ search: "default_search" }` | Map of logical serving config aliases to Google Cloud placement names. |
| `credentials` | `object` | `undefined` | Service account credentials object (`{ client_email, private_key }`). |
| `keyFilename` | `string` | `undefined` | Absolute path to service account JSON key file. |
| `apiEndpoint` | `string` | Derived | Custom Retail API endpoint (e.g. `"${location}-retail.googleapis.com"`). |
| `updateDebounceMs` | `number` | `1000` | Coalesce debounce delay in milliseconds for individual product updates. |
| `eventToggles` | `object` | `undefined` | `{ disableProductCreated, disableProductUpdated, disableProductDeleted }`. |

---

## Initial Catalog Ingestion

To populate your Google Cloud Retail API catalog with all existing Medusa products, run the bulk import script using the Medusa CLI:

```bash
npx medusa exec ./node_modules/medusa-ai-commerce-search/dist/scripts/import-catalog.js
```

This workflow:
- Queries Medusa products using full category hierarchies (`categories.parent_category...`) and collection metadata (`collection.id`, `collection.title`, `collection.handle`).
- Applies product option mappings defined in Medusa Admin settings.
- Batches products inline via `importProducts` with incremental reconciliation.

Alternatively, trigger the import programmatically or from an admin tool via `POST /admin/ai-search/catalog/import`.

---

## Store & Admin API Endpoints

### Store Search (`POST /store/ai-search/search`)

Searches the product catalog using Google Cloud Retail API.

**Request Body:**

```json
{
  "q": "running shoes",
  "visitorId": "visitor_xyz",
  "orderBy": "price desc",
  "enableQueryExpansion": true,
  "filters": {
    "categories": ["Shoes"],
    "price": {
      "min": 50,
      "max": 200
    },
    "attributes": {
      "sizes": ["M", "L"]
    }
  },
  "facets": ["categories", "brands", "sizes"],
  "enableDynamicFacets": true,
  "pageToken": "next_page_token_xyz",
  "options": {
    "skip": 0,
    "take": 20
  }
}
```

**Pagination, Sorting & Expansion Parameters:**
- `pageToken`: Continuation token (`nextPageToken` from a previous search response) to fetch the next page of results (accepted at the top level or inside `options`).
- `offset` / `pageSize`: Top-level pagination alternatives to `options.offset` / `options.skip` and `options.limit` / `options.take`.
- `orderBy`: Ordering expression string (e.g., `"price desc"`, `"price"`; trailing `"asc"` such as `"price asc"` is automatically normalized to `"price"` for Google Cloud Retail API).
- `queryExpansionSpec`: Object specification for query expansion (e.g., `{ condition: "AUTO" }`).
- `queryExpansionCondition`: Query expansion condition string (e.g., `"AUTO"`, `"DISABLED"`), mapped to `{ condition: queryExpansionCondition }`.
- `enableQueryExpansion`: When `true`, automatically enables `{ condition: "AUTO" }`.

**Response Body:**

```json
{
  "hits": [
    {
      "id": "prod_123",
      "title": "Air Zoom Running Shoe",
      "description": "High performance road running shoe",
      "thumbnail": "https://...",
      "price": 120,
      "currency_code": "USD"
    }
  ],
  "estimatedTotalHits": 42,
  "attributionToken": "token-123",
  "nextPageToken": "next_page_token_abc",
  "facets": [
    {
      "key": "categories",
      "values": [
        { "value": "Shoes", "count": 42 }
      ]
    }
  ]
}
```

### Store Events (`POST /store/ai-search/events`)

Records storefront user events in the Google Cloud Retail API for personalization, ranking, and recommendations.

**Request Body:**

```json
{
  "userEvent": {
    "eventType": "detail-page-view",
    "visitorId": "visitor_xyz",
    "productDetails": [
      {
        "product": { "id": "prod_123" }
      }
    ],
    "uri": "/products/air-zoom-running-shoe"
  }
}
```

Supported event types include:
- `search`
- `detail-page-view`
- `add-to-cart`
- `remove-from-cart`
- `category-page-view`
- `home-page-view`
- `shopping-cart-page-view`
- `purchase-complete`

### Store Recommendations (`POST /store/ai-search/recommendations`)

Fetches personalized product recommendations for a serving configuration.

**Request Body:**

```json
{
  "servingConfig": "recommendations",
  "userEvent": {
    "eventType": "shopping-cart-page-view",
    "visitorId": "visitor_xyz",
    "productDetails": [
      {
        "product": { "id": "prod_123" }
      }
    ]
  }
}
```

**Response Body:**

```json
{
  "results": [
    { "id": "prod_456", "product": { "title": "Running Socks" } }
  ],
  "attributionToken": "rec-token-abc"
}
```

### Admin Options Mapping (`GET` & `POST /admin/ai-search/options-mapping`)

Manages mapping of Medusa product options to Google Retail attributes in store metadata.

- `GET /admin/ai-search/options-mapping`: Returns `{ mapping: { "color": "colorInfo", "size": "sizes" }, available_options: ["color", "size"] }`.
- `POST /admin/ai-search/options-mapping`: Saves `{ mapping: { ... } }` into store metadata.

### Admin Bulk Ingest (`POST /admin/ai-search/catalog/import`)

Runs the `initial-catalog-import` workflow and returns `{ status: "completed", products: <count> }`.

---

## Storefront Client SDK (`medusa-ai-commerce-search-client`)

`medusa-ai-commerce-search-client` is a zero-dependency client that tracks user events and manages visitor cookies automatically.

### Initialization

```typescript
import { createRetailTracker } from "medusa-ai-commerce-search-client";

export const tracker = createRetailTracker({
  backendUrl: process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000",
  publishableKey: process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY,
  // Optional custom visitor ID resolver (defaults to managed '_medusa_vid' cookie):
  // getVisitorId: () => getCookie("_medusa_vid"),
  // getUserId: () => authState?.customerId,
  debug: process.env.NODE_ENV !== "production",
});
```

### Tracking Search

Pass the query, attribution token from the search response, and optionally products / product details and the URI:

```typescript
await tracker.search({
  query: "wool jacket",
  attributionToken: searchResponse.attributionToken,
  uri: window.location.pathname,
  products: ["prod_1", "prod_2"],
  orderBy: "price asc",
});
```

### Tracking Product Views (PDP)

```typescript
await tracker.detailPageView({
  productId: product.id,
  uri: window.location.pathname,
});
```

### Tracking Cart Actions

```typescript
// Add to cart
await tracker.addToCart({
  productId: item.variant.product_id,
  variantId: item.variant.id,
  quantity: item.quantity,
  cartId: cart.id,
  price: item.unit_price,
  currencyCode: cart.currency_code,
});

// Remove from cart
await tracker.removeFromCart({
  productId: item.variant.product_id,
  variantId: item.variant.id,
  quantity: item.quantity,
  cartId: cart.id,
});
```

### Tracking Browsing Pages

```typescript
// Home page
await tracker.homePageView({ uri: "/" });

// Category page
await tracker.categoryPageView({
  category: "Jackets",
  uri: "/categories/jackets",
});

// Cart drawer or cart page
await tracker.shoppingCartPageView({
  cartId: cart.id,
  items: cart.items.map((i) => ({ productId: i.product_id, quantity: i.quantity })),
  uri: "/cart",
});
```

### Tracking Purchases (Conversion)

```typescript
await tracker.purchaseComplete({
  orderId: order.id,
  revenue: order.total,
  currencyCode: order.currency_code,
  items: order.items.map((item) => ({
    productId: item.product_id,
    variantId: item.variant_id,
    quantity: item.quantity,
    price: item.unit_price,
  })),
});
```

---

## Real-Time Event Subscribers

1. **`order.placed`**:
   - Queries order items, customer ID, email, total, currency, and metadata.
   - Prefers `order.metadata.visitor_id` (or `visitorId`) before falling back to `customer_id` or `email`.
   - Maps line items to `productDetails` with quantity and writes the `purchase-complete` event to the Google Retail API.
   - Automatically resolves `AiUserEventsService` using configured module options if not registered in the root container.
2. **`product.created` / `product.updated` / `product.deleted`**:
   - Ingests or removes product documents with automatic debouncing and variant handling.

---

## Admin UI: Option Mapping

Navigate to **Settings > AI Commerce Search** (`/admin/settings/ai-search`) in the Medusa Admin dashboard to map options like:
- `size` -> `sizes`
- `color` -> `colorInfo`
- `brand` -> `brands`
- `material` -> `materials`
- `pattern` -> `patterns`
- `condition` -> `conditions`
- Custom attributes -> `attributes.<key>`

---

## Limitations

- `deleteAllDocuments` is not directly supported by Google Cloud Retail API without branch recreation. Deleting individual documents cascades variant deletion safely.

---

## License

MIT © [Farid Ghar](https://github.com/faridghar)

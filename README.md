# medusa-ai-commerce-search

Google AI Commerce Search (formerly Retail API / Vertex AI Search for Retail) module provider for Medusa v2.

## Module Options

The module can be configured with the following options:

- `projectId` (string, **required**): Your Google Cloud Project ID.
- `location` (string, optional, default: "global"): The Google Cloud location for your Retail API resources.
- `catalogId` (string, optional, default: "default_catalog"): The ID of your product catalog in Google Retail API.
- `branchId` (string, optional, default: "0"): The branch ID to use for product operations.
- `credentials` (object, optional): Google Cloud credentials object (e.g., from a service account key file).
  - `client_email` (string): Service account client email.
  - `private_key` (string): Service account private key.
- `keyFilename` (string, optional): Path to a Google Cloud service account key file.
- `servingConfigs` (Record<string, string>, optional): A map of custom serving configuration names to their IDs.
  Example: `{ search: "default_search", "featured-products": "featured_products_config" }`.
- `eventToggles` (object, optional): Toggles to disable specific product event processing.
  - `disableProductCreated` (boolean): If `true`, disables processing of `product.created` events.
  - `disableProductUpdated` (boolean): If `true`, disables processing of `product.updated` events.
  - `disableProductDeleted` (boolean): If `true`, disables processing of `product.deleted` events.

## Features
- **Search Provider**: Implements Medusa v2 `ISearchService` for core catalog search workflows.
- **Recommendations**: Serves personalized recommendations via Google AI Commerce Search serving configs.
- **Product Catalog Ingestion**:
  - Initial bulk import via direct inline batch API upload.
  - Real-time incremental streaming updates via Medusa v2 event subscribers.
  - Enhanced category handling to generate hierarchical breadcrumbs for improved search relevance.
  - Enriched product data with collection attributes (`collection`, `collection_id`, `collection_handle`) for better filtering and categorization.
- **User Event Tracking**:
  - Store API endpoint for storefront browsing, search impression/click-throughs, and cart events.
  - Automated server-side event subscribers for order placement and conversion tracking.
- **Options to Attributes Mapping (Admin UI)**:
  - Provides a dedicated settings page in the Medusa Admin console (`/admin/settings/ai-search`) to map Medusa product options (e.g., "size", "color") to Google Retail API system attributes (`sizes`, `colorInfo`, `materials`, `patterns`, `conditions`, `brands`) or custom attributes (`attributes.<custom_key>`), or to ignore them.
  - Backing API routes (`GET` and `POST /admin/ai-search/options-mapping`) are available to read and persist this mapping in Medusa store metadata.
  - This mapping is dynamically applied during product and variant indexing to ensure accurate representation in the AI Commerce Search catalog.

### Limitations
- `deleteAllDocuments` is not directly supported by Google Cloud Retail API without branch deletion. This operation will log a warning and perform no action.

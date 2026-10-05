# medusa-ai-commerce-search

Google AI Commerce Search (formerly Retail API / Vertex AI Search for Retail) module provider for Medusa v2.

## Features
- **Search Provider**: Implements Medusa v2 `ISearchService` for core catalog search workflows.
- **Recommendations**: Serves personalized recommendations via Google AI Commerce Search serving configs.
- **Product Catalog Ingestion**:
  - Initial bulk import via direct inline batch API upload.
  - Real-time incremental streaming updates via Medusa v2 event subscribers.
- **User Event Tracking**:
  - Store API endpoint for storefront browsing, search impression/click-throughs, and cart events.
  - Automated server-side event subscribers for order placement and conversion tracking.

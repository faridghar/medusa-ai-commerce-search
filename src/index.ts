import AiSearchService from "./services/ai-search";
import AiRecommendationsService from "./services/ai-recommendations";
import AiUserEventsService from "./services/ai-user-events";
import { ModuleProvider, Modules } from "@medusajs/framework/utils";
import { asValue } from "@medusajs/framework/awilix";

export default ModuleProvider(Modules.SEARCH, {
  services: [AiSearchService],
  loaders: [
    async ({ container, options }: { container: any; options?: any }) => {
      container.register({
        aiSearchService: asValue(new AiSearchService({}, options)),
        aiRecommendationsService: asValue(new AiRecommendationsService({}, options)),
        aiUserEventsService: asValue(new AiUserEventsService({}, options)),
      });
    },
  ],
});

export * from "./types";
export { default as AiSearchService, buildRetailFilter } from "./services/ai-search";
export { default as AiRecommendationsService } from "./services/ai-recommendations";
export { default as AiUserEventsService } from "./services/ai-user-events";
export { initialCatalogImportWorkflow, executeCatalogImport } from "./workflows/catalog-import";
export { syncProductToAiSearchWorkflow } from "./workflows/sync-product";

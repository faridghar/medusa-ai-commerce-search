import AiSearchService from "./services/ai-search";
import AiRecommendationsService from "./services/ai-recommendations";
import AiUserEventsService from "./services/ai-user-events";
import { ModuleProvider, Modules } from "@medusajs/framework/utils";

const services = [
  AiSearchService,
  AiRecommendationsService,
  AiUserEventsService
];

export default ModuleProvider(Modules.SEARCH, {
  services: [AiSearchService]
});

export * from "./types";

import { PredictionServiceClient } from "@google-cloud/retail";
import { AiSearchModuleOptions } from "../types";

export default class AiRecommendationsService {
  static identifier = "ai-recommendations";
  identifier = "ai-recommendations";
  protected options_: AiSearchModuleOptions;
  protected predictionClient: PredictionServiceClient;

  constructor({}, options: AiSearchModuleOptions) {
    this.options_ = options;
    const clientOptions: any = {};
    if (options.credentials) {
      clientOptions.credentials = options.credentials;
    } else if (options.keyFilename) {
      clientOptions.keyFilename = options.keyFilename;
    }
    if (options.apiEndpoint) {
      clientOptions.apiEndpoint = options.apiEndpoint;
    } else if (options.location && options.location !== "global") {
      clientOptions.apiEndpoint = `${options.location}-retail.googleapis.com`;
    }
    this.predictionClient = new PredictionServiceClient(clientOptions);
  }

  async getRecommendations(servingConfigId: string, userEvent: any) {
    const configName = this.options_.servingConfigs?.[servingConfigId] || servingConfigId;
    const servingConfig = `projects/${this.options_.projectId}/locations/${this.options_.location || "global"}/catalogs/${this.options_.catalogId || "default_catalog"}/servingConfigs/${configName}`;
    
    const [response]: any = await this.predictionClient.predict({
      placement: servingConfig,
      userEvent: userEvent
    });

    return {
      results: response.results?.map((r: any) => ({ id: r.id, product: r.product })) || [],
      attributionToken: response.attributionToken
    };
  }
}

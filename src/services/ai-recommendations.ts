import { PredictionServiceClient } from "@google-cloud/retail";
import { AiSearchModuleOptions } from "../types";

export default class AiRecommendationsService {
  protected options_: AiSearchModuleOptions;
  protected predictionClient: PredictionServiceClient;

  constructor({}, options: AiSearchModuleOptions) {
    this.options_ = options;
    const clientOptions: any = {};
    if (options.credentials) {
      clientOptions.credentials = options.credentials;
    } else if (options.keyFilename) {
      clientOptions.keyFilename = options.keyFilename;
    } else {
      clientOptions.fallback = true;
    }
    this.predictionClient = new PredictionServiceClient(clientOptions);
  }

  async getRecommendations(servingConfigId: string, userEvent: any) {
    const servingConfig = `projects/${this.options_.projectId}/locations/${this.options_.location || "global"}/catalogs/${this.options_.catalogId || "default_catalog"}/servingConfigs/${servingConfigId}`;
    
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

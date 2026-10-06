import { UserEventServiceClient } from "@google-cloud/retail";
import { AiSearchModuleOptions } from "../types";

export default class AiUserEventsService {
  static identifier = "ai-user-events";
  identifier = "ai-user-events";
  protected options_: AiSearchModuleOptions;
  protected userEventClient: UserEventServiceClient;

  constructor(cradle: any = {}, options: AiSearchModuleOptions) {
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
    this.userEventClient = new UserEventServiceClient(clientOptions);
  }

  /**
   * Writes a user event to the Google Cloud Retail API.
   * User events are used for personalization and recommendations.
   * @param {object} userEvent - The user event object to write.
   * @returns {Promise<object>} The response from the Retail API.
   */
  async writeUserEvent(userEvent: any) {
    const parent = `projects/${this.options_.projectId}/locations/${this.options_.location || "global"}/catalogs/${this.options_.catalogId || "default_catalog"}`;
    
    // Google Cloud Retail protobuf expects Int32Value ({ value: number }) for ProductDetail.quantity
    if (Array.isArray(userEvent?.productDetails)) {
      userEvent.productDetails = userEvent.productDetails.map((pd: any) => {
        if (typeof pd.quantity === "number") {
          return {
            ...pd,
            quantity: { value: pd.quantity },
          };
        }
        return pd;
      });
    }

    const [response] = await this.userEventClient.writeUserEvent({
      parent,
      userEvent
    });
    return response;
  }
}

import { UserEventServiceClient } from "@google-cloud/retail";
import { AiSearchModuleOptions } from "../types";

export default class AiUserEventsService {
  static identifier = "ai-user-events";
  identifier = "ai-user-events";
  protected options_: AiSearchModuleOptions;
  protected userEventClient: UserEventServiceClient;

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
    this.userEventClient = new UserEventServiceClient(clientOptions);
  }

  async writeUserEvent(userEvent: any) {
    const parent = `projects/${this.options_.projectId}/locations/${this.options_.location || "global"}/catalogs/${this.options_.catalogId || "default_catalog"}`;
    const [response] = await this.userEventClient.writeUserEvent({
      parent,
      userEvent
    });
    return response;
  }
}

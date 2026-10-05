export interface AiSearchModuleOptions {
  projectId: string;
  location?: string; // default "global"
  catalogId?: string; // default "default_catalog"
  branchId?: string; // default "0"
  apiEndpoint?: string;
  servingConfigs?: Record<string, string>;
  credentials?: {
    client_email: string;
    private_key: string;
  };
  keyFilename?: string;
  eventToggles?: {
    disableProductCreated?: boolean;
    disableProductUpdated?: boolean;
    disableProductDeleted?: boolean;
  };
}

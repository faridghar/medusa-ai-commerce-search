import fs from "node:fs";
import path from "node:path";

export interface GcpSmokeConfig {
  projectId: string;
  location: string;
  catalogId: string;
  servingConfigId: string;
  recommendationsServingConfigId: string;
  keyFilename?: string;
}

export interface AuthLike {
  getClient: () => Promise<{
    getAccessToken: () => Promise<string | { token?: string | null } | null | undefined>;
  }>;
}

/**
 * Resolves and validates environment configuration for the gated live GCP Retail smoke suite.
 * Fails fast with an actionable error message if `GCP_PROJECT_ID` is unset or an explicit
 * credential file path does not exist on disk.
 */
export function resolveGcpSmokeConfig(
  env: NodeJS.ProcessEnv = process.env,
  fileExists: (filePath: string) => boolean = fs.existsSync
): GcpSmokeConfig {
  const projectId = env.GCP_PROJECT_ID?.trim() || "";
  if (!projectId) {
    throw new Error(
      "[GCP Live Smoke] Missing required environment variable: GCP_PROJECT_ID.\n" +
        "To run the live Google Cloud Retail smoke suite (`npm run test:e2e:gcp`), set:\n" +
        "  - GCP_PROJECT_ID=<your-gcp-project-id> (required)\n" +
        '  - GCP_LOCATION="global" (optional, default: "global")\n' +
        '  - GCP_CATALOG_ID="default_catalog" (optional, default: "default_catalog")\n' +
        '  - GCP_SERVING_CONFIG_ID="default_search" (optional, default: "default_search")\n' +
        '  - GCP_RECOMMENDATIONS_SERVING_CONFIG_ID="recently_viewed_default" (optional, default: "recently_viewed_default")\n' +
        "And authenticate via Workload Identity Federation (OIDC), `gcloud auth application-default login`, or `GOOGLE_APPLICATION_CREDENTIALS`."
    );
  }

  let keyFilename: string | undefined;
  const explicitKeyEnvName = env.GOOGLE_APPLICATION_CREDENTIALS?.trim()
    ? "GOOGLE_APPLICATION_CREDENTIALS"
    : env.GCP_RETAIL_KEY_PATH?.trim()
      ? "GCP_RETAIL_KEY_PATH"
      : undefined;

  if (explicitKeyEnvName) {
    const rawKeyPath = env[explicitKeyEnvName]!.trim();
    const resolvedKeyPath = path.resolve(rawKeyPath);
    if (!fileExists(resolvedKeyPath)) {
      throw new Error(
        `[GCP Live Smoke] Credential file specified by ${explicitKeyEnvName} does not exist: ${resolvedKeyPath}.\n` +
          "Provide a valid Workload Identity Federation external-account JSON or service account credential path, or unset the variable to use Application Default Credentials (`gcloud auth application-default login`)."
      );
    }
    keyFilename = resolvedKeyPath;
  }

  return {
    projectId,
    location: env.GCP_LOCATION?.trim() || "global",
    catalogId: env.GCP_CATALOG_ID?.trim() || "default_catalog",
    servingConfigId: env.GCP_SERVING_CONFIG_ID?.trim() || "default_search",
    recommendationsServingConfigId:
      env.GCP_RECOMMENDATIONS_SERVING_CONFIG_ID?.trim() || "recently_viewed_default",
    keyFilename,
  };
}

/**
 * Verifies that Application Default Credentials / OIDC credentials can mint a non-empty access token
 * before executing live Retail API smoke RPCs.
 */
export async function verifyGcpSmokeCredentials(
  auth: AuthLike,
  projectId: string,
  timeoutMs: number = 8000
): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const tokenResult = await Promise.race([
      (async () => {
        const client = await auth.getClient();
        return client.getAccessToken();
      })(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Timed out after ${timeoutMs}ms waiting for Google Cloud credentials`));
        }, timeoutMs);
      }),
    ]);

    const token =
      typeof tokenResult === "string"
        ? tokenResult
        : tokenResult && typeof tokenResult === "object"
          ? tokenResult.token
          : undefined;

    if (!token || !token.trim()) {
      throw new Error("Credential provider returned an empty access token.");
    }
  } catch (err: any) {
    const reason = err?.message || String(err);
    throw new Error(
      `[GCP Live Smoke] Failed to acquire Google Cloud credentials for project "${projectId}": ${reason}\n` +
        "Configure credentials before running `npm run test:e2e:gcp` via one of:\n" +
        "  1. GitHub Actions Workload Identity Federation (OIDC) via `google-github-actions/auth@v2`\n" +
        "  2. Local Application Default Credentials: `gcloud auth application-default login`\n" +
        "  3. Credential file path in `GOOGLE_APPLICATION_CREDENTIALS` or `GCP_RETAIL_KEY_PATH`"
    );
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

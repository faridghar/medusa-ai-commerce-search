import path from "node:path";
import { describe, it, expect, vi } from "vitest";
import { resolveGcpSmokeConfig, verifyGcpSmokeCredentials } from "../../../tests/e2e/preflight";

describe("Live GCP Smoke Suite Preflight (resolveGcpSmokeConfig & verifyGcpSmokeCredentials)", () => {
  it("fails fast with an actionable message when GCP_PROJECT_ID is missing or blank", () => {
    expect(() => resolveGcpSmokeConfig({})).toThrow(/Missing required environment variable: GCP_PROJECT_ID/);
    expect(() => resolveGcpSmokeConfig({ GCP_PROJECT_ID: "   " })).toThrow(
      /Missing required environment variable: GCP_PROJECT_ID/
    );
  });

  it("applies sensible defaults for optional Retail API placement variables", () => {
    const config = resolveGcpSmokeConfig({ GCP_PROJECT_ID: "my-retail-project" });
    expect(config).toEqual({
      projectId: "my-retail-project",
      location: "global",
      catalogId: "default_catalog",
      servingConfigId: "default_search",
      recommendationsServingConfigId: "recently_viewed_default",
      keyFilename: undefined,
    });
  });

  it("honors explicit optional overrides and existing credential file paths", () => {
    const config = resolveGcpSmokeConfig(
      {
        GCP_PROJECT_ID: "  prod-retail-123  ",
        GCP_LOCATION: "us-central1",
        GCP_CATALOG_ID: "custom_catalog",
        GCP_SERVING_CONFIG_ID: "custom_search",
        GCP_RECOMMENDATIONS_SERVING_CONFIG_ID: "similar_items",
        GOOGLE_APPLICATION_CREDENTIALS: "/tmp/gha-oidc-creds.json",
      },
      (p) => p === path.resolve("/tmp/gha-oidc-creds.json")
    );

    expect(config).toEqual({
      projectId: "prod-retail-123",
      location: "us-central1",
      catalogId: "custom_catalog",
      servingConfigId: "custom_search",
      recommendationsServingConfigId: "similar_items",
      keyFilename: path.resolve("/tmp/gha-oidc-creds.json"),
    });
  });

  it("fails fast when GOOGLE_APPLICATION_CREDENTIALS or GCP_RETAIL_KEY_PATH points to a missing file", () => {
    expect(() =>
      resolveGcpSmokeConfig(
        {
          GCP_PROJECT_ID: "my-retail-project",
          GOOGLE_APPLICATION_CREDENTIALS: "/nonexistent/oidc-creds.json",
        },
        () => false
      )
    ).toThrow(/GOOGLE_APPLICATION_CREDENTIALS does not exist: .*oidc-creds\.json/);

    expect(() =>
      resolveGcpSmokeConfig(
        {
          GCP_PROJECT_ID: "my-retail-project",
          GCP_RETAIL_KEY_PATH: "/nonexistent/retail-key.json",
        },
        () => false
      )
    ).toThrow(/GCP_RETAIL_KEY_PATH does not exist: .*retail-key\.json/);
  });

  it("verifies ADC/OIDC access token acquisition and formats actionable errors on auth failure", async () => {
    await expect(
      verifyGcpSmokeCredentials(
        {
          getClient: vi.fn().mockResolvedValue({
            getAccessToken: vi.fn().mockResolvedValue({ token: "ya29.oidc-short-lived-token" }),
          }),
        },
        "my-retail-project"
      )
    ).resolves.toBeUndefined();

    await expect(
      verifyGcpSmokeCredentials(
        {
          getClient: vi.fn().mockRejectedValue(new Error("Could not load the default credentials")),
        },
        "my-retail-project"
      )
    ).rejects.toThrow(
      /Failed to acquire Google Cloud credentials for project "my-retail-project": Could not load the default credentials/
    );

    await expect(
      verifyGcpSmokeCredentials(
        {
          getClient: vi.fn().mockResolvedValue({
            getAccessToken: vi.fn().mockResolvedValue({ token: "" }),
          }),
        },
        "my-retail-project"
      )
    ).rejects.toThrow(/Credential provider returned an empty access token/);
  });
});

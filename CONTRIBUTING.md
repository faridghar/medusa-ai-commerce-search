# Contributing to medusa-ai-commerce-search

Thank you for your interest in contributing to `medusa-ai-commerce-search`! This repository hosts both the Medusa v2 Google Cloud Retail API module provider/plugin (`medusa-ai-commerce-search`) and the companion zero-dependency storefront tracking SDK (`medusa-ai-commerce-search-client` under `packages/client`).

## Prerequisites

- **Node.js**: `22.22+` (Node.js 22 LTS or newer)
- **npm**: `10+` (workspace-aware; `packages/*` is configured via npm workspaces in the root `package.json`)

## Local Development Setup

1. **Clone the repository** and install workspace dependencies from the repository root:

   ```bash
   git clone https://github.com/faridghar/medusa-ai-commerce-search.git
   cd medusa-ai-commerce-search
   npm install
   ```

   For clean reproducible installs matching CI, run `npm ci`.

2. **Build all packages** (Medusa Admin UI extension, backend CJS/ESM bundles, TypeScript declarations, and `packages/client`):

   ```bash
   npm run build
   ```

3. **Run the offline test suite** (root Vitest unit + SDK-contract suites and `packages/client` Vitest suite — 100% offline, `$0`):

   ```bash
   npm test
   ```

## Testing Architecture (3-Layer Strategy)

Automated tests are split into three layers so pull requests stay fast, deterministic, and `$0` while still catching `@google-cloud/retail` SDK regressions and allowing on-demand verification against a real Google Cloud Retail catalog:

1. **Layer 1 — Offline Unit Tests (`npm test`)**:
   - Located in `src/**/*.test.ts`, `src/**/*.spec.ts`, and `packages/client/src/**/*.test.ts`.
   - Mock external boundaries (`@google-cloud/retail`, `gcloud` CLI, `fetch`) and run automatically on every push and pull request in `.github/workflows/ci.yml`.
2. **Layer 2 — Offline SDK Contract Tests (`npm test`)**:
   - Located in `src/services/__tests__/retail-sdk-contract.spec.ts` with recorded Vertex AI Search for Commerce fixtures under `src/services/__tests__/fixtures/`.
   - Instantiate the real `@google-cloud/retail` GAPIC clients (`SearchServiceClient`, `UserEventServiceClient`, `PredictionServiceClient`, `ProductServiceClient`) and round-trip requests and recorded responses through gRPC protobuf wire serialization offline, verifying Dependabot/SDK upgrades at `$0` without live credentials.
3. **Layer 3 — Gated Live GCP Retail Smoke Suite (`npm run test:e2e:gcp`)**:
   - Configured in `vitest.e2e.config.ts` (`tests/e2e/`), explicitly excluded from `vitest.config.ts`, `npm test`, and `npm run build`.
   - Fails fast with an actionable error if `GCP_PROJECT_ID` or Google Cloud credentials are missing; when configured, runs 3 minimal low-cost calls (1 `search`, 1 `writeUserEvent`, 1 `predict`).
   - Run locally with Application Default Credentials (`gcloud auth application-default login` or `GOOGLE_APPLICATION_CREDENTIALS`):

     ```bash
     GCP_PROJECT_ID=my-gcp-project npm run test:e2e:gcp
     ```

     Optional environment overrides: `GCP_LOCATION` (default `"global"`), `GCP_CATALOG_ID` (default `"default_catalog"`), `GCP_SERVING_CONFIG_ID` (default `"default_search"`), and `GCP_RECOMMENDATIONS_SERVING_CONFIG_ID` (default `"recently_viewed_default"`).
   - **GitHub Actions OIDC (`Live GCP Retail Smoke`)**: `.github/workflows/live-smoke.yml` runs **only** on manual `workflow_dispatch` (never on `pull_request` or fork PRs) and authenticates keylessly via `google-github-actions/auth@v2` Workload Identity Federation (`id-token: write`). Configure these GitHub repository variables (`Settings > Secrets and variables > Actions > Variables`) to enable it:
     - `GCP_WORKLOAD_IDENTITY_PROVIDER` — Full Workload Identity Provider resource name (`projects/<number>/locations/global/workloadIdentityPools/<pool>/providers/<provider>`)
     - `GCP_SERVICE_ACCOUNT` — Service account email granted `roles/retail.admin` and `roles/iam.workloadIdentityUser`
     - `GCP_PROJECT_ID` — Target Google Cloud project ID (plus optional `GCP_LOCATION`, `GCP_CATALOG_ID`, `GCP_SERVING_CONFIG_ID`, `GCP_RECOMMENDATIONS_SERVING_CONFIG_ID` variables)

## Repository Layout

- `src/` — Medusa v2 search service, recommendations & user-event services, Store/Admin API routes, workflows, subscribers, Admin UI settings page, and the `setup` / `import-catalog` scripts.
- `tests/e2e/` — Gated live Google Cloud Retail API smoke suite (`npm run test:e2e:gcp`).
- `bin/cli.js` — CLI entrypoint (`npx medusa-ai-commerce-search setup`).
- `packages/client/` — Storefront event-tracking client (`medusa-ai-commerce-search-client`).
- `scripts/build-admin.js` — Medusa Admin UI bundler script.

## Opening Issues & Discussions

- **Questions & General Feedback**: Use [GitHub Discussions](https://github.com/faridghar/medusa-ai-commerce-search/discussions) for usage questions, integration help, and general feedback.
- **Bug Reports**: Open an issue using the **Bug Report** form with your `medusa-ai-commerce-search`, `@medusajs/framework`, and Node.js versions, minimal reproduction steps, expected vs. actual behavior, and sanitized logs.
- **Feature Requests**: Open an issue using the **Feature Request** form describing the problem/use case, proposed API or UX, and any alternatives considered.
- **Security Vulnerabilities**: Do **not** open a public issue. Follow the private reporting instructions in [SECURITY.md](./SECURITY.md).

> **Important:** Never include Google Cloud service account JSON keys (`gcp-retail-key.json`), `private_key` material, API keys, or sensitive `.env` values in issues, pull requests, or test fixtures.

## Submitting Pull Requests

1. Create a feature or fix branch from `main`.
2. Keep each pull request focused on a single cohesive change and link any related issue (e.g., `Closes #123`).
3. **Commit Messages**: Follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`), e.g. `fix(ai-search): handle empty facet values`.
4. **Testing Expectations**:
   - Add or update unit tests (`src/**/*.test.ts`, `packages/client/src/**/*.test.ts`) for behavior changes and bug fixes.
   - Test observable public interfaces and behavior. Mock external boundaries such as `@google-cloud/retail` clients or `gcloud` subprocess calls so tests run deterministically offline without live Google Cloud credentials.
5. **Documentation**: Update `README.md` (and CLI `--help` output if applicable) whenever module options, API endpoints, client methods, or CLI flags change.
6. Verify `npm run build` and `npm test` pass locally before opening your pull request against `main`.

All pull requests targeting `main` run automated CI checks via GitHub Actions and require review and approval from the repository maintainer (`@faridghar`) before merging.

# Contributing to medusa-ai-commerce-search

Thank you for your interest in contributing to `medusa-ai-commerce-search`! This repository hosts both the Medusa v2 Google Cloud Retail API module provider/plugin (`medusa-ai-commerce-search`) and the companion zero-dependency storefront tracking SDK (`medusa-ai-commerce-search-client` under `packages/client`).

## Prerequisites

- **Node.js**: `22.20+` (Node.js 22 LTS or newer)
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

3. **Run the test suite** (root Vitest suite and `packages/client` Vitest suite):

   ```bash
   npm test
   ```

## Repository Layout

- `src/` — Medusa v2 search service, recommendations & user-event services, Store/Admin API routes, workflows, subscribers, Admin UI settings page, and the `setup` / `import-catalog` scripts.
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

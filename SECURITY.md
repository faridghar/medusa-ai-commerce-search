# Security Policy

## Supported Versions

Security updates are applied to the latest `1.x` release line on `main`:

| Version | Supported          |
| ------- | ------------------ |
| 1.0.x   | :white_check_mark: |
| < 1.0   | :x:                |

## Reporting a Vulnerability

Please **do not** report suspected security vulnerabilities through public GitHub issues, pull requests, or discussions.

Instead, report vulnerabilities privately through one of the following channels:

1. **GitHub Private Vulnerability Reporting (Preferred)**:
   Submit a private advisory directly on GitHub at:
   <https://github.com/faridghar/medusa-ai-commerce-search/security/advisories/new>
2. **Email**:
   Send a report to **faridghar@gmail.com** with the subject line `[SECURITY] medusa-ai-commerce-search: <brief summary>`.

### What to Include

To help investigate and resolve the issue quickly, please include:

- Affected package (`medusa-ai-commerce-search` and/or `medusa-ai-commerce-search-client`) and version.
- Affected component (e.g., Store/Admin API routes, setup CLI, catalog sync, storefront tracker).
- Clear description of the vulnerability and its potential security impact.
- Minimal reproduction steps or proof-of-concept (**with all real Google Cloud credentials, service account keys, and private keys redacted**).

### Response Process

- You can expect an initial acknowledgment within **72 hours** of your report.
- Once confirmed, a fix will be prepared and coordinated privately before public disclosure and a patched release is published.

## Credential Hygiene Reminder

When running `medusa-ai-commerce-search` in development or production:

- Never commit Google Cloud service account key files (such as `gcp-retail-key.json`) or `.env` files to version control.
- If a Google Cloud service account key is ever accidentally exposed, immediately delete and rotate the key in **Google Cloud Console > IAM & Admin > Service Accounts**.

import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import * as readline from "node:readline/promises";
import { CatalogServiceClient } from "@google-cloud/retail";

export interface SetupOptions {
  projectId?: string;
  billingAccount?: string;
  keyPath?: string;
  envFile?: string;
  serviceAccount?: string;
  location?: string;
  catalogId?: string;
  branchId?: string;
  yes?: boolean;
  dryRun?: boolean;
  skipCatalogVerify?: boolean;
  help?: boolean;
}

export interface SetupIO {
  prompt: (question: string) => Promise<string>;
  confirm: (question: string, defaultValue?: boolean) => Promise<boolean>;
  log: (message: string) => void;
  error: (message: string) => void;
  warn: (message: string) => void;
  success: (message: string) => void;
}

export type ExecFn = (
  cmd: string,
  args: string[],
  options?: { input?: string; timeoutMs?: number }
) => Promise<{ stdout: string; stderr: string; code: number }>;

export const defaultExecFn: ExecFn = (cmd, args, options) => {
  const timeoutMs = options?.timeoutMs ?? 30000;
  return new Promise((resolve) => {
    let resolved = false;
    let stdout = "";
    let stderr = "";

    let timer: NodeJS.Timeout | undefined;
    let killTimer: NodeJS.Timeout | undefined;

    const cleanupTimers = () => {
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
      if (killTimer) {
        clearTimeout(killTimer);
        killTimer = undefined;
      }
    };

    const finish = (result: { stdout: string; stderr: string; code: number }) => {
      if (resolved) return;
      resolved = true;
      cleanupTimers();
      resolve(result);
    };

    const cp = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        try {
          cp.kill("SIGTERM");
        } catch {
          // process may already have terminated
        }
        killTimer = setTimeout(() => {
          try {
            cp.kill("SIGKILL");
          } catch {
            // process may already have terminated
          }
        }, 2000);
        killTimer.unref?.();

        finish({
          stdout,
          stderr: `Command timed out after ${timeoutMs}ms: ${cmd} ${args.join(" ")}`,
          code: 124,
        });
      }, timeoutMs);
      timer.unref?.();
    }

    if (options?.input) {
      cp.stdin.write(options.input);
      cp.stdin.end();
    }
    cp.stdout.on("data", (data) => (stdout += data.toString()));
    cp.stderr.on("data", (data) => (stderr += data.toString()));
    cp.on("error", (err) => {
      finish({ stdout, stderr: err.message, code: 1 });
    });
    cp.on("close", (code) => {
      finish({ stdout, stderr, code: code ?? 0 });
    });
  });
};

export function createDefaultIO(isInteractive: boolean = Boolean(process.stdin.isTTY)): SetupIO {
  return {
    prompt: async (question: string): Promise<string> => {
      if (!isInteractive) {
        throw new Error(`Cannot prompt for "${question}" in non-interactive mode. Please provide command-line flags.`);
      }
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      try {
        const answer = await rl.question(question);
        return answer.trim();
      } finally {
        rl.close();
      }
    },
    confirm: async (question: string, defaultValue = true): Promise<boolean> => {
      if (!isInteractive) {
        return defaultValue;
      }
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      try {
        const hint = defaultValue ? "(Y/n)" : "(y/N)";
        const answer = (await rl.question(`${question} ${hint}: `)).trim().toLowerCase();
        if (!answer) return defaultValue;
        return answer === "y" || answer === "yes";
      } finally {
        rl.close();
      }
    },
    log: (msg: string) => console.log(msg),
    error: (msg: string) => console.error(msg),
    warn: (msg: string) => console.warn(msg),
    success: (msg: string) => console.log(msg),
  };
}

export function parseCliArgs(argv: string[]): { command?: string; options: SetupOptions } {
  const options: SetupOptions = {
    keyPath: "./gcp-retail-key.json",
    envFile: "./.env",
    serviceAccount: "medusa-retail-search",
    location: "global",
    catalogId: "default_catalog",
    branchId: "0",
    yes: false,
    dryRun: false,
    skipCatalogVerify: false,
    help: false,
  };

  let command: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];

    if (!arg.startsWith("-") && !command) {
      command = arg;
      continue;
    }

    if (arg === "-h" || arg === "--help") {
      options.help = true;
    } else if (arg === "-y" || arg === "--yes") {
      options.yes = true;
    } else if (arg === "--dry-run") {
      options.dryRun = true;
    } else if (arg === "--skip-catalog-verify") {
      options.skipCatalogVerify = true;
    } else if (arg === "-p" || arg === "--project-id") {
      options.projectId = argv[++i];
    } else if (arg.startsWith("--project-id=")) {
      options.projectId = arg.split("=")[1];
    } else if (arg === "-b" || arg === "--billing-account") {
      options.billingAccount = argv[++i];
    } else if (arg.startsWith("--billing-account=")) {
      options.billingAccount = arg.split("=")[1];
    } else if (arg === "-k" || arg === "--key-path") {
      options.keyPath = argv[++i];
    } else if (arg.startsWith("--key-path=")) {
      options.keyPath = arg.split("=")[1];
    } else if (arg === "--env-file") {
      options.envFile = argv[++i];
    } else if (arg.startsWith("--env-file=")) {
      options.envFile = arg.split("=")[1];
    } else if (arg === "-s" || arg === "--service-account") {
      options.serviceAccount = argv[++i];
    } else if (arg.startsWith("--service-account=")) {
      options.serviceAccount = arg.split("=")[1];
    } else if (arg === "-l" || arg === "--location") {
      options.location = argv[++i];
    } else if (arg.startsWith("--location=")) {
      options.location = arg.split("=")[1];
    } else if (arg === "--catalog-id") {
      options.catalogId = argv[++i];
    } else if (arg.startsWith("--catalog-id=")) {
      options.catalogId = arg.split("=")[1];
    } else if (arg === "--branch-id") {
      options.branchId = argv[++i];
    } else if (arg.startsWith("--branch-id=")) {
      options.branchId = arg.split("=")[1];
    }
  }

  return { command, options };
}

export function getHelpText(): string {
  return `
Google Cloud Retail API Setup Wizard for Medusa AI Commerce Search

Usage:
  npx medusa-ai-commerce-search setup [options]

Commands:
  setup                    Run the automated GCP provisioning wizard

Options:
  -p, --project-id <id>        Google Cloud Project ID (creates if doesn't exist)
  -b, --billing-account <id>   Google Cloud Billing Account ID to link
  -k, --key-path <path>        Service account key export path (default: ./gcp-retail-key.json)
      --env-file <path>        Path to target .env file (default: ./.env)
  -s, --service-account <name> Dedicated service account name (default: medusa-retail-search)
  -l, --location <location>    Retail API location (default: global)
      --catalog-id <id>        Retail catalog ID (default: default_catalog)
      --branch-id <id>         Retail branch ID (default: 0)
  -y, --yes                    Non-interactive mode: accept defaults and proceed automatically
      --dry-run                Simulate actions without executing GCP mutation commands
      --skip-catalog-verify    Skip Retail API catalog branch verification
  -h, --help                   Display this help message

Google Cloud Shell (Zero-Install):
  Click "Open in Cloud Shell" in README.md or visit:
  https://shell.cloud.google.com/
`;
}

export async function checkGcloudInstalled(exec: ExecFn = defaultExecFn): Promise<boolean> {
  try {
    const { code } = await exec("gcloud", ["--version"]);
    return code === 0;
  } catch {
    return false;
  }
}

export async function getGcloudAuthAccount(exec: ExecFn = defaultExecFn): Promise<string | null> {
  try {
    const { stdout, code } = await exec("gcloud", [
      "auth",
      "list",
      "--filter=status:ACTIVE",
      "--format=value(account)",
    ]);
    if (code === 0 && stdout.trim()) {
      const accounts = stdout.trim().split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      return accounts[0] || null;
    }
    return null;
  } catch {
    return null;
  }
}

export interface ProjectInfo {
  projectId: string;
  name: string;
  parent?: {
    id?: string;
    type?: string;
  };
}

export function formatProjectParent(parent?: { id?: string; type?: string }): string {
  if (!parent || !parent.id) {
    return "";
  }
  const rawType = (parent.type || "").trim().toLowerCase();
  const typeLabel = rawType === "organization" ? "org" : rawType || "org";
  return ` [${typeLabel}: ${parent.id}]`;
}

export async function listProjects(
  exec: ExecFn = defaultExecFn
): Promise<ProjectInfo[]> {
  try {
    const { stdout, code } = await exec("gcloud", [
      "projects",
      "list",
      "--filter=lifecycleState:ACTIVE",
      "--format=json(projectId,name,parent.id,parent.type)",
    ]);
    if (code === 0 && stdout.trim()) {
      const parsed = JSON.parse(stdout.trim());
      if (Array.isArray(parsed)) {
        return parsed.map((p) => {
          const item: ProjectInfo = {
            projectId: p.projectId || p.id,
            name: p.name || p.projectId || p.id,
          };
          if (p.parent && (p.parent.id || p.parent.type)) {
            item.parent = {
              id: p.parent.id !== undefined && p.parent.id !== null ? String(p.parent.id) : undefined,
              type: p.parent.type !== undefined && p.parent.type !== null ? String(p.parent.type) : undefined,
            };
          }
          return item;
        });
      }
    }
    return [];
  } catch {
    return [];
  }
}

export async function describeProject(
  projectId: string,
  exec: ExecFn = defaultExecFn
): Promise<{ projectId: string; name: string } | null> {
  try {
    const { stdout, code } = await exec("gcloud", [
      "projects",
      "describe",
      projectId,
      "--format=json(projectId,name)",
    ]);
    if (code === 0 && stdout.trim()) {
      const parsed = JSON.parse(stdout.trim());
      return {
        projectId: parsed.projectId || projectId,
        name: parsed.name || projectId,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function createProject(
  projectId: string,
  name?: string,
  exec: ExecFn = defaultExecFn
): Promise<void> {
  const args = ["projects", "create", projectId];
  if (name) {
    args.push(`--name=${name}`);
  }
  const { stderr, code } = await exec("gcloud", args);
  if (code !== 0) {
    throw new Error(`Failed to create Google Cloud project '${projectId}': ${stderr}`);
  }
}

export function generateUniqueProjectId(base: string = "medusa-retail"): string {
  let cleanBase = (base || "medusa-retail")
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+/, "")
    .replace(/-+$/, "")
    .replace(/-\d{6}$/, "");

  if (!cleanBase || !/^[a-z]/.test(cleanBase)) {
    cleanBase = cleanBase ? `p-${cleanBase}` : "medusa-retail";
  }

  cleanBase = cleanBase.slice(0, 23).replace(/-+$/, "");
  if (!cleanBase || !/^[a-z]/.test(cleanBase)) {
    cleanBase = "medusa-retail";
  }

  const randomSuffix = Math.floor(100000 + Math.random() * 900000).toString();
  return `${cleanBase}-${randomSuffix}`;
}

export async function createProjectWithRetry(
  initialProjectId: string,
  options: { name?: string; dryRun?: boolean; yes?: boolean } = {},
  io: SetupIO = createDefaultIO(),
  exec: ExecFn = defaultExecFn
): Promise<string> {
  let currentId = initialProjectId;
  const maxRetries = 10;
  let attempts = 0;

  while (true) {
    attempts++;
    io.log(`Creating project '${currentId}'...`);
    if (!options.dryRun) {
      try {
        await createProject(currentId, options.name, exec);
      } catch (err: any) {
        const errMsg = err instanceof Error ? err.message : String(err);
        const isCollision = /already in use|already exists|already_exists/i.test(errMsg);
        if (!isCollision) {
          throw err;
        }

        if (attempts >= maxRetries) {
          throw new Error(
            `Failed to create Google Cloud project after ${maxRetries} collision retries: ${errMsg}`
          );
        }

        const suggestedId = generateUniqueProjectId(currentId);

        if (options.yes) {
          io.warn(
            `Project ID '${currentId}' is already in use. Retrying with suggested unique ID: ${suggestedId}...`
          );
          currentId = suggestedId;
          continue;
        }

        io.warn(`\n⚠️  Google Cloud Project IDs must be globally unique across all Google Cloud customers.`);
        io.warn(`The project ID '${currentId}' is already taken.`);
        io.log(`\nSuggested alternative: ${suggestedId}\n`);
        io.log(`Options:`);
        io.log(`  [1] Accept suggested ID: ${suggestedId}`);
        io.log(`  [2] Input another custom ID\n`);

        while (true) {
          const choice = (await io.prompt("Choose option [1/2] (default: 1): ")).trim();
          if (choice === "" || choice === "1") {
            currentId = suggestedId;
            break;
          } else if (choice === "2") {
            while (true) {
              const customId = (await io.prompt("Enter new Project ID: ")).trim();
              if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(customId)) {
                io.error(
                  "Project ID must be 6-30 characters, start with a lowercase letter, and contain only lowercase letters, digits, and hyphens."
                );
                continue;
              }
              currentId = customId;
              break;
            }
            break;
          } else {
            io.error("Invalid choice. Please select 1 or 2.");
          }
        }

        continue;
      }
    }
    io.success(`✔ Created Google Cloud project: ${currentId}`);
    return currentId;
  }
}

export async function setGcloudProject(
  projectId: string,
  exec: ExecFn = defaultExecFn
): Promise<void> {
  await exec("gcloud", ["config", "set", "project", projectId]);
}

export async function checkBilling(
  projectId: string,
  exec: ExecFn = defaultExecFn
): Promise<{ enabled: boolean; account?: string }> {
  try {
    const { stdout, stderr, code } = await exec("gcloud", [
      "billing",
      "projects",
      "describe",
      projectId,
      `--billing-project=${projectId}`,
      "--quiet",
      "--format=json(billingAccountName,billingEnabled)",
    ]);
    if (code !== 0 || /SERVICE_DISABLED|PERMISSION_DENIED/i.test(stderr || "")) {
      return { enabled: false };
    }
    if (stdout.trim()) {
      const parsed = JSON.parse(stdout.trim());
      return {
        enabled: Boolean(parsed.billingEnabled),
        account: parsed.billingAccountName
          ? parsed.billingAccountName.replace(/^billingAccounts\//, "")
          : undefined,
      };
    }
  } catch {
    // fallback
  }
  return { enabled: false };
}

export async function listBillingAccounts(
  exec: ExecFn = defaultExecFn,
  projectId?: string
): Promise<Array<{ id: string; displayName: string }>> {
  const parseAccounts = (stdout: string): Array<{ id: string; displayName: string }> => {
    if (!stdout.trim()) return [];
    try {
      const parsed = JSON.parse(stdout.trim());
      if (Array.isArray(parsed)) {
        return parsed.map((a) => {
          const rawName = a.name || "";
          const id = rawName.replace(/^billingAccounts\//, "");
          return {
            id,
            displayName: a.displayName || id,
          };
        });
      }
    } catch {
      // ignore parse error
    }
    return [];
  };

  // 1. First query without --billing-project (billing accounts are account-level resources)
  try {
    const { stdout, code } = await exec("gcloud", [
      "billing",
      "accounts",
      "list",
      "--filter=open=true",
      "--quiet",
      "--format=json(name,displayName,open)",
    ]);
    if (code === 0) {
      return parseAccounts(stdout);
    }
  } catch {
    // If the call throws, fall through to retry if projectId is provided
  }

  // 2. Fallback: if exit code !== 0 and projectId is provided, retry with --billing-project
  if (projectId) {
    try {
      const { stdout, code } = await exec("gcloud", [
        "billing",
        "accounts",
        "list",
        "--filter=open=true",
        "--quiet",
        `--billing-project=${projectId}`,
        "--format=json(name,displayName,open)",
      ]);
      if (code === 0) {
        return parseAccounts(stdout);
      }
    } catch {
      // fallback failed
    }
  }

  return [];
}

export async function linkBilling(
  projectId: string,
  billingAccount: string,
  exec: ExecFn = defaultExecFn
): Promise<void> {
  const cleanId = billingAccount.replace(/^billingAccounts\//, "");
  let res: { stdout: string; stderr: string; code: number };

  try {
    res = await exec("gcloud", [
      "billing",
      "projects",
      "link",
      projectId,
      `--billing-account=${cleanId}`,
      `--billing-project=${projectId}`,
      "--quiet",
    ]);
  } catch (err: any) {
    const errMsg = err?.message || String(err);
    if (/USER_PROJECT_DENIED|SERVICE_DISABLED/i.test(errMsg)) {
      res = await exec("gcloud", [
        "billing",
        "projects",
        "link",
        projectId,
        `--billing-account=${cleanId}`,
        "--quiet",
      ]);
      if (res.code !== 0) {
        throw new Error(`Failed to link billing account '${cleanId}' to project '${projectId}': ${res.stderr}`);
      }
      return;
    }
    throw err;
  }

  if (res.code !== 0) {
    const errorText = `${res.stderr || ""} ${res.stdout || ""}`;
    if (/USER_PROJECT_DENIED|SERVICE_DISABLED/i.test(errorText)) {
      res = await exec("gcloud", [
        "billing",
        "projects",
        "link",
        projectId,
        `--billing-account=${cleanId}`,
        "--quiet",
      ]);
    }
  }

  if (res.code !== 0) {
    throw new Error(`Failed to link billing account '${cleanId}' to project '${projectId}': ${res.stderr}`);
  }
}

export async function enableServices(
  projectId: string,
  services: string[] = ["retail.googleapis.com", "serviceusage.googleapis.com"],
  exec: ExecFn = defaultExecFn
): Promise<void> {
  const { stderr, code } = await exec("gcloud", [
    "services",
    "enable",
    ...services,
    `--project=${projectId}`,
    "--quiet",
  ]);
  if (code !== 0) {
    throw new Error(`Failed to enable APIs (${services.join(", ")}) on project '${projectId}': ${stderr}`);
  }
}

export const enableApis = enableServices;

export async function checkServiceAccountExists(
  projectId: string,
  email: string,
  exec: ExecFn = defaultExecFn
): Promise<boolean> {
  try {
    const { code } = await exec("gcloud", [
      "iam",
      "service-accounts",
      "describe",
      email,
      `--project=${projectId}`,
      "--format=json(email)",
    ]);
    return code === 0;
  } catch {
    return false;
  }
}

export async function createServiceAccount(
  projectId: string,
  name: string = "medusa-retail-search",
  displayName: string = "Medusa AI Commerce Search",
  exec: ExecFn = defaultExecFn
): Promise<{ email: string }> {
  const { stderr, code } = await exec("gcloud", [
    "iam",
    "service-accounts",
    "create",
    name,
    `--display-name=${displayName}`,
    `--project=${projectId}`,
  ]);
  if (code !== 0) {
    throw new Error(`Failed to create service account '${name}' on project '${projectId}': ${stderr}`);
  }
  return { email: `${name}@${projectId}.iam.gserviceaccount.com` };
}

export interface IamRetryOptions {
  maxAttempts?: number;
  maxRetries?: number;
  delayMs?: number;
  backoffFactor?: number;
  sleepFn?: (ms: number) => Promise<void>;
  onRetry?: (attempt: number, delayMs: number, error: string) => void;
}

export function isPropagationError(err?: string | null): boolean {
  return Boolean(err && /does not exist|INVALID_ARGUMENT|not found|not_found/i.test(err));
}

export async function bindServiceAccountRole(
  projectId: string,
  email: string,
  role: string = "roles/retail.admin",
  exec: ExecFn = defaultExecFn,
  retryOptions?: IamRetryOptions
): Promise<void> {
  const maxAttempts = retryOptions?.maxAttempts ?? retryOptions?.maxRetries ?? 6;
  const initialDelay = retryOptions?.delayMs ?? 2000;
  const backoffFactor = retryOptions?.backoffFactor ?? 1.5;
  const sleep = retryOptions?.sleepFn ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));

  let lastStderr = "";
  let currentDelay = initialDelay;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let res: { stdout: string; stderr: string; code: number };
    try {
      res = await exec("gcloud", [
        "projects",
        "add-iam-policy-binding",
        projectId,
        `--member=serviceAccount:${email}`,
        `--role=${role}`,
        "--quiet",
      ]);
    } catch (err: any) {
      const errMsg = err instanceof Error ? err.message : String(err);
      lastStderr = errMsg;
      const isProp = isPropagationError(errMsg);
      if (!isProp || attempt >= maxAttempts) {
        throw new Error(`Failed to bind role '${role}' to '${email}': ${errMsg}`);
      }
      retryOptions?.onRetry?.(attempt, currentDelay, errMsg);
      if (currentDelay > 0) {
        await sleep(currentDelay);
      }
      currentDelay = Math.round(currentDelay * backoffFactor);
      continue;
    }

    if (res.code === 0) {
      return;
    }

    lastStderr = res.stderr || res.stdout || "";
    const isProp = isPropagationError(lastStderr);
    if (!isProp || attempt >= maxAttempts) {
      throw new Error(`Failed to bind role '${role}' to '${email}': ${res.stderr}`);
    }

    retryOptions?.onRetry?.(attempt, currentDelay, lastStderr);
    if (currentDelay > 0) {
      await sleep(currentDelay);
    }
    currentDelay = Math.round(currentDelay * backoffFactor);
  }

  throw new Error(`Failed to bind role '${role}' to '${email}': ${lastStderr}`);
}

export async function createServiceAccountKey(
  projectId: string,
  email: string,
  keyPath: string,
  exec: ExecFn = defaultExecFn,
  retryOptions?: IamRetryOptions
): Promise<void> {
  const resolvedPath = path.resolve(process.cwd(), keyPath);
  const dir = path.dirname(resolvedPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const maxAttempts = retryOptions?.maxAttempts ?? retryOptions?.maxRetries ?? 6;
  const initialDelay = retryOptions?.delayMs ?? 2000;
  const backoffFactor = retryOptions?.backoffFactor ?? 1.5;
  const sleep = retryOptions?.sleepFn ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));

  let lastStderr = "";
  let currentDelay = initialDelay;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let res: { stdout: string; stderr: string; code: number };
    try {
      res = await exec("gcloud", [
        "iam",
        "service-accounts",
        "keys",
        "create",
        resolvedPath,
        `--iam-account=${email}`,
        `--project=${projectId}`,
        "--quiet",
      ]);
    } catch (err: any) {
      const errMsg = err instanceof Error ? err.message : String(err);
      lastStderr = errMsg;
      const isProp = isPropagationError(errMsg);
      if (!isProp || attempt >= maxAttempts) {
        throw new Error(`Failed to create service account key for '${email}': ${errMsg}`);
      }
      retryOptions?.onRetry?.(attempt, currentDelay, errMsg);
      if (currentDelay > 0) {
        await sleep(currentDelay);
      }
      currentDelay = Math.round(currentDelay * backoffFactor);
      continue;
    }

    if (res.code === 0) {
      try {
        fs.chmodSync(resolvedPath, 0o600);
      } catch {
        // ignore on windows
      }
      return;
    }

    lastStderr = res.stderr || res.stdout || "";
    const isProp = isPropagationError(lastStderr);
    if (!isProp || attempt >= maxAttempts) {
      throw new Error(`Failed to create service account key for '${email}': ${res.stderr}`);
    }

    retryOptions?.onRetry?.(attempt, currentDelay, lastStderr);
    if (currentDelay > 0) {
      await sleep(currentDelay);
    }
    currentDelay = Math.round(currentDelay * backoffFactor);
  }

  throw new Error(`Failed to create service account key for '${email}': ${lastStderr}`);
}

export function updateEnvContent(
  existingContent: string,
  updates: Record<string, string>
): { newContent: string; updatedKeys: string[] } {
  const lines = existingContent ? existingContent.split(/\r?\n/) : [];
  const updatedKeys: string[] = [];
  const keysToUpdate = { ...updates };

  const newLines = lines.map((line) => {
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (match) {
      const key = match[1];
      if (key in keysToUpdate) {
        updatedKeys.push(key);
        const val = keysToUpdate[key];
        delete keysToUpdate[key];
        return `${key}=${val}`;
      }
    }
    return line;
  });

  const remainingKeys = Object.keys(keysToUpdate);
  if (remainingKeys.length > 0) {
    if (newLines.length > 0 && newLines[newLines.length - 1].trim() !== "") {
      newLines.push("");
    }
    newLines.push("# Medusa AI Commerce Search - Google Cloud Retail");
    for (const key of remainingKeys) {
      newLines.push(`${key}=${keysToUpdate[key]}`);
      updatedKeys.push(key);
    }
  }

  let finalContent = newLines.join("\n");
  if (!finalContent.endsWith("\n")) {
    finalContent += "\n";
  }

  return { newContent: finalContent, updatedKeys };
}

export async function updateEnvFile(
  envPath: string,
  updates: Record<string, string>
): Promise<{ created: boolean; updatedKeys: string[] }> {
  const resolved = path.resolve(process.cwd(), envPath);
  let existing = "";
  let created = false;

  if (fs.existsSync(resolved)) {
    existing = fs.readFileSync(resolved, "utf-8");
  } else {
    created = true;
    const dir = path.dirname(resolved);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const { newContent, updatedKeys } = updateEnvContent(existing, updates);
  fs.writeFileSync(resolved, newContent, "utf-8");
  return { created, updatedKeys };
}

export async function updateGitignore(
  gitignorePath: string,
  entries: string[]
): Promise<boolean> {
  const resolved = path.resolve(process.cwd(), gitignorePath);
  let content = "";
  if (fs.existsSync(resolved)) {
    content = fs.readFileSync(resolved, "utf-8");
  }

  const missingEntries = entries.filter((e) => !content.includes(e));
  if (missingEntries.length === 0) {
    return false;
  }

  const appendContent = (content && !content.endsWith("\n") ? "\n" : "") +
    "\n# Google Cloud Service Account Keys\n" +
    missingEntries.join("\n") +
    "\n";

  fs.appendFileSync(resolved, appendContent, "utf-8");
  return true;
}

export class RetailTermsNotAcceptedError extends Error {
  public readonly projectId: string;
  public readonly activationUrl: string;
  public readonly projectUrl: string;

  constructor(projectId: string, message?: string) {
    const activationUrl = `https://console.cloud.google.com/ai/retail/start?project=${projectId}`;
    super(
      message ||
        `Google Cloud Retail Data Use Terms have not been accepted for project '${projectId}'. Please visit ${activationUrl} to accept the terms.`
    );
    this.name = "RetailTermsNotAcceptedError";
    this.projectId = projectId;
    this.activationUrl = activationUrl;
    this.projectUrl = activationUrl;
    Object.setPrototypeOf(this, RetailTermsNotAcceptedError.prototype);
  }
}

export function isRetailTermsNotAcceptedError(err: any): boolean {
  if (!err) return false;
  if (err instanceof RetailTermsNotAcceptedError || err?.name === "RetailTermsNotAcceptedError") {
    return true;
  }
  const code = err.code ?? err.status;
  if (code === 9 || code === "9" || code === "FAILED_PRECONDITION") {
    return true;
  }
  const message = String(err.message || err.details || err || "");
  if (
    /retail\s+data\s+use\s+terms/i.test(message) ||
    /doesn't\s+have\s+cloud\s+retail\s+enabled/i.test(message) ||
    /cloud\s+retail\s+is\s+not\s+enabled/i.test(message) ||
    /failed_precondition/i.test(message)
  ) {
    return true;
  }
  return false;
}

export async function verifyCatalogBranch(
  options: {
    projectId: string;
    location?: string;
    catalogId?: string;
    branchId?: string;
    keyFilename?: string;
  },
  clientOverride?: any
): Promise<{ catalog: string; branch: string; status: "verified" | "initialized" }> {
  const location = options.location || "global";
  const catalogId = options.catalogId || "default_catalog";
  const branchId = options.branchId || "0";
  const catalogPath = `projects/${options.projectId}/locations/${location}/catalogs/${catalogId}`;
  const branchPath = `${catalogPath}/branches/${branchId}`;

  const resolvedKey = options.keyFilename ? path.resolve(process.cwd(), options.keyFilename) : undefined;

  const client =
    typeof clientOverride === "function"
      ? clientOverride()
      : (clientOverride ||
        new CatalogServiceClient({
          projectId: options.projectId,
          keyFilename: resolvedKey,
          apiEndpoint: location !== "global" ? `${location}-retail.googleapis.com` : undefined,
        }));

  try {
    let currentBranch: string | null = null;
    try {
      const [res] = await client.getDefaultBranch({ catalog: catalogPath });
      currentBranch = res?.branch || null;
    } catch (err: any) {
      if (isRetailTermsNotAcceptedError(err)) {
        throw new RetailTermsNotAcceptedError(options.projectId, err.message);
      }
      // Catalog or default branch not yet initialized
    }

    if (currentBranch && currentBranch.endsWith(`/branches/${branchId}`)) {
      return {
        catalog: catalogPath,
        branch: currentBranch,
        status: "verified",
      };
    }

    try {
      await client.setDefaultBranch({
        catalog: catalogPath,
        branchId: branchPath,
        note: "Initialized by medusa-ai-commerce-search setup wizard",
      });
    } catch (err: any) {
      if (isRetailTermsNotAcceptedError(err)) {
        throw new RetailTermsNotAcceptedError(options.projectId, err.message);
      }
      throw err;
    }

    return {
      catalog: catalogPath,
      branch: branchPath,
      status: "initialized",
    };
  } finally {
    if (client && typeof client.close === "function") {
      try {
        await client.close();
      } catch {
        // ignore close error
      }
    }
  }
}

export async function runSetupWizard(
  options: SetupOptions,
  io: SetupIO = createDefaultIO(),
  exec: ExecFn = defaultExecFn,
  catalogClientOverride?: any
): Promise<void> {
  io.log(`\n==============================================================`);
  io.log(` Medusa AI Commerce Search - Google Cloud Setup Wizard`);
  io.log(`==============================================================\n`);

  if (options.dryRun) {
    io.warn(`[DRY-RUN MODE]: Simulating actions without modifying cloud resources.\n`);
  }

  // 1. Check gcloud CLI
  io.log(`Checking Google Cloud SDK (gcloud CLI)...`);
  const isInstalled = await checkGcloudInstalled(exec);
  if (!isInstalled) {
    const errorMsg =
      `\n❌ Google Cloud SDK ('gcloud' CLI) is not installed or not in your PATH.\n\n` +
      `The automated setup wizard requires gcloud to configure Google Cloud Retail API resources.\n\n` +
      `To resolve this, please either:\n` +
      `  1. Install the Google Cloud SDK:\n` +
      `     https://cloud.google.com/sdk/docs/install\n\n` +
      `  2. Or run this setup in Google Cloud Shell (zero-install browser terminal with gcloud pre-configured):\n` +
      `     https://shell.cloud.google.com/\n`;
    io.error(errorMsg);
    throw new Error("gcloud CLI not installed");
  }
  io.success(`✔ Google Cloud SDK is installed.`);

  // 2. Authenticated user detection
  io.log(`Checking Google Cloud authentication...`);
  let activeAccount = await getGcloudAuthAccount(exec);

  if (!activeAccount) {
    if (options.yes) {
      throw new Error(
        "No active Google Cloud account detected. Please run 'gcloud auth login' before running with --yes."
      );
    }
    const doLogin = await io.confirm(
      "No active Google Cloud account detected. Would you like to log in now with 'gcloud auth login'?"
    );
    if (doLogin) {
      io.log(`Opening Google Cloud authentication in your browser...`);
      await exec("gcloud", ["auth", "login"]);
      activeAccount = await getGcloudAuthAccount(exec);
    }
    if (!activeAccount) {
      throw new Error("Google Cloud authentication required. Please run 'gcloud auth login' and try again.");
    }
  }
  io.success(`✔ Authenticated with Google Cloud as: ${activeAccount}`);

  // 3. Project Selection / Creation
  let projectId = options.projectId?.trim();
  if (projectId) {
    io.log(`Checking project '${projectId}'...`);
    const existing = await describeProject(projectId, exec);
    if (!existing) {
      if (options.yes) {
        io.log(`Project '${projectId}' does not exist. Creating new project...`);
        projectId = await createProjectWithRetry(
          projectId,
          { dryRun: options.dryRun, yes: options.yes },
          io,
          exec
        );
      } else {
        const createIt = await io.confirm(`Project '${projectId}' does not exist. Would you like to create it?`);
        if (!createIt) {
          throw new Error(`Project '${projectId}' does not exist.`);
        }
        projectId = await createProjectWithRetry(
          projectId,
          { dryRun: options.dryRun, yes: options.yes },
          io,
          exec
        );
      }
    } else {
      io.success(`✔ Using Google Cloud project: ${projectId} (${existing.name})`);
    }
  } else {
    if (options.yes) {
      throw new Error(
        "Missing required flag --project-id in non-interactive mode. Usage: npx medusa-ai-commerce-search setup --project-id <id> --yes"
      );
    }

    io.log(`Fetching available Google Cloud projects...`);
    const projects = await listProjects(exec);
    if (projects.length > 0) {
      io.log(`\nAvailable Projects:`);
      projects.slice(0, 15).forEach((p, idx) => {
        const parentContext = formatProjectParent(p.parent);
        io.log(`  [${idx + 1}] ${p.projectId} (${p.name})${parentContext}`);
      });
      io.log(`  [C] Create a new project\n`);

      const selection = await io.prompt("Select a project number or 'C' to create new: ");
      if (selection.toLowerCase() === "c") {
        const defaultNewId = generateUniqueProjectId("medusa-retail");
        const newIdInput = await io.prompt(`Enter new Project ID (default: ${defaultNewId}): `);
        const newId = newIdInput.trim() || defaultNewId;
        if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(newId)) {
          throw new Error(
            "Project ID must be 6-30 characters, start with a lowercase letter, and contain only lowercase letters, digits, and hyphens."
          );
        }
        projectId = await createProjectWithRetry(
          newId,
          { dryRun: options.dryRun, yes: options.yes },
          io,
          exec
        );
      } else {
        const num = parseInt(selection, 10);
        if (isNaN(num) || num < 1 || num > projects.length) {
          throw new Error("Invalid project selection.");
        }
        projectId = projects[num - 1].projectId;
        io.success(`✔ Selected project: ${projectId}`);
      }
    } else {
      const defaultNewId = generateUniqueProjectId("medusa-retail");
      const newIdInput = await io.prompt(`Enter new Project ID (default: ${defaultNewId}): `);
      const newId = newIdInput.trim() || defaultNewId;
      if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(newId)) {
        throw new Error(
          "Project ID must be 6-30 characters, start with a lowercase letter, and contain only lowercase letters, digits, and hyphens."
        );
      }
      projectId = await createProjectWithRetry(
        newId,
        { dryRun: options.dryRun, yes: options.yes },
        io,
        exec
      );
    }
  }

  if (!options.dryRun) {
    await setGcloudProject(projectId, exec);
  }

  // 4. Billing Linkage
  io.log(`Checking billing status for project '${projectId}'...`);
  const billing = options.dryRun
    ? { enabled: true, account: "dry-run-account" }
    : await checkBilling(projectId, exec);

  if (billing.enabled) {
    io.success(`✔ Billing is enabled for project '${projectId}' (Account: ${billing.account || "active"})`);
  } else {
    io.warn(`Billing is not currently enabled for project '${projectId}'.`);

    let targetBillingAccount = options.billingAccount?.trim();

    if (!targetBillingAccount) {
      const billingAccounts = await listBillingAccounts(exec, projectId);

      if (billingAccounts.length === 1 && options.yes) {
        targetBillingAccount = billingAccounts[0].id;
        io.log(`Auto-selecting open billing account: ${billingAccounts[0].displayName} (${targetBillingAccount})`);
      } else if (billingAccounts.length > 0 && !options.yes) {
        io.log(`\nAvailable Open Billing Accounts:`);
        billingAccounts.forEach((acc, idx) => {
          io.log(`  [${idx + 1}] ${acc.displayName} (${acc.id})`);
        });
        while (true) {
          const selection = await io.prompt(
            `Select a billing account [1-${billingAccounts.length}] (default: 1): `
          );
          const trimmed = selection.trim();
          const rawChoice = trimmed === "" ? "1" : trimmed;
          const idx = parseInt(rawChoice, 10);
          if (/^\d+$/.test(rawChoice) && !isNaN(idx) && idx >= 1 && idx <= billingAccounts.length) {
            targetBillingAccount = billingAccounts[idx - 1].id;
            break;
          }
          io.error(
            billingAccounts.length === 1
              ? "Invalid selection. Please enter 1."
              : `Invalid selection. Please enter a number between 1 and ${billingAccounts.length}.`
          );
        }
      }
    }

    if (targetBillingAccount) {
      io.log(`Linking billing account '${targetBillingAccount}' to project '${projectId}'...`);
      if (!options.dryRun) {
        await linkBilling(projectId, targetBillingAccount, exec);
      }
      io.success(`✔ Linked billing account successfully.`);
    } else {
      io.warn(
        `Google Cloud Retail API requires an active billing account linked to project '${projectId}'.\n` +
        `Please link billing in the Google Cloud Console:\n` +
        `  https://console.cloud.google.com/billing/linkedaccount?project=${projectId}\n`
      );
      if (!options.yes) {
        await io.prompt("Press Enter after linking billing in the console to continue...");
      }
    }
  }

  // 5. API Enablement
  io.log(`Enabling Google Cloud Retail API (retail.googleapis.com) and Service Usage API...`);
  if (!options.dryRun) {
    await enableServices(projectId, ["retail.googleapis.com", "serviceusage.googleapis.com"], exec);
  }
  io.success(`✔ Google Cloud Retail & Service Usage APIs enabled.`);

  // 6. Service Account & IAM
  const saName = options.serviceAccount || "medusa-retail-search";
  const saEmail = `${saName}@${projectId}.iam.gserviceaccount.com`;
  io.log(`Checking dedicated service account '${saEmail}'...`);

  const saExists = options.dryRun ? false : await checkServiceAccountExists(projectId, saEmail, exec);
  if (!saExists) {
    io.log(`Creating service account '${saName}'...`);
    if (!options.dryRun) {
      await createServiceAccount(projectId, saName, "Medusa AI Commerce Search", exec);
    }
    io.success(`✔ Service account created: ${saEmail}`);
  } else {
    io.success(`✔ Service account already exists: ${saEmail}`);
  }

  io.log(`Granting roles/retail.admin to ${saEmail}...`);
  if (!options.dryRun) {
    await bindServiceAccountRole(projectId, saEmail, "roles/retail.admin", exec, {
      onRetry: (attempt, delayMs) => {
        io.warn(
          `Service account propagation delay detected. Retrying role binding (attempt ${attempt + 1})...`
        );
      },
    });
  }
  io.success(`✔ Granted roles/retail.admin to ${saEmail}.`);

  // 7. Key Generation
  const keyPath = options.keyPath || "./gcp-retail-key.json";
  const resolvedKeyPath = path.resolve(process.cwd(), keyPath);

  let generateKey = true;
  if (fs.existsSync(resolvedKeyPath)) {
    if (options.yes) {
      io.log(`Key file already exists at '${keyPath}'. Keeping existing key.`);
      generateKey = false;
    } else {
      generateKey = await io.confirm(
        `Key file already exists at '${keyPath}'. Overwrite with a newly generated key?`,
        false
      );
    }
  }

  if (generateKey) {
    io.log(`Exporting service account key JSON to '${keyPath}'...`);
    if (!options.dryRun) {
      await createServiceAccountKey(projectId, saEmail, resolvedKeyPath, exec, {
        onRetry: (attempt, delayMs) => {
          io.warn(
            `Service account propagation delay detected. Retrying key creation (attempt ${attempt + 1})...`
          );
        },
      });
    }
    io.success(`✔ Service account key exported to ${keyPath} (mode 0600).`);
  }

  // Gitignore update
  try {
    const targetDir = options.envFile
      ? path.dirname(path.resolve(process.cwd(), options.envFile))
      : process.cwd();
    const gitignorePath = path.join(targetDir, ".gitignore");
    const gitignoreUpdated = await updateGitignore(gitignorePath, [
      path.basename(keyPath),
      "*-key.json",
    ]);
    if (gitignoreUpdated) {
      io.success(`✔ Added key file patterns to .gitignore to protect credentials.`);
    }
  } catch {
    // optional .gitignore step
  }

  // 8. Environment Configuration
  const envFilePath = options.envFile || "./.env";
  io.log(`Configuring environment variables in '${envFilePath}'...`);
  if (!options.dryRun) {
    const { created, updatedKeys } = await updateEnvFile(envFilePath, {
      GCP_RETAIL_PROJECT_ID: projectId,
      GCP_RETAIL_KEY_PATH: keyPath,
    });
    io.success(
      `✔ ${created ? "Created" : "Updated"} ${envFilePath} with ${updatedKeys.join(", ")}.`
    );
  } else {
    io.success(`✔ [DRY-RUN] Would update ${envFilePath} with GCP_RETAIL_PROJECT_ID and GCP_RETAIL_KEY_PATH.`);
  }

  // 9. Catalog Verification
  let catalogBranchVerified = false;
  let retailTermsPending = false;
  const retailActivationUrl = `https://console.cloud.google.com/ai/retail/start?project=${projectId}`;

  if (!options.skipCatalogVerify && !options.dryRun) {
    io.log(`Verifying Google Cloud Retail catalog and default branch...`);
    try {
      const result = await verifyCatalogBranch(
        {
          projectId,
          location: options.location,
          catalogId: options.catalogId,
          branchId: options.branchId,
          keyFilename: resolvedKeyPath,
        },
        catalogClientOverride
      );
      io.success(
        `✔ Catalog branch (${result.branch}) ${result.status === "verified" ? "verified" : "initialized"}.`
      );
      catalogBranchVerified = true;
    } catch (err: any) {
      if (isRetailTermsNotAcceptedError(err)) {
        retailTermsPending = true;
        io.warn(
          `\n⚠️  Google Cloud Retail requires a one-time acceptance of the Retail Data Use Terms in the Google Cloud Console.\n` +
          `Please visit the following URL to accept the terms and activate Cloud Retail:\n` +
          `👉 ${retailActivationUrl}\n`
        );

        if (!options.yes && !options.dryRun) {
          while (retailTermsPending) {
            const answer = await io.prompt("Press Enter after accepting the terms in the console to verify...");
            const trimmed = answer.trim().toLowerCase();
            if (trimmed === "s" || trimmed === "skip" || trimmed === "n" || trimmed === "no" || trimmed === "q") {
              io.warn(
                `⚠️  Skipped Retail Data Use Terms verification. You must accept the terms before using Google Cloud Retail:\n   ${retailActivationUrl}`
              );
              break;
            }

            io.log(`Re-verifying Google Cloud Retail catalog and default branch...`);
            try {
              await verifyCatalogBranch(
                {
                  projectId,
                  location: options.location,
                  catalogId: options.catalogId,
                  branchId: options.branchId,
                  keyFilename: resolvedKeyPath,
                },
                catalogClientOverride
              );
              io.success(`✔ Retail Data Use Terms verified and catalog branch active.`);
              retailTermsPending = false;
              catalogBranchVerified = true;
              break;
            } catch (retryErr: any) {
              if (isRetailTermsNotAcceptedError(retryErr)) {
                io.warn(
                  `Retail Data Use Terms are still not accepted. Please visit:\n   ${retailActivationUrl}`
                );
              } else {
                io.warn(
                  `Catalog branch check note: ${retryErr.message || retryErr}. (Retail API may take a few minutes to fully propagate in GCP)`
                );
                break;
              }
            }
          }
        } else {
          io.warn(
            `⚠️  Skipped Retail Data Use Terms verification. You must accept the terms before using Google Cloud Retail:\n   ${retailActivationUrl}`
          );
        }
      } else {
        io.warn(
          `Catalog branch check note: ${err.message || err}. (Retail API may take a few minutes to fully propagate in GCP)`
        );
      }
    }
  }

  // 10. Summary and Next Steps
  io.log(`\n==============================================================`);
  io.log(` 🎉 Google Cloud Retail API Setup Complete!`);
  io.log(`==============================================================\n`);
  io.log(`Summary of configured resources:`);
  io.log(`  • Project ID:           ${projectId}`);
  io.log(`  • Service Account:      ${saEmail}`);
  io.log(`  • Key JSON Path:        ${keyPath}`);
  io.log(`  • Environment File:     ${envFilePath}`);
  io.log(`  • Catalog Branch:       projects/${projectId}/locations/${options.location || "global"}/catalogs/${options.catalogId || "default_catalog"}/branches/${options.branchId || "0"}\n`);

  io.log(`Next Steps:`);
  let stepIndex = 1;
  const showActivationUrlInNextSteps =
    retailTermsPending || (!catalogBranchVerified && !options.skipCatalogVerify && !options.dryRun);
  if (showActivationUrlInNextSteps) {
    io.log(`  ${stepIndex++}. Accept Retail Data Use Terms in the Google Cloud Console:`);
    io.log(`     ${retailActivationUrl}`);
  }
  io.log(`  ${stepIndex++}. Configure medusa-config.ts with:`);
  io.log(`     projectId: process.env.GCP_RETAIL_PROJECT_ID,`);
  io.log(`     keyFilename: process.env.GCP_RETAIL_KEY_PATH,`);
  io.log(`  ${stepIndex++}. Ingest existing products into Google Cloud Retail:`);
  io.log(`     npx medusa exec ./node_modules/medusa-ai-commerce-search/dist/scripts/import-catalog.js`);
  io.log(`  ${stepIndex++}. Start your Medusa application:`);
  io.log(`     npm run dev\n`);
}

export async function runSetupCli(argv: string[]): Promise<void> {
  const { command, options } = parseCliArgs(argv);

  if (options.help || command === "help") {
    console.log(getHelpText());
    return;
  }

  if (command && command !== "setup") {
    console.error(`Unknown command: '${command}'. Did you mean 'setup'?\n`);
    console.log(getHelpText());
    process.exit(1);
  }

  try {
    await runSetupWizard(options);
  } catch (err: any) {
    console.error(`\n❌ Setup wizard failed: ${err.message || err}\n`);
    process.exit(1);
  }
}

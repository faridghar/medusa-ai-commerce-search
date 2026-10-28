import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import {
  parseCliArgs,
  getHelpText,
  checkGcloudInstalled,
  getGcloudAuthAccount,
  listProjects,
  describeProject,
  createProject,
  setGcloudProject,
  checkBilling,
  listBillingAccounts,
  linkBilling,
  enableServices,
  checkServiceAccountExists,
  createServiceAccount,
  bindServiceAccountRole,
  createServiceAccountKey,
  updateEnvContent,
  updateEnvFile,
  updateGitignore,
  verifyCatalogBranch,
  runSetupWizard,
  SetupOptions,
  SetupIO,
  ExecFn,
} from "./setup";

describe("setup CLI - argument parsing", () => {
  it("should have correct defaults when no args are passed", () => {
    const { command, options } = parseCliArgs([]);
    expect(command).toBeUndefined();
    expect(options.keyPath).toBe("./gcp-retail-key.json");
    expect(options.envFile).toBe("./.env");
    expect(options.serviceAccount).toBe("medusa-retail-search");
    expect(options.location).toBe("global");
    expect(options.catalogId).toBe("default_catalog");
    expect(options.branchId).toBe("0");
    expect(options.yes).toBe(false);
    expect(options.dryRun).toBe(false);
    expect(options.skipCatalogVerify).toBe(false);
    expect(options.help).toBe(false);
  });

  it("should recognize setup command and flag aliases", () => {
    const { command, options } = parseCliArgs([
      "setup",
      "-p",
      "test-proj",
      "-b",
      "012345-6789AB-CDEF01",
      "-k",
      "./custom-key.json",
      "-s",
      "custom-sa",
      "-l",
      "us-central1",
      "-y",
      "--dry-run",
      "--skip-catalog-verify",
    ]);

    expect(command).toBe("setup");
    expect(options.projectId).toBe("test-proj");
    expect(options.billingAccount).toBe("012345-6789AB-CDEF01");
    expect(options.keyPath).toBe("./custom-key.json");
    expect(options.serviceAccount).toBe("custom-sa");
    expect(options.location).toBe("us-central1");
    expect(options.yes).toBe(true);
    expect(options.dryRun).toBe(true);
    expect(options.skipCatalogVerify).toBe(true);
  });

  it("should parse --flag=value syntax", () => {
    const { options } = parseCliArgs([
      "--project-id=equal-proj",
      "--billing-account=equal-bill",
      "--key-path=./equal-key.json",
      "--env-file=./custom.env",
      "--service-account=equal-sa",
      "--location=europe-west1",
      "--catalog-id=custom-cat",
      "--branch-id=1",
      "--yes",
    ]);

    expect(options.projectId).toBe("equal-proj");
    expect(options.billingAccount).toBe("equal-bill");
    expect(options.keyPath).toBe("./equal-key.json");
    expect(options.envFile).toBe("./custom.env");
    expect(options.serviceAccount).toBe("equal-sa");
    expect(options.location).toBe("europe-west1");
    expect(options.catalogId).toBe("custom-cat");
    expect(options.branchId).toBe("1");
    expect(options.yes).toBe(true);
  });

  it("should handle --help and -h", () => {
    expect(parseCliArgs(["--help"]).options.help).toBe(true);
    expect(parseCliArgs(["-h"]).options.help).toBe(true);
  });

  it("should provide detailed help text", () => {
    const help = getHelpText();
    expect(help).toContain("Google Cloud Retail API Setup Wizard");
    expect(help).toContain("npx medusa-ai-commerce-search setup");
    expect(help).toContain("--project-id");
    expect(help).toContain("--billing-account");
    expect(help).toContain("Google Cloud Shell");
  });
});

describe("setup CLI - GCP and gcloud operations", () => {
  it("checkGcloudInstalled: returns true when exit code is 0", async () => {
    const mockExec: ExecFn = vi.fn().mockResolvedValue({ stdout: "Google Cloud SDK 480.0.0", stderr: "", code: 0 });
    const res = await checkGcloudInstalled(mockExec);
    expect(res).toBe(true);
    expect(mockExec).toHaveBeenCalledWith("gcloud", ["--version"]);
  });

  it("checkGcloudInstalled: returns false when exit code is non-zero or throws", async () => {
    const mockExec: ExecFn = vi.fn().mockResolvedValue({ stdout: "", stderr: "command not found", code: 127 });
    expect(await checkGcloudInstalled(mockExec)).toBe(false);

    const throwingExec: ExecFn = vi.fn().mockRejectedValue(new Error("ENOENT"));
    expect(await checkGcloudInstalled(throwingExec)).toBe(false);
  });

  it("getGcloudAuthAccount: returns trimmed account string or null", async () => {
    const mockExec: ExecFn = vi.fn().mockResolvedValue({ stdout: "user@example.com\n", stderr: "", code: 0 });
    const account = await getGcloudAuthAccount(mockExec);
    expect(account).toBe("user@example.com");

    const emptyExec: ExecFn = vi.fn().mockResolvedValue({ stdout: "\n", stderr: "", code: 0 });
    expect(await getGcloudAuthAccount(emptyExec)).toBeNull();
  });

  it("listProjects: parses JSON list of active projects", async () => {
    const mockExec: ExecFn = vi.fn().mockResolvedValue({
      stdout: JSON.stringify([
        { projectId: "p1", name: "Project One" },
        { projectId: "p2", name: "Project Two" },
      ]),
      stderr: "",
      code: 0,
    });
    const projects = await listProjects(mockExec);
    expect(projects).toHaveLength(2);
    expect(projects[0]).toEqual({ projectId: "p1", name: "Project One" });
  });

  it("describeProject: returns project details if found", async () => {
    const mockExec: ExecFn = vi.fn().mockResolvedValue({
      stdout: JSON.stringify({ projectId: "my-p", name: "My Project" }),
      stderr: "",
      code: 0,
    });
    const p = await describeProject("my-p", mockExec);
    expect(p).toEqual({ projectId: "my-p", name: "My Project" });

    const failExec: ExecFn = vi.fn().mockResolvedValue({ stdout: "", stderr: "not found", code: 1 });
    expect(await describeProject("unknown", failExec)).toBeNull();
  });

  it("createProject & setGcloudProject: issues gcloud commands", async () => {
    const mockExec: ExecFn = vi.fn().mockResolvedValue({ stdout: "", stderr: "", code: 0 });
    await createProject("new-proj", "New Project", mockExec);
    expect(mockExec).toHaveBeenCalledWith("gcloud", ["projects", "create", "new-proj", "--name=New Project"]);

    await setGcloudProject("new-proj", mockExec);
    expect(mockExec).toHaveBeenCalledWith("gcloud", ["config", "set", "project", "new-proj"]);
  });

  it("createProject: throws on failure", async () => {
    const mockExec: ExecFn = vi.fn().mockResolvedValue({ stdout: "", stderr: "Project already exists", code: 1 });
    await expect(createProject("dup-proj", undefined, mockExec)).rejects.toThrow("Failed to create Google Cloud project");
  });

  it("checkBilling: parses enabled and account name", async () => {
    const enabledExec: ExecFn = vi.fn().mockResolvedValue({
      stdout: JSON.stringify({ billingEnabled: true, billingAccountName: "billingAccounts/010101-202020-303030" }),
      stderr: "",
      code: 0,
    });
    const res = await checkBilling("p1", enabledExec);
    expect(res).toEqual({ enabled: true, account: "010101-202020-303030" });

    const disabledExec: ExecFn = vi.fn().mockResolvedValue({
      stdout: JSON.stringify({ billingEnabled: false }),
      stderr: "",
      code: 0,
    });
    const res2 = await checkBilling("p2", disabledExec);
    expect(res2).toEqual({ enabled: false, account: undefined });
  });

  it("listBillingAccounts & linkBilling: properly formats IDs and links", async () => {
    const listExec: ExecFn = vi.fn().mockResolvedValue({
      stdout: JSON.stringify([
        { name: "billingAccounts/012345-ABCDEF-678901", displayName: "Primary Billing", open: true },
      ]),
      stderr: "",
      code: 0,
    });
    const accounts = await listBillingAccounts(listExec);
    expect(accounts).toEqual([
      { id: "012345-ABCDEF-678901", displayName: "Primary Billing" },
    ]);

    const linkExec: ExecFn = vi.fn().mockResolvedValue({ stdout: "", stderr: "", code: 0 });
    await linkBilling("my-proj", "billingAccounts/012345-ABCDEF-678901", linkExec);
    expect(linkExec).toHaveBeenCalledWith("gcloud", [
      "billing",
      "projects",
      "link",
      "my-proj",
      "--billing-account=012345-ABCDEF-678901",
    ]);
  });

  it("enableServices: enables retail and serviceusage APIs", async () => {
    const mockExec: ExecFn = vi.fn().mockResolvedValue({ stdout: "", stderr: "", code: 0 });
    await enableServices("my-proj", ["retail.googleapis.com", "serviceusage.googleapis.com"], mockExec);
    expect(mockExec).toHaveBeenCalledWith("gcloud", [
      "services",
      "enable",
      "retail.googleapis.com",
      "serviceusage.googleapis.com",
      "--project=my-proj",
    ]);
  });

  it("checkServiceAccountExists & createServiceAccount & bindServiceAccountRole", async () => {
    const checkExec: ExecFn = vi.fn().mockResolvedValue({ stdout: "", stderr: "", code: 0 });
    expect(await checkServiceAccountExists("proj", "sa@proj.iam.gserviceaccount.com", checkExec)).toBe(true);

    const createExec: ExecFn = vi.fn().mockResolvedValue({ stdout: "", stderr: "", code: 0 });
    const { email } = await createServiceAccount("proj", "medusa-retail-search", "Medusa Search", createExec);
    expect(email).toBe("medusa-retail-search@proj.iam.gserviceaccount.com");

    const bindExec: ExecFn = vi.fn().mockResolvedValue({ stdout: "", stderr: "", code: 0 });
    await bindServiceAccountRole("proj", email, "roles/retail.admin", bindExec);
    expect(bindExec).toHaveBeenCalledWith("gcloud", [
      "projects",
      "add-iam-policy-binding",
      "proj",
      `--member=serviceAccount:${email}`,
      "--role=roles/retail.admin",
    ]);
  });

  it("createServiceAccountKey: exports key and handles directory", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setup-key-test-"));
    const keyPath = path.join(tmpDir, "keys", "gcp-key.json");

    const keyExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      // simulate gcloud creating the file
      fs.writeFileSync(keyPath, "{}", "utf-8");
      return { stdout: "", stderr: "", code: 0 };
    });

    await createServiceAccountKey("proj", "sa@proj.iam.gserviceaccount.com", keyPath, keyExec);
    expect(keyExec).toHaveBeenCalled();
    expect(fs.existsSync(keyPath)).toBe(true);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});

describe("setup CLI - .env & .gitignore file updates", () => {
  it("updateEnvContent: preserves existing variables and comments while updating specified keys", () => {
    const existing = `# Existing config
PORT=9000
DATABASE_URL=postgres://localhost/medusa
GCP_RETAIL_PROJECT_ID=old-project
`;
    const { newContent, updatedKeys } = updateEnvContent(existing, {
      GCP_RETAIL_PROJECT_ID: "new-project",
      GCP_RETAIL_KEY_PATH: "./new-key.json",
    });

    expect(updatedKeys).toEqual(["GCP_RETAIL_PROJECT_ID", "GCP_RETAIL_KEY_PATH"]);
    expect(newContent).toContain("PORT=9000");
    expect(newContent).toContain("DATABASE_URL=postgres://localhost/medusa");
    expect(newContent).toContain("GCP_RETAIL_PROJECT_ID=new-project");
    expect(newContent).not.toContain("GCP_RETAIL_PROJECT_ID=old-project");
    expect(newContent).toContain("GCP_RETAIL_KEY_PATH=./new-key.json");
    expect(newContent).toContain("# Existing config");
  });

  it("updateEnvFile: safely creates or appends to .env on disk", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "env-test-"));
    const envFile = path.join(tmpDir, ".env");

    const res1 = await updateEnvFile(envFile, {
      GCP_RETAIL_PROJECT_ID: "proj-1",
      GCP_RETAIL_KEY_PATH: "./gcp-key.json",
    });
    expect(res1.created).toBe(true);
    expect(fs.existsSync(envFile)).toBe(true);

    const res2 = await updateEnvFile(envFile, {
      GCP_RETAIL_PROJECT_ID: "proj-2",
    });
    expect(res2.created).toBe(false);
    const content = fs.readFileSync(envFile, "utf-8");
    expect(content).toContain("GCP_RETAIL_PROJECT_ID=proj-2");
    expect(content).toContain("GCP_RETAIL_KEY_PATH=./gcp-key.json");

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("updateGitignore: adds key paths if not already present", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gitignore-test-"));
    const gitignore = path.join(tmpDir, ".gitignore");
    fs.writeFileSync(gitignore, "node_modules/\n.env\n", "utf-8");

    const added = await updateGitignore(gitignore, ["gcp-retail-key.json", "*-key.json"]);
    expect(added).toBe(true);

    const content = fs.readFileSync(gitignore, "utf-8");
    expect(content).toContain("gcp-retail-key.json");
    expect(content).toContain("*-key.json");

    const addedAgain = await updateGitignore(gitignore, ["gcp-retail-key.json"]);
    expect(addedAgain).toBe(false);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});

describe("setup CLI - catalog branch verification", () => {
  it("verifies branch when default branch is already set", async () => {
    const mockClient = {
      getDefaultBranch: vi.fn().mockResolvedValue([
        { branch: "projects/p/locations/global/catalogs/default_catalog/branches/0" },
      ]),
      setDefaultBranch: vi.fn(),
      close: vi.fn(),
    };

    const res = await verifyCatalogBranch(
      { projectId: "p", location: "global", catalogId: "default_catalog", branchId: "0" },
      mockClient
    );
    expect(res.status).toBe("verified");
    expect(mockClient.setDefaultBranch).not.toHaveBeenCalled();
    expect(mockClient.close).toHaveBeenCalled();
  });

  it("initializes branch when default branch is not set", async () => {
    const mockClient = {
      getDefaultBranch: vi.fn().mockRejectedValue(new Error("Branch not found")),
      setDefaultBranch: vi.fn().mockResolvedValue([{}]),
      close: vi.fn(),
    };

    const res = await verifyCatalogBranch(
      { projectId: "p", location: "global", catalogId: "default_catalog", branchId: "0" },
      mockClient
    );
    expect(res.status).toBe("initialized");
    expect(mockClient.setDefaultBranch).toHaveBeenCalledWith(
      expect.objectContaining({
        catalog: "projects/p/locations/global/catalogs/default_catalog",
        branchId: "projects/p/locations/global/catalogs/default_catalog/branches/0",
      })
    );
  });
});

describe("setup CLI - runSetupWizard orchestration", () => {
  let tmpDir: string;
  let envFile: string;
  let keyPath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setup-wizard-test-"));
    envFile = path.join(tmpDir, ".env");
    keyPath = path.join(tmpDir, "gcp-key.json");
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const createMockIO = (): SetupIO & { logs: string[]; errors: string[]; warns: string[]; successes: string[] } => {
    const logs: string[] = [];
    const errors: string[] = [];
    const warns: string[] = [];
    const successes: string[] = [];
    return {
      prompt: vi.fn().mockResolvedValue(""),
      confirm: vi.fn().mockResolvedValue(true),
      log: (msg: string) => logs.push(msg),
      error: (msg: string) => errors.push(msg),
      warn: (msg: string) => warns.push(msg),
      success: (msg: string) => successes.push(msg),
      logs,
      errors,
      warns,
      successes,
    };
  };

  it("throws when gcloud is not installed", async () => {
    const io = createMockIO();
    const mockExec: ExecFn = vi.fn().mockResolvedValue({ stdout: "", stderr: "command not found", code: 127 });

    await expect(
      runSetupWizard({ yes: true, projectId: "test-proj" }, io, mockExec)
    ).rejects.toThrow("gcloud CLI not installed");

    expect(io.errors.some((e) => e.includes("Google Cloud Shell"))).toBe(true);
  });

  it("throws when non-interactive and not authenticated", async () => {
    const io = createMockIO();
    const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      if (args[0] === "--version") return { stdout: "Google Cloud SDK", stderr: "", code: 0 };
      if (args[0] === "auth") return { stdout: "", stderr: "", code: 0 };
      return { stdout: "", stderr: "", code: 0 };
    });

    await expect(
      runSetupWizard({ yes: true, projectId: "test-proj" }, io, mockExec)
    ).rejects.toThrow("No active Google Cloud account detected");
  });

  it("throws when non-interactive and projectId is missing", async () => {
    const io = createMockIO();
    const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      if (args[0] === "--version") return { stdout: "Google Cloud SDK", stderr: "", code: 0 };
      if (args[0] === "auth") return { stdout: "developer@example.com", stderr: "", code: 0 };
      return { stdout: "", stderr: "", code: 0 };
    });

    await expect(
      runSetupWizard({ yes: true }, io, mockExec)
    ).rejects.toThrow("Missing required flag --project-id");
  });

  it("completes full setup successfully in non-interactive mode", async () => {
    const io = createMockIO();
    const executedCommands: Array<{ cmd: string; args: string[] }> = [];

    const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      executedCommands.push({ cmd, args });
      if (args[0] === "--version") return { stdout: "Google Cloud SDK 480.0.0", stderr: "", code: 0 };
      if (args[0] === "auth" && args[1] === "list") return { stdout: "dev@example.com", stderr: "", code: 0 };
      if (args[0] === "projects" && args[1] === "describe") return { stdout: JSON.stringify({ projectId: "test-store", name: "Test Store" }), stderr: "", code: 0 };
      if (args[0] === "billing" && args[1] === "projects" && args[2] === "describe") {
        return { stdout: JSON.stringify({ billingEnabled: true, billingAccountName: "billingAccounts/0101-2020-3030" }), stderr: "", code: 0 };
      }
      if (args[0] === "services" && args[1] === "enable") return { stdout: "", stderr: "", code: 0 };
      if (args[0] === "iam" && args[1] === "service-accounts" && args[2] === "describe") {
        return { stdout: "", stderr: "Not found", code: 1 };
      }
      if (args[0] === "iam" && args[1] === "service-accounts" && args[2] === "create") {
        return { stdout: "", stderr: "", code: 0 };
      }
      if (args[0] === "projects" && args[1] === "add-iam-policy-binding") {
        return { stdout: "", stderr: "", code: 0 };
      }
      if (args[0] === "iam" && args[1] === "service-accounts" && args[2] === "keys") {
        fs.writeFileSync(keyPath, "{}", "utf-8");
        return { stdout: "", stderr: "", code: 0 };
      }
      return { stdout: "", stderr: "", code: 0 };
    });

    const mockCatalogClient = {
      getDefaultBranch: vi.fn().mockResolvedValue([
        { branch: "projects/test-store/locations/global/catalogs/default_catalog/branches/0" },
      ]),
      setDefaultBranch: vi.fn(),
      close: vi.fn(),
    };

    await runSetupWizard(
      {
        projectId: "test-store",
        keyPath,
        envFile,
        yes: true,
      },
      io,
      mockExec,
      mockCatalogClient
    );

    expect(io.successes.some((s) => s.includes("Authenticated with Google Cloud as: dev@example.com"))).toBe(true);
    expect(io.successes.some((s) => s.includes("Using Google Cloud project: test-store"))).toBe(true);
    expect(io.successes.some((s) => s.includes("Retail & Service Usage APIs enabled"))).toBe(true);
    expect(io.successes.some((s) => s.includes("Service account created"))).toBe(true);
    expect(io.successes.some((s) => s.includes("Granted roles/retail.admin"))).toBe(true);
    expect(io.successes.some((s) => s.includes("Service account key exported"))).toBe(true);
    expect(io.successes.some((s) => s.includes("Catalog branch"))).toBe(true);

    // Verify .env was written
    expect(fs.existsSync(envFile)).toBe(true);
    const envContent = fs.readFileSync(envFile, "utf-8");
    expect(envContent).toContain("GCP_RETAIL_PROJECT_ID=test-store");
    expect(envContent).toContain(`GCP_RETAIL_KEY_PATH=${keyPath}`);
  });

  it("simulates commands in dry-run mode without modifying resources", async () => {
    const io = createMockIO();
    const executedCommands: Array<{ cmd: string; args: string[] }> = [];

    const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      executedCommands.push({ cmd, args });
      if (args[0] === "--version") return { stdout: "Google Cloud SDK 480.0.0", stderr: "", code: 0 };
      if (args[0] === "auth" && args[1] === "list") return { stdout: "dev@example.com", stderr: "", code: 0 };
      if (args[0] === "projects" && args[1] === "describe") return { stdout: JSON.stringify({ projectId: "dry-store" }), stderr: "", code: 0 };
      if (args[0] === "billing" && args[1] === "projects") return { stdout: JSON.stringify({ billingEnabled: true }), stderr: "", code: 0 };
      if (args[0] === "iam" && args[1] === "service-accounts" && args[2] === "describe") return { stdout: "", stderr: "", code: 0 };
      return { stdout: "", stderr: "", code: 0 };
    });

    await runSetupWizard(
      {
        projectId: "dry-store",
        keyPath,
        envFile,
        yes: true,
        dryRun: true,
      },
      io,
      mockExec
    );

    expect(io.warns.some((w) => w.includes("DRY-RUN MODE"))).toBe(true);
    // In dry run, services enable, keys create, etc. should not be called
    expect(executedCommands.some((c) => c.args[0] === "services" && c.args[1] === "enable")).toBe(false);
    expect(executedCommands.some((c) => c.args[0] === "iam" && c.args[2] === "keys")).toBe(false);
  });
});

describe("setup CLI - bin/cli.js binary execution", () => {
  const cliPath = path.resolve(__dirname, "../../bin/cli.js");

  it("should show help when run with --help", async () => {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const execFileAsync = promisify(execFile);

    const { stdout } = await execFileAsync("node", [cliPath, "--help"]);
    expect(stdout).toContain("Google Cloud Retail API Setup Wizard");
    expect(stdout).toContain("npx medusa-ai-commerce-search setup");
  });

  it("should show help when run with setup --help", async () => {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const execFileAsync = promisify(execFile);

    const { stdout } = await execFileAsync("node", [cliPath, "setup", "--help"]);
    expect(stdout).toContain("Google Cloud Retail API Setup Wizard");
  });

  it("should fail gracefully when an unknown command is passed", async () => {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const execFileAsync = promisify(execFile);

    await expect(
      execFileAsync("node", [cliPath, "unknown-command"])
    ).rejects.toThrow();
  });
});


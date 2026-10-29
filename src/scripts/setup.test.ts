import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import {
  parseCliArgs,
  getHelpText,
  defaultExecFn,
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
  enableApis,
  formatProjectParent,
  ProjectInfo,
  checkServiceAccountExists,
  createServiceAccount,
  bindServiceAccountRole,
  createServiceAccountKey,
  isPropagationError,
  IamRetryOptions,
  updateEnvContent,
  updateEnvFile,
  updateGitignore,
  verifyCatalogBranch,
  RetailTermsNotAcceptedError,
  isRetailTermsNotAcceptedError,
  runSetupWizard,
  generateUniqueProjectId,
  createProjectWithRetry,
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

describe("setup CLI - defaultExecFn and subprocess timeout", () => {
  it("defaultExecFn: executes command and captures stdout/stderr", async () => {
    const res = await defaultExecFn("node", ["-e", 'console.log("hello stdout"); console.error("hello stderr")']);
    expect(res.code).toBe(0);
    expect(res.stdout).toContain("hello stdout");
    expect(res.stderr).toContain("hello stderr");
  });

  it("defaultExecFn: passes input to stdin", async () => {
    const res = await defaultExecFn(
      "node",
      ["-e", 'process.stdin.on("data", (d) => process.stdout.write("received:" + d))'],
      { input: "test-stdin" }
    );
    expect(res.code).toBe(0);
    expect(res.stdout).toBe("received:test-stdin");
  });

  it("defaultExecFn: handles process spawn errors gracefully", async () => {
    const res = await defaultExecFn("nonexistent-command-xyz-12345", []);
    expect(res.code).toBe(1);
    expect(res.stderr).toBeTruthy();
  });

  it("defaultExecFn: terminates hanging process when timeoutMs is exceeded", async () => {
    const startTime = Date.now();
    const res = await defaultExecFn(
      "node",
      ["-e", 'setInterval(() => {}, 1000)'],
      { timeoutMs: 150 }
    );
    const elapsed = Date.now() - startTime;
    expect(elapsed).toBeLessThan(2500);
    expect(res.code).toBe(124);
    expect(res.stderr).toContain("Command timed out after 150ms: node -e setInterval(() => {}, 1000)");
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

  it("listProjects: parses JSON list of active projects including parent info", async () => {
    const mockExec: ExecFn = vi.fn().mockResolvedValue({
      stdout: JSON.stringify([
        {
          projectId: "p1",
          name: "Project One",
          parent: { id: "181728303305", type: "organization" },
        },
        {
          projectId: "p2",
          name: "Project Two",
          parent: { id: "987654", type: "folder" },
        },
        {
          projectId: "p3",
          name: "Project Three",
        },
      ]),
      stderr: "",
      code: 0,
    });
    const projects = await listProjects(mockExec);
    expect(projects).toHaveLength(3);
    expect(mockExec).toHaveBeenCalledWith("gcloud", [
      "projects",
      "list",
      "--filter=lifecycleState:ACTIVE",
      "--format=json(projectId,name,parent.id,parent.type)",
    ]);
    expect(projects[0]).toEqual({
      projectId: "p1",
      name: "Project One",
      parent: { id: "181728303305", type: "organization" },
    });
    expect(projects[1]).toEqual({
      projectId: "p2",
      name: "Project Two",
      parent: { id: "987654", type: "folder" },
    });
    expect(projects[2]).toEqual({
      projectId: "p3",
      name: "Project Three",
    });
  });

  it("formatProjectParent: formats parent organization, folder, and handles missing parent", () => {
    expect(formatProjectParent({ id: "181728303305", type: "organization" })).toBe(" [org: 181728303305]");
    expect(formatProjectParent({ id: "987654", type: "folder" })).toBe(" [folder: 987654]");
    expect(formatProjectParent({ id: "181728303305" })).toBe(" [org: 181728303305]");
    expect(formatProjectParent(undefined)).toBe("");
    expect(formatProjectParent({})).toBe("");
    expect(formatProjectParent({ type: "organization" })).toBe("");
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

  it("checkBilling: passes --billing-project and --quiet, parses enabled and account name", async () => {
    const enabledExec: ExecFn = vi.fn().mockResolvedValue({
      stdout: JSON.stringify({ billingEnabled: true, billingAccountName: "billingAccounts/010101-202020-303030" }),
      stderr: "",
      code: 0,
    });
    const res = await checkBilling("p1", enabledExec);
    expect(res).toEqual({ enabled: true, account: "010101-202020-303030" });
    expect(enabledExec).toHaveBeenCalledWith("gcloud", [
      "billing",
      "projects",
      "describe",
      "p1",
      "--billing-project=p1",
      "--quiet",
      "--format=json(billingAccountName,billingEnabled)",
    ]);

    const disabledExec: ExecFn = vi.fn().mockResolvedValue({
      stdout: JSON.stringify({ billingEnabled: false }),
      stderr: "",
      code: 0,
    });
    const res2 = await checkBilling("p2", disabledExec);
    expect(res2).toEqual({ enabled: false, account: undefined });
  });

  it("checkBilling: gracefully returns { enabled: false } when exit code is non-zero or error indicates disabled/denied", async () => {
    const nonZeroExec: ExecFn = vi.fn().mockResolvedValue({
      stdout: "",
      stderr: "ERROR: (gcloud.billing.projects.describe) Project [bad-proj] not found.",
      code: 1,
    });
    expect(await checkBilling("bad-proj", nonZeroExec)).toEqual({ enabled: false });

    const serviceDisabledExec: ExecFn = vi.fn().mockResolvedValue({
      stdout: "",
      stderr: "ERROR: (gcloud.billing.projects.describe) Cloud Billing API has not been used in project bad-proj before or it is disabled (SERVICE_DISABLED).",
      code: 1,
    });
    expect(await checkBilling("bad-proj", serviceDisabledExec)).toEqual({ enabled: false });

    const permissionDeniedExec: ExecFn = vi.fn().mockResolvedValue({
      stdout: "",
      stderr: "ERROR: (gcloud.billing.projects.describe) User lacks permission (PERMISSION_DENIED).",
      code: 1,
    });
    expect(await checkBilling("bad-proj", permissionDeniedExec)).toEqual({ enabled: false });

    const throwingExec: ExecFn = vi.fn().mockRejectedValue(new Error("Subprocess failed"));
    expect(await checkBilling("bad-proj", throwingExec)).toEqual({ enabled: false });
  });

  it("listBillingAccounts: queries account-level billing accounts cleanly without --billing-project", async () => {
    const listExecWithoutProject: ExecFn = vi.fn().mockResolvedValue({
      stdout: JSON.stringify([
        { name: "billingAccounts/012345-ABCDEF-678901", displayName: "Primary Billing", open: true },
      ]),
      stderr: "",
      code: 0,
    });
    const accounts1 = await listBillingAccounts(listExecWithoutProject);
    expect(accounts1).toEqual([
      { id: "012345-ABCDEF-678901", displayName: "Primary Billing" },
    ]);
    expect(listExecWithoutProject).toHaveBeenCalledTimes(1);
    expect(listExecWithoutProject).toHaveBeenCalledWith("gcloud", [
      "billing",
      "accounts",
      "list",
      "--filter=open=true",
      "--quiet",
      "--format=json(name,displayName,open)",
    ]);

    const listExecWithProject: ExecFn = vi.fn().mockResolvedValue({
      stdout: JSON.stringify([
        { name: "billingAccounts/999999-AAAAAA-111111", displayName: "Org Billing", open: true },
      ]),
      stderr: "",
      code: 0,
    });
    const accounts2 = await listBillingAccounts(listExecWithProject, "my-target-proj");
    expect(accounts2).toEqual([
      { id: "999999-AAAAAA-111111", displayName: "Org Billing" },
    ]);
    expect(listExecWithProject).toHaveBeenCalledTimes(1);
    expect(listExecWithProject).toHaveBeenCalledWith("gcloud", [
      "billing",
      "accounts",
      "list",
      "--filter=open=true",
      "--quiet",
      "--format=json(name,displayName,open)",
    ]);
  });

  it("listBillingAccounts: retries with --billing-project when first query fails and projectId is provided", async () => {
    let callCount = 0;
    const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      callCount++;
      if (callCount === 1) {
        return {
          stdout: "",
          stderr: "ERROR: (gcloud.billing.accounts.list) Cloud Billing API has not been used before or it is disabled.",
          code: 1,
        };
      }
      return {
        stdout: JSON.stringify([
          { name: "billingAccounts/123456-ABCDEF-789012", displayName: "Fallback Billing", open: true },
        ]),
        stderr: "",
        code: 0,
      };
    });

    const accounts = await listBillingAccounts(mockExec, "fallback-proj");
    expect(accounts).toEqual([
      { id: "123456-ABCDEF-789012", displayName: "Fallback Billing" },
    ]);
    expect(mockExec).toHaveBeenCalledTimes(2);
    expect(mockExec).toHaveBeenNthCalledWith(1, "gcloud", [
      "billing",
      "accounts",
      "list",
      "--filter=open=true",
      "--quiet",
      "--format=json(name,displayName,open)",
    ]);
    expect(mockExec).toHaveBeenNthCalledWith(2, "gcloud", [
      "billing",
      "accounts",
      "list",
      "--filter=open=true",
      "--quiet",
      "--billing-project=fallback-proj",
      "--format=json(name,displayName,open)",
    ]);
  });

  it("listBillingAccounts: returns empty array when query fails and no projectId provided or both fail", async () => {
    const failExec: ExecFn = vi.fn().mockResolvedValue({ stdout: "", stderr: "failed", code: 1 });
    expect(await listBillingAccounts(failExec)).toEqual([]);
    expect(failExec).toHaveBeenCalledTimes(1);

    const failBothExec: ExecFn = vi.fn().mockResolvedValue({ stdout: "", stderr: "failed", code: 1 });
    expect(await listBillingAccounts(failBothExec, "p1")).toEqual([]);
    expect(failBothExec).toHaveBeenCalledTimes(2);
  });

  it("linkBilling: passes --billing-project and --quiet and links billing account directly", async () => {
    const linkExec: ExecFn = vi.fn().mockResolvedValue({ stdout: "", stderr: "", code: 0 });
    await linkBilling("my-proj", "billingAccounts/012345-ABCDEF-678901", linkExec);
    expect(linkExec).toHaveBeenCalledTimes(1);
    expect(linkExec).toHaveBeenCalledWith("gcloud", [
      "billing",
      "projects",
      "link",
      "my-proj",
      "--billing-account=012345-ABCDEF-678901",
      "--billing-project=my-proj",
      "--quiet",
    ]);
  });

  it("linkBilling: retries without --billing-project when initial attempt fails with SERVICE_DISABLED", async () => {
    let callCount = 0;
    const executedArgs: string[][] = [];
    const linkExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      callCount++;
      executedArgs.push(args);
      if (callCount === 1) {
        return {
          stdout: "",
          stderr: "ERROR: (gcloud.billing.projects.link) Cloud Billing API has not been used in project my-new-proj before or it is disabled (SERVICE_DISABLED).",
          code: 1,
        };
      }
      return { stdout: "billingAccountName: billingAccounts/012345-ABCDEF-678901\nbillingEnabled: true", stderr: "", code: 0 };
    });

    await linkBilling("my-new-proj", "012345-ABCDEF-678901", linkExec);
    expect(linkExec).toHaveBeenCalledTimes(2);
    expect(executedArgs[0]).toEqual([
      "billing",
      "projects",
      "link",
      "my-new-proj",
      "--billing-account=012345-ABCDEF-678901",
      "--billing-project=my-new-proj",
      "--quiet",
    ]);
    expect(executedArgs[1]).toEqual([
      "billing",
      "projects",
      "link",
      "my-new-proj",
      "--billing-account=012345-ABCDEF-678901",
      "--quiet",
    ]);
  });

  it("linkBilling: retries without --billing-project when initial attempt fails with USER_PROJECT_DENIED", async () => {
    let callCount = 0;
    const executedArgs: string[][] = [];
    const linkExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      callCount++;
      executedArgs.push(args);
      if (callCount === 1) {
        return {
          stdout: "",
          stderr: "ERROR: (gcloud.billing.projects.link) User lacks permission or project cannot be used for quota (USER_PROJECT_DENIED).",
          code: 1,
        };
      }
      return { stdout: "", stderr: "", code: 0 };
    });

    await linkBilling("my-denied-proj", "012345-ABCDEF-678901", linkExec);
    expect(linkExec).toHaveBeenCalledTimes(2);
    expect(executedArgs[1]).toEqual([
      "billing",
      "projects",
      "link",
      "my-denied-proj",
      "--billing-account=012345-ABCDEF-678901",
      "--quiet",
    ]);
  });

  it("linkBilling: throws immediately when error is not SERVICE_DISABLED or USER_PROJECT_DENIED", async () => {
    const linkExec: ExecFn = vi.fn().mockResolvedValue({
      stdout: "",
      stderr: "ERROR: (gcloud.billing.projects.link) User lacks permission 'billing.resourceAssociations.create' on account [012345-ABCDEF-678901].",
      code: 1,
    });
    await expect(
      linkBilling("my-proj", "billingAccounts/012345-ABCDEF-678901", linkExec)
    ).rejects.toThrow("Failed to link billing account '012345-ABCDEF-678901' to project 'my-proj'");
    expect(linkExec).toHaveBeenCalledTimes(1);
  });

  it("linkBilling: throws when fallback without --billing-project also fails", async () => {
    const linkExec: ExecFn = vi.fn().mockResolvedValue({
      stdout: "",
      stderr: "ERROR: SERVICE_DISABLED",
      code: 1,
    });
    await expect(
      linkBilling("my-proj", "012345-ABCDEF-678901", linkExec)
    ).rejects.toThrow("Failed to link billing account '012345-ABCDEF-678901' to project 'my-proj'");
    expect(linkExec).toHaveBeenCalledTimes(2);
  });

  it("enableServices & enableApis: enables retail and serviceusage APIs with --quiet", async () => {
    const mockExec: ExecFn = vi.fn().mockResolvedValue({ stdout: "", stderr: "", code: 0 });
    await enableServices("my-proj", ["retail.googleapis.com", "serviceusage.googleapis.com"], mockExec);
    expect(mockExec).toHaveBeenCalledWith("gcloud", [
      "services",
      "enable",
      "retail.googleapis.com",
      "serviceusage.googleapis.com",
      "--project=my-proj",
      "--quiet",
    ]);

    expect(enableApis).toBe(enableServices);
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
      "--quiet",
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
    expect(keyExec).toHaveBeenCalledWith("gcloud", [
      "iam",
      "service-accounts",
      "keys",
      "create",
      keyPath,
      "--iam-account=sa@proj.iam.gserviceaccount.com",
      "--project=proj",
      "--quiet",
    ]);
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
  describe("isRetailTermsNotAcceptedError", () => {
    it("detects RetailTermsNotAcceptedError instances", () => {
      const err = new RetailTermsNotAcceptedError("proj-123");
      expect(isRetailTermsNotAcceptedError(err)).toBe(true);
      expect(err.projectId).toBe("proj-123");
      expect(err.activationUrl).toBe("https://console.cloud.google.com/ai/retail/start?project=proj-123");
      expect(err.projectUrl).toBe("https://console.cloud.google.com/ai/retail/start?project=proj-123");
      expect(err.name).toBe("RetailTermsNotAcceptedError");
      expect(err.message).toContain("proj-123");
      expect(err.message).toContain("https://console.cloud.google.com/ai/retail/start?project=proj-123");
    });

    it("preserves custom message in RetailTermsNotAcceptedError", () => {
      const err = new RetailTermsNotAcceptedError("proj-abc", "Custom error message");
      expect(err.message).toBe("Custom error message");
      expect(err.projectId).toBe("proj-abc");
      expect(err.activationUrl).toBe("https://console.cloud.google.com/ai/retail/start?project=proj-abc");
    });

    it("detects FAILED_PRECONDITION by code or status", () => {
      expect(isRetailTermsNotAcceptedError({ code: 9 })).toBe(true);
      expect(isRetailTermsNotAcceptedError({ code: "9" })).toBe(true);
      expect(isRetailTermsNotAcceptedError({ status: 9 })).toBe(true);
      expect(isRetailTermsNotAcceptedError({ code: "FAILED_PRECONDITION" })).toBe(true);
    });

    it("detects retail terms messages", () => {
      expect(isRetailTermsNotAcceptedError(new Error("Retail data use terms have not been accepted"))).toBe(true);
      expect(isRetailTermsNotAcceptedError(new Error("Your project doesn't have Cloud Retail enabled"))).toBe(true);
      expect(isRetailTermsNotAcceptedError(new Error("Cloud Retail is not enabled for this project"))).toBe(true);
      expect(isRetailTermsNotAcceptedError(new Error("9 FAILED_PRECONDITION: Precondition check failed"))).toBe(true);
      expect(isRetailTermsNotAcceptedError({ details: "Please accept the Retail data use terms in console" })).toBe(true);
    });

    it("returns false for non-terms errors", () => {
      expect(isRetailTermsNotAcceptedError(null)).toBe(false);
      expect(isRetailTermsNotAcceptedError(undefined)).toBe(false);
      expect(isRetailTermsNotAcceptedError("")).toBe(false);
      expect(isRetailTermsNotAcceptedError(new Error("Branch not found"))).toBe(false);
      expect(isRetailTermsNotAcceptedError({ code: 5, message: "Not found" })).toBe(false);
      expect(isRetailTermsNotAcceptedError({ code: 7, message: "Permission denied" })).toBe(false);
    });
  });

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

  it("throws RetailTermsNotAcceptedError when getDefaultBranch fails with code 9", async () => {
    const mockClient = {
      getDefaultBranch: vi.fn().mockRejectedValue({
        code: 9,
        message: "9 FAILED_PRECONDITION: Your project doesn't have Cloud Retail enabled.",
      }),
      setDefaultBranch: vi.fn(),
      close: vi.fn(),
    };

    await expect(
      verifyCatalogBranch(
        { projectId: "my-retail-proj", location: "global", catalogId: "default_catalog", branchId: "0" },
        mockClient
      )
    ).rejects.toThrow(RetailTermsNotAcceptedError);

    expect(mockClient.setDefaultBranch).not.toHaveBeenCalled();
    expect(mockClient.close).toHaveBeenCalled();
  });

  it("throws RetailTermsNotAcceptedError when getDefaultBranch fails with terms message", async () => {
    const mockClient = {
      getDefaultBranch: vi.fn().mockRejectedValue(
        new Error("Retail data use terms have not been accepted for this project")
      ),
      setDefaultBranch: vi.fn(),
      close: vi.fn(),
    };

    await expect(
      verifyCatalogBranch(
        { projectId: "terms-proj", location: "global", catalogId: "default_catalog", branchId: "0" },
        mockClient
      )
    ).rejects.toThrow(RetailTermsNotAcceptedError);
  });

  it("throws RetailTermsNotAcceptedError when setDefaultBranch fails with terms error", async () => {
    const mockClient = {
      getDefaultBranch: vi.fn().mockRejectedValue(new Error("Branch not found")),
      setDefaultBranch: vi.fn().mockRejectedValue({
        code: 9,
        message: "9 FAILED_PRECONDITION: Retail data use terms must be accepted first",
      }),
      close: vi.fn(),
    };

    await expect(
      verifyCatalogBranch(
        { projectId: "terms-proj", location: "global", catalogId: "default_catalog", branchId: "0" },
        mockClient
      )
    ).rejects.toThrow(RetailTermsNotAcceptedError);
  });

  it("rethrows non-terms errors from setDefaultBranch", async () => {
    const mockClient = {
      getDefaultBranch: vi.fn().mockRejectedValue(new Error("Branch not found")),
      setDefaultBranch: vi.fn().mockRejectedValue(new Error("Network timeout connecting to Retail API")),
      close: vi.fn(),
    };

    await expect(
      verifyCatalogBranch(
        { projectId: "terms-proj", location: "global", catalogId: "default_catalog", branchId: "0" },
        mockClient
      )
    ).rejects.toThrow("Network timeout connecting to Retail API");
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

  it("links billing account passing --billing-project when billing is not enabled", async () => {
    const io = createMockIO();
    const executedCommands: Array<{ cmd: string; args: string[] }> = [];

    const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      executedCommands.push({ cmd, args });
      if (args[0] === "--version") return { stdout: "Google Cloud SDK 480.0.0", stderr: "", code: 0 };
      if (args[0] === "auth" && args[1] === "list") return { stdout: "dev@example.com", stderr: "", code: 0 };
      if (args[0] === "projects" && args[1] === "describe") return { stdout: JSON.stringify({ projectId: "bill-store", name: "Billing Store" }), stderr: "", code: 0 };
      if (args[0] === "config" && args[1] === "set") return { stdout: "", stderr: "", code: 0 };
      if (args[0] === "billing" && args[1] === "projects" && args[2] === "describe") {
        return { stdout: JSON.stringify({ billingEnabled: false }), stderr: "", code: 0 };
      }
      if (args[0] === "billing" && args[1] === "projects" && args[2] === "link") {
        return { stdout: "", stderr: "", code: 0 };
      }
      if (args[0] === "services" && args[1] === "enable") return { stdout: "", stderr: "", code: 0 };
      if (args[0] === "iam" && args[1] === "service-accounts" && args[2] === "describe") {
        return { stdout: "", stderr: "", code: 0 };
      }
      fs.writeFileSync(keyPath, "{}", "utf-8");
      return { stdout: "", stderr: "", code: 0 };
    });

    await runSetupWizard(
      {
        projectId: "bill-store",
        billingAccount: "012345-ABCDEF-678901",
        keyPath,
        envFile,
        yes: true,
        skipCatalogVerify: true,
      },
      io,
      mockExec
    );

    const linkCommand = executedCommands.find(
      (c) => c.args[0] === "billing" && c.args[1] === "projects" && c.args[2] === "link"
    );
    expect(linkCommand).toBeDefined();
    expect(linkCommand?.args).toEqual([
      "billing",
      "projects",
      "link",
      "bill-store",
      "--billing-account=012345-ABCDEF-678901",
      "--billing-project=bill-store",
      "--quiet",
    ]);
    expect(io.successes.some((s) => s.includes("Linked billing account successfully"))).toBe(true);
  });

  it("automatically discovers available billing accounts and links billing without manual console prompt on a new project", async () => {
    const io = createMockIO();
    const executedCommands: Array<{ cmd: string; args: string[] }> = [];

    const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      executedCommands.push({ cmd, args });
      if (args[0] === "--version") return { stdout: "Google Cloud SDK 480.0.0", stderr: "", code: 0 };
      if (args[0] === "auth" && args[1] === "list") return { stdout: "dev@example.com", stderr: "", code: 0 };
      if (args[0] === "projects" && args[1] === "describe") return { stdout: JSON.stringify({ projectId: "new-proj", name: "New Project" }), stderr: "", code: 0 };
      if (args[0] === "config" && args[1] === "set") return { stdout: "", stderr: "", code: 0 };
      if (args[0] === "billing" && args[1] === "projects" && args[2] === "describe") {
        return { stdout: JSON.stringify({ billingEnabled: false }), stderr: "", code: 0 };
      }
      if (args[0] === "billing" && args[1] === "accounts" && args[2] === "list") {
        // First query without --billing-project succeeds and returns open billing account
        return {
          stdout: JSON.stringify([
            { name: "billingAccounts/012345-ABCDEF-678901", displayName: "Auto Discovered Billing", open: true },
          ]),
          stderr: "",
          code: 0,
        };
      }
      if (args[0] === "billing" && args[1] === "projects" && args[2] === "link") {
        if (args.includes("--billing-project=new-proj")) {
          return {
            stdout: "",
            stderr: "ERROR: (gcloud.billing.projects.link) Cloud Billing API has not been used in project new-proj before or it is disabled (SERVICE_DISABLED).",
            code: 1,
          };
        }
        return { stdout: "", stderr: "", code: 0 };
      }
      if (args[0] === "services" && args[1] === "enable") return { stdout: "", stderr: "", code: 0 };
      if (args[0] === "iam" && args[1] === "service-accounts" && args[2] === "describe") {
        return { stdout: "", stderr: "", code: 0 };
      }
      fs.writeFileSync(keyPath, "{}", "utf-8");
      return { stdout: "", stderr: "", code: 0 };
    });

    await runSetupWizard(
      {
        projectId: "new-proj",
        keyPath,
        envFile,
        yes: true,
        skipCatalogVerify: true,
      },
      io,
      mockExec
    );

    // Verified account-level query was used without --billing-project
    const listAccountsCall = executedCommands.find(
      (c) => c.args[0] === "billing" && c.args[1] === "accounts" && c.args[2] === "list"
    );
    expect(listAccountsCall).toBeDefined();
    expect(listAccountsCall?.args.some((a) => a.startsWith("--billing-project="))).toBe(false);

    // Verified initial link attempt failed with SERVICE_DISABLED and fallback succeeded
    const linkCalls = executedCommands.filter(
      (c) => c.args[0] === "billing" && c.args[1] === "projects" && c.args[2] === "link"
    );
    expect(linkCalls).toHaveLength(2);
    expect(linkCalls[0].args).toContain("--billing-project=new-proj");
    expect(linkCalls[1].args).not.toContain("--billing-project=new-proj");
    expect(linkCalls[1].args).toEqual([
      "billing",
      "projects",
      "link",
      "new-proj",
      "--billing-account=012345-ABCDEF-678901",
      "--quiet",
    ]);

    expect(io.logs.some((l) => l.includes("Auto-selecting open billing account: Auto Discovered Billing"))).toBe(true);
    expect(io.successes.some((s) => s.includes("Linked billing account successfully"))).toBe(true);
    // Did NOT fall back to manual console prompt
    expect(io.warns.some((w) => w.includes("Please link billing in the Google Cloud Console"))).toBe(false);
  });

  it("defaults to option 1 when user presses Enter or inputs whitespace on billing account selection prompt", async () => {
    const io = createMockIO();
    const executedCommands: Array<{ cmd: string; args: string[] }> = [];

    const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      executedCommands.push({ cmd, args });
      if (args[0] === "--version") return { stdout: "Google Cloud SDK 480.0.0", stderr: "", code: 0 };
      if (args[0] === "auth" && args[1] === "list") return { stdout: "dev@example.com", stderr: "", code: 0 };
      if (args[0] === "projects" && args[1] === "describe") return { stdout: JSON.stringify({ projectId: "bill-proj", name: "Billing Project" }), stderr: "", code: 0 };
      if (args[0] === "config" && args[1] === "set") return { stdout: "", stderr: "", code: 0 };
      if (args[0] === "billing" && args[1] === "projects" && args[2] === "describe") {
        return { stdout: JSON.stringify({ billingEnabled: false }), stderr: "", code: 0 };
      }
      if (args[0] === "billing" && args[1] === "accounts" && args[2] === "list") {
        return {
          stdout: JSON.stringify([
            { name: "billingAccounts/000001-AAAAAA-BBBBBB", displayName: "Default Billing Account", open: true },
            { name: "billingAccounts/000002-CCCCCC-DDDDDD", displayName: "Secondary Billing Account", open: true },
          ]),
          stderr: "",
          code: 0,
        };
      }
      if (args[0] === "billing" && args[1] === "projects" && args[2] === "link") {
        return { stdout: "", stderr: "", code: 0 };
      }
      if (args[0] === "services" && args[1] === "enable") return { stdout: "", stderr: "", code: 0 };
      if (args[0] === "iam" && args[1] === "service-accounts" && args[2] === "describe") {
        return { stdout: "", stderr: "", code: 0 };
      }
      fs.writeFileSync(keyPath, "{}", "utf-8");
      return { stdout: "", stderr: "", code: 0 };
    });

    (io.prompt as any).mockImplementation(async (question: string) => {
      if (question.includes("Select a billing account")) {
        return "   ";
      }
      return "";
    });

    await runSetupWizard(
      {
        projectId: "bill-proj",
        keyPath,
        envFile,
        skipCatalogVerify: true,
      },
      io,
      mockExec
    );

    expect(io.prompt).toHaveBeenCalledWith("Select a billing account [1-2] (default: 1): ");

    const linkCall = executedCommands.find(
      (c) => c.args[0] === "billing" && c.args[1] === "projects" && c.args[2] === "link"
    );
    expect(linkCall).toBeDefined();
    expect(linkCall?.args).toContain("--billing-account=000001-AAAAAA-BBBBBB");
    expect(io.successes.some((s) => s.includes("Linked billing account successfully"))).toBe(true);
    expect(io.warns.some((w) => w.includes("Please link billing in the Google Cloud Console"))).toBe(false);
  });

  it("re-prompts when invalid input is entered for billing account selection until valid input is provided", async () => {
    const io = createMockIO();
    const executedCommands: Array<{ cmd: string; args: string[] }> = [];

    const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      executedCommands.push({ cmd, args });
      if (args[0] === "--version") return { stdout: "Google Cloud SDK 480.0.0", stderr: "", code: 0 };
      if (args[0] === "auth" && args[1] === "list") return { stdout: "dev@example.com", stderr: "", code: 0 };
      if (args[0] === "projects" && args[1] === "describe") return { stdout: JSON.stringify({ projectId: "bill-proj", name: "Billing Project" }), stderr: "", code: 0 };
      if (args[0] === "config" && args[1] === "set") return { stdout: "", stderr: "", code: 0 };
      if (args[0] === "billing" && args[1] === "projects" && args[2] === "describe") {
        return { stdout: JSON.stringify({ billingEnabled: false }), stderr: "", code: 0 };
      }
      if (args[0] === "billing" && args[1] === "accounts" && args[2] === "list") {
        return {
          stdout: JSON.stringify([
            { name: "billingAccounts/000001-AAAAAA-BBBBBB", displayName: "Default Billing Account", open: true },
            { name: "billingAccounts/000002-CCCCCC-DDDDDD", displayName: "Secondary Billing Account", open: true },
          ]),
          stderr: "",
          code: 0,
        };
      }
      if (args[0] === "billing" && args[1] === "projects" && args[2] === "link") {
        return { stdout: "", stderr: "", code: 0 };
      }
      if (args[0] === "services" && args[1] === "enable") return { stdout: "", stderr: "", code: 0 };
      if (args[0] === "iam" && args[1] === "service-accounts" && args[2] === "describe") {
        return { stdout: "", stderr: "", code: 0 };
      }
      fs.writeFileSync(keyPath, "{}", "utf-8");
      return { stdout: "", stderr: "", code: 0 };
    });

    const billingAnswers = ["invalid", "5", "0", "2"];
    let billingPromptCount = 0;
    (io.prompt as any).mockImplementation(async (question: string) => {
      if (question.includes("Select a billing account")) {
        return billingAnswers[billingPromptCount++] ?? "2";
      }
      return "";
    });

    await runSetupWizard(
      {
        projectId: "bill-proj",
        keyPath,
        envFile,
        skipCatalogVerify: true,
      },
      io,
      mockExec
    );

    expect(billingPromptCount).toBe(4);
    expect(
      io.errors.filter((e) => e.includes("Invalid selection. Please enter a number between 1 and 2."))
    ).toHaveLength(3);

    const linkCall = executedCommands.find(
      (c) => c.args[0] === "billing" && c.args[1] === "projects" && c.args[2] === "link"
    );
    expect(linkCall).toBeDefined();
    expect(linkCall?.args).toContain("--billing-account=000002-CCCCCC-DDDDDD");
    expect(io.successes.some((s) => s.includes("Linked billing account successfully"))).toBe(true);
    expect(io.warns.some((w) => w.includes("Please link billing in the Google Cloud Console"))).toBe(false);
  });

  it("displays manual console fallback when billingAccounts list is empty", async () => {
    const io = createMockIO();
    const executedCommands: Array<{ cmd: string; args: string[] }> = [];

    const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      executedCommands.push({ cmd, args });
      if (args[0] === "--version") return { stdout: "Google Cloud SDK 480.0.0", stderr: "", code: 0 };
      if (args[0] === "auth" && args[1] === "list") return { stdout: "dev@example.com", stderr: "", code: 0 };
      if (args[0] === "projects" && args[1] === "describe") return { stdout: JSON.stringify({ projectId: "bill-proj", name: "Billing Project" }), stderr: "", code: 0 };
      if (args[0] === "config" && args[1] === "set") return { stdout: "", stderr: "", code: 0 };
      if (args[0] === "billing" && args[1] === "projects" && args[2] === "describe") {
        return { stdout: JSON.stringify({ billingEnabled: false }), stderr: "", code: 0 };
      }
      if (args[0] === "billing" && args[1] === "accounts" && args[2] === "list") {
        return {
          stdout: JSON.stringify([]),
          stderr: "",
          code: 0,
        };
      }
      if (args[0] === "services" && args[1] === "enable") return { stdout: "", stderr: "", code: 0 };
      if (args[0] === "iam" && args[1] === "service-accounts" && args[2] === "describe") {
        return { stdout: "", stderr: "", code: 0 };
      }
      fs.writeFileSync(keyPath, "{}", "utf-8");
      return { stdout: "", stderr: "", code: 0 };
    });

    await runSetupWizard(
      {
        projectId: "bill-proj",
        keyPath,
        envFile,
        skipCatalogVerify: true,
      },
      io,
      mockExec
    );

    // Prompt for billing account selection should NOT be called
    expect(
      (io.prompt as any).mock.calls.some((call: any[]) =>
        call[0]?.includes("Select a billing account")
      )
    ).toBe(false);

    // Fallback console warning was displayed
    expect(io.warns.some((w) => w.includes("Please link billing in the Google Cloud Console"))).toBe(true);
    // Link command was not called
    const linkCall = executedCommands.find(
      (c) => c.args[0] === "billing" && c.args[1] === "projects" && c.args[2] === "link"
    );
    expect(linkCall).toBeUndefined();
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

  it("displays parent org context when listing available projects", async () => {
    const io = createMockIO();
    const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      if (args[0] === "--version") return { stdout: "Google Cloud SDK 480.0.0", stderr: "", code: 0 };
      if (args[0] === "auth" && args[1] === "list") return { stdout: "dev@example.com", stderr: "", code: 0 };
      if (args[0] === "projects" && args[1] === "list") {
        return {
          stdout: JSON.stringify([
            {
              projectId: "raneen-magento-media",
              name: "Raneen Magento Media",
              parent: { id: "181728303305", type: "organization" },
            },
          ]),
          stderr: "",
          code: 0,
        };
      }
      if (args[0] === "config" && args[1] === "set") return { stdout: "", stderr: "", code: 0 };
      if (args[0] === "billing" && args[1] === "projects") {
        return { stdout: JSON.stringify({ billingEnabled: true }), stderr: "", code: 0 };
      }
      if (args[0] === "services" && args[1] === "enable") return { stdout: "", stderr: "", code: 0 };
      if (args[0] === "iam" && args[1] === "service-accounts" && args[2] === "describe") {
        return { stdout: "", stderr: "", code: 0 };
      }
      return { stdout: "", stderr: "", code: 0 };
    });

    (io.prompt as any).mockResolvedValueOnce("1"); // select project 1

    await runSetupWizard(
      {
        keyPath,
        envFile,
        skipCatalogVerify: true,
      },
      io,
      mockExec
    );

    expect(
      io.logs.some((l) => l.includes("[1] raneen-magento-media (Raneen Magento Media) [org: 181728303305]"))
    ).toBe(true);
  });
});

describe("setup CLI - project ID generation and formatting", () => {
  it("generateUniqueProjectId: formats with default base medusa-retail and 6-digit random suffix", () => {
    const id = generateUniqueProjectId();
    expect(id).toMatch(/^medusa-retail-\d{6}$/);
    expect(id.length).toBeGreaterThanOrEqual(6);
    expect(id.length).toBeLessThanOrEqual(30);
    // Valid GCP project ID regex
    expect(id).toMatch(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/);
  });

  it("generateUniqueProjectId: enforces GCP character and length constraints (6-30 chars)", () => {
    // Standard base
    const id1 = generateUniqueProjectId("my-store");
    expect(id1).toMatch(/^my-store-\d{6}$/);
    expect(id1.length).toBeLessThanOrEqual(30);

    // Very long base (over 23 characters) should be sliced to 23 chars so total <= 30 chars
    const longBase = "a-very-long-project-name-that-exceeds-thirty-chars";
    const id2 = generateUniqueProjectId(longBase);
    expect(id2.length).toBeLessThanOrEqual(30);
    expect(id2.length).toBeGreaterThanOrEqual(6);
    expect(id2).toMatch(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/);
    expect(id2.endsWith("-")).toBe(false);

    // Short base
    const id3 = generateUniqueProjectId("a");
    expect(id3.length).toBeGreaterThanOrEqual(6);
    expect(id3.length).toBeLessThanOrEqual(30);
    expect(id3).toMatch(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/);
  });

  it("generateUniqueProjectId: sanitizes invalid characters, uppercase, and numbers at start", () => {
    // Upper case and special characters
    const id1 = generateUniqueProjectId("My Store! #123");
    expect(id1).toMatch(/^my-store-123-\d{6}$/);
    expect(id1).toMatch(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/);

    // Leading digits (GCP requires project IDs to start with a letter)
    const id2 = generateUniqueProjectId("123-numbers");
    expect(id2).toMatch(/^p-123-numbers-\d{6}$/);
    expect(id2).toMatch(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/);

    // Empty or non-letter base falls back to medusa-retail
    const id3 = generateUniqueProjectId("---");
    expect(id3).toMatch(/^medusa-retail-\d{6}$/);

    // Base that already has a 6-digit suffix should replace rather than append another suffix
    const id4 = generateUniqueProjectId("medusa-retail-123456");
    expect(id4).toMatch(/^medusa-retail-\d{6}$/);
  });

  it("generateUniqueProjectId: produces distinct suffixes across multiple invocations", () => {
    const ids = new Set<string>();
    for (let i = 0; i < 20; i++) {
      ids.add(generateUniqueProjectId());
    }
    // With 6-digit random numbers, 20 invocations should produce all distinct IDs
    expect(ids.size).toBe(20);
  });
});

describe("setup CLI - project creation conflict retry loop (createProjectWithRetry)", () => {
  it("succeeds on first attempt when no collision occurs", async () => {
    const mockExec: ExecFn = vi.fn().mockResolvedValue({ stdout: "", stderr: "", code: 0 });
    const io = {
      prompt: vi.fn(),
      confirm: vi.fn(),
      log: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      success: vi.fn(),
    };

    const finalId = await createProjectWithRetry("my-new-proj", {}, io, mockExec);
    expect(finalId).toBe("my-new-proj");
    expect(mockExec).toHaveBeenCalledWith("gcloud", ["projects", "create", "my-new-proj"]);
    expect(io.success).toHaveBeenCalledWith("✔ Created Google Cloud project: my-new-proj");
  });

  it("non-interactive mode (--yes): automatically retries with suggested ID when collision detected", async () => {
    let callCount = 0;
    const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      callCount++;
      if (callCount === 1) {
        return {
          stdout: "",
          stderr: "ERROR: (gcloud.projects.create) Project IDs must be unique. The project ID 'colliding-proj' is already in use.",
          code: 1,
        };
      }
      return { stdout: "", stderr: "", code: 0 };
    });

    const warns: string[] = [];
    const io = {
      prompt: vi.fn(),
      confirm: vi.fn(),
      log: vi.fn(),
      error: vi.fn(),
      warn: (msg: string) => warns.push(msg),
      success: vi.fn(),
    };

    const finalId = await createProjectWithRetry("colliding-proj", { yes: true }, io, mockExec);
    expect(finalId).toMatch(/^colliding-proj-\d{6}$/);
    expect(mockExec).toHaveBeenCalledTimes(2);
    expect(warns.some((w) => w.includes("already in use"))).toBe(true);
    expect(warns.some((w) => w.includes(finalId))).toBe(true);
  });

  it("non-interactive mode: handles 'already exists' collision error", async () => {
    let callCount = 0;
    const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      callCount++;
      if (callCount === 1) {
        return {
          stdout: "",
          stderr: "ERROR: Project 'taken-proj' already exists in Google Cloud.",
          code: 1,
        };
      }
      return { stdout: "", stderr: "", code: 0 };
    });

    const io = {
      prompt: vi.fn(),
      confirm: vi.fn(),
      log: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      success: vi.fn(),
    };

    const finalId = await createProjectWithRetry("taken-proj", { yes: true }, io, mockExec);
    expect(finalId).toMatch(/^taken-proj-\d{6}$/);
    expect(mockExec).toHaveBeenCalledTimes(2);
  });

  it("rethrows non-collision errors immediately without retrying", async () => {
    const mockExec: ExecFn = vi.fn().mockResolvedValue({
      stdout: "",
      stderr: "ERROR: (gcloud.projects.create) User does not have permission 'resourcemanager.projects.create'.",
      code: 1,
    });

    const io = {
      prompt: vi.fn(),
      confirm: vi.fn(),
      log: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      success: vi.fn(),
    };

    await expect(
      createProjectWithRetry("perm-denied-proj", { yes: true }, io, mockExec)
    ).rejects.toThrow("resourcemanager.projects.create");
    expect(mockExec).toHaveBeenCalledTimes(1);
  });

  it("interactive mode: displays collision warning and prompts user; accepts option 1 (suggested ID)", async () => {
    let callCount = 0;
    let createdWithId = "";
    const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      callCount++;
      if (callCount === 1) {
        return {
          stdout: "",
          stderr: "ERROR: The project ID 'my-store' is already in use by another project.",
          code: 1,
        };
      }
      createdWithId = args[2];
      return { stdout: "", stderr: "", code: 0 };
    });

    const logs: string[] = [];
    const warns: string[] = [];
    const io = {
      prompt: vi.fn().mockResolvedValueOnce("1"), // user selects option 1
      confirm: vi.fn(),
      log: (msg: string) => logs.push(msg),
      error: vi.fn(),
      warn: (msg: string) => warns.push(msg),
      success: vi.fn(),
    };

    const finalId = await createProjectWithRetry("my-store", { yes: false }, io, mockExec);
    expect(finalId).toMatch(/^my-store-\d{6}$/);
    expect(finalId).toBe(createdWithId);
    expect(warns.some((w) => w.includes("globally unique"))).toBe(true);
    expect(logs.some((l) => l.includes("Suggested alternative:"))).toBe(true);
    expect(io.prompt).toHaveBeenCalledWith("Choose option [1/2] (default: 1): ");
  });

  it("interactive mode: default empty input selects option 1 (suggested ID)", async () => {
    let callCount = 0;
    const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      callCount++;
      if (callCount === 1) {
        return {
          stdout: "",
          stderr: "ERROR: Project already exists",
          code: 1,
        };
      }
      return { stdout: "", stderr: "", code: 0 };
    });

    const io = {
      prompt: vi.fn().mockResolvedValueOnce(""), // user hits enter
      confirm: vi.fn(),
      log: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      success: vi.fn(),
    };

    const finalId = await createProjectWithRetry("my-store", { yes: false }, io, mockExec);
    expect(finalId).toMatch(/^my-store-\d{6}$/);
    expect(mockExec).toHaveBeenCalledTimes(2);
  });

  it("interactive mode: selects option 2 and prompts for custom ID, validating format", async () => {
    let callCount = 0;
    const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      callCount++;
      if (callCount === 1) {
        return {
          stdout: "",
          stderr: "ERROR: project already exists",
          code: 1,
        };
      }
      return { stdout: "", stderr: "", code: 0 };
    });

    const errors: string[] = [];
    const io = {
      prompt: vi
        .fn()
        .mockResolvedValueOnce("2") // Choose option 2
        .mockResolvedValueOnce("invalid ID with spaces") // First input invalid
        .mockResolvedValueOnce("valid-custom-id"), // Second input valid
      confirm: vi.fn(),
      log: vi.fn(),
      error: (msg: string) => errors.push(msg),
      warn: vi.fn(),
      success: vi.fn(),
    };

    const finalId = await createProjectWithRetry("original-id", { yes: false }, io, mockExec);
    expect(finalId).toBe("valid-custom-id");
    expect(errors.some((e) => e.includes("Project ID must be 6-30 characters"))).toBe(true);
    expect(mockExec).toHaveBeenLastCalledWith("gcloud", ["projects", "create", "valid-custom-id"]);
  });

  it("interactive mode: handles subsequent collision on custom ID and recovers", async () => {
    let callCount = 0;
    const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      callCount++;
      if (callCount <= 2) {
        // Both first ID and custom ID collide
        return {
          stdout: "",
          stderr: "ERROR: already in use",
          code: 1,
        };
      }
      return { stdout: "", stderr: "", code: 0 };
    });

    const io = {
      prompt: vi
        .fn()
        .mockResolvedValueOnce("2") // Option 2 for first collision
        .mockResolvedValueOnce("second-colliding-id") // Custom ID (which also collides)
        .mockResolvedValueOnce("1"), // Option 1 (suggested ID) for second collision
      confirm: vi.fn(),
      log: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      success: vi.fn(),
    };

    const finalId = await createProjectWithRetry("first-colliding-id", { yes: false }, io, mockExec);
    expect(finalId).toMatch(/^second-colliding-id-\d{6}$/);
    expect(mockExec).toHaveBeenCalledTimes(3);
  });
});

describe("setup CLI - interactive project selection with default suggestion on empty prompt", () => {
  it("uses generated default project ID when user creates new project and presses Enter", async () => {
    const io = {
      prompt: vi
        .fn()
        .mockResolvedValueOnce("c") // User selects 'c' to create new project
        .mockResolvedValueOnce(""), // User presses Enter on new Project ID prompt
      confirm: vi.fn().mockResolvedValue(true),
      log: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      success: vi.fn(),
    };

    const executedCommands: Array<{ cmd: string; args: string[] }> = [];
    const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      executedCommands.push({ cmd, args });
      if (args[0] === "--version") return { stdout: "Google Cloud SDK 480.0.0", stderr: "", code: 0 };
      if (args[0] === "auth" && args[1] === "list") return { stdout: "dev@example.com", stderr: "", code: 0 };
      if (args[0] === "projects" && args[1] === "list") {
        return {
          stdout: JSON.stringify([{ projectId: "existing-proj-1", name: "Existing Proj 1" }]),
          stderr: "",
          code: 0,
        };
      }
      if (args[0] === "projects" && args[1] === "create") return { stdout: "", stderr: "", code: 0 };
      if (args[0] === "config" && args[1] === "set") return { stdout: "", stderr: "", code: 0 };
      if (args[0] === "billing" && args[1] === "projects") {
        return { stdout: JSON.stringify({ billingEnabled: true }), stderr: "", code: 0 };
      }
      if (args[0] === "services" && args[1] === "enable") return { stdout: "", stderr: "", code: 0 };
      if (args[0] === "iam" && args[1] === "service-accounts" && args[2] === "describe") {
        return { stdout: "", stderr: "", code: 0 };
      }
      if (args[0] === "projects" && args[1] === "add-iam-policy-binding") {
        return { stdout: "", stderr: "", code: 0 };
      }
      return { stdout: "", stderr: "", code: 0 };
    });

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setup-default-id-test-"));
    const envFile = path.join(tmpDir, ".env");
    const keyPath = path.join(tmpDir, "key.json");
    fs.writeFileSync(keyPath, "{}", "utf-8");

    try {
      await runSetupWizard(
        {
          keyPath,
          envFile,
          skipCatalogVerify: true,
        },
        io as any,
        mockExec
      );

      // Verify the prompt question included the generated default
      const promptCall = io.prompt.mock.calls[1][0];
      expect(promptCall).toMatch(/Enter new Project ID \(default: medusa-retail-\d{6}\):/);

      // Verify createProject was called with the generated default ID
      const createCommand = executedCommands.find((c) => c.args[0] === "projects" && c.args[1] === "create");
      expect(createCommand).toBeDefined();
      expect(createCommand?.args[2]).toMatch(/^medusa-retail-\d{6}$/);

      // Verify .env was written with that ID
      const envContent = fs.readFileSync(envFile, "utf-8");
      expect(envContent).toContain(`GCP_RETAIL_PROJECT_ID=${createCommand?.args[2]}`);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("collision during runSetupWizard in non-interactive mode (--yes) recovers and writes correct .env", async () => {
    const executedCommands: Array<{ cmd: string; args: string[] }> = [];
    let createCount = 0;

    const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
      executedCommands.push({ cmd, args });
      if (args[0] === "--version") return { stdout: "Google Cloud SDK 480.0.0", stderr: "", code: 0 };
      if (args[0] === "auth" && args[1] === "list") return { stdout: "dev@example.com", stderr: "", code: 0 };
      if (args[0] === "projects" && args[1] === "describe") return { stdout: "", stderr: "Not found", code: 1 };
      if (args[0] === "projects" && args[1] === "create") {
        createCount++;
        if (createCount === 1) {
          return {
            stdout: "",
            stderr: "ERROR: (gcloud.projects.create) Project IDs must be unique. The project ID 'colliding-store' is already in use.",
            code: 1,
          };
        }
        return { stdout: "", stderr: "", code: 0 };
      }
      if (args[0] === "config" && args[1] === "set") return { stdout: "", stderr: "", code: 0 };
      if (args[0] === "billing" && args[1] === "projects") {
        return { stdout: JSON.stringify({ billingEnabled: true }), stderr: "", code: 0 };
      }
      if (args[0] === "services" && args[1] === "enable") return { stdout: "", stderr: "", code: 0 };
      if (args[0] === "iam" && args[1] === "service-accounts" && args[2] === "describe") {
        return { stdout: "", stderr: "", code: 0 };
      }
      if (args[0] === "projects" && args[1] === "add-iam-policy-binding") {
        return { stdout: "", stderr: "", code: 0 };
      }
      return { stdout: "", stderr: "", code: 0 };
    });

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setup-retry-wizard-test-"));
    const envFile = path.join(tmpDir, ".env");
    const keyPath = path.join(tmpDir, "key.json");
    fs.writeFileSync(keyPath, "{}", "utf-8");

    const io = {
      prompt: vi.fn(),
      confirm: vi.fn().mockResolvedValue(true),
      log: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      success: vi.fn(),
    };

    try {
      await runSetupWizard(
        {
          projectId: "colliding-store",
          keyPath,
          envFile,
          yes: true,
          skipCatalogVerify: true,
        },
        io as any,
        mockExec
      );

      // Verify createProject was called twice: once with original, then with suffixed
      const createCommands = executedCommands.filter((c) => c.args[0] === "projects" && c.args[1] === "create");
      expect(createCommands).toHaveLength(2);
      expect(createCommands[0].args[2]).toBe("colliding-store");
      const retryId = createCommands[1].args[2];
      expect(retryId).toMatch(/^colliding-store-\d{6}$/);

      // Verify gcloud config set project was called with the recovered retryId
      const setProjCommand = executedCommands.find((c) => c.args[0] === "config" && c.args[1] === "set" && c.args[2] === "project");
      expect(setProjCommand?.args[3]).toBe(retryId);

      // Verify .env contains the recovered retryId
      const envContent = fs.readFileSync(envFile, "utf-8");
      expect(envContent).toContain(`GCP_RETAIL_PROJECT_ID=${retryId}`);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("setup CLI - IAM propagation retry handling", () => {
  describe("isPropagationError", () => {
    it("detects error signatures for IAM replication delay", () => {
      expect(
        isPropagationError(
          "INVALID_ARGUMENT: Service account sa@proj.iam.gserviceaccount.com does not exist."
        )
      ).toBe(true);
      expect(isPropagationError("Service account does not exist")).toBe(true);
      expect(
        isPropagationError(
          "ERROR: (gcloud.iam.service-accounts.keys.create) NOT_FOUND: Service account sa@proj.iam.gserviceaccount.com not found"
        )
      ).toBe(true);
      expect(isPropagationError("Service account not found.")).toBe(true);
      expect(isPropagationError("NOT_FOUND: The resource was not found")).toBe(true);
      expect(isPropagationError("Error: INVALID_ARGUMENT")).toBe(true);
    });

    it("rejects non-propagation errors", () => {
      expect(
        isPropagationError("PERMISSION_DENIED: The caller does not have permission")
      ).toBe(false);
      expect(isPropagationError("ALREADY_EXISTS: Resource already exists")).toBe(false);
      expect(isPropagationError("UNAUTHENTICATED: Request is missing authentication")).toBe(
        false
      );
      expect(isPropagationError("")).toBe(false);
      expect(isPropagationError(null)).toBe(false);
      expect(isPropagationError(undefined)).toBe(false);
    });
  });

  describe("bindServiceAccountRole", () => {
    it("succeeds on first attempt without retrying", async () => {
      const mockExec: ExecFn = vi
        .fn()
        .mockResolvedValue({ stdout: "Updated IAM policy", stderr: "", code: 0 });
      const onRetry = vi.fn();

      await bindServiceAccountRole(
        "test-proj",
        "sa@test-proj.iam.gserviceaccount.com",
        "roles/retail.admin",
        mockExec,
        {
          onRetry,
        }
      );

      expect(mockExec).toHaveBeenCalledTimes(1);
      expect(mockExec).toHaveBeenCalledWith("gcloud", [
        "projects",
        "add-iam-policy-binding",
        "test-proj",
        "--member=serviceAccount:sa@test-proj.iam.gserviceaccount.com",
        "--role=roles/retail.admin",
        "--quiet",
      ]);
      expect(onRetry).not.toHaveBeenCalled();
    });

    it("retries on INVALID_ARGUMENT / does not exist and succeeds once exit code is 0", async () => {
      let callCount = 0;
      const delays: number[] = [];
      const sleepFn = vi.fn(async (ms: number) => {
        delays.push(ms);
      });
      const onRetry = vi.fn();

      const mockExec: ExecFn = vi.fn().mockImplementation(async () => {
        callCount++;
        if (callCount < 3) {
          return {
            stdout: "",
            stderr:
              "ERROR: (gcloud.projects.add-iam-policy-binding) INVALID_ARGUMENT: Service account sa@test-proj.iam.gserviceaccount.com does not exist.",
            code: 1,
          };
        }
        return { stdout: "Updated IAM policy", stderr: "", code: 0 };
      });

      await bindServiceAccountRole(
        "test-proj",
        "sa@test-proj.iam.gserviceaccount.com",
        "roles/retail.admin",
        mockExec,
        {
          maxAttempts: 5,
          delayMs: 2000,
          backoffFactor: 1.5,
          sleepFn,
          onRetry,
        }
      );

      expect(callCount).toBe(3);
      expect(sleepFn).toHaveBeenCalledTimes(2);
      expect(delays).toEqual([2000, 3000]);
      expect(onRetry).toHaveBeenCalledTimes(2);
      expect(onRetry).toHaveBeenNthCalledWith(
        1,
        1,
        2000,
        expect.stringContaining("does not exist")
      );
      expect(onRetry).toHaveBeenNthCalledWith(
        2,
        2,
        3000,
        expect.stringContaining("does not exist")
      );
    });

    it("retries when exec rejects with a propagation error", async () => {
      let callCount = 0;
      const sleepFn = vi.fn().mockResolvedValue(undefined);

      const mockExec: ExecFn = vi.fn().mockImplementation(async () => {
        callCount++;
        if (callCount === 1) {
          throw new Error(
            "INVALID_ARGUMENT: Service account sa@test-proj.iam.gserviceaccount.com does not exist."
          );
        }
        return { stdout: "Updated", stderr: "", code: 0 };
      });

      await bindServiceAccountRole(
        "test-proj",
        "sa@test-proj.iam.gserviceaccount.com",
        "roles/retail.admin",
        mockExec,
        {
          sleepFn,
          delayMs: 100,
        }
      );

      expect(callCount).toBe(2);
    });

    it("fails immediately without retrying on non-propagation error", async () => {
      const sleepFn = vi.fn().mockResolvedValue(undefined);
      const mockExec: ExecFn = vi.fn().mockResolvedValue({
        stdout: "",
        stderr:
          "ERROR: (gcloud.projects.add-iam-policy-binding) PERMISSION_DENIED: The caller does not have permission",
        code: 1,
      });

      await expect(
        bindServiceAccountRole(
          "test-proj",
          "sa@test-proj.iam.gserviceaccount.com",
          "roles/retail.admin",
          mockExec,
          {
            maxAttempts: 6,
            sleepFn,
          }
        )
      ).rejects.toThrow(
        "Failed to bind role 'roles/retail.admin' to 'sa@test-proj.iam.gserviceaccount.com': ERROR: (gcloud.projects.add-iam-policy-binding) PERMISSION_DENIED"
      );

      expect(mockExec).toHaveBeenCalledTimes(1);
      expect(sleepFn).not.toHaveBeenCalled();
    });

    it("throws after exhausting maxAttempts on persistent propagation delay", async () => {
      const sleepFn = vi.fn().mockResolvedValue(undefined);
      const mockExec: ExecFn = vi.fn().mockResolvedValue({
        stdout: "",
        stderr:
          "INVALID_ARGUMENT: Service account sa@test-proj.iam.gserviceaccount.com does not exist.",
        code: 1,
      });

      await expect(
        bindServiceAccountRole(
          "test-proj",
          "sa@test-proj.iam.gserviceaccount.com",
          "roles/retail.admin",
          mockExec,
          {
            maxAttempts: 4,
            delayMs: 10,
            sleepFn,
          }
        )
      ).rejects.toThrow(
        "Failed to bind role 'roles/retail.admin' to 'sa@test-proj.iam.gserviceaccount.com'"
      );

      expect(mockExec).toHaveBeenCalledTimes(4);
      expect(sleepFn).toHaveBeenCalledTimes(3);
    });
  });

  describe("createServiceAccountKey", () => {
    it("succeeds on first attempt, passes --quiet and sets chmod 0600", async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setup-sa-key-test-"));
      const keyPath = path.join(tmpDir, "keys", "gcp-key.json");

      try {
        const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
          fs.writeFileSync(keyPath, "{}", "utf-8");
          return { stdout: "created key", stderr: "", code: 0 };
        });

        await createServiceAccountKey(
          "test-proj",
          "sa@test-proj.iam.gserviceaccount.com",
          keyPath,
          mockExec
        );

        expect(mockExec).toHaveBeenCalledTimes(1);
        expect(mockExec).toHaveBeenCalledWith("gcloud", [
          "iam",
          "service-accounts",
          "keys",
          "create",
          keyPath,
          "--iam-account=sa@test-proj.iam.gserviceaccount.com",
          "--project=test-proj",
          "--quiet",
        ]);
        expect(fs.existsSync(keyPath)).toBe(true);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it("retries on NOT_FOUND / replication delay and succeeds on retry", async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setup-sa-key-test-"));
      const keyPath = path.join(tmpDir, "keys", "gcp-key.json");
      let callCount = 0;
      const delays: number[] = [];
      const sleepFn = vi.fn(async (ms: number) => {
        delays.push(ms);
      });
      const onRetry = vi.fn();

      try {
        const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
          callCount++;
          if (callCount < 3) {
            return {
              stdout: "",
              stderr:
                "ERROR: (gcloud.iam.service-accounts.keys.create) NOT_FOUND: Service account sa@test-proj.iam.gserviceaccount.com not found",
              code: 1,
            };
          }
          fs.writeFileSync(keyPath, "{}", "utf-8");
          return { stdout: "created key", stderr: "", code: 0 };
        });

        await createServiceAccountKey(
          "test-proj",
          "sa@test-proj.iam.gserviceaccount.com",
          keyPath,
          mockExec,
          {
            maxAttempts: 5,
            delayMs: 1500,
            backoffFactor: 2,
            sleepFn,
            onRetry,
          }
        );

        expect(callCount).toBe(3);
        expect(sleepFn).toHaveBeenCalledTimes(2);
        expect(delays).toEqual([1500, 3000]);
        expect(onRetry).toHaveBeenCalledTimes(2);
        expect(fs.existsSync(keyPath)).toBe(true);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it("fails immediately without retrying on non-propagation error", async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setup-sa-key-test-"));
      const keyPath = path.join(tmpDir, "keys", "gcp-key.json");
      const sleepFn = vi.fn().mockResolvedValue(undefined);

      try {
        const mockExec: ExecFn = vi.fn().mockResolvedValue({
          stdout: "",
          stderr:
            "ERROR: (gcloud.iam.service-accounts.keys.create) PERMISSION_DENIED: The caller does not have permission",
          code: 1,
        });

        await expect(
          createServiceAccountKey(
            "test-proj",
            "sa@test-proj.iam.gserviceaccount.com",
            keyPath,
            mockExec,
            { maxAttempts: 5, sleepFn }
          )
        ).rejects.toThrow(
          "Failed to create service account key for 'sa@test-proj.iam.gserviceaccount.com'"
        );

        expect(mockExec).toHaveBeenCalledTimes(1);
        expect(sleepFn).not.toHaveBeenCalled();
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it("throws after exhausting maxAttempts on persistent propagation error", async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setup-sa-key-test-"));
      const keyPath = path.join(tmpDir, "keys", "gcp-key.json");
      const sleepFn = vi.fn().mockResolvedValue(undefined);

      try {
        const mockExec: ExecFn = vi.fn().mockResolvedValue({
          stdout: "",
          stderr:
            "ERROR: (gcloud.iam.service-accounts.keys.create) NOT_FOUND: Service account does not exist",
          code: 1,
        });

        await expect(
          createServiceAccountKey(
            "test-proj",
            "sa@test-proj.iam.gserviceaccount.com",
            keyPath,
            mockExec,
            { maxAttempts: 3, delayMs: 10, sleepFn }
          )
        ).rejects.toThrow(
          "Failed to create service account key for 'sa@test-proj.iam.gserviceaccount.com'"
        );

        expect(mockExec).toHaveBeenCalledTimes(3);
        expect(sleepFn).toHaveBeenCalledTimes(2);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });

  describe("runSetupWizard - propagation delay recovery", () => {
    let tmpDir: string;
    let envFile: string;
    let keyPath: string;

    const createMockIO = (): SetupIO & {
      logs: string[];
      errors: string[];
      warns: string[];
      successes: string[];
    } => {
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

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setup-wizard-prop-test-"));
      envFile = path.join(tmpDir, ".env");
      keyPath = path.join(tmpDir, "gcp-key.json");
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it("recovers from propagation delays during role binding and key creation", async () => {
      const io = createMockIO();
      let bindAttempts = 0;
      let keyAttempts = 0;

      const mockExec: ExecFn = vi.fn().mockImplementation(async (cmd, args) => {
        if (args[0] === "--version") return { stdout: "Google Cloud SDK 480.0.0", stderr: "", code: 0 };
        if (args[0] === "auth" && args[1] === "list") return { stdout: "dev@example.com", stderr: "", code: 0 };
        if (args[0] === "projects" && args[1] === "describe") {
          return {
            stdout: JSON.stringify({ projectId: "prop-proj", name: "Prop Project" }),
            stderr: "",
            code: 0,
          };
        }
        if (args[0] === "config" && args[1] === "set") return { stdout: "", stderr: "", code: 0 };
        if (args[0] === "billing" && args[1] === "projects" && args[2] === "describe") {
          return { stdout: JSON.stringify({ billingEnabled: true }), stderr: "", code: 0 };
        }
        if (args[0] === "services" && args[1] === "enable") return { stdout: "", stderr: "", code: 0 };
        if (args[0] === "iam" && args[1] === "service-accounts" && args[2] === "describe") {
          return { stdout: "", stderr: "NOT_FOUND", code: 1 };
        }
        if (args[0] === "iam" && args[1] === "service-accounts" && args[2] === "create") {
          return { stdout: "", stderr: "", code: 0 };
        }
        if (args[0] === "projects" && args[1] === "add-iam-policy-binding") {
          bindAttempts++;
          if (bindAttempts === 1) {
            return {
              stdout: "",
              stderr:
                "INVALID_ARGUMENT: Service account medusa-retail-search@prop-proj.iam.gserviceaccount.com does not exist.",
              code: 1,
            };
          }
          return { stdout: "Updated IAM policy", stderr: "", code: 0 };
        }
        if (
          args[0] === "iam" &&
          args[1] === "service-accounts" &&
          args[2] === "keys" &&
          args[3] === "create"
        ) {
          keyAttempts++;
          if (keyAttempts === 1) {
            return {
              stdout: "",
              stderr:
                "ERROR: (gcloud.iam.service-accounts.keys.create) NOT_FOUND: Service account not found",
              code: 1,
            };
          }
          fs.writeFileSync(keyPath, "{}", "utf-8");
          return { stdout: "created key", stderr: "", code: 0 };
        }
        return { stdout: "", stderr: "", code: 0 };
      });

      vi.useFakeTimers();
      try {
        const wizardPromise = runSetupWizard(
          {
            projectId: "prop-proj",
            keyPath,
            envFile,
            yes: true,
            skipCatalogVerify: true,
          },
          io,
          mockExec
        );

        // Advance timers for the retries (2s + 2s = 4s)
        await vi.advanceTimersByTimeAsync(10000);
        await wizardPromise;
      } finally {
        vi.useRealTimers();
      }

      expect(bindAttempts).toBe(2);
      expect(keyAttempts).toBe(2);
      expect(
        io.warns.some((w) =>
          w.includes("Service account propagation delay detected. Retrying role binding")
        )
      ).toBe(true);
      expect(
        io.warns.some((w) =>
          w.includes("Service account propagation delay detected. Retrying key creation")
        )
      ).toBe(true);
      expect(io.successes.some((s) => s.includes("Granted roles/retail.admin"))).toBe(true);
      expect(io.successes.some((s) => s.includes("Service account key exported"))).toBe(true);
      expect(fs.existsSync(keyPath)).toBe(true);
      expect(fs.existsSync(envFile)).toBe(true);
    });
  });
});

describe("setup CLI - retail terms detection and interactive verification in runSetupWizard", () => {
  let tmpDir: string;
  let envFile: string;
  let keyPath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "setup-terms-test-"));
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

  const createStandardMockExec = (kp: string): ExecFn => {
    return vi.fn().mockImplementation(async (cmd, args) => {
      if (args[0] === "--version") return { stdout: "Google Cloud SDK 480.0.0", stderr: "", code: 0 };
      if (args[0] === "auth" && args[1] === "list") return { stdout: "dev@example.com", stderr: "", code: 0 };
      if (args[0] === "projects" && args[1] === "describe") {
        return { stdout: JSON.stringify({ projectId: "test-store", name: "Test Store" }), stderr: "", code: 0 };
      }
      if (args[0] === "billing" && args[1] === "projects" && args[2] === "describe") {
        return {
          stdout: JSON.stringify({ billingEnabled: true, billingAccountName: "billingAccounts/0101-2020-3030" }),
          stderr: "",
          code: 0,
        };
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
        fs.writeFileSync(kp, "{}", "utf-8");
        return { stdout: "", stderr: "", code: 0 };
      }
      return { stdout: "", stderr: "", code: 0 };
    });
  };

  it("interactively prompts and verifies catalog branch upon Enter after accepting terms", async () => {
    const io = createMockIO();
    const mockExec = createStandardMockExec(keyPath);

    let verifyAttempt = 0;
    const mockCatalogClient = {
      getDefaultBranch: vi.fn().mockImplementation(async () => {
        verifyAttempt++;
        if (verifyAttempt === 1) {
          const err: any = new Error("Your project doesn't have Cloud Retail enabled");
          err.code = 9;
          throw err;
        }
        return [{ branch: "projects/test-store/locations/global/catalogs/default_catalog/branches/0" }];
      }),
      setDefaultBranch: vi.fn(),
      close: vi.fn(),
    };

    io.prompt = vi.fn().mockResolvedValue(""); // user presses Enter

    await runSetupWizard(
      {
        projectId: "test-store",
        keyPath,
        envFile,
        yes: false,
      },
      io,
      mockExec,
      mockCatalogClient
    );

    // Formatted warning with console link
    expect(
      io.warns.some(
        (w) =>
          w.includes("Retail Data Use Terms") &&
          w.includes("https://console.cloud.google.com/ai/retail/start?project=test-store")
      )
    ).toBe(true);

    // Prompted user
    expect(io.prompt).toHaveBeenCalledWith(
      "Press Enter after accepting the terms in the console to verify..."
    );

    // Success confirmed
    expect(
      io.successes.some((s) => s.includes("✔ Retail Data Use Terms verified and catalog branch active."))
    ).toBe(true);

    // Next steps does not require accepting terms since it was verified
    expect(
      io.logs.some((l) => l.includes("Accept Retail Data Use Terms in the Google Cloud Console:"))
    ).toBe(false);
  });

  it("retries in a loop until terms are accepted", async () => {
    const io = createMockIO();
    const mockExec = createStandardMockExec(keyPath);

    let verifyAttempt = 0;
    const mockCatalogClient = {
      getDefaultBranch: vi.fn().mockImplementation(async () => {
        verifyAttempt++;
        if (verifyAttempt < 3) {
          const err: any = new Error("Retail data use terms not accepted");
          err.code = 9;
          throw err;
        }
        return [{ branch: "projects/test-store/locations/global/catalogs/default_catalog/branches/0" }];
      }),
      setDefaultBranch: vi.fn(),
      close: vi.fn(),
    };

    io.prompt = vi.fn().mockResolvedValue(""); // user presses Enter each time

    await runSetupWizard(
      {
        projectId: "test-store",
        keyPath,
        envFile,
        yes: false,
      },
      io,
      mockExec,
      mockCatalogClient
    );

    expect(io.prompt).toHaveBeenCalledTimes(2);
    expect(
      io.warns.some((w) => w.includes("Retail Data Use Terms are still not accepted"))
    ).toBe(true);
    expect(
      io.successes.some((s) => s.includes("✔ Retail Data Use Terms verified and catalog branch active."))
    ).toBe(true);
  });

  it("handles user skipping retail terms verification interactively", async () => {
    const io = createMockIO();
    const mockExec = createStandardMockExec(keyPath);

    const mockCatalogClient = {
      getDefaultBranch: vi.fn().mockRejectedValue({
        code: 9,
        message: "Your project doesn't have Cloud Retail enabled",
      }),
      setDefaultBranch: vi.fn(),
      close: vi.fn(),
    };

    io.prompt = vi.fn().mockResolvedValue("skip"); // user types skip

    await runSetupWizard(
      {
        projectId: "test-store",
        keyPath,
        envFile,
        yes: false,
      },
      io,
      mockExec,
      mockCatalogClient
    );

    expect(io.prompt).toHaveBeenCalledWith(
      "Press Enter after accepting the terms in the console to verify..."
    );
    expect(
      io.warns.some(
        (w) =>
          w.includes("Skipped Retail Data Use Terms verification") &&
          w.includes("https://console.cloud.google.com/ai/retail/start?project=test-store")
      )
    ).toBe(true);

    // Next steps must include activation URL because verification could not be completed
    expect(
      io.logs.some(
        (l) =>
          l.includes("Accept Retail Data Use Terms in the Google Cloud Console:") ||
          l.includes("https://console.cloud.google.com/ai/retail/start?project=test-store")
      )
    ).toBe(true);
  });

  it("displays warning note with console URL without prompting when running with --yes", async () => {
    const io = createMockIO();
    const mockExec = createStandardMockExec(keyPath);

    const mockCatalogClient = {
      getDefaultBranch: vi.fn().mockRejectedValue({
        code: 9,
        message: "FAILED_PRECONDITION: Retail data use terms have not been accepted",
      }),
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

    // Should not prompt in non-interactive mode
    expect(io.prompt).not.toHaveBeenCalled();

    // Formatted warning with console link
    expect(
      io.warns.some(
        (w) =>
          w.includes("Retail Data Use Terms") &&
          w.includes("https://console.cloud.google.com/ai/retail/start?project=test-store")
      )
    ).toBe(true);

    // Warning note that verification was skipped with console URL
    expect(
      io.warns.some(
        (w) =>
          w.includes("Skipped Retail Data Use Terms verification") &&
          w.includes("https://console.cloud.google.com/ai/retail/start?project=test-store")
      )
    ).toBe(true);

    // Next steps must include activation URL
    expect(
      io.logs.some(
        (l) =>
          l.includes("Accept Retail Data Use Terms in the Google Cloud Console:") ||
          l.includes("https://console.cloud.google.com/ai/retail/start?project=test-store")
      )
    ).toBe(true);
  });

  it("skips catalog verification entirely when --skip-catalog-verify is passed", async () => {
    const io = createMockIO();
    const mockExec = createStandardMockExec(keyPath);

    const mockCatalogClient = {
      getDefaultBranch: vi.fn(),
      setDefaultBranch: vi.fn(),
      close: vi.fn(),
    };

    await runSetupWizard(
      {
        projectId: "test-store",
        keyPath,
        envFile,
        yes: true,
        skipCatalogVerify: true,
      },
      io,
      mockExec,
      mockCatalogClient
    );

    expect(mockCatalogClient.getDefaultBranch).not.toHaveBeenCalled();
    expect(mockCatalogClient.setDefaultBranch).not.toHaveBeenCalled();
    expect(io.prompt).not.toHaveBeenCalled();
    expect(
      io.logs.some((l) => l.includes("Accept Retail Data Use Terms in the Google Cloud Console:"))
    ).toBe(false);
  });

  it("skips catalog verification entirely when --dry-run is passed", async () => {
    const io = createMockIO();
    const mockExec = createStandardMockExec(keyPath);

    const mockCatalogClient = {
      getDefaultBranch: vi.fn(),
      setDefaultBranch: vi.fn(),
      close: vi.fn(),
    };

    await runSetupWizard(
      {
        projectId: "test-store",
        keyPath,
        envFile,
        yes: true,
        dryRun: true,
      },
      io,
      mockExec,
      mockCatalogClient
    );

    expect(mockCatalogClient.getDefaultBranch).not.toHaveBeenCalled();
    expect(mockCatalogClient.setDefaultBranch).not.toHaveBeenCalled();
    expect(io.prompt).not.toHaveBeenCalled();
    expect(
      io.logs.some((l) => l.includes("Accept Retail Data Use Terms in the Google Cloud Console:"))
    ).toBe(false);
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


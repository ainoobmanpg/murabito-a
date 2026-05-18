import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "..");
const setupScript = path.join(repoRoot, "scripts", "setup.mjs");
const exampleText = fs.readFileSync(path.join(repoRoot, ".env.example"), "utf8");

interface RunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

describe("setup CLI", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("creates .env from .env.example and writes prompted required values", async () => {
    const tempDir = makeTempDir();
    writeExample(tempDir);
    const answers = [
      "secret-token",
      "111111111111111111",
      "222222222222222222",
      "333333333333333333",
      "444444444444444444",
      "555555555555555555",
      "666666666666666666",
      "666666666666666667",
      "777777777777777777,888888888888888888",
      "999999999999999999",
      "111111111111111112",
      "111111111111111113",
      "111111111111111114",
      "111111111111111115",
      "111111111111111116",
      "y",
      "n",
      "n",
      "n",
    ].join("\n");

    const result = await runSetup(tempDir, [], `${answers}\n`);

    expect(result.exitCode).toBe(0);
    const envText = fs.readFileSync(path.join(tempDir, ".env"), "utf8");
    expect(envText).toContain("DISCORD_TOKEN=secret-token");
    expect(envText).toContain("CLIENT_ID=111111111111111111");
    expect(result.stdout).not.toContain("secret-token");
    expect(result.stderr).not.toContain("secret-token");
  });

  it("does not overwrite an existing .env without confirmation", async () => {
    const tempDir = makeTempDir();
    writeExample(tempDir);
    const original = makeValidEnvText().replace("DISCORD_TOKEN=token-value", "DISCORD_TOKEN=");
    fs.writeFileSync(path.join(tempDir, ".env"), original, "utf8");

    const result = await runSetup(tempDir, [], "new-secret-token\nn\nn\nn\nn\n");

    expect(result.exitCode).toBe(0);
    expect(fs.readFileSync(path.join(tempDir, ".env"), "utf8")).toBe(original);
    expect(result.stdout).toContain(".env は更新しませんでした。");
    expect(result.stdout).not.toContain("new-secret-token");
    expect(result.stderr).not.toContain("new-secret-token");
  });

  it("--check-only does not create or update files", async () => {
    const tempDir = makeTempDir();
    writeExample(tempDir);

    const result = await runSetup(tempDir, ["--check-only"]);

    expect(result.exitCode).toBe(0);
    expect(fs.existsSync(path.join(tempDir, ".env"))).toBe(false);
    expect(result.stdout).toContain("--check-only のため");
  });

  it("--no-input fails when required values are missing", async () => {
    const tempDir = makeTempDir();
    writeExample(tempDir);
    fs.copyFileSync(path.join(tempDir, ".env.example"), path.join(tempDir, ".env"));

    const result = await runSetup(tempDir, ["--no-input"]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("--no-input では不足項目を入力できません");
  });

  it("rejects invalid snowflake input before accepting a valid value", async () => {
    const tempDir = makeTempDir();
    writeExample(tempDir);
    const answers = [
      "secret-token",
      "not-a-snowflake",
      "111111111111111111",
      "222222222222222222",
      "333333333333333333",
      "444444444444444444",
      "555555555555555555",
      "666666666666666666",
      "666666666666666667",
      "777777777777777777",
      "999999999999999999",
      "111111111111111112",
      "111111111111111113",
      "111111111111111114",
      "111111111111111115",
      "111111111111111116",
      "y",
      "n",
      "n",
      "n",
    ].join("\n");

    const result = await runSetup(tempDir, [], `${answers}\n`);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain("CLIENT_ID は15-25桁のDiscord IDで指定してください。");
    expect(fs.readFileSync(path.join(tempDir, ".env"), "utf8")).toContain("CLIENT_ID=111111111111111111");
  });

  it("does not print DISCORD_TOKEN values during checks", async () => {
    const tempDir = makeTempDir();
    writeExample(tempDir);
    fs.writeFileSync(
      path.join(tempDir, ".env"),
      makeValidEnvText().replace("DISCORD_TOKEN=token-value", "DISCORD_TOKEN=very-secret-token"),
      "utf8",
    );

    const result = await runSetup(tempDir, ["--check-only"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).not.toContain("very-secret-token");
    expect(result.stderr).not.toContain("very-secret-token");
  });

  it("warns about the murabito-a test flags", async () => {
    const tempDir = makeTempDir();
    writeExample(tempDir);
    fs.writeFileSync(
      path.join(tempDir, ".env"),
      makeValidEnvText()
        .replace("TEST_ALLOW_ALL_STAFF=false", "TEST_ALLOW_ALL_STAFF=true")
        .replace("TEST_SKIP_ACCEPTED_ROLE=false", "TEST_SKIP_ACCEPTED_ROLE=true")
        .replace("REGISTER_TEST_COMMANDS=false", "REGISTER_TEST_COMMANDS=true"),
      "utf8",
    );

    const result = await runSetup(tempDir, ["--check-only"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("TEST_ALLOW_ALL_STAFF=true はテスト用です");
    expect(result.stdout).toContain("TEST_SKIP_ACCEPTED_ROLE=true はテスト用です");
    expect(result.stdout).toContain("REGISTER_TEST_COMMANDS=true はテスト用です");
    expect(result.stdout).not.toContain("ADMIN");
  });

  function makeTempDir(): string {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "murabito-a-setup-cli-"));
    tempDirs.push(tempDir);
    return tempDir;
  }
});

function writeExample(dir: string): void {
  fs.writeFileSync(path.join(dir, ".env.example"), exampleText, "utf8");
}

function makeValidEnvText(): string {
  return exampleText
    .replace("DISCORD_TOKEN=", "DISCORD_TOKEN=token-value")
    .replace("CLIENT_ID=", "CLIENT_ID=111111111111111111")
    .replace("GUILD_ID=", "GUILD_ID=222222222222222222")
    .replace("PROFILE_ENTRY_CHANNEL_ID=", "PROFILE_ENTRY_CHANNEL_ID=333333333333333333")
    .replace("SCHEDULE_FORUM_CHANNEL_ID=", "SCHEDULE_FORUM_CHANNEL_ID=444444444444444444")
    .replace("INTERVIEW_LOG_CHANNEL_ID=", "INTERVIEW_LOG_CHANNEL_ID=555555555555555555")
    .replace("DECISION_PANEL_CHANNEL_ID=", "DECISION_PANEL_CHANNEL_ID=666666666666666666")
    .replace("APPLICATION_AUDIT_CHANNEL_ID=", "APPLICATION_AUDIT_CHANNEL_ID=666666666666666667")
    .replace("STAFF_ROLE_IDS=", "STAFF_ROLE_IDS=777777777777777777")
    .replace("ACCEPTED_ROLE_ID=", "ACCEPTED_ROLE_ID=999999999999999999")
    .replace("FORUM_TAG_UNINTERVIEWED_ID=", "FORUM_TAG_UNINTERVIEWED_ID=111111111111111112")
    .replace("FORUM_TAG_INTERVIEWED_ID=", "FORUM_TAG_INTERVIEWED_ID=111111111111111113")
    .replace("FORUM_TAG_PASSED_ID=", "FORUM_TAG_PASSED_ID=111111111111111114")
    .replace("FORUM_TAG_REJECTED_ID=", "FORUM_TAG_REJECTED_ID=111111111111111115")
    .replace("FORUM_TAG_PENDING_ID=", "FORUM_TAG_PENDING_ID=111111111111111116");
}

async function runSetup(cwd: string, args: string[] = [], input = ""): Promise<RunResult> {
  return await new Promise((resolve) => {
    const child = execFile(process.execPath, [setupScript, ...args], { cwd }, (error, stdout, stderr) => {
      resolve({
        exitCode: typeof error?.code === "number" ? error.code : 0,
        stdout,
        stderr,
      });
    });
    child.stdin?.end(input);
  });
}

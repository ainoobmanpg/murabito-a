#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import readline from "node:readline/promises";

const REQUIRED_KEYS = [
  "APPLICATION_STORAGE",
  "DISCORD_TOKEN",
  "CLIENT_ID",
  "GUILD_ID",
  "PROFILE_ENTRY_CHANNEL_ID",
  "SCHEDULE_FORUM_CHANNEL_ID",
  "INTERVIEW_LOG_CHANNEL_ID",
  "DECISION_PANEL_CHANNEL_ID",
  "APPLICATION_AUDIT_CHANNEL_ID",
  "STAFF_ROLE_IDS",
  "ACCEPTED_ROLE_ID",
  "FORUM_TAG_UNINTERVIEWED_ID",
  "FORUM_TAG_INTERVIEWED_ID",
  "FORUM_TAG_PASSED_ID",
  "FORUM_TAG_REJECTED_ID",
  "FORUM_TAG_PENDING_ID",
];

const SNOWFLAKE_KEYS = new Set([
  "CLIENT_ID",
  "GUILD_ID",
  "PROFILE_ENTRY_CHANNEL_ID",
  "SCHEDULE_FORUM_CHANNEL_ID",
  "INTERVIEW_LOG_CHANNEL_ID",
  "DECISION_PANEL_CHANNEL_ID",
  "APPLICATION_AUDIT_CHANNEL_ID",
  "ACCEPTED_ROLE_ID",
  "REJECTED_ROLE_ID",
  "BOOTSTRAP_CATEGORY_ID",
  "FORUM_TAG_UNINTERVIEWED_ID",
  "FORUM_TAG_INTERVIEWED_ID",
  "FORUM_TAG_PASSED_ID",
  "FORUM_TAG_REJECTED_ID",
  "FORUM_TAG_PENDING_ID",
]);

const TEST_FLAG_KEYS = ["TEST_ALLOW_ALL_STAFF", "TEST_SKIP_ACCEPTED_ROLE", "REGISTER_TEST_COMMANDS"];
const SECRET_KEYS = new Set(["DISCORD_TOKEN"]);
const SNOWFLAKE_RE = /^\d{15,25}$/;

const HELP = `村人A セットアップ補助CLI

使い方:
  npm run setup
  npm run setup -- --check-only
  npm run setup -- --no-input

オプション:
  --help        このヘルプを表示します。
  --check-only  .env 作成、更新、npm ci、テスト、ビルドを実行せず確認だけします。
  --no-input    対話入力を行いません。不足項目があれば終了コード1で止まります。

このCLIが自動実行する候補は npm ci、npm test、npm run build までです。
deploy-commands、bootstrap-discord、preflight、Bot起動、DB操作、Discord側の変更は自動実行しません。`;

function parseArgs(argv) {
  const options = {
    checkOnly: false,
    noInput: false,
    help: false,
  };

  for (const arg of argv) {
    if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--check-only") {
      options.checkOnly = true;
    } else if (arg === "--no-input") {
      options.noInput = true;
    } else {
      throw new Error(`不明なオプションです: ${arg}`);
    }
  }

  return options;
}

function printHeader() {
  console.log("村人A セットアップ補助CLI");
  console.log("秘密情報と応募データを守るため、Botトークンの値は表示しません。");
  console.log("");
}

function checkNodeVersion() {
  const major = Number.parseInt(process.versions.node.split(".")[0] ?? "0", 10);
  if (!Number.isFinite(major) || major < 20) {
    throw new Error(`Node.js 20以上が必要です。現在のバージョン: ${process.version}`);
  }
  console.log(`OK Node.js ${process.version}`);
}

function checkNpm() {
  const result = spawnSync("npm", ["--version"], { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error("npm が見つかりません。Node.js 20以上に同梱されるnpmを確認してください。");
  }
  console.log(`OK npm ${String(result.stdout).trim()}`);
}

function parseEnvText(text) {
  const values = new Map();
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/);
    if (!match) {
      continue;
    }
    values.set(match[1], match[2].trim());
  }
  return { lines, values };
}

function serializeEnv(lines, updates) {
  const seen = new Set();
  const nextLines = lines.map((line) => {
    const match = line.match(/^(\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*=)(.*)$/);
    if (!match || !updates.has(match[2])) {
      return line;
    }
    seen.add(match[2]);
    return `${match[1]}${match[2]}${match[3]}${updates.get(match[2])}`;
  });

  for (const [key, value] of updates) {
    if (!seen.has(key)) {
      nextLines.push(`${key}=${value}`);
    }
  }

  return nextLines.join("\n").replace(/\n*$/, "\n");
}

function visibleValue(key, value) {
  if (!value) {
    return "未設定";
  }
  return SECRET_KEYS.has(key) ? "設定済み（値は非表示）" : "設定済み";
}

function isSnowflake(value) {
  return SNOWFLAKE_RE.test(value);
}

function validateEnvValue(key, value) {
  if (!value.trim()) {
    return `${key} が未設定です。`;
  }
  if (key === "APPLICATION_STORAGE") {
    return value.trim() === "discord" || value.trim() === "sqlite"
      ? null
      : "APPLICATION_STORAGE は discord または sqlite を指定してください。";
  }
  if (key === "STAFF_ROLE_IDS") {
    const ids = value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (ids.length === 0 || ids.some((id) => !isSnowflake(id))) {
      return "STAFF_ROLE_IDS は15-25桁のDiscordロールIDをカンマ区切りで指定してください。";
    }
  } else if (SNOWFLAKE_KEYS.has(key) && !isSnowflake(value.trim())) {
    return `${key} は15-25桁のDiscord IDで指定してください。`;
  }
  return null;
}

function collectEnvProblems(values) {
  const problems = [];
  for (const key of REQUIRED_KEYS) {
    if (key === "APPLICATION_AUDIT_CHANNEL_ID" && (values.get("APPLICATION_STORAGE") ?? "discord") === "sqlite") {
      continue;
    }
    const problem = validateEnvValue(key, values.get(key) ?? "");
    if (problem) {
      problems.push(problem);
    }
  }

  for (const key of ["BOOTSTRAP_CATEGORY_ID", "REJECTED_ROLE_ID"]) {
    const value = values.get(key)?.trim();
    if (value && !isSnowflake(value)) {
      problems.push(`${key} は15-25桁のDiscord IDで指定してください。`);
    }
  }

  for (const key of TEST_FLAG_KEYS) {
    const value = values.get(key)?.trim();
    if (value === "true") {
      problems.push(`${key}=true はテスト用です。本番運用の安全設定として扱わないでください。`);
    }
  }

  return problems;
}

async function askLine(rl, question) {
  if (rl.inputQueue) {
    if (rl.inputQueue.length === 0) {
      throw new Error("対話入力を続けられません。TTYで実行するか、必要な入力を渡してください。");
    }
    process.stdout.write(question);
    return (rl.inputQueue.shift() ?? "").trim();
  }
  const answer = await rl.question(question);
  return answer.trim();
}

async function askSecret(rl, question) {
  if (rl.inputQueue) {
    if (rl.inputQueue.length === 0) {
      throw new Error("対話入力を続けられません。TTYで実行するか、必要な入力を渡してください。");
    }
    process.stdout.write(question);
    return (rl.inputQueue.shift() ?? "").trim();
  }
  if (process.stdin.isTTY && typeof process.stdin.setRawMode === "function") {
    const mutableOutput = process.stdout;
    const originalWrite = mutableOutput.write.bind(mutableOutput);
    mutableOutput.write = (chunk, encoding, callback) => {
      const text = String(chunk);
      if (text.includes(question)) {
        return originalWrite(chunk, encoding, callback);
      }
      return true;
    };
    try {
      const answer = await rl.question(question);
      originalWrite("\n");
      return answer.trim();
    } finally {
      mutableOutput.write = originalWrite;
    }
  }

  const answer = await rl.question(question);
  return answer.trim();
}

async function promptForValue(rl, key) {
  const label =
    key === "DISCORD_TOKEN"
      ? "Discord Bot Token"
      : key === "STAFF_ROLE_IDS"
        ? "STAFF_ROLE_IDS（複数ならカンマ区切り）"
        : key;

  for (;;) {
    const value =
      key === "DISCORD_TOKEN"
        ? await askSecret(rl, `${label}: `)
        : await askLine(rl, `${label}: `);
    const problem = validateEnvValue(key, value);
    if (!problem) {
      return value;
    }
    console.error(problem);
  }
}

async function confirm(rl, question, defaultNo = true) {
  const suffix = defaultNo ? " [y/N]: " : " [Y/n]: ";
  const answer = (await askLine(rl, question + suffix)).toLowerCase();
  if (!answer) {
    return !defaultNo;
  }
  return answer === "y" || answer === "yes";
}

async function prepareEnv(options, paths, rl) {
  const { envPath, examplePath } = paths;
  if (!fs.existsSync(examplePath)) {
    throw new Error(".env.example が見つかりません。リポジトリのルートで実行してください。");
  }

  let envText = "";
  if (fs.existsSync(envPath)) {
    envText = fs.readFileSync(envPath, "utf8");
    console.log("OK .env が見つかりました。既存ファイルは確認なしに上書きしません。");
  } else if (options.checkOnly) {
    console.log("確認: .env はありません。通常実行では .env.example から作成します。");
    envText = fs.readFileSync(examplePath, "utf8");
  } else if (options.noInput) {
    throw new Error("--no-input では .env を作成しません。.env.example をコピーして必須項目を埋めてください。");
  } else {
    fs.copyFileSync(examplePath, envPath);
    envText = fs.readFileSync(envPath, "utf8");
    console.log("OK .env.example から .env を作成しました。");
  }

  const env = parseEnvText(envText);
  console.log("");
  console.log(".env 必須項目:");
  for (const key of REQUIRED_KEYS) {
    console.log(`- ${key}: ${visibleValue(key, env.values.get(key) ?? "")}`);
  }

  const updates = new Map();
  const currentValues = new Map(env.values);

  for (const key of REQUIRED_KEYS) {
    if (key === "APPLICATION_AUDIT_CHANNEL_ID" && (currentValues.get("APPLICATION_STORAGE") ?? "discord") === "sqlite") {
      continue;
    }
    const currentValue = currentValues.get(key) ?? "";
    if (!validateEnvValue(key, currentValue)) {
      continue;
    }
    if (options.checkOnly || options.noInput) {
      continue;
    }
    const value = await promptForValue(rl, key);
    updates.set(key, value);
    currentValues.set(key, value);
  }

  const problems = collectEnvProblems(currentValues);
  if (problems.length > 0) {
    console.log("");
    console.log("確認が必要な項目:");
    for (const problem of problems) {
      console.log(`- ${problem}`);
    }
  }

  if (options.noInput && problems.some((problem) => problem.includes("未設定です"))) {
    throw new Error("--no-input では不足項目を入力できません。.env を埋めてから再実行してください。");
  }

  if (updates.size === 0) {
    return { values: currentValues, changed: false };
  }

  console.log("");
  console.log(".env に書き込むキー:");
  for (const key of updates.keys()) {
    console.log(`- ${key}`);
  }
  const shouldWrite = await confirm(rl, ".env を更新しますか?");
  if (!shouldWrite) {
    console.log(".env は更新しませんでした。");
    return { values: env.values, changed: false };
  }

  const nextText = serializeEnv(env.lines, updates);
  fs.writeFileSync(envPath, nextText, "utf8");
  console.log("OK .env を更新しました。");
  return { values: currentValues, changed: true };
}

function explainSafetyBoundary() {
  console.log("");
  console.log("このCLIが自動実行しない操作:");
  console.log("- npm run deploy-commands");
  console.log("- npm run bootstrap-discord");
  console.log("- npm run preflight");
  console.log("- npm start / Bot起動 / systemd操作");
  console.log("- Discordチャンネル、ロール、権限の変更");
  console.log("- DBバックアップ、復元、実DB編集");
}

async function runCommand(command, args) {
  await new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit", shell: process.platform === "win32" });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`${command} ${args.join(" ")} が失敗しました。`));
      }
    });
  });
}

async function maybeRunChecks(options, rl) {
  if (options.checkOnly) {
    console.log("");
    console.log("--check-only のため npm ci、npm test、npm run build は実行しません。");
    return;
  }
  if (options.noInput) {
    console.log("");
    console.log("--no-input のため任意コマンドは実行しません。必要なら手動で実行してください。");
    return;
  }

  const commands = [
    { label: "依存関係をインストールするため npm ci を実行しますか?", command: "npm", args: ["ci"] },
    { label: "テスト確認として npm test を実行しますか?", command: "npm", args: ["test"] },
    { label: "ビルド確認として npm run build を実行しますか?", command: "npm", args: ["run", "build"] },
  ];

  for (const item of commands) {
    if (await confirm(rl, item.label)) {
      await runCommand(item.command, item.args);
    }
  }
}

function printNextSteps() {
  console.log("");
  console.log("次に人間が確認すること:");
  console.log("- Discord Developer Portalで SERVER MEMBERS INTENT を有効にする");
  console.log("- OAuth2 URL Generatorで bot と applications.commands を選び、Botを招待する");
  console.log("- Botのロールを合格ロール、不合格ロールより上に置く");
  console.log("- スタッフ用フォーラム、面接ログ、合否操作チャンネルで @everyone の閲覧を拒否する");
  console.log("- 必要なIDを .env に入れた後、npm run preflight を手動で実行して OK / NG を確認する");
  console.log("- 初回起動前に npm run deploy-commands を手動で実行する");
  console.log("- 起動前に npm run build を通し、必要なら npm start でBotを起動する");
  console.log("");
  console.log("テスト用フラグの注意:");
  console.log("- TEST_ALLOW_ALL_STAFF=true はスタッフロールなしで操作できるテスト用設定です。");
  console.log("- TEST_SKIP_ACCEPTED_ROLE=true は合否ロール変更を省略するテスト用設定です。");
  console.log("- REGISTER_TEST_COMMANDS=true は /test-reset-application を登録するテスト用設定です。");
  console.log("本番運用では上記3つを false にし、NODE_ENV=production を設定してください。");
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(HELP);
    return;
  }

  printHeader();
  checkNodeVersion();
  checkNpm();

  const inputQueue =
    !process.stdin.isTTY && !options.checkOnly && !options.noInput
      ? fs.readFileSync(0, "utf8").split(/\r?\n/)
      : null;
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: process.stdin.isTTY,
  });
  if (inputQueue) {
    rl.inputQueue = inputQueue;
  }

  try {
    const cwd = process.cwd();
    await prepareEnv(
      options,
      {
        envPath: path.join(cwd, ".env"),
        examplePath: path.join(cwd, ".env.example"),
      },
      rl,
    );
    explainSafetyBoundary();
    await maybeRunChecks(options, rl);
    printNextSteps();
  } finally {
    rl.close();
  }
}

main().catch((error) => {
  console.error("");
  console.error(`セットアップを完了できませんでした: ${error.message}`);
  console.error("次に確認する場所: Node.js/npm、.env.example、.env の必須項目、Discord Developer PortalのBot設定。");
  process.exitCode = 1;
});

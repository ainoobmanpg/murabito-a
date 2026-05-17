import "dotenv/config";
import { checkRestoreFile } from "./dbMaintenance";

interface RestoreCheckArgs {
  file: string;
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const result = checkRestoreFile(args.file);

  if (!result.ok) {
    console.error("restore_check: NG");
    for (const error of result.errors) {
      console.error(`- ${error}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log("restore_check: OK");
  console.log(`checked_tables: ${result.checkedTables.join(", ")}`);
}

function parseArgs(args: string[]): RestoreCheckArgs {
  let file: string | undefined;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--file") {
      const value = args[index + 1];
      if (!value) {
        throw new Error("--file には検査するDBファイルを指定してください。");
      }
      file = value;
      index += 1;
      continue;
    }

    throw new Error(`不明な引数です: ${arg}`);
  }

  if (!file) {
    throw new Error("--file は必須です。");
  }

  return { file };
}

try {
  main();
} catch (error: unknown) {
  const message = error instanceof Error ? error.message : "DB復元前検査に失敗しました。";
  console.error(`ERROR: ${message}`);
  process.exitCode = 1;
}

import "dotenv/config";
import { backupDatabase, defaultDatabasePath } from "./dbMaintenance";

interface BackupArgs {
  out?: string;
  keep?: number;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const result = await backupDatabase({
    databasePath: defaultDatabasePath(),
    out: args.out,
    keep: args.keep,
  });

  console.log(`backup: ${result.outputPath}`);
  console.log(`size_bytes: ${result.sizeBytes}`);
  console.log("restore_check: OK");
  if (args.keep !== undefined) {
    console.log(`pruned_backups: ${result.prunedBackups.length}`);
  }
}

function parseArgs(args: string[]): BackupArgs {
  const parsed: BackupArgs = {};

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--out") {
      const value = args[index + 1];
      if (!value) {
        throw new Error("--out には出力先のファイルまたはディレクトリを指定してください。");
      }
      parsed.out = value;
      index += 1;
      continue;
    }
    if (arg === "--keep") {
      const value = args[index + 1];
      if (!value || !/^\d+$/.test(value)) {
        throw new Error("--keep には1以上の整数を指定してください。");
      }
      parsed.keep = Number(value);
      if (parsed.keep < 1) {
        throw new Error("--keep には1以上の整数を指定してください。");
      }
      index += 1;
      continue;
    }

    throw new Error(`不明な引数です: ${arg}`);
  }

  return parsed;
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "DBバックアップに失敗しました。";
  console.error(`ERROR: ${message}`);
  process.exitCode = 1;
});

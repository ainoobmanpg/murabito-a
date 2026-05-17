# Contributing

このリポジトリはDiscord Botの試験運用向けコードです。秘密情報と応募データを混ぜないことを最優先にしてください。

## セットアップ

Node.js 20以上を使います。

```bash
npm ci
cp .env.example .env
```

`.env` には実サーバーのトークンやIDを入れます。`.env`、SQLite DB、ログはコミットしないでください。

## 確認コマンド

変更前後で次を実行してください。

```bash
npm run setup -- --check-only
npm audit --audit-level=high --omit=dev
npm test
npm run build
```

Discord権限や実サーバー設定に関わる変更では、必要に応じて次も実行します。

```bash
npm run preflight
```

## 依存更新とCI

CIでは `npm test`、`npm audit --audit-level=high --omit=dev`、`npm run build` を実行します。Dependabotはnpm依存を週1回確認します。

依存更新PRでは、少なくとも通常の確認コマンドを通し、Discord APIやSQLite周辺の更新なら影響範囲のテストも確認してください。

## 秘密情報の扱い

PR、Issue、コミット、スクリーンショット、ログ抜粋に次を含めないでください。

- Botトークン
- `.env`
- SQLite DB
- 応募者の入力内容
- 面接メモ
- DiscordユーザーID、チャンネルID、ロールIDのうち公開したくないもの

ログを共有する場合は値をマスクしてください。

## DB変更時の注意

`src/db.ts` のスキーマを変更する場合は、次も確認してください。

- 既存DBから起動できるか
- 追加した保存項目を [SECURITY.md](SECURITY.md) に反映したか
- 状態遷移や保存項目を [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) に反映したか
- テストで新旧の期待動作を確認したか

現状は本格的なマイグレーション機構がありません。既存テーブルの破壊的変更は避け、必要な場合は復元手順と移行手順を明記してください。

## PRに含めるとよい情報

- 変更内容の要約
- 実行した確認コマンド
- Discord権限に影響があるか
- DBスキーマや保存データに影響があるか
- `preflight` 結果が必要な変更なら、その結果

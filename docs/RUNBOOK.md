# Runbook

村人Aを試験運用するときの運用手順です。本番利用はまだ推奨しません。使う場合はREADMEの本番運用前チェックも必ず確認してください。

## 起動前

1. Node.js 20以上を用意します。
2. 依存関係を入れます。

```bash
npm ci
```

3. `.env.example` を `.env` にコピーし、Discord Botトークン、Application ID、サーバーID、チャンネルID、ロールID、フォーラムタグIDを入れます。
4. Discord Developer Portalで `SERVER MEMBERS INTENT` を有効化します。
5. Botのロールを合格ロールより上に置きます。不合格ロールを使う場合は、そのロールより上にも置きます。
6. スタッフ用フォーラム、面接ログチャンネル、合否操作チャンネルの `@everyone` 閲覧を拒否します。
7. 本番投入直前はSQLite DBをバックアップし、復元前検査を通します。

```bash
npm run db:backup
npm run db:restore:check -- --file <作成されたバックアップ>
```

## 起動前チェック

```bash
npm run preflight
```

`preflight` は次を確認します。

- サーバーに接続できること
- スタッフロール、合格ロール、不合格ロールが存在すること。不合格ロールは設定した場合だけ確認します
- Botのロールが合格ロールより上にあること。不合格ロールを使う場合は、そのロールより上にもあること
- Botに `ManageRoles` があること
- 各チャンネルの種別が期待通りであること
- 応募者向けチャンネル、面接ログ、合否操作、スタッフ用フォーラムでBotの主要権限があること
- スタッフ用フォーラム、面接ログ、合否操作で `@everyone` が閲覧できないこと
- `STAFF_ROLE_IDS` の各スタッフロールがスタッフ用フォーラム、面接ログ、合否操作を閲覧できること
- フォーラムタグIDが対象フォーラムに存在すること

`preflight` が完全には保証しないものもあります。

- bootstrap時だけ必要な `ManageChannels`
- Discord側のすべてのスレッド継承権限
- チャンネルやロールを後から変更した場合の運用ルール違反

`NG` が出たら、表示された権限、ロール順、チャンネルID、タグIDをDiscord側で直してから再実行してください。

## スラッシュコマンド登録

初回起動前、または `src/commands.ts` を変更した後に実行します。

```bash
npm run deploy-commands
```

`CLIENT_ID` はDiscord Developer PortalのApplication IDです。BotユーザーIDと混同しないでください。

`/test-reset-application` はテスト用です。`REGISTER_TEST_COMMANDS=true` の場合だけ登録されます。`NODE_ENV=production` では登録も実行も拒否されます。

## 起動と停止

開発中:

```bash
npm run dev
```

ビルドして起動:

```bash
npm run build
npm start
```

停止は実行中のプロセスに `Ctrl-C` を送ります。systemdなどで運用する場合は、サービス定義側で `npm start` または `node dist/index.js` を起動し、標準出力と標準エラーをログに保存してください。

## ログ確認

Bot起動時に `Discordにログインしました: ...` が出ればDiscord接続は成功しています。処理中の例外は標準エラーへ出ますが、応募内容や面接メモを展開しない短い形式にしています。

確認するポイント:

- Discordログインが成功しているか
- Interaction処理で例外が出ていないか
- ロール付与失敗時に `Botのロール位置と権限を確認してください` のメモが出ていないか
- `preflight` の結果に `NG` がないか

## 障害時の切り分け

Botが起動しない:

- `npm ci` が完了しているか確認します。
- `.env` の必須環境変数が空でないか確認します。
- `DISCORD_TOKEN` が再生成済みの最新トークンか確認します。
- `npm run build` でTypeScriptエラーがないか確認します。

スラッシュコマンドが出ない:

- `CLIENT_ID` と `GUILD_ID` が正しいか確認します。
- `npm run deploy-commands` を再実行します。
- Bot招待時に `applications.commands` スコープを付けたか確認します。
- `/test-reset-application` は `REGISTER_TEST_COMMANDS=true` の場合だけ登録されます。

スタッフ操作が拒否される:

- 対象ユーザーに `STAFF_ROLE_IDS` のいずれかのロールが付いているか確認します。
- `TEST_ALLOW_ALL_STAFF=false` の本番設定では、スタッフロールが必須です。

合否ロール変更に失敗する:

- Botに `ManageRoles` があるか確認します。
- Botの最上位ロールが合格ロール、不合格ロールより上か確認します。
- `ACCEPTED_ROLE_ID` が合格ロールを指しているか確認します。
- `REJECTED_ROLE_ID` を使う場合は、不合格ロールを指しているか確認します。
- 対象者がサーバー内にいるか確認します。
- Discord Developer Portalで `SERVER MEMBERS INTENT` が有効か確認します。

フォーラム投稿やタグ更新に失敗する:

- `SCHEDULE_FORUM_CHANNEL_ID` がフォーラムチャンネルか確認します。
- Botに `ViewChannel`、`SendMessages`、`SendMessagesInThreads`、`CreatePublicThreads`、`ManageThreads`、`EmbedLinks`、`ReadMessageHistory` があるか確認します。
- 各 `FORUM_TAG_*_ID` が対象フォーラムのタグIDか確認します。

## SQLiteバックアップ

SQLiteはWALモードで動作します。稼働中に `bot.sqlite` だけコピーすると、直近の変更が `bot.sqlite-wal` に残っていて不完全なバックアップになる可能性があります。

運用者の交代や別ホストへの移行を伴う場合は、詳細な引き継ぎ手順を [HANDOVER.md](HANDOVER.md) で確認してください。

推奨手順: `better-sqlite3` のバックアップAPIを使う `db:backup` を実行します。`DATABASE_PATH` が未指定なら `data/bot.sqlite` を対象にし、既定では `backups/murabito-a-YYYYMMDD-HHMMSS.sqlite` へ出力します。

```bash
npm run db:backup
```

出力先を指定する場合は、ディレクトリまたは `.sqlite` ファイルを渡します。

```bash
npm run db:backup -- --out backups
npm run db:backup -- --out backups/murabito-a.sqlite
```

対象DBが存在しない場合や、出力先ファイルが既に存在する場合は失敗します。成功時はバックアップ先、ファイルサイズ、復元前検査OKだけを表示します。

Botを停止して手動コピーする場合は、同じ時点の3ファイルをまとめて扱ってください。

```bash
cp data/bot.sqlite backup/bot.sqlite
cp data/bot.sqlite-wal backup/bot.sqlite-wal 2>/dev/null || true
cp data/bot.sqlite-shm backup/bot.sqlite-shm 2>/dev/null || true
```

保管先はスタッフ以外が読めない権限にしてください。バックアップファイルには応募内容と面接情報が含まれます。

```bash
chmod 700 backup
chmod 600 backup/bot.sqlite*
```

## 復元

運用者の交代や別ホストへの移行を伴う復元では、[HANDOVER.md](HANDOVER.md) の移行後チェックリストも確認してください。

1. Botを停止します。
2. 現在のDBを別名で退避します。
3. 戻す予定のDBを検査します。
4. バックアップした `bot.sqlite`、必要に応じて `bot.sqlite-wal`、`bot.sqlite-shm` を `DATABASE_PATH` の場所へ戻します。
5. Botを起動します。
6. `/application-find` などで必要な応募履歴が見えるか確認します。

復元前検査は次で実行します。このコマンドはDBを上書きしません。

```bash
npm run db:restore:check -- --file backups/murabito-a.sqlite
```

WALファイルを含むバックアップから戻す場合は、3ファイルの整合性が取れた同じ時点のものを使ってください。

## トークン漏洩時

1. Discord Developer PortalでBotトークンを再生成します。
2. `.env` の `DISCORD_TOKEN` を差し替えます。
3. Botを再起動します。
4. 古いトークンがログ、チャット、Issue、PR、履歴に残っていないか確認します。
5. 漏洩した場所がGit履歴の場合は、履歴削除やアクセス制限を検討します。

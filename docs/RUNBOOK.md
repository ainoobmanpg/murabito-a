# Runbook

村人Aを試験運用または本番前確認で扱うための手順書です。日常運用の入口は [OPERATOR_GUIDE.md](OPERATOR_GUIDE.md)、運用者交代や別ホスト移行は [HANDOVER.md](HANDOVER.md) も確認してください。

このBotは応募内容、面接メモ、合否理由を扱います。`.env`、Botトークン、SQLite DB、ログ、応募内容、面接メモ、公開すべきでないDiscord IDを公開場所へ載せないでください。

## 起動前

いつ使うか: 初回セットアップ、本番投入前、別ホスト移行後。

1. Node.js 20以上を用意します。
2. 非技術者向けCLIを使う場合は、リポジトリのルートで次を実行します。

```bash
npm run setup
```

このCLIは `.env` の作成と入力補助、必要に応じた `npm ci`、`npm test`、`npm run build` までを扱います。Botトークンの値は画面へ再表示しません。

確認だけでファイル作成や更新をしない場合は次です。

```bash
npm run setup -- --check-only
```

CLIは次の操作を自動実行しません。人間が対象サーバーと秘密情報の扱いを確認してから、必要なものだけ手動で実行してください。

- `npm run deploy-commands`
- `npm run bootstrap-discord`
- `npm run preflight`
- `npm start` やsystemd操作
- Discordチャンネル、ロール、権限、フォーラムタグの変更
- DBバックアップ、復元、実DB編集

3. CLIを使わず手動で進める場合は、依存関係を入れます。

```bash
npm ci
```

4. `.env.example` を `.env` にコピーし、Discord Botトークン、Application ID、サーバーID、チャンネルID、ロールID、フォーラムタグIDを入れます。
5. Discord Developer Portalで `SERVER MEMBERS INTENT` を有効化します。
6. Botのロールを合格ロールより上に置きます。不合格ロールを使う場合は、そのロールより上にも置きます。
7. スタッフ用フォーラム、面接ログチャンネル、合否操作チャンネルの `@everyone` 閲覧を拒否します。
8. 本番では `NODE_ENV=production` を設定し、テスト用フラグを `false` にします。
9. 本番投入直前はSQLite DBをバックアップし、復元前検査を通します。

```bash
npm run db:backup
npm run db:restore:check -- --file <作成されたバックアップ>
```

成功の見方: `npm ci` がエラーなく終わり、`.env` の必須項目が埋まり、バックアップと復元前検査が成功します。

失敗したら見るもの: Node.jsのバージョン、`.env` の必須環境変数、Discord Developer PortalのBot設定、チャンネルとロールのID、DBファイルの権限。

CLI後に人間が確認すること: `SERVER MEMBERS INTENT`、Bot招待、ロール順、非公開チャンネル権限、`npm run preflight` の `OK` / `NG`、`npm run deploy-commands` の対象サーバー、Bot起動前のビルド結果。

## 起動前チェック

いつ使うか: 起動前、本番投入前、Discordの権限やロールを変えた後、合否ロール変更に失敗した後。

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

成功の見方: すべての確認項目が `OK` になります。

失敗したら見るもの: `NG` と表示された権限、ロール順、チャンネルID、タグIDをDiscord側で直してから再実行してください。

`preflight` が完全には保証しないものもあります。

- bootstrap時だけ必要な `ManageChannels`
- Discord側のすべてのスレッド継承権限
- チャンネルやロールを後から変更した場合の運用ルール違反

## スラッシュコマンド登録

いつ使うか: 初回起動前、または `src/commands.ts` を変更した後。

```bash
npm run deploy-commands
```

成功の見方: Discordで次のコマンドが使えるようになります。

- `/setup-profile-panel`
- `/setup-decision-panel`
- `/application-find user:@user`
- `/application-resync user:@user` または `/application-resync interview-log-link:<面接ログリンク>`
- `/application-sync-status user:@user` または `/application-sync-status`

失敗したら見るもの: `CLIENT_ID` と `GUILD_ID`、Bot招待時の `applications.commands` スコープ、Discord Developer PortalのApplication ID。

`CLIENT_ID` はDiscord Developer PortalのApplication IDです。BotユーザーIDと混同しないでください。

スタッフ向けスラッシュコマンドには、Discord側のデフォルト権限として `Manage Server` を設定しています。これは非スタッフのコマンド一覧露出を減らす補助です。スタッフロールに `Manage Server` を付けない運用では、Discordのサーバー設定の「連携サービス」から対象コマンドをスタッフロールへ許可してください。Bot側の `STAFF_ROLE_IDS` による実行時チェックは残っています。

`/setup-profile-panel` と `/setup-decision-panel` は、同じチャンネルの直近50件にBotが投稿した同種パネルがあれば新規投稿ではなく編集します。古いパネルがそれより前に残っている場合や別チャンネルへ移した場合は、不要な古いパネルを手動で削除してください。

合否操作は、面接ログリンクの入力後に対象確認画面を出します。確認はBotプロセス内で短時間だけ保持されるため、期限切れやBot再起動後は合否操作パネルから再入力してください。

Discord APIの一時失敗などでフォーラム投稿や面接ログ表示が古い場合は、まず `/application-sync-status user:@user` または `/application-sync-status` で未同期記録を確認します。その後、`/application-resync user:@user` または `/application-resync interview-log-link:<面接ログリンク>` を実行します。応募者か面接ログリンクのどちらか一方だけを指定します。既存フォーラム参照が取得できない場合、Botは重複スレッドを作らず未更新として返します。チャンネル権限、削除済みスレッド、移動済みスレッドを確認してください。

`/application-sync-status` は応募内容や面接メモを表示せず、対象者、応募サイクル、未同期対象、理由だけを表示します。再同期に成功した対象は未同期記録から解消されます。面接ログ投稿後にDB保存へ失敗し、投稿削除にも失敗した可能性が表示された場合は、面接ログチャンネルで該当時刻付近のBot投稿を確認し、不要な孤児ログを手動削除してください。削除確認後に `/application-resync user:@user` を実行すると、DB未保存ログの確認記録を解消できます。

`/application-find` は応募内容を含まない監査ログをDBに保存します。記録するのは実行スタッフ、対象ユーザー、結果件数、実行日時だけです。

`/test-reset-application` はテスト用です。`REGISTER_TEST_COMMANDS=true` の場合だけ登録されます。DB上の面接記録と合否記録を削除し、フォーラムタグを `未面接` に戻します。Discordに投稿済みの面接ログメッセージ自体は削除しません。`NODE_ENV=production` では登録も実行も拒否されます。

## 起動と停止

いつ使うか: Botを動かすとき、設定変更後に再起動するとき。

開発中:

```bash
npm run dev
```

ビルドして起動:

```bash
npm run build
npm start
```

成功の見方: 起動ログに `Discordにログインしました: ...` が表示されます。

手元で起動した場合の停止方法: 実行中のプロセスに `Ctrl-C` を送ります。

サーバーで常駐運用する場合は、[../deploy/systemd](../deploy/systemd) の例を使い、実サーバーのパスに合わせて `WorkingDirectory`、`ExecStart`、`EnvironmentFile`、`DATABASE_PATH` を確認します。例では次の配置を想定しています。

- アプリ: `/opt/murabito-a`
- 環境変数: `/etc/murabito-a/murabito-a.env`
- SQLite DB: `/var/lib/murabito-a/bot.sqlite`
- バックアップ先: `/var/backups/murabito-a`

導入例:

```bash
sudo install -d -o murabito-a -g murabito-a -m 700 /etc/murabito-a /var/lib/murabito-a /var/backups/murabito-a
sudo install -o root -g murabito-a -m 640 .env /etc/murabito-a/murabito-a.env
sudo sh -c "printf '\nNODE_ENV=production\nDATABASE_PATH=/var/lib/murabito-a/bot.sqlite\n' >> /etc/murabito-a/murabito-a.env"
sudo cp deploy/systemd/murabito-a.service /etc/systemd/system/
sudo cp deploy/systemd/murabito-a-backup.service /etc/systemd/system/
sudo cp deploy/systemd/murabito-a-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now murabito-a.service
sudo systemctl enable --now murabito-a-backup.timer
```

unitの `ExecStart` は `NODE_ENV=production` と `DATABASE_PATH=/var/lib/murabito-a/bot.sqlite` を明示します。`.env` をコピーした場合も、サービスを有効化する前に `/etc/murabito-a/murabito-a.env` のテスト用フラグとDBパスを確認してください。

systemdでの確認、再起動、停止:

```bash
sudo systemctl status murabito-a.service
sudo systemctl restart murabito-a.service
sudo systemctl stop murabito-a.service
```

二重起動を避けるため、同じBotトークンと同じDBを使うプロセスは1つだけにしてください。新ホストで有効化する前に旧ホストの `npm start`、systemdサービス、tmux、Dockerなどが停止していることを確認します。

失敗したら見るもの: `npm run build` のTypeScriptエラー、`.env` の必須項目、`DISCORD_TOKEN` が最新か、旧ホストで同じBotが起動していないか。

## 依存更新と脆弱性確認

いつ使うか: 本番投入前、依存更新PRの確認時、Discord.jsやSQLite周辺を更新した後。

```bash
npm audit --audit-level=high --omit=dev
```

成功の見方: high以上の本番依存脆弱性が検出されず、コマンドが終了コード0で終わります。

失敗したら見るもの: 脆弱性の対象パッケージ、修正可能なバージョン、Discord Botの実行経路で影響するかどうか。`npm audit fix` を使う場合も、`npm test` と `npm run build` を通してから反映してください。

Dependabotはnpm依存を週1回確認します。更新PRでは通常のCIに加えて、Discord API、SQLite、環境変数、権限周りの挙動が変わっていないか確認してください。

## ログ確認

いつ使うか: 起動後、障害時、合否ロール変更に失敗したとき。

確認するポイント:

- Discordログインが成功しているか
- Interaction処理で例外が出ていないか
- ロール付与失敗時に `Botのロール位置と権限を確認してください` のメモが出ていないか
- `preflight` の結果に `NG` がないか

ログを共有するときは、トークン、ユーザーID、応募内容、面接メモをマスクしてください。ログ全文を公開場所へ貼らないでください。

systemd運用時は次を確認します。

```bash
sudo journalctl -u murabito-a.service -n 100 --no-pager
sudo journalctl -u murabito-a-backup.service -n 100 --no-pager
sudo systemctl list-timers murabito-a-backup.timer
```

## 障害時の切り分け

### Botが起動しない

- `npm ci` が完了しているか確認します。
- `.env` の必須環境変数が空でないか確認します。
- `DISCORD_TOKEN` が再生成済みの最新トークンか確認します。
- `npm run build` でTypeScriptエラーがないか確認します。
- 同じBotトークンで旧ホストが動いていないか確認します。

### スラッシュコマンドが出ない

- `CLIENT_ID` と `GUILD_ID` が正しいか確認します。
- `npm run deploy-commands` を再実行します。
- Bot招待時に `applications.commands` スコープを付けたか確認します。
- `/test-reset-application` は `REGISTER_TEST_COMMANDS=true` の場合だけ登録されます。

### スタッフ操作が拒否される

- 対象ユーザーに `STAFF_ROLE_IDS` のいずれかのロールが付いているか確認します。
- `TEST_ALLOW_ALL_STAFF=false` の本番設定では、スタッフロールが必須です。
- `TEST_ALLOW_ALL_STAFF=true` はテスト用です。本番の代替安全策として使わないでください。

### 合否ロール変更に失敗する

- Botに `ManageRoles` があるか確認します。
- Botの最上位ロールが合格ロール、不合格ロールより上か確認します。
- `ACCEPTED_ROLE_ID` が合格ロールを指しているか確認します。
- `REJECTED_ROLE_ID` を使う場合は、不合格ロールを指しているか確認します。
- 対象者がサーバー内にいるか確認します。
- Discord Developer Portalで `SERVER MEMBERS INTENT` が有効か確認します。
- `TEST_SKIP_ACCEPTED_ROLE=true` はテスト用です。本番の代替安全策として使わないでください。

### フォーラム投稿やタグ更新に失敗する

- `SCHEDULE_FORUM_CHANNEL_ID` がフォーラムチャンネルか確認します。
- Botに `ViewChannel`、`SendMessages`、`SendMessagesInThreads`、`CreatePublicThreads`、`ManageThreads`、`EmbedLinks`、`ReadMessageHistory` があるか確認します。
- 各 `FORUM_TAG_*_ID` が対象フォーラムのタグIDか確認します。

## SQLiteバックアップ

いつ使うか: `APPLICATION_STORAGE=sqlite` での本番投入前、運用者交代前、別ホスト移行前、復元作業の前、定期バックアップ。`APPLICATION_STORAGE=discord` ではこの手順ではなく、スタッフ用フォーラム、面接ログ、応募検索監査チャンネルの権限、保持、Discord側のバックアップ方針を確認します。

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

保持世代を指定する場合は `--keep` を使います。次の例では、バックアップ成功後に同じディレクトリ内の自動生成バックアップを新しい順に30世代だけ残します。手動で置いた別名ファイルは削除対象にしません。

```bash
npm run db:backup -- --out backups --keep 30
```

成功の見方: バックアップ先、ファイルサイズ、復元前検査OKだけが表示されます。

失敗したら見るもの: 対象DBが存在するか、出力先ファイルが既に存在しないか、バックアップ先ディレクトリへ書き込めるか、`--keep` が1以上の整数か。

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

定期バックアップは [../deploy/systemd/murabito-a-backup.timer](../deploy/systemd/murabito-a-backup.timer) の例で毎日実行できます。例では `npm run db:backup -- --out /var/backups/murabito-a --keep 30` を実行し、30世代を残します。

```bash
sudo systemctl enable --now murabito-a-backup.timer
sudo systemctl list-timers murabito-a-backup.timer
sudo systemctl start murabito-a-backup.service
sudo journalctl -u murabito-a-backup.service -n 100 --no-pager
```

失敗通知は、サーバー側の既存監視で `murabito-a-backup.service` の失敗と `systemctl --failed` を拾う形にしてください。メール通知や監視サービスがある環境では、systemdの `OnFailure=` などで通知先へ接続します。

復元リハーサルは月1回以上、または運用者交代前に実施します。

1. 最新バックアップのパスを確認します。
2. `npm run db:restore:check -- --file <バックアップ>` が `OK` になることを確認します。
3. 本番Botを停止せず、検査用の一時ディレクトリへバックアップをコピーします。
4. 検査用環境で `DATABASE_PATH=<コピー先>` を指定して `npm run build` を通します。
5. 実Discordへ接続するBot起動は行わず、必要な場合だけステージング環境で起動確認します。
6. 結果、バックアップ日時、担当者を非公開の運用メモへ残します。

## DBスキーマ変更時

いつ使うか: Bot更新でDBスキーマが変わるとき、`docs/ARCHITECTURE.md` の最新スキーマバージョンが上がったとき。

1. Botを停止します。
2. 現在のDBをバックアップし、復元前検査を通します。

```bash
npm run db:backup
npm run db:restore:check -- --file <作成されたバックアップ>
```

3. 新しいコードへ更新し、`npm ci`、`npm test`、`npm run build` を実行します。
4. Botを起動します。起動時に `PRAGMA user_version` に基づくマイグレーションが実行されます。
5. `npm run preflight` と、Discord上の応募パネル/面接ログ/合否操作を確認します。

成功の見方: Botが起動し、既存応募の検索、面接記録、合否操作が引き続き使えます。

失敗したら見るもの: 直前のバックアップ、`npm run build` のエラー、DBファイル権限、Botの起動ログ。新しいコードが「このBotより新しいDBスキーマです」と表示した場合は、DBを古いBotで開こうとしているため、Bot本体を更新してください。

## 復元

いつ使うか: DB破損時、別ホスト移行時、誤操作から戻すとき。運用者の交代や別ホストへの移行を伴う復元では、[HANDOVER.md](HANDOVER.md) の移行後チェックリストも確認してください。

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

成功の見方: 復元前検査が `OK` になり、起動後に `/application-find` で必要な応募履歴が見えます。

失敗したら見るもの: DBファイルの場所、DBファイルと親ディレクトリの権限、WALファイルが同じ時点のものか、旧ホストが停止しているか。

WALファイルを含むバックアップから戻す場合は、3ファイルの整合性が取れた同じ時点のものを使ってください。

## 削除依頼と保存期間レビュー

いつ使うか: 応募者から削除依頼があったとき、古い応募データを見直すとき、応募履歴検索の監査ログを確認するとき。

`APPLICATION_STORAGE=discord` では、スタッフ用フォーラム、面接ログチャンネル、応募検索監査チャンネルを人間が確認します。Botが作成したembed footerのmetadataが復元手がかりです。古いarchived threadの走査や監査ログ確認はDiscord側の権限、検索性、保持設定に依存します。

`APPLICATION_STORAGE=sqlite` の削除依頼では、まず対象件数だけを確認します。このコマンドはDBやDiscord投稿を削除しません。応募内容、面接メモ、Discord IDの実値も表示しません。

```bash
npm run privacy:inspect -- --user <DiscordユーザーID>
```

成功の見方: `applications`、`profile_revisions`、`interview_reports`、`decisions`、`discord_sync_issues`、`access_audit_*`、Discord投稿種別ごとの件数が表示されます。

次に、Botを停止し、バックアップと復元前検査を通してから、技術者または管理者がDBとDiscord投稿を手動で削除します。削除対象にはSQLiteの応募関連行だけでなく、スタッフ用フォーラム投稿、面接ログ、バックアップに残るコピーも含まれ得ます。`discord` モードではDB手順を省き、Discord投稿と監査チャンネルを手動確認します。

保存期間レビューでは、確定済み応募や監査ログの古い件数を確認します。初期方針では、合格・不合格で確定した応募、面接ログ、合否記録、応募履歴検索の監査ログを180日目安で削除またはアーカイブ対象として見直します。

```bash
npm run privacy:inspect -- --older-than-days 180
npm run privacy:inspect -- --before 2026-01-01
```

失敗したら見るもの: `DATABASE_PATH`、DBファイル権限、DiscordユーザーID形式、指定した日付形式を確認してください。

## トークン漏洩時

いつ使うか: Botトークンを人に見せた、公開場所に貼った、ログや履歴に残った可能性があるとき。

1. Discord Developer PortalでBotトークンを再生成します。
2. `.env` の `DISCORD_TOKEN` を差し替えます。
3. Botを再起動します。
4. 古いトークンがログ、チャット、Issue、PR、履歴に残っていないか確認します。
5. 漏洩した場所がGit履歴の場合は、履歴削除やアクセス制限を検討します。

成功の見方: 新しいトークンでBotが起動し、古いトークンでは使えない状態になります。

失敗したら見るもの: `.env` の差し替え漏れ、Botの再起動漏れ、別ホストに残った古い `.env`、公開場所に残った古いトークン。

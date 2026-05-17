# Handover

村人Aを別の運用者や別のホストへ引き継ぐための手順です。現在の村人Aは試験運用向けで、本番利用に必要な自動バックアップ、監視、マイグレーション、常駐運用の仕組みはまだ十分ではありません。

この文書は、非エンジニアの運用者にも確認しやすいように、何を渡すか、何を公開してはいけないか、移行前後に何を確認するかをまとめます。実際の応募内容、面接メモ、Botトークン、Discord IDなどの秘密情報は、この文書やIssue、PR、チャットへ貼らないでください。

## 対象範囲

この手順で扱うもの:

- 同じDiscordサーバーと同じBotを使い、ホストだけを移す
- 試験運用中のSQLite DBをバックアップして復元する
- 引き継ぎ先で起動前チェックと応募履歴の確認を行う
- 将来の自動化候補を整理する

この手順では実装しないもの:

- systemd unit
- Docker Compose
- DBマイグレーション機構

## 引き継ぐもの

引き継ぎ先の管理者だけがアクセスできる経路で、次を渡します。

- `.env`
- SQLite DB一式。初期値では `data/bot.sqlite`、必要に応じて `bot.sqlite-wal` と `bot.sqlite-shm`
- Discord Developer PortalのBot設定確認手順
- Discordサーバー側のチャンネル、ロール、フォーラムタグ設定
- Botの権限とロール階層の確認手順
- バックアップの保管場所、作成日時、復元確認結果

`.env` やDBを渡すときは、公開チャンネル、Issue、PR、スクリーンショットを使わないでください。渡した相手がBotトークンと応募データを扱える人か、事前に確認してください。

## 公開してはいけないもの

次はGitHub、Issue、PR、Discordの公開チャンネル、スクリーンショット、最終報告に含めないでください。

- `.env`
- Botトークン
- SQLite DB、初期値では `data/bot.sqlite`
- `bot.sqlite-wal` と `bot.sqlite-shm`
- ログファイル
- 応募者の入力内容
- 面接メモ
- 公開すべきでないDiscordユーザーID、チャンネルID、ロールID、スレッドID、メッセージID

漏洩した可能性がある場合は、[SECURITY.md](../SECURITY.md) の「Botトークン漏洩時」と「ログの取り扱い」を確認してください。

## 移行パターン

### 同じDiscordサーバー、同じBotでホストだけ移す

DB内のチャンネルID、スレッドID、メッセージID、フォーラムタグIDがそのまま使えるため、もっとも安全に移行しやすいパターンです。

1. 旧ホストでBotを停止します。
2. SQLite DBを `npm run db:backup` でバックアップします。
3. `.env` とバックアップを引き継ぎ先へ配置します。
4. 引き継ぎ先で `npm ci`、`npm run build`、`npm run preflight` を実行します。
5. Botを起動し、必要な応募履歴が `/application-find` で見えることを確認します。
6. 旧ホストのBotが二重起動していないことを確認します。

同じBotトークンを複数ホストで同時に使うと、Interaction処理が不安定になります。移行中は必ず旧ホスト側を停止してください。

### 新しいDiscordサーバーへ移す

新サーバーではチャンネルID、ロールID、フォーラムタグID、スレッドID、メッセージIDが変わります。既存DBには旧サーバーの参照が残るため、フォーラム投稿更新、面接ログリンク、合否操作の一部がそのままでは一致しません。

このパターンでは、既存DBをそのまま本番データとして流用するより、履歴参照用として保管し、新サーバーでは新しいDBで開始する方が安全です。既存DBを新サーバー向けに変換する場合は、移行対象、Discord投稿の再作成方針、復元手順、失敗時の戻し方を別途文書化してください。

## 稼働中バックアップ

SQLiteはWALモードで動作します。稼働中に `bot.sqlite` だけをコピーすると、直近の変更が `bot.sqlite-wal` に残り、不完全なバックアップになる可能性があります。

推奨手順: `better-sqlite3` のバックアップAPIを使う `db:backup` を実行します。`DATABASE_PATH` が未指定なら `data/bot.sqlite` を対象にし、既定では `backups/murabito-a-YYYYMMDD-HHMMSS.sqlite` へ出力します。

```bash
npm run db:backup
```

出力先を指定する場合は、ディレクトリまたは `.sqlite` ファイルを渡します。

```bash
npm run db:backup -- --out backups
npm run db:backup -- --out backups/murabito-a.sqlite
```

Botを停止して手動コピーする場合は、同じ時点のDBファイル一式をコピーします。

```bash
mkdir -p backup
cp data/bot.sqlite backup/bot.sqlite
cp data/bot.sqlite-wal backup/bot.sqlite-wal 2>/dev/null || true
cp data/bot.sqlite-shm backup/bot.sqlite-shm 2>/dev/null || true
chmod 700 backup
chmod 600 backup/bot.sqlite*
```

`DATABASE_PATH` を変更している場合は、実際のDBパスに読み替えてください。復元先では、Botを起動するユーザーがDBファイルと親ディレクトリを読み書きできる必要があります。

## 復元

1. 復元先のBotを停止します。
2. 復元先に既存DBがある場合は、削除せず別名で退避します。
3. 戻す予定のDBを検査します。
4. バックアップした `bot.sqlite`、必要に応じて `bot.sqlite-wal`、`bot.sqlite-shm` を `DATABASE_PATH` の場所へ置きます。
5. DBファイルと親ディレクトリの権限を確認します。
6. `npm run build` を実行します。
7. `npm run preflight` を実行します。
8. `npm start` でBotを起動します。
9. `/application-find` で必要な応募履歴が見えることを確認します。

復元前検査は次で実行します。このコマンドはDBを上書きしません。

```bash
npm run db:restore:check -- --file backups/murabito-a.sqlite
```

WALファイルを含むバックアップから戻す場合は、同じ時点で取得した3ファイルを使ってください。別の時点の `bot.sqlite-wal` や `bot.sqlite-shm` を混ぜないでください。

## 移行後チェックリスト

- Node.js 20以上で動かしている
- `npm ci` が成功している
- `npm run build` が成功している
- 復元予定のDBが `npm run db:restore:check -- --file <path>` で `OK` になっている
- `.env` の必須環境変数が設定されている
- `TEST_ALLOW_ALL_STAFF=false` になっている
- `TEST_SKIP_ACCEPTED_ROLE=false` になっている
- `REGISTER_TEST_COMMANDS=false` になっている
- Discord Developer Portalで `SERVER MEMBERS INTENT` が有効になっている
- Botのロールが合格ロールより上にある。不合格ロールを使う場合は、そのロールより上にもある
- スタッフ用フォーラム、面接ログチャンネル、合否操作チャンネルで `@everyone` の閲覧が拒否されている
- `npm run preflight` が `OK` になっている
- `npm start` でDiscordログインに成功している
- `/application-find` で必要な応募履歴が確認できる
- 旧ホストのBotが停止している

## 常駐運用の検討

現時点では、このリポジトリにsystemd unitやDocker Composeは含めません。当面は [RUNBOOK.md](RUNBOOK.md) の `npm start` とログ確認を基準にしてください。

将来systemdで運用する場合は、次を検討してください。

- `npm start` または `node dist/index.js` を起動するサービスにする
- 標準出力と標準エラーをログとして確認できるようにする
- `.env` とDBをスタッフ以外が読めない権限にする
- 起動前にバックアップと `preflight` の扱いを決める

Docker Composeで運用する場合は、次を検討してください。

- `.env` をイメージに焼き込まず、実行環境の秘密情報として渡す
- SQLite DBを永続ボリュームに置く
- バックアップ対象のボリュームと復元手順を明記する
- コンテナを複数起動して同じBotトークンとDBを同時利用しない

## 自動化の検討

`npm run db:backup` は次を満たす形で保守してください。

- `DATABASE_PATH` を参照する
- `bot.sqlite` だけでなくWALモードの扱いを明確にする
- バックアップ先ディレクトリの権限を確認する
- 秘密情報、応募内容、面接メモ、非公開IDを標準出力へ出さない
- 成功したバックアップファイルの存在とサイズを確認する

`npm run db:restore:check` は次を確認できる形で保守してください。

- DBファイルが存在する
- DBファイルをreadonlyで開ける
- 期待するテーブルが存在する
- 破損DBではないことをSQLiteで確認できる
- チェック結果に応募内容や面接メモを出さない

## DB変更方針

現状は本格的なマイグレーション機構がありません。起動時の `CREATE TABLE IF NOT EXISTS` と `CREATE INDEX IF NOT EXISTS` を前提にしています。

DBスキーマや保存データを変更する場合は、次を守ってください。

- 既存DBで起動できる互換性を保つ
- 破壊的変更が避けられない場合は、復元手順と移行手順を文書化する
- 追加または変更した保存項目を [SECURITY.md](../SECURITY.md) に反映する
- 状態遷移や内部構成に影響があれば [ARCHITECTURE.md](ARCHITECTURE.md) を更新する
- 新旧の期待動作をテストで確認する

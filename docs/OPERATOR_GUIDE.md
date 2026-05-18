# Operator Guide

村人Aを日常運用する人向けの最初に読む文書です。専門的な設定や修正は最小限にし、「何を見ればよいか」「どこから先は技術者へ相談するか」をまとめます。

このBotは応募内容、面接メモ、合否理由を扱います。`.env`、Botトークン、SQLite DB、ログ、応募内容、面接メモ、公開すべきでないDiscord IDを、公開チャンネル、Issue、PR、スクリーンショットへ載せないでください。

## 最初に読む順番

1. この文書で、日常運用と禁止事項を確認します。
2. 本番前や設定変更前は [RUNBOOK.md](RUNBOOK.md) を確認します。
3. 運用者交代や別ホスト移行では [HANDOVER.md](HANDOVER.md) を確認します。
4. 秘密情報、削除依頼、漏洩時の対応は [SECURITY.md](../SECURITY.md) を確認します。
5. 内部構成を技術者へ伝える必要がある場合だけ [ARCHITECTURE.md](ARCHITECTURE.md) を確認します。

## 日常運用で見るもの

- 応募者向けチャンネル: 応募パネルが表示されているか
- スタッフ用フォーラム: 応募ごとの投稿が作られているか
- 面接ログチャンネル: 面接記録が残っているか
- 合否操作チャンネル: 合否操作パネルが表示されているか
- ロール: 合格者に合格ロールが付いているか

通常の応募、面接、合否操作はDiscord上のボタンとスラッシュコマンドで行います。SQLite DBを直接開いて編集しないでください。

`/setup-profile-panel` と `/setup-decision-panel` は、同じチャンネルの直近にBotが投稿した既存パネルがあれば更新します。古いパネルが離れた場所に残っている場合は、手動で削除するか技術者へ相談してください。

## 応募から合否までの流れ

1. スタッフが `/setup-profile-panel` で応募者向けパネルを出します。
2. 応募者がボタンからプロフィールを入力します。
3. Botがスタッフ用フォーラムに応募投稿を作ります。
4. スタッフがフォーラム投稿から面接記録を作ります。
5. Botが面接ログチャンネルへ面接記録を投稿します。
6. スタッフが `/setup-decision-panel` で合否操作パネルを出します。
7. 面接ログのメッセージリンクを入力し、対象確認画面を見てから、合格、不合格、保留を記録します。

保留では合格ロールや不合格ロールは変更されません。必要な場合はスタッフ内で確認してください。

## やってよいこと

- Discord上の応募パネル、面接記録、合否操作パネルを使う
- `/application-find user:@user` で応募履歴を確認する
- `APPLICATION_STORAGE=sqlite` のときだけ、`/application-sync-status` でDiscord表示の未同期記録を確認する
- `APPLICATION_STORAGE=sqlite` のときだけ、`/application-resync user:@user` または `/application-resync interview-log-link:<面接ログリンク>` でフォーラム投稿と面接ログ表示を再同期する
- `npm run preflight` の結果を見て、`OK` か `NG` かを確認する
- `APPLICATION_STORAGE=sqlite` のときだけ、`npm run db:backup` でバックアップを作る
- 困ったときに、秘密情報を伏せて技術者へ相談する

## やってはいけないこと

- `.env`、Botトークン、DB、ログ、応募内容、面接メモを公開場所へ貼る
- 応募者のパスワード、住所、電話番号、本人確認書類などを入力させる
- SQLite DBを直接編集する
- 同じBotトークンを使ったBotを複数のホストで同時に起動する
- `TEST_ALLOW_ALL_STAFF=true`、`TEST_SKIP_ACCEPTED_ROLE=true`、`REGISTER_TEST_COMMANDS=true` を本番運用の安全設定として扱う
- `/test-reset-application` を本番データに対して気軽に使う

`/application-find` は、誰が誰の履歴を確認したかを監査ログに残します。`discord` モードでは `APPLICATION_AUDIT_CHANNEL_ID` に投稿され、`sqlite` モードではDBに保存されます。応募内容や面接メモは監査ログに入りませんが、必要なときだけ使ってください。

## 本番前に確認すること

本番投入前は、少なくとも次を満たしてください。迷ったら止めて技術者へ相談します。

- `.env` が公開場所に置かれていない
- `NODE_ENV=production` が設定されている
- `TEST_ALLOW_ALL_STAFF=false` になっている
- `TEST_SKIP_ACCEPTED_ROLE=false` になっている
- `REGISTER_TEST_COMMANDS=false` になっている
- Discord Developer Portalで `SERVER MEMBERS INTENT` が有効になっている
- Botのロールが合格ロールより上にある。不合格ロールを使う場合は、そのロールより上にもある
- スタッフ用フォーラム、面接ログチャンネル、合否操作チャンネルで `@everyone` の閲覧が拒否されている
- `APPLICATION_STORAGE=discord` では、応募検索監査チャンネルもスタッフ以外が閲覧できない
- `npm run preflight` がすべて `OK` になっている
- `APPLICATION_STORAGE=sqlite` では、`npm run db:backup` と `npm run db:restore:check -- --file <作成されたバックアップ>` が成功している
- 保存方式に合わせたバックアップ、ログ確認、障害時の連絡先が決まっている

## 最初にCLIを使う場合

初回設定では、リポジトリのルートで次を実行できます。

```bash
npm run setup
```

CLIは `.env` の作成、必要なIDやBotトークンの入力補助、`npm ci`、`npm test`、`npm run build` の実行確認までを行います。Botトークンの値は確認表示に出しません。

CLIは本番DiscordやDBへ作用する操作を自動実行しません。チャンネル、ロール、フォーラムタグ、権限、Bot招待、`SERVER MEMBERS INTENT` はDiscord側で人間が確認してください。CLI後に `.env` を埋めたら、必要に応じて `npm run preflight` と `npm run deploy-commands` を手動で実行します。

現在の状態だけ確認したい場合は次を使います。

```bash
npm run setup -- --check-only
```

## コマンド結果の見方

### `npm run setup`

使う場面: 初回設定時、`.env` の不足確認、起動直前のローカル確認。

OKの見方: `.env` の必須項目が埋まり、必要に応じて `npm test` と `npm run build` が成功します。

止めて相談する表示: Node.jsやnpmが見つからない、`.env.example` がない、必須項目が不足している、Discord ID形式が違う、テスト用フラグが本番向けに見える場合。

### `npm run preflight`

使う場面: 本番前、Discordのロールやチャンネルを変えた後、Botが権限エラーを出したとき。

OKの見方: 表示された確認項目が `OK` で終わります。

止めて相談する表示: `NG`、ロール順、権限不足、チャンネルIDやタグIDの不一致が出た場合。Discord側の設定を直してから再実行します。

### `npm run db:backup`

使う場面: `APPLICATION_STORAGE=sqlite` での本番投入前、運用者交代前、サーバー移行前、復元作業の前。

OKの見方: バックアップ先のファイル名、ファイルサイズ、復元前検査OKが表示されます。

止めて相談する表示: DBが見つからない、出力先に作れない、復元前検査に失敗した、という表示が出た場合。

古いバックアップを自動削除する運用では、技術者に `npm run db:backup -- --out backups --keep 30` やsystemd timerの設定を確認してもらってください。

### `npm run privacy:inspect`

使う場面: `APPLICATION_STORAGE=sqlite` で削除依頼を受けたとき、古い応募データの件数を確認するとき。`discord` モードではスタッフ用フォーラム、面接ログ、応募検索監査チャンネルを確認します。

OKの見方: 応募内容や面接メモではなく、対象件数だけが表示されます。

止めて相談する表示: DBが見つからない、ユーザーID形式が違う、日付形式が違う、という表示が出た場合。

### `npm run deploy-commands`

使う場面: 初回設定時、スラッシュコマンドの定義を変えた後。

OKの見方: Discordで `/setup-profile-panel`、`/setup-decision-panel`、`/application-find`、`/application-resync`、`/application-sync-status` が使えるようになります。

止めて相談する表示: `CLIENT_ID` や `GUILD_ID` のエラー、権限エラー、`REGISTER_TEST_COMMANDS=true` のまま本番へ登録しようとしている場合。

補足: スタッフ向けスラッシュコマンドはDiscord側の初期表示制限として `Manage Server` 権限を要求します。スタッフロールにこの権限を付けない運用では、Discordの「連携サービス」設定でスタッフロールへコマンド利用権限を調整してください。Bot側のスタッフ判定は引き続き `STAFF_ROLE_IDS` で行います。

## バックアップ確認

バックアップファイルには応募内容と面接情報が含まれます。スタッフ以外が読めない場所に置いてください。

定期バックアップはsystemd timerの例があります。サーバー側で有効化されているか、保管先、復元確認、古いバックアップの削除ルール、失敗時の通知先を決める必要があります。

手動で確認する場合は次を使います。

```bash
npm run db:backup -- --keep 30
npm run db:restore:check -- --file <作成されたバックアップ>
```

復元作業でDBを置き換えるときは、非技術者だけで進めず [HANDOVER.md](HANDOVER.md) と [RUNBOOK.md](RUNBOOK.md) を確認し、必要なら技術者に依頼してください。

## 困ったときに集める情報

公開できる範囲で、次を技術者へ伝えてください。

- いつ起きたか
- どの操作で起きたか
- Discord上で表示された短いエラー文
- `npm run preflight` が `OK` か `NG` か
- 直前にDiscordのロール、チャンネル、`.env`、コマンド登録を変えたか

次はそのまま送らないでください。

- `.env`
- Botトークン
- DBファイル
- ログ全文
- 応募者の入力内容
- 面接メモ
- 公開すべきでないDiscordユーザーID、チャンネルID、ロールID

必要な場合は、値を `***` のように伏せてから共有してください。

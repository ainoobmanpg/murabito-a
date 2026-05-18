# 村人A

村人Aは、Discordサーバー内で「応募プロフィールの受付」「面接記録」「合否操作」をまとめて扱うBotです。

応募者はボタンからプロフィールを入力し、スタッフはフォーラム投稿を見ながら面接記録と合否を残せます。面接ログや合否履歴がDiscord上に残るので、あとから状況を追いやすくするための小さな運用Botです。

## 最初に読むもの

非技術者の運用者は、まず [docs/OPERATOR_GUIDE.md](docs/OPERATOR_GUIDE.md) を読んでください。日常運用、やってよいこと、やってはいけないこと、困ったときに集める情報をまとめています。

目的別の文書は次です。

- 日常運用の入口: [docs/OPERATOR_GUIDE.md](docs/OPERATOR_GUIDE.md)
- 起動、停止、バックアップ、障害時対応: [docs/RUNBOOK.md](docs/RUNBOOK.md)
- 運用者交代、別ホスト移行、DB引き継ぎ: [docs/HANDOVER.md](docs/HANDOVER.md)
- 秘密情報、保存データ、削除依頼、漏洩時対応: [SECURITY.md](SECURITY.md)
- 内部構成とデータフロー: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## 重要: 本番運用前に条件を満たしてください

このリポジトリの現在の状態は、動作確認・試験運用向けです。そのまま本番サーバーで使うことは想定していません。

特に、テスト用設定のまま動かすとスタッフ権限や合否ロール変更を省略できてしまうため、本番運用としては危険です。また、SQLite DBのバックアップ、Botトークン管理、監視、個人情報を入れない運用ルールなども、利用するサーバー側で整える必要があります。

本番運用したい場合は、次の「本番運用前に必ず確認すること」をすべて満たしてから使ってください。定期バックアップとsystemd常駐運用の例は [deploy/systemd](deploy/systemd) にありますが、監視通知、オフサイト保管、実サーバーの権限設定はサーバー側で別途整備してください。

## 本番運用前に必ず確認すること

このBotは、小規模なサーバーでの応募・面接管理を想定しています。テスト中は簡単に動かせますが、本番運用では次を必ず確認してください。

- Discord Developer PortalでBotトークンを安全に管理し、一度でも人に見せた場合は再生成する
- Discord Developer Portalで `SERVER MEMBERS INTENT` を有効化する
- `CLIENT_ID` にDiscord Application IDを入れてから `npm run deploy-commands` を実行する
- `TEST_ALLOW_ALL_STAFF=false` にする
- `TEST_SKIP_ACCEPTED_ROLE=false` にする
- `NODE_ENV=production` を設定する
- `REGISTER_TEST_COMMANDS=false` にする
- Discordのロール設定で、Botのロールを合格ロールより上に置く。不合格ロールを使う場合は、そのロールより上にも置く
- スタッフ用フォーラム、面接ログチャンネル、合否操作チャンネルは `@everyone` の閲覧を拒否し、スタッフロールとBotだけに許可する
- スタッフ向けスラッシュコマンドはDiscord側の初期表示制限として `Manage Server` 権限を要求します。必要に応じてDiscordの「連携サービス」設定でスタッフロールへコマンド利用権限を調整してください
- `npm run preflight` を実行し、すべて `OK` になることを確認する
- 本番投入直前に `npm run db:backup` と `npm run db:restore:check -- --file <作成されたバックアップ>` を実行する
- SQLite DB、初期値では `./data/bot.sqlite`、を `npm run db:backup -- --keep 30` またはsystemd timerで定期バックアップする
- 応募者に「パスワード、住所、電話番号、本人確認書類などの個人情報は入力しない」よう案内する
- サーバー運用する場合は、systemdなどでサービスの状態とログを見られるようにしておく

特に `TEST_ALLOW_ALL_STAFF=true` のままだと、スタッフロールがない人でもスタッフ操作を使えてしまいます。本番では危険なので使わないでください。
`NODE_ENV=production` では `TEST_ALLOW_ALL_STAFF=true`、`TEST_SKIP_ACCEPTED_ROLE=true`、`REGISTER_TEST_COMMANDS=true` は起動やコマンド登録時に拒否されます。

## できること

- 応募者向けのプロフィール入力パネルを投稿する
- 応募ごとにスタッフ用フォーラム投稿を作る
- 面接メモを面接ログチャンネルに投稿する
- 合格、不合格、保留を記録する
- 合否に応じてロールを付け替える。不合格ロールは設定した場合だけ使う
- ユーザーごとの応募履歴を確認する

## 利用イメージ

1. スタッフが `/setup-profile-panel` を実行します。
2. 応募者がプロフィール入力ボタンを押して、名前と面談希望日程を送ります。
3. Botがスタッフ用フォーラムに応募者ごとの投稿を作ります。
4. スタッフがフォーラム投稿から面接記録を作ります。
5. Botが面接ログチャンネルに面接記録を投稿します。
6. スタッフが `/setup-decision-panel` を実行し、合否操作パネルを出します。
7. 面接ログのメッセージリンクを入力し、対象確認画面で応募者や推薦を確認してから、合格・不合格・保留を記録します。

## 入力と再入力の挙動

プロフィール入力項目は次の3つです。

- サーバーで使いたい名前
- 面談希望日程
- 紹介者、または出戻りかどうか

面談希望日程は、単一日付なら次のような日本語圏でよく使う表記に対応しています。

```text
20260902
2026/09/02
2026-09-02
2026.9.2
2026年9月2日
9月2日
```

保存時は `2026/09/02` のような `YYYY/MM/DD` 形式にそろえます。年を書かなかった場合は、今日以降なら今年、すでに過ぎていれば来年として扱います。

複数候補、曜日、時間帯、未定も200文字まで入力できます。この場合は入力した文章をそのまま保存し、スタッフがDiscord上で確認します。

```text
9/2 20時、9/3 21時
土日夜なら可能
未定。スタッフと相談したい
```

同じ応募者が再入力した場合、最新の応募状態が `未面接`、`面接済`、`保留` なら既存応募を更新し、プロフィール改訂履歴にも記録します。`合格` または `不合格` の確定後に再入力した場合だけ、新しい応募サイクルを作ります。

面接記録モーダルの入力項目は次の3つです。

- 推薦: `合格寄り`、`不合格寄り`、`保留`、`要相談`
- 面接メモ
- 補足

推薦は短縮入力もできます。`合格`、`不合格`、`保留`、`相談` のほか、`pass`、`reject`、`pending`、`consult` なども正規化されます。

## Discord側で用意するもの

テストだけなら、Botにまとめて作らせることもできます。手動で作る場合は次を用意してください。

- 応募者向けテキストチャンネル
- スタッフ用フォーラムチャンネル
- 面接ログ用テキストチャンネル
- 合否操作用テキストチャンネル
- スタッフロール
- 合格ロール
- 不合格ロール、必要な場合
- フォーラムタグ
  - `未面接`
  - `面接済`
  - `合格`
  - `不合格`
  - `保留`

手動で作る場合の権限目安は次の通りです。

| 対象 | @everyone | スタッフロール | Bot |
| --- | --- | --- | --- |
| 応募者向けチャンネル | 閲覧可 | 閲覧可 | 閲覧、送信、埋め込み |
| スタッフ用フォーラム | 閲覧拒否 | 閲覧、送信、公開スレッド作成、スレッド管理、履歴閲覧 | 閲覧、送信、スレッド内送信、公開スレッド作成、スレッド管理、埋め込み、履歴閲覧 |
| 面接ログチャンネル | 閲覧拒否 | 閲覧、送信、履歴閲覧 | 閲覧、送信、埋め込み、履歴閲覧 |
| 合否操作チャンネル | 閲覧拒否 | 閲覧、送信、履歴閲覧 | 閲覧、送信、埋め込み |

スタッフ用フォーラム、面接ログチャンネル、合否操作チャンネルには応募内容や面接メモが投稿されます。`@everyone` は閲覧拒否にし、スタッフロールとBotのみ許可してください。

## Bot招待時の設定

Discord Developer PortalのOAuth2 URLジェネレーターで、次を選びます。

スコープ:

- `bot`
- `applications.commands`

Bot権限:

- チャンネルを表示
- メッセージを送る
- スレッドでメッセージを送信
- リンクを埋め込む
- メッセージ履歴を読む
- 公開スレッドを作成
- スレッドを管理
- ロールの管理

Botにチャンネルやロールを自動作成させる場合は、追加で次も必要です。

- チャンネルの管理

合否ロールを変更する運用では、Discordのロール設定でBotのロールを合格ロールより上に置いてください。不合格ロールを使う場合は、不合格ロールより上にも置いてください。

Discord Developer Portalでは、Bot設定のPrivileged Gateway Intentsで `SERVER MEMBERS INTENT` を有効化してください。このBotは合否ロール変更やスタッフ判定のためにサーバーメンバー情報を参照します。

## セットアップ

Node.js 20以上が必要です。

非技術者向けの入口として、対話式セットアップ補助CLIを用意しています。

```bash
npm run setup
```

このCLIは `.env` の作成と必須項目の入力補助、必要に応じた `npm ci`、`npm test`、`npm run build` までを案内します。Botトークンの値は画面に再表示しません。

CLIは安全のため、Discord側を書き換える操作やDB操作を自動実行しません。`npm run deploy-commands`、`npm run bootstrap-discord`、`npm run preflight`、Bot起動、DBバックアップ/復元は、CLI後に人間が内容を確認してから手動で実行してください。

確認だけしたい場合は次を使います。

```bash
npm run setup -- --check-only
```

従来どおり手動で進める場合は次です。

```bash
npm ci
cp .env.example .env
```

Windows PowerShellでは、`cp` の代わりに次でも大丈夫です。

```powershell
Copy-Item .env.example .env
```

`.env` にDiscordのBotトークン、Application ID、サーバーID、チャンネルID、ロールID、フォーラムタグIDを入れます。`APPLICATION_STORAGE` は既定で `discord` です。SQLite DBを主データにする従来運用では `sqlite` を指定してください。`CLIENT_ID` はBotユーザーIDではなく、Discord Application IDです。`npm run deploy-commands` の前に必ず設定してください。

## 環境変数

| 変数 | 必須 | 形式 | デフォルト | 説明 |
| --- | --- | --- | --- | --- |
| `APP_NAME` | 任意 | 文字列 | `村人A` | パネルやモーダルの表示名 |
| `APPLICATION_STORAGE` | 任意 | `discord` または `sqlite` | `discord` | 応募データの主保存先。`discord` はフォーラム投稿と面接ログを正にするDBなしモード |
| `DISCORD_TOKEN` | 必須 | Botトークン | なし | 秘密情報。GitHubへ公開しない |
| `CLIENT_ID` | 必須 | Discord snowflake | なし | Discord Application ID。コマンド登録に使用 |
| `GUILD_ID` | 必須 | Discord snowflake | なし | 対象サーバーID |
| `BOOTSTRAP_CATEGORY_ID` | 任意 | Discord snowflake | なし | `bootstrap-discord` で作成先カテゴリを指定 |
| `PROFILE_ENTRY_CHANNEL_ID` | 必須 | Discord snowflake | なし | 応募者向けパネル投稿先 |
| `SCHEDULE_FORUM_CHANNEL_ID` | 必須 | Discord snowflake | なし | スタッフ用応募フォーラム |
| `INTERVIEW_LOG_CHANNEL_ID` | 必須 | Discord snowflake | なし | 面接ログ投稿先 |
| `DECISION_PANEL_CHANNEL_ID` | 必須 | Discord snowflake | なし | 合否操作パネル投稿先 |
| `APPLICATION_AUDIT_CHANNEL_ID` | `discord` で必須 | Discord snowflake | なし | `/application-find` の利用監査投稿先。応募内容や面接メモは投稿しない |
| `STAFF_ROLE_IDS` | 必須 | CSVのDiscord snowflake | なし | スタッフ判定に使うロールID。例: `111,222` |
| `TEST_ALLOW_ALL_STAFF` | 任意 | `true` または `false` | `false` | テスト用。`true` だとスタッフロールなしでスタッフ操作可能 |
| `TEST_SKIP_ACCEPTED_ROLE` | 任意 | `true` または `false` | `false` | テスト用。`true` だと合否ロール変更を省略 |
| `REGISTER_TEST_COMMANDS` | 任意 | `true` または `false` | `false` | テスト用。`true` だと `/test-reset-application` も登録 |
| `ACCEPTED_ROLE_ID` | 必須 | Discord snowflake | なし | 合格ロールID。`TEST_SKIP_ACCEPTED_ROLE=true` でも必須 |
| `REJECTED_ROLE_ID` | 任意 | Discord snowflake | なし | 不合格ロールID。設定すると合格/不合格の切り替え時にロールを入れ替える |
| `FORUM_TAG_UNINTERVIEWED_ID` | 必須 | Discord snowflake | なし | `未面接` タグID |
| `FORUM_TAG_INTERVIEWED_ID` | 必須 | Discord snowflake | なし | `面接済` タグID |
| `FORUM_TAG_PASSED_ID` | 必須 | Discord snowflake | なし | `合格` タグID |
| `FORUM_TAG_REJECTED_ID` | 必須 | Discord snowflake | なし | `不合格` タグID |
| `FORUM_TAG_PENDING_ID` | 必須 | Discord snowflake | なし | `保留` タグID |
| `DATABASE_PATH` | `sqlite` で任意 | ファイルパス | `./data/bot.sqlite` | SQLite DB保存先 |

## Botに初期設定を作らせる

チャンネル、ロール、フォーラムタグをテスト用にまとめて作る場合は、先に `.env` に最低限この2つを入れます。

```env
DISCORD_TOKEN=
GUILD_ID=
```

そのあと実行します。

```bash
npm run bootstrap-discord
```

特定のカテゴリ内だけに作りたい場合は、`.env` にカテゴリIDも入れます。

```env
BOOTSTRAP_CATEGORY_ID=
```

実行後に、`.env` へ追記するID一覧が表示されます。表示された値を `.env` に入れてください。

## 起動前チェック

`.env` を埋めたら、まず事前チェックをします。

```bash
npm run preflight
```

このチェックでは、チャンネル種別、フォーラムタグ、スタッフロール、合格ロール、不合格ロール、Bot権限、ロール順を確認します。`APPLICATION_STORAGE=discord` では応募検索監査チャンネルも確認します。`NG` が出た場合は、表示された内容に合わせてDiscord側の設定を直してください。

現在の `preflight` は `ManageRoles`、合否ロールとのロール階層、主要チャンネル権限、非公開チャンネルの `@everyone` 閲覧拒否、スタッフロールの閲覧可否、フォーラムタグを確認します。ただし、bootstrap時だけ必要な `ManageChannels`、すべてのフォーラム/スレッド継承設定までは完全には保証しません。手動権限表も合わせて確認してください。

## DBバックアップと復元前検査

`APPLICATION_STORAGE=sqlite` のSQLite DBバックアップは次で作成できます。`DATABASE_PATH` が未指定なら `./data/bot.sqlite` を読み、既定では `backups/murabito-a-YYYYMMDD-HHMMSS.sqlite` に出力します。`APPLICATION_STORAGE=discord` ではDBバックアップではなく、スタッフ用フォーラム、面接ログ、応募検索監査チャンネルのDiscord側バックアップ/権限管理を確認してください。

```bash
npm run db:backup
```

出力先を指定する場合は、ディレクトリまたは `.sqlite` ファイルを渡します。

```bash
npm run db:backup -- --out backups
npm run db:backup -- --out backups/murabito-a.sqlite
```

生成済みバックアップの保持世代を指定する場合は `--keep` を使います。削除対象は `murabito-a-YYYYMMDD-HHMMSS.sqlite` 形式で自動生成されたバックアップだけです。

```bash
npm run db:backup -- --out backups --keep 30
```

バックアップや移行前にDBファイルを機械チェックする場合は次を使います。復元でDBを上書きするコマンドではありません。

```bash
npm run db:restore:check -- --file backups/murabito-a.sqlite
```

これらのコマンドはDiscordの必須環境変数を読みません。標準出力には応募内容、面接メモ、Discord IDを出さない方針ですが、バックアップファイル自体は秘密情報として扱ってください。

## スラッシュコマンド登録

初回起動前、またはコマンド内容を変えた後に実行します。

```bash
npm run deploy-commands
```

成功すると、Discordで次のコマンドが使えるようになります。

- `/setup-profile-panel`
- `/setup-decision-panel`
- `/application-find user:@user`
- `/application-resync user:@user` または `/application-resync interview-log-link:<面接ログリンク>`
- `/application-sync-status user:@user` または `/application-sync-status`

すべてのスラッシュコマンドは実行時にスタッフロールを必須とします。ただしDiscordのコマンド一覧には非スタッフにも表示され得ます。非スタッフが実行した場合はBotが拒否します。

スタッフ向けスラッシュコマンドには、Discord側のデフォルト権限として `Manage Server` を設定しています。これはコマンド一覧での露出を減らすための補助で、最終的なスタッフ判定は `.env` の `STAFF_ROLE_IDS` によるBot側チェックです。スタッフロールに `Manage Server` を付けない運用では、Discordの「連携サービス」設定で対象コマンドをスタッフロールへ許可してください。

`REGISTER_TEST_COMMANDS=true` の場合だけ、追加で `/test-reset-application user:@user` も登録されます。このコマンドはDB上の面接記録と合否記録を削除するテスト用コマンドです。`NODE_ENV=production` では登録も実行も拒否されます。

## 起動

開発や動作確認では次を使います。

```bash
npm run dev
```

ビルドして起動する場合は次です。

```bash
npm run build
npm start
```

サーバーで常駐運用する場合は、systemdの例を [deploy/systemd](deploy/systemd) に置いています。`.env`、DB、バックアップ先のパスと権限を実サーバーに合わせて確認してから使ってください。

## テスト用の楽な設定

テストサーバーでロール設定が面倒な場合だけ、`.env` に次を入れると楽に動作確認できます。

```env
TEST_ALLOW_ALL_STAFF=true
TEST_SKIP_ACCEPTED_ROLE=true
REGISTER_TEST_COMMANDS=true
```

`TEST_ALLOW_ALL_STAFF=true` にすると、スタッフロールがなくてもスタッフ操作を使えます。

`TEST_SKIP_ACCEPTED_ROLE=true` にすると、合格/不合格にしても合否ロール変更を省略します。ただし `ACCEPTED_ROLE_ID` は設定必須です。

この2つはテスト用です。人が多いサーバーや本番運用では `false` に戻してください。
`REGISTER_TEST_COMMANDS=true` もテスト用です。本番で `npm run deploy-commands` を実行する前に `false` に戻してください。

同じ応募者で何度も動作確認したい場合は、`/test-reset-application user:@user` を使うと、指定ユーザーの最新応募を面接前の状態に戻せます。DB上の面接記録と合否記録を削除し、フォーラムタグを `未面接` に戻します。Discordに投稿済みの面接ログメッセージ自体は削除しません。

## 主なコマンド

`/setup-profile-panel`

応募者向けのプロフィール入力パネルを投稿します。同じチャンネルの直近メッセージにBotが投稿した既存パネルがある場合は、新規投稿ではなく既存パネルを更新します。

`/setup-decision-panel`

スタッフ向けの合否操作パネルを投稿します。同じチャンネルの直近メッセージにBotが投稿した既存パネルがある場合は、新規投稿ではなく既存パネルを更新します。

`/application-find user:@user`

指定したユーザーの応募履歴を確認します。
この操作は応募内容を含まない監査ログとして、実行者、対象者、結果件数、実行日時をSQLite DBに保存します。

`/application-resync user:@user`

指定したユーザーの最新応募について、DB上の状態からフォーラム投稿と最新面接ログを再更新します。Discord APIの一時失敗などで表示が古い場合に使います。

`/application-resync interview-log-link:<面接ログリンク>`

指定した面接ログに紐づく応募について、フォーラム投稿とその面接ログ表示を再更新します。応募者か面接ログリンクのどちらか一方だけを指定してください。DB上の応募状態や合否記録は変更しません。既存フォーラム参照が取れない場合は、重複防止のため新しいスレッドは作らず、手動確認を促します。

`/application-sync-status user:@user`

指定したユーザーについて、Discord表示の未同期記録が残っているか確認します。応募内容や面接メモは表示しません。

`/application-sync-status`

全体の未同期記録を最新50件まで確認します。表示更新失敗後は、ここで対象を確認してから `/application-resync` とDiscord側の権限・削除済み投稿を確認してください。

`/test-reset-application user:@user`

テスト用です。指定したユーザーの最新応募から面接記録と合否記録を削除し、面接前の状態に戻します。本番では登録しないか、厳しく利用制限してください。

## 運用メモ

- 応募者はプロフィール入力パネルから入力します。
- Botは応募者ごとにスタッフ用フォーラム投稿を作ります。
- 面接官はフォーラム投稿のボタンから面接記録を作成します。
- 合否操作では、面接ログチャンネルに投稿された面接ログのメッセージリンクを入力します。
- モーダル送信だけでは確定せず、対象確認画面の「この対象で確定」を押したときにDB記録とロール変更を行います。
- Discord側の表示更新に失敗した場合は、未同期記録がDBに残ります。`/application-sync-status` で確認し、`/application-resync` でフォーラム投稿と面接ログ表示だけを再同期できます。
- 合格時は合格ロールを付与し、`REJECTED_ROLE_ID` があれば不合格ロールを外します。
- 不合格時は合格ロールを外し、`REJECTED_ROLE_ID` があれば不合格ロールを付与します。
- 保留では合格/不合格ロールを変更しません。必要なら手動で確認してください。
- 通常のDiscord表示には、応募IDや面接記録IDなどの内部IDを出しません。調査が必要な場合は、管理者が記録とメッセージリンクを確認してください。
- SQLiteはWALモードで動作します。稼働中に `bot.sqlite` だけをコピーしないでください。`npm run db:backup` または [docs/RUNBOOK.md](docs/RUNBOOK.md) の手順を使ってください。

## セキュリティ注意

`.env` やBotトークンは絶対にGitHubへ公開しないでください。

Botトークンを誰かに見せてしまった場合は、Discord Developer Portalでトークンを再生成し、`.env` を差し替えてBotを再起動してください。

このリポジトリでは `.env`、SQLite DB、ビルド成果物、ログ、エディタ設定を `.gitignore` で除外しています。応募内容、面接メモ、合否理由はスタッフ向けDiscordチャンネルとSQLite DBに保存されます。保存データの詳細は [SECURITY.md](SECURITY.md) を参照してください。

## 開発者向け

依存関係のインストール:

```bash
npm ci
```

テスト:

```bash
npm test
```

本番依存の脆弱性確認:

```bash
npm audit --audit-level=high --omit=dev
```

ビルド:

```bash
npm run build
```

実行データは初期設定では `./data/bot.sqlite` に保存されます。

削除依頼や保存期間レビューで、応募内容や面接メモを出さずに対象件数だけ確認する場合:

```bash
npm run privacy:inspect -- --user <DiscordユーザーID>
npm run privacy:inspect -- --older-than-days 180
```

## ライセンス

`package.json` の `license` は `UNLICENSED` です。このリポジトリのコード、文書、設定は、明示的な許可がない限り再利用できません。All rights reserved.

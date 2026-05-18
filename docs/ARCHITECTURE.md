# Architecture

村人AはDiscord Interactionを受け取り、Discord上のフォーラム投稿と面接ログ、またはSQLiteに応募状態を保存するBotです。既定の `APPLICATION_STORAGE=discord` ではSQLiteを使わず、Botが作成したフォーラム投稿と面接ログEmbedのmetadataを主データにします。従来互換の `APPLICATION_STORAGE=sqlite` ではSQLiteを主データにし、Discord表示を同期します。

## 主なモジュール

`src/config.ts`

`.env` から設定を読みます。Discord snowflake IDの形式、必須環境変数、CSV形式の `STAFF_ROLE_IDS`、テスト用フラグ、SQLiteパスをここで扱います。

`src/db.ts`

SQLite接続、スキーマ作成、マイグレーション、応募・プロフィール改訂・面接記録・合否記録の永続化を担当します。`SqliteApplicationRepository` が従来のDB保存を実装します。`openDatabase` は `foreign_keys = ON` と `journal_mode = WAL` を設定します。

`src/discordStorage.ts`

`APPLICATION_STORAGE=discord` 用の保存実装です。スタッフ用フォーラムのstarter message embedと面接ログembedを読み取り、footerの `murabito-a` metadataから応募ID、状態、サイクル、参照IDを復元します。SQLiteの復旧/同期管理テーブルは使いません。

`src/storage.ts`

handlerが使う保存インターフェースです。SQLite実装とDiscord実装の両方を同じ呼び出し形にそろえます。

`src/discord/handlers.ts`

Discord Interactionの実処理です。スラッシュコマンド、ボタン、モーダル送信を受け、DB更新、フォーラム投稿作成、面接ログ投稿、合否ロール変更を行います。

`src/discord/ui.ts`

Discordへ送るEmbed、ボタン、モーダルを組み立てます。画面文言、状態ラベル、面接ログ表示、応募履歴表示はここに集まっています。通常のDiscord表示では、応募IDや面接記録IDなどの内部IDを見せない方針です。

`src/domain/inputs.ts`

ユーザー入力の正規化を担当します。日付表記、必須/任意テキスト、面接推薦値の短縮入力を正規化します。

`src/utils`

Discordメッセージリンクの組み立てと解析、長文の切り詰めなど、小さな汎用処理を置いています。

`src/preflight.ts`

起動前のDiscord設定確認です。チャンネル種別、ロール、タグ、Bot権限、ロール階層を検査します。

`src/bootstrap-discord.ts`

テスト用にチャンネル、ロール、フォーラムタグをまとめて作る補助スクリプトです。

## データフロー

応募受付:

1. スタッフが `/setup-profile-panel` を実行します。
2. Botが応募者向けチャンネルにプロフィール入力パネルを投稿します。
3. 応募者がボタンを押し、プロフィールモーダルを送信します。
4. `src/domain/inputs.ts` が名前、日程、紹介者/出戻り情報を正規化します。日程は単一日付なら `YYYY/MM/DD` にそろえ、複数候補や時間帯、未定などの自由記述は文字数上限内でそのまま保存します。
5. `ApplicationRepository.upsertProfile` が既存の未確定応募を更新するか、新しい応募サイクルを作ります。
6. `sqlite` モードでは `profile_revisions` に改訂履歴を追加します。`discord` モードではフォーラム投稿の現在値を更新します。

フォーラム投稿作成:

1. 新規応募ならスタッフ用フォーラムにスレッドを作ります。
2. 既存応募なら既存スレッドのスターターメッセージを更新します。
3. 応募状態に対応するフォーラムタグを設定します。
4. `sqlite` モードではスレッドIDとスターターメッセージIDを `applications` に保存します。`discord` モードではstarter message embedのmetadataへ保存します。

通常の応募更新では、既存スレッドが取得できない場合に新しいスレッドを作り直します。`sqlite` モードの `/application-resync` では、一時的なAPI失敗や権限問題で重複スレッドを作らないよう、新規作成せず手動確認へ回します。表示更新に失敗した場合は `discord_sync_issues` に未同期記録を残します。`discord` モードでは `/application-resync` と `/application-sync-status` は未対応です。

面接ログ作成:

1. スタッフがフォーラム投稿の「面接記録を作成」ボタンを押します。
2. 面接記録モーダルで推薦、面接メモ、補足を入力します。
3. Botが面接ログチャンネルにログEmbedを投稿します。
4. `sqlite` モードでは `interview_reports` にログチャンネルIDとメッセージIDを含めて保存します。`discord` モードでは面接ログembedのmetadataに保存します。
5. 応募状態を `interviewed` に更新し、フォーラムタグと投稿を更新します。

合否記録:

1. スタッフが合否操作パネルから合格、不合格、保留を選びます。
2. 面接ログメッセージリンクと理由・メモを入力します。
3. Botがリンクを解析し、対象の応募者、現在状態、推薦、面接官、希望日程をephemeralで表示します。
4. スタッフが「この対象で確定」ボタンを押したときだけ合否操作を保存します。`sqlite` モードでは `decisions`、`discord` モードでは面接ログembed metadataとDiscord表示を更新します。
5. 応募状態を `passed`、`rejected`、`pending` のいずれかへ更新します。
6. フォーラムタグと面接ログEmbedを更新します。

確定前確認はBotプロセスのメモリに短時間だけ保持します。期限切れ、Bot再起動、別スタッフによる確定操作では保存せず、合否操作パネルから再入力する方針です。

表示再同期:

`/application-sync-status` は `sqlite` モードでDB上の未同期記録を確認します。応募内容や面接メモは表示せず、対象者、応募サイクル、未同期対象、理由だけをスタッフへephemeralで返します。

`/application-resync user:@user` は `sqlite` モードで指定ユーザーの最新応募をDBから読み、フォーラム投稿と最新面接ログEmbedを再更新します。`/application-resync interview-log-link:<面接ログリンク>` は指定した面接ログに紐づく応募を読み、フォーラム投稿とその面接ログEmbedを再更新します。どちらもDB上の応募状態や合否記録は変更しません。合否記録後のDiscord表示更新失敗や、面接ログ編集失敗の復旧入口です。再同期に成功した対象は `discord_sync_issues.resolved_at` を更新します。

合否ロール更新:

1. 合否が `passed` または `rejected` のとき対象メンバーを取得します。
2. `TEST_SKIP_ACCEPTED_ROLE=true` ならロール変更を省略して手動メモを残します。
3. `passed` では `ACCEPTED_ROLE_ID` を付与し、`REJECTED_ROLE_ID` があれば外します。
4. `rejected` では `ACCEPTED_ROLE_ID` を外し、`REJECTED_ROLE_ID` があれば付与します。
5. `pending` では合否ロールを変更せず、必要なら手動確認メモを保存します。
6. 失敗時は `role_add_failed` と手動確認メモを保存します。

## DBテーブル

`applications`

応募の現在状態を持つ中心テーブルです。DiscordユーザーID、応募サイクル番号、状態、フォーラム参照、プロフィール現在値、作成/更新/確定日時を保存します。

`profile_revisions`

プロフィール再入力ごとの履歴です。未確定応募の更新でも、新しい応募サイクルでも必ず1行追加します。

`interview_reports`

面接記録です。応募ID、面接官DiscordユーザーID、推薦、面接メモ、補足、面接ログのチャンネルIDとメッセージIDを保存します。

`decisions`

合否操作の履歴です。応募ID、面接記録ID、合否、操作スタッフ、理由、面接ログリンク、ロール操作結果、手動確認メモを保存します。

`role_action` には、合格ロール付与済み/既存、不合格ロール付与済み/既存/未設定、ロール変更なし、ロール変更失敗を保存します。複数ロールを同時に変更した場合の詳細は `manual_note` に運用者向け文言として保存します。

`discord_sync_issues`

Discord側のフォーラム投稿または面接ログ表示がDB状態へ同期できなかった記録です。応募ID、任意の面接記録ID、対象、理由、初回/最終検知日時、解消日時を保存します。応募内容や面接メモは保存しません。

## 状態遷移

```text
profile_submitted -> interviewed -> pending
profile_submitted -> interviewed -> passed
profile_submitted -> interviewed -> rejected
pending -> interviewed
pending -> passed
pending -> rejected
```

実装上は、未確定状態の応募に面接記録を追加すると `interviewed` になります。合否操作で `pending`、`passed`、`rejected` に変わります。`passed` と `rejected` は確定状態で、新しい面接記録は追加できません。確定後に応募者がプロフィールを再入力すると、新しい応募サイクルを作ります。

## 保存項目

`APPLICATION_STORAGE=sqlite` のSQLiteには次が保存されます。

- 応募者DiscordユーザーID
- サーバーで使いたい名前
- 面談希望日程
- 紹介者、または出戻り情報
- プロフィール改訂履歴
- 面接官DiscordユーザーID
- 推薦値
- 面接メモと補足
- 合否、理由、操作スタッフDiscordユーザーID
- Discordフォーラム、面接ログ、メッセージリンクの参照ID
- 応募履歴検索の監査ログ。実行スタッフ、対象ユーザー、結果件数、実行日時だけを保存し、応募内容や面接メモは保存しません

`APPLICATION_STORAGE=discord` では、同じ情報のうち現在の応募プロフィールはスタッフ用フォーラム、面接記録と合否の最新情報は面接ログチャンネルに保存されます。footer metadataには応募ID、面接ログID、応募者ID、状態、サイクル、作成/更新日時、Discord参照IDを入れます。応募履歴検索の監査は `APPLICATION_AUDIT_CHANNEL_ID` へ投稿し、応募内容や面接メモは含めません。

Discordモードは最小運用向けです。古いarchived threadの走査、削除依頼、監査ログ確認はDiscord側の権限、検索性、保持設定に依存します。metadataがない古い投稿は自動復元対象外です。

## スキーマ変更方針

`APPLICATION_STORAGE=sqlite` では、起動時に `CREATE TABLE IF NOT EXISTS` と `CREATE INDEX IF NOT EXISTS` を実行したうえで、SQLiteの `PRAGMA user_version` を使ってスキーマバージョンを管理します。

現在の最新スキーマバージョンは `4` です。

- `1`: 既存テーブル構成のベースライン
- `2`: `decisions.role_action` のCHECK制約を拡張し、不合格ロールの付与/既存/未設定を構造化して保存できるようにする
- `3`: `discord_sync_issues` を追加し、Discord表示更新の未同期状態をDBに保存する
- `4`: `access_audit_logs` を追加し、応募履歴検索の利用監査を応募内容なしで保存する

DBスキーマを変更する場合は、次を守ってください。

- 既存DBでの起動可否を確認する
- `PRAGMA user_version` を進める明示的なマイグレーションを追加する
- 制約変更のようにSQLiteが直接ALTERできない変更では、新テーブル作成、データコピー、旧テーブル削除、リネームをトランザクション内で行う
- マイグレーション前に `npm run db:backup` と `npm run db:restore:check -- --file <作成されたバックアップ>` を通す
- テストDBのスキーマと実DBのスキーマがずれないようにする
- 保存データが増える場合はREADMEとSECURITY.mdも更新する

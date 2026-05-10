# 村人A

Discord内で応募プロフィール、面接記録、合否操作を扱うBotです。
アプリ表示名は `.env` の `APP_NAME` で変更できます。仮名として、初期値は `村人A` です。

## セットアップ

```bash
npm install
cp .env.example .env
```

`.env` を埋めたあと、コマンド登録と起動をします。

```bash
npm run preflight
npm run deploy-commands
npm run dev
```

`.env` にはDiscord Botトークン、サーバーID、チャンネルID、ロールID、フォーラムタグIDを設定してください。
`STAFF_ROLE_IDS` はカンマ区切りで複数指定できます。
`APP_NAME` を変えると、Botが投稿するパネルや入力画面の表示名を変えられます。
テストサーバーでスタッフロール付与を省略したい場合だけ、`TEST_ALLOW_ALL_STAFF=true` を設定するとスタッフ限定操作を全員が使えます。
合格ロール付与も省略したい場合は、`TEST_SKIP_ACCEPTED_ROLE=true` を設定します。

```env
APP_NAME=村人A
STAFF_ROLE_IDS=111111111111111111,222222222222222222
TEST_ALLOW_ALL_STAFF=false
TEST_SKIP_ACCEPTED_ROLE=false
```

Discord側のチャンネル、ロール、フォーラムタグをテスト用にまとめて作る場合は、
先に `.env` へ `DISCORD_TOKEN` と `GUILD_ID` を入れてから実行します。

```bash
npm run bootstrap-discord
```

このコマンドは既に同名のものがあれば再利用し、不足しているものだけ作成します。
実行後に表示されたIDを `.env` へ追記してください。
特定カテゴリ内だけに作る場合は `BOOTSTRAP_CATEGORY_ID` にカテゴリIDを指定します。

## Discord側で必要なもの

- 応募者がプロフィール入力パネルを見るための通常テキストチャンネル
- スタッフ専用の日程調整フォーラムチャンネル
- 面接ログを投稿する通常テキストチャンネル
- 合否操作パネルを置くスタッフ専用チャンネル
- スタッフロール
- 合格ロール
- フォーラムタグ: `未面接` / `面接済` / `合格` / `不合格` / `保留`

Botには、チャンネル閲覧、メッセージ送信、スレッド作成、スレッド管理、ロール管理の権限が必要です。
Bot招待時は `bot` と `applications.commands` のスコープを付けてください。
合格ロールを付けるには、Discordのロール設定でBotのロールを合格ロールより上に置いてください。
Discord Developer Portal上のApplication Nameも、必要なら手動で `村人A` に変更してください。

## 主な操作

- `/setup-profile-panel`: 応募者向けプロフィール入力パネルを投稿します。
- `/setup-decision-panel`: スタッフ向け合否操作パネルを投稿します。
- `/application-find user:@user`: 応募履歴を確認します。

## 事前チェック

```bash
npm run preflight
```

このコマンドはDiscordへ接続して、チャンネル種別、フォーラムタグ、スタッフロール、合格ロール、Botの権限、ロール階層を読み取り検査します。`NG` が出た場合は、表示された設定を直してからBotを起動してください。

## 運用メモ

- 応募者はプロフィール入力パネルから入力します。
- 面談希望日程は `YYYYMMDD` 形式で入力します。例: `20260510`
- Botは応募者ごとにスタッフ専用フォーラム投稿を作ります。
- 面接官はフォーラム投稿のボタンから面接記録を作成します。
- 合否操作では、面接ログチャンネルに投稿された面接ログのメッセージリンクを入力します。
- 合格時だけ合格ロールを付与します。不合格・保留ではロールを変更しません。
- すでに合格ロールが付いた人を不合格・保留へ変更しても、Botはロールを外しません。手動確認メモをログに残します。

## リポジトリ方針

`package.json` は `"private": true` にしています。GitHubへ作る場合も、まずはPrivateリポジトリとして作る想定です。
`.gitignore` では `.env`、SQLite DB、ビルド成果物、ログ、エディタ設定を除外しています。

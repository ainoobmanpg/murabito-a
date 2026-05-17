# systemd examples

本番常駐運用では systemd を推奨します。ここにあるunitはそのまま秘密情報を含まず、`.env` 相当の値は `/etc/murabito-a/murabito-a.env` から読みます。

想定パス:

- アプリ: `/opt/murabito-a`
- 環境変数: `/etc/murabito-a/murabito-a.env`
- SQLite DB: `/var/lib/murabito-a/bot.sqlite`
- バックアップ: `/var/backups/murabito-a`

環境に合わせて `WorkingDirectory`、`ExecStart`、`EnvironmentFile`、`DATABASE_PATH` を変更してください。unitの `ExecStart` は `NODE_ENV=production` と `DATABASE_PATH=/var/lib/murabito-a/bot.sqlite` を明示し、コピー元 `.env` のテスト用値に上書きされないようにしています。

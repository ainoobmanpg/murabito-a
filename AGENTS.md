# 村人A

このrepoは、Discord Bot「村人A」の試験運用codeです。本番安全性を仮定せず、応募data、面接記録、秘密情報を守ります。

## 正本

- setupと本番前確認: [README.md](README.md)
- data flowとmodule責務: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- 運用と障害対応: [docs/RUNBOOK.md](docs/RUNBOOK.md)
- privacyと保存data: [SECURITY.md](SECURITY.md)
- contribution: [CONTRIBUTING.md](CONTRIBUTING.md)

## Code boundaries

- config validationは`src/config.ts`、input normalizationは`src/domain/inputs.ts`へ置きます。
- DB操作は`ApplicationRepository`へ寄せ、prepared statementを使い、user inputをSQLへ連結しません。
- Discord interactionは`src/discord/handlers.ts`、display copyとcomponentは`src/discord/ui.ts`、custom IDは`src/customIds.ts`の既存責務を保ちます。
- TypeScript strictを維持し、`any`やtype assertionで境界を隠しません。
- schema変更は既存DBの起動互換、migration、backup、rollback、state transition testを伴います。

## Privacy and Discord safety

- `.env`、Bot token、SQLite/WAL/SHM、log、応募内容、面接memo、非公開IDをGit、Issue、screenshot、報告へ含めません。
- error messageは必要最小限にし、token、応募内容、面接memo、内部IDを出しません。
- staff判定、role付与、channel permission、forum tag、command登録はREADMEとRUNBOOKを確認し、実serverでの変更は明示依頼後だけ行います。
- `TEST_ALLOW_ALL_STAFF=true`、`TEST_SKIP_ACCEPTED_ROLE=true`、`REGISTER_TEST_COMMANDS=true`をproduction安全策として扱いません。
- `src/bootstrap-discord.ts`はtest環境補助です。本番setupや安全確認の代わりにしません。
- role変更失敗時は`roleAction`と`manualNote`を残し、成功扱いにしません。

## 検証

```bash
npm test
npm run build
```

Discord権限や設定を触る変更だけ、秘密値を出さないtest serverで`npm run preflight`を追加します。`npm run deploy-commands`、bootstrap、実DB backup/restore、Bot起動は明示依頼なしに実行しません。

変更に応じてREADME、`.env.example`、SECURITY、ARCHITECTURE、RUNBOOKを同期します。local test成功を実Discord運用の確認として扱いません。

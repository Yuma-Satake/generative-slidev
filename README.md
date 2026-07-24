# generative-slidev

Generative UI の「決め打ちテンプレ選択 + 枠への注入」を Slidev に持ち込んだデモです。

## 必要条件

- [mise](https://mise.jdx.dev/)（Node.js / pnpm）
- [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html)（`aws login` が使える版）
- Amazon Bedrock へのアクセス（Claude Haiku 4.5）  
  ※なしでも `MOCK_GENERATION=1` で UI 確認可

## セットアップ

```bash
mise trust
mise install
pnpm install
pnpm pw:install
cp .env.example .env
```

### AWS / Bedrock 認証

コンソールセッションでログインします（期限切れ時も同じ）:

```bash
aws login
aws sts get-caller-identity
```

Bedrock のモデル呼び出しができるか確認:

```bash
aws bedrock list-foundation-models \
  --region ap-northeast-1 \
  --query "modelSummaries[?contains(modelId, 'haiku-4-5')].modelId" \
  --output text
```

`.env` は既定のまま（`AWS_REGION` / `BEDROCK_MODEL_ID`）で動きます。API は `aws login` のキャッシュと標準 credential chain を使います。

## 開発

```bash
pnpm dev
```

- Slidev: http://localhost:3030
- API: http://localhost:8787（`/api` は Vite proxy）

Bedrock なしで動かす場合:

```bash
pnpm dev:mock
```

## デモの流れ

1. 冒頭のタイトルを書いてフォーカスを外す（見た目は普通のタイトルスライド。裏で Title 1枚だけ生成）
2. 自己紹介を進めながら生成を待つ
3. 生成スライドで Shift を押している間だけ「次に話すこと」を口述。離すと transcript から1枚生成して自動遷移
4. 「まとめ／以上／終わり」などのキーワードを話すと最終枚として Closing を生成
5. 種明かしスライドへ

音声認識は Web Speech API（Chrome/Edge/Safari で動作。Firefox 非対応）。マイク許可が必要です。

## Playwright CLI（エージェント用ブラウザ操作）

リポジトリスコープの skill: `.agents/skills/playwright-cli`（Cursor 用に `.cursor/skills/playwright-cli` へリンク済み）

```bash
pnpm pw:install                 # Chromium を入れる
pnpm exec playwright-cli install --skills=agents
pnpm pw open http://localhost:3030/
pnpm pw snapshot
pnpm pw press ArrowRight
pnpm pw fill <ref> "タイトル"
pnpm pw click <ref>
pnpm pw close
```

`pnpm pw --help` でコマンド一覧を確認できます。

## その他のコマンド

| コマンド | 説明 |
| --- | --- |
| `pnpm dev:slides` | Slidev のみ |
| `pnpm dev:server` | 生成 API のみ |
| `pnpm build` | 静的サイトとしてビルド |
| `pnpm lint` | Biome でリント |
| `pnpm pw` | Playwright CLI |
| `pnpm pw:install` | Playwright 用ブラウザ導入 |

方針の詳細は [CLAUDE.md](CLAUDE.md) を参照してください。

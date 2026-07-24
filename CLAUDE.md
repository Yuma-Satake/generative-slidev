# generative-slidev

## 何をやるか

Generative UI の「決め打ちテンプレ選択 + 枠への注入」を Slidev に持ち込み、リアルタイムでも崩れないスライド生成デモを作る。

## 何をやらないか

- AI による自由 Markdown / 自由レイアウト生成
- React 描画
- デッキ一括生成（1枚ずつ逐次生成する）

## 技術方針

- 描画: Vue テンプレ + props 注入（`components/templates/`）
- 生成: Vercel AI SDK（`generateObject`）+ Amazon Bedrock
- モデル既定: Claude Haiku 4.5（`jp.anthropic.claude-haiku-4-5-20251001-v1:0`）
- スキーマ: Zod（`templates/catalog.ts`）
- 音声入力: Web Speech API を `composables/useSpeech.ts` に隠蔽。Push-to-Talk は Shift 長押し
- `slides.md` はタイトル入力・自己紹介・デモ殻のみ。生成本体は `.vue`

## デモ体験

1. 冒頭は普通のタイトルスライドに見せる（入力欄・ボタンは悟られない）
2. タイトルからフォーカスが外れたら Title スライドだけ先行生成 → 自己紹介で初速の待ちを稼ぐ（ネタバレしない）
3. 生成スライドで Shift を押しながら「次に話すこと」を口述 → 離すと1枚生成。Title → 発話ごとに展開 → 「まとめ／以上／終わり」などのキーワードで Closing。`→ Next:` 前出しだけ。Generating / AI生成中 等は出さない
4. 最後にネタバラシ（リアルタイム生成 / テンプレ選択と注入 / 音声で駆動）
5. 核心: AIはレイアウトを描かない。選択と注入だから安定する

## 生成エージェント WF

1枚ずつ呼ぶ「選択と注入」エージェント。プロンプト本体は `templates/prompts.ts`。

1. **文脈**: デッキタイトル・位置・既存スライド要約・話し手の口述メモ (transcript)
2. **役割**: 先頭=導入 / 途中=話し手のメモから焦点を選ぶ / 最終=まとめ（キーワード検出または明示 finalize）
3. **選択**: カタログから template を1つ（先頭 Title は強制。Closing は finalize フラグで強制）
4. **注入**: transcript を短い日本語 props に要約 + `nextTeaser`（手法の種明かしは禁止）
5. **ガード**: Zod 検証 → 失敗時リトライ → それでもだめなら `templates/fallback.ts`（transcript から見出しを切り出す）

物語アーク（Title / Closing を除く途中枚）は位置に応じて Section → Bullets → TwoCols → Quote へ割る。

## 開発コマンド

```bash
pnpm dev          # Slidev（:3030）と API（:8787）を同時起動
pnpm dev:slides   # Slidev のみ
pnpm dev:server   # 生成 API のみ
```

モック生成（Bedrock なし）: `MOCK_GENERATION=1 pnpm dev`

Bedrock 実呼び: 先に `aws login`。認証は `@aws-sdk/credential-providers` の Node provider chain（`aws login` キャッシュ含む）を使う。

JP Bedrock は `generateObject` の `output_config.format` を拒否するため、生成は `generateText` + tool（`emitSlide`）経路。

ブラウザ操作の検証は Playwright CLI（`pnpm pw`）。MCP ではなく CLI を使う。

生成ログは API ターミナルに `event=deck.start|slide.ready|deck.done` 形式で出る（`durationMs` 付き）。

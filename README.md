# generative-slidev

[Slidev](https://sli.dev/) でスライドを作成するプロジェクトです。

## 必要条件

- [mise](https://mise.jdx.dev/)（Node.js / pnpm のバージョン管理）

## セットアップ

```bash
mise trust
mise install
pnpm install
```

## 開発

```bash
pnpm dev
```

http://localhost:3030 でプレビューが開きます。スライド本体は `slides.md` です。

## その他のコマンド

| コマンド | 説明 |
| --- | --- |
| `pnpm build` | 静的サイトとしてビルド |
| `pnpm export` | PDF / PPTX / PNG へエクスポート |
| `pnpm lint` | Biome でリント |
| `pnpm lint:fix` | Biome で自動修正 |

詳しくは [Slidev ドキュメント](https://sli.dev/) を参照してください。

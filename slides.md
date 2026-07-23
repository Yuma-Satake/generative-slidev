---
theme: default
title: Generative UI × Slidev
colorSchema: light
canvasWidth: 980
fonts:
  sans: Noto Sans JP
  weights: '400,500,600,700'
---

<TitlePrompt />

---
layout: none
class: p-0 m-0
---

<IntroSlide />

---
layout: none
class: p-0 m-0
---

<GeneratedDeck />

---
layout: none
class: p-0 m-0
---

<RevealSpoiler />

---
layout: none
class: p-0 m-0
---

<BulletsSlide
  heading="やっていたこと"
  :items="[
    'AI にレイアウトは描かせない',
    '決め打ちテンプレを選ぶ',
    '枠（props）に中身だけ注入する',
  ]"
/>

---
layout: none
class: p-0 m-0
---

<TitleSlide
  heading="だから安定する"
  subheading="Generative UI = 生成ではなく、選択と注入"
/>

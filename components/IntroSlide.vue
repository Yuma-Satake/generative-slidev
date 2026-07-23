<script setup lang="ts">
import ContentChrome from './templates/ContentChrome.vue'

const PROFILE_ITEMS = [
  '26卒内定者',
  '動画配信開発部/Webコアサポ',
  '車🚗',
  'イベント運営🎪',
  'times_satake🐦',
] as const
</script>

<template>
  <div class="slide-frame slide-frame--surface slide-frame--stack intro">
    <ContentChrome label="自己紹介" />
    <div class="intro-body">
      <div class="intro-copy">
        <h1 class="slide-heading name">佐竹友真</h1>
        <ul class="slide-list">
          <li v-for="item in PROFILE_ITEMS" :key="item">{{ item }}</li>
        </ul>
      </div>
      <img
        class="intro-photo"
        src="/satake-icon.jpg"
        alt="佐竹友真"
        width="764"
        height="764"
      />
    </div>
  </div>
</template>

<style scoped>
.intro-body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 2.4rem;
}

.intro-copy {
  min-width: 0;
}

.name {
  margin-top: 1.1rem;
  margin-bottom: 1.1rem;
  font-size: 2.35rem;
}

.intro-photo {
  width: 14.5rem;
  height: 14.5rem;
  object-fit: cover;
  border-radius: 1.1rem;
  flex-shrink: 0;
}
</style>

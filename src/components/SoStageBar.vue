<script setup lang="ts">
import type { Stage } from '../utils/execProgress'

/*
 * SO 階段列：執行階段與財務階段接在同一行，箭頭段落統一色調、只靠百分比表示進度；
 * 滑過（或鍵盤聚焦）某一段時展開明細。
 */
defineProps<{ exec: Stage[]; fin: Stage[] | null }>()
</script>

<template>
  <div class="stage-bar">
    <span class="group-title">執行階段</span>
    <div class="segs">
      <div v-for="(s, i) in exec" :key="s.key" class="seg" :class="{ first: i === 0 }" tabindex="0">
        <span class="seg-label">{{ s.label }}</span>
        <div class="tip" role="tooltip">
          <div v-for="(d, k) in s.detail" :key="k">{{ d }}</div>
        </div>
      </div>
    </div>
    <template v-if="fin">
      <span class="group-title fin">財務階段</span>
      <div class="segs">
        <div v-for="(s, i) in fin" :key="s.key" class="seg" :class="{ first: i === 0 }" tabindex="0">
          <span class="seg-label">{{ s.label }}</span>
          <div class="tip" role="tooltip">
            <div v-for="(d, k) in s.detail" :key="k">{{ d }}</div>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.stage-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  row-gap: 8px;
}

.group-title {
  margin-right: 12px;
  font-size: 15px;
  font-weight: 700;
  color: var(--ink);
}

.group-title.fin {
  margin-left: 28px;
  padding-left: 28px;
  border-left: 1px solid var(--line-strong);
}

.segs {
  display: flex;
}

.seg {
  position: relative;
  margin-left: -4px;
  outline: none;
}

.seg.first {
  margin-left: 0;
}

.seg-label {
  display: flex;
  align-items: center;
  height: 30px;
  padding: 0 18px 0 20px;
  font-size: 13px;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  background: var(--teal-soft);
  color: var(--teal-ink, var(--teal));
  cursor: default;
  clip-path: polygon(0 0, calc(100% - 10px) 0, 100% 50%, calc(100% - 10px) 100%, 0 100%, 10px 50%);
}

.seg.first .seg-label {
  padding-left: 14px;
  clip-path: polygon(0 0, calc(100% - 10px) 0, 100% 50%, calc(100% - 10px) 100%, 0 100%);
}

.seg:hover .seg-label,
.seg:focus-visible .seg-label {
  filter: brightness(0.95);
}

.tip {
  display: none;
  position: absolute;
  left: 8px;
  top: 36px;
  z-index: 20;
  min-width: 220px;
  max-width: 340px;
  padding: 10px 12px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-m);
  box-shadow: 0 6px 18px rgba(22, 33, 27, 0.16);
  color: var(--ink);
  font-size: 13px;
  line-height: 1.6;
}

.seg:hover .tip,
.seg:focus-visible .tip {
  display: block;
}
</style>

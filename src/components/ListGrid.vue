<script setup lang="ts" generic="T">
import { computed, ref, shallowRef, watch } from 'vue'
import { AgGridVue } from 'ag-grid-vue3'
import { themeQuartz, type ColDef, type GridApi, type GridReadyEvent, type CellClickedEvent, type RowClassParams } from 'ag-grid-community'
import { Setting } from '@element-plus/icons-vue'
import { useAppStore } from '../stores/app'
import { themes } from '../theme'
import { pickFilter } from '../utils/checkFilter'
import { esc } from '../utils/html'
import { useGridAutoSize } from '../composables/useGridAutoSize'
import type { ListCol } from '../utils/listGrid'

/*
 * 全站列表表格（2026-11-27 定案）：和 SO 列表同一套操作。
 * - 每一欄都有勾選式篩選（欄位給 filterBy，或有 field 時用欄位值；動作欄等設 filter: false）。
 * - 欄寬依內容與表頭自動調整，太寬時下方出現水平捲軸。
 * - 右上「欄位」可設定顯示／隱藏與固定在左、不固定、右；給 storageKey 時每個人的設定會記住。
 * - 儲存格裡有 data-act="xxx" 的元素被點到時發出 action（xxx, row），其餘點擊發出 row-click；點列沒有動作的表設 :clickable="false"。
 * - 列資料內容變了（例如在抽屜裡改了狀態）會自動重畫儲存格（deep watch，列表資料量大時改由頁面呼叫 refresh()）；
 * - 欄位設定只在掛載時建立：切換身分時整頁會重新掛載（AppShell 的 RouterView key）；同一頁內欄位要跟著狀態變（頁簽、年度）時給 ListGrid 一個 :key。
 * - 使用者沒調過欄寬時，資料換了會重新依內容調寬。
 * 抽屜與對話框裡的小表不用這個元件。
 */

const props = withDefaults(
  defineProps<{
    rows: T[]
    columns: ListCol<T>[]
    /** 個人欄位設定（顯示、固定、寬度）存在瀏覽器的 key；不給就不記 */
    storageKey?: string
    quick?: string
    emptyText?: string
    rowHeight?: number
    /** fill：高度填滿父層、列在表格內上下捲動；預設依列數長高。寬度規則兩種模式相同（內容較寬時出現水平捲軸） */
    fill?: boolean
    rowClass?: (row: T) => string | undefined
    /** 隱藏右上的「欄位」按鈕（例如頁面自己的工具列另外放） */
    hideColumnButton?: boolean
    /** 點列有沒有動作（決定滑鼠游標）；預設有 */
    clickable?: boolean
  }>(),
  { storageKey: undefined, quick: '', emptyText: '目前沒有資料。', rowHeight: 48, fill: false, rowClass: undefined, hideColumnButton: false, clickable: true },
)
const emit = defineEmits<{ (e: 'row-click', row: T): void; (e: 'action', act: string, row: T, el: HTMLElement): void; (e: 'filtered', count: number): void }>()
const store = useAppStore()

const theme = computed(() => {
  const def = themes.find((t) => t.id === store.theme) ?? themes[0]!
  return themeQuartz.withParams({ ...def.grid, fontFamily: 'inherit', fontSize: 14, headerFontWeight: 500, rowHeight: props.rowHeight, headerHeight: 40, wrapperBorderRadius: 6 })
})

const idOf = (c: ColDef<T>) => (c.colId ?? c.field) as string
/* 每欄自動接上勾選篩選；欄位設定只在掛載時建一次（重建會蓋掉使用者調過的欄位） */
const colDefs = props.columns.map((c) => {
  if (c.filter !== undefined && c.filter !== true) return c
  const get = c.filterBy ?? (c.field ? (r: T) => { const v = (r as Record<string, unknown>)[c.field as string]; return v === null || v === undefined ? null : String(v) } : null)
  const { filterBy: _f, ...rest } = c
  return get ? { ...rest, ...pickFilter<T>(get) } : { ...rest, filter: false }
}) as ColDef<T>[]
const defaultColDef: ColDef = { sortable: true, resizable: true, filter: false }

const api = shallowRef<GridApi<T> | null>(null)
/* restored 有值＝使用者調過或存過欄位設定，之後不再自動調寬 */
const restored = ref('')
/*
 * 依列數長高（autoHeight）時，AG Grid 的水平捲軸是疊在最後一列上面的；
 * 有水平捲軸就在表格底部多留捲軸的高度，最後一列才不會被蓋住。
 */
const root = ref<HTMLElement | null>(null)
const hsPad = ref('0px')
function syncHScroll() {
  if (props.fill) return
  requestAnimationFrame(() => {
    const a = api.value
    const hs = root.value?.querySelector<HTMLElement>('.ag-body-horizontal-scroll')
    if (!a || a.isDestroyed() || !hs) return
    const range = a.getHorizontalPixelRange()
    const used = a.getDisplayedCenterColumns().reduce((n, c) => n + c.getActualWidth(), 0)
    hsPad.value = used > range.right - range.left + 1 ? `${hs.offsetHeight || 16}px` : '0px'
  })
}
const { fit, fitUnlessView } = useGridAutoSize(api, restored, syncHScroll)
const key = computed(() => (props.storageKey ? `erp.grid.${props.storageKey}.${store.currentUserId}` : ''))
function onReady(e: GridReadyEvent<T>) {
  api.value = e.api
  if (key.value) {
    try {
      const saved = JSON.parse(localStorage.getItem(key.value) ?? 'null')
      if (Array.isArray(saved)) {
        e.api.applyColumnState({ state: saved, applyOrder: true })
        restored.value = 'saved'
        /* 存檔之後才新增的欄位（改版加欄）沒有存過寬度，單獨依內容調寬 */
        const known = new Set(saved.map((x: { colId?: string }) => x.colId))
        const added = colDefs.map(idOf).filter((id) => !known.has(id))
        if (added.length) fit(added)
      }
    } catch {
      /* 讀不到就用預設 */
    }
  }
  sync()
  emitCount()
}
/* 資料第一次出現、之後整批換掉（切快篩、搜尋）或從沒有資料變成有資料時，重新依內容調寬 */
function onRowsChanged() {
  emitCount()
  fitUnlessView()
}
function save() {
  restored.value = 'saved'
  if (!key.value || !api.value) return
  try {
    localStorage.setItem(key.value, JSON.stringify(api.value.getColumnState()))
  } catch {
    /* 瀏覽器不給存就只在這次有效 */
  }
}
/* 有資料時表格高度剛好等於列數（AG Grid 預設最少留 150px，只有一兩列時下面會空一塊）；沒資料時保留空間放提示文字 */
const empty = ref(true)
function emitCount() {
  const n = api.value?.getDisplayedRowCount() ?? 0
  empty.value = n === 0
  emit('filtered', n)
}

/* 欄位面板：顯示／隱藏、固定 左／不固定／右 */
type Pin = 'left' | 'right' | null
const visible = ref<Record<string, boolean>>({})
const pinned = ref<Record<string, Pin>>({})
function sync() {
  const st = api.value?.getColumnState() ?? []
  const v: Record<string, boolean> = {}
  const p: Record<string, Pin> = {}
  st.forEach((s) => {
    v[s.colId] = !s.hide
    p[s.colId] = s.pinned === 'left' || s.pinned === 'right' ? s.pinned : null
  })
  visible.value = v
  pinned.value = p
}
const colList = computed(() => colDefs.filter((c) => c.headerName).map((c) => ({ id: idOf(c), label: c.headerName as string })))
function toggle(id: string, on: boolean) {
  api.value?.setColumnsVisible([id], on)
  sync()
  if (on) fit([id])
  else syncHScroll()
  save()
}
function setPin(id: string, side: Pin) {
  api.value?.setColumnsPinned([id], side)
  sync()
  syncHScroll()
  save()
}
function reset() {
  api.value?.resetColumnState()
  /* 隱藏過再顯示的欄位會被排到最後，重設時把順序也排回原本的 */
  api.value?.moveColumns(colDefs.map(idOf), 0)
  api.value?.setFilterModel(null)
  if (key.value) {
    try {
      localStorage.removeItem(key.value)
    } catch {
      /* 無妨 */
    }
  }
  restored.value = ''
  sync()
  fit()
}
const PINS: { v: Pin; label: string }[] = [
  { v: 'left', label: '左' },
  { v: null, label: '—' },
  { v: 'right', label: '右' },
]

function onCellClicked(e: CellClickedEvent<T>) {
  if (!e.data) return
  const target = (e.event as MouseEvent | undefined)?.target as HTMLElement | null
  const act = target?.closest?.('[data-act]') as HTMLElement | null
  if (act) {
    if ((act as HTMLButtonElement).disabled) return
    emit('action', act.dataset.act!, e.data, act)
    return
  }
  if (props.clickable) emit('row-click', e.data)
}
const getRowClass = (p: RowClassParams<T>) => (p.data && props.rowClass ? props.rowClass(p.data) : undefined)

/* 列資料的內容變了（例如在抽屜裡核准、簽收）時重畫儲存格：儲存格是 HTML 字串渲染，不會自己跟著響應式資料更新 */
watch(() => props.rows, () => api.value?.refreshCells({ force: true }), { deep: true })
defineExpose({ refresh: () => api.value?.refreshCells({ force: true }), api })
</script>

<template>
  <div ref="root" class="list-grid" :class="{ fill, clickable, empty }" :style="{ '--lg-hs': hsPad }">
    <div v-if="!hideColumnButton || $slots.toolbar" class="lg-bar">
      <slot name="toolbar" />
      <span class="lg-spacer"></span>
      <el-popover v-if="!hideColumnButton" trigger="click" width="300" placement="bottom-end" @show="sync">
        <template #reference>
          <el-button size="small" :icon="Setting">欄位</el-button>
        </template>
        <div class="lg-cols">
          <div class="lg-cols-head"><span>欄位</span><span class="pin-head">固定</span></div>
          <div v-for="c in colList" :key="c.id" class="lg-col-row">
            <el-checkbox :model-value="!!visible[c.id]" @update:model-value="(v: boolean | string | number) => toggle(c.id, !!v)">{{ c.label }}</el-checkbox>
            <span class="pins">
              <button v-for="x in PINS" :key="String(x.v)" type="button" :class="{ on: (pinned[c.id] ?? null) === x.v }" :aria-label="`${c.label} ${x.v === null ? '不固定' : `固定在${x.label}`}`" @click="setPin(c.id, x.v)">{{ x.label }}</button>
            </span>
          </div>
          <div class="lg-cols-foot"><el-button text size="small" @click="reset">重設欄位與篩選</el-button></div>
        </div>
      </el-popover>
    </div>
    <div class="lg-grid">
      <AgGridVue
        :theme="theme"
        :row-data="rows"
        :column-defs="colDefs"
        :default-col-def="defaultColDef"
        :quick-filter-text="quick"
        :dom-layout="fill ? 'normal' : 'autoHeight'"
        :suppress-cell-focus="true"
        :suppress-column-virtualisation="true"
        :maintain-column-order="true"
        :tooltip-show-delay="300"
        :get-row-class="getRowClass"
        :overlay-no-rows-template="`<span class='muted'>${esc(emptyText)}</span>`"
        :style="fill ? 'width: 100%; height: 100%' : 'width: 100%'"
        @grid-ready="onReady"
        @first-data-rendered="onRowsChanged"
        @filter-changed="emitCount"
        @row-data-updated="onRowsChanged"
        @cell-clicked="onCellClicked"
        @grid-size-changed="syncHScroll"
        @column-resized="(e: { finished: boolean; source: string }) => e.finished && (syncHScroll(), e.source === 'uiColumnResized' && save())"
        @column-moved="(e: { finished: boolean }) => e.finished && save()"
      />
    </div>
  </div>
</template>

<style scoped>
.list-grid.fill {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.list-grid.fill .lg-grid {
  flex: 1;
  min-height: 0;
}

.lg-grid :deep(.ag-grid-scrolling-rows.ag-layout-auto-height) {
  margin-bottom: var(--lg-hs, 0px);
}

.list-grid:not(.empty) .lg-grid :deep(.ag-grid-scrolling-rows.ag-layout-auto-height) {
  min-height: 0;
}

.list-grid.empty .lg-grid :deep(.ag-grid-scrolling-rows.ag-layout-auto-height) {
  min-height: 96px;
}

.lg-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}

.lg-spacer {
  flex: 1;
}

.lg-cols-head {
  display: flex;
  justify-content: space-between;
  padding-bottom: 4px;
  margin-bottom: 2px;
  border-bottom: 1px solid var(--line);
  color: var(--muted);
  font-size: 12px;
}

.pin-head {
  width: 96px;
  text-align: center;
}

.lg-col-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.lg-cols-foot {
  margin-top: 4px;
  padding-top: 4px;
  border-top: 1px solid var(--line);
  text-align: right;
}

.pins {
  display: inline-flex;
  flex: none;
  border: 1px solid var(--line);
  border-radius: var(--radius-s);
  overflow: hidden;
}

.pins button {
  width: 32px;
  height: 22px;
  border: 0;
  border-left: 1px solid var(--line);
  background: var(--surface);
  color: var(--muted);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.pins button:first-child {
  border-left: 0;
}

.pins button.on {
  background: var(--teal);
  color: #fff;
  font-weight: 600;
}

/* 儲存格內容：一般 HTML 字串渲染，共用樣式 */
.lg-grid :deep(.ag-cell) {
  display: flex;
  flex-direction: column;
  justify-content: center;
  line-height: 20px;
}

.clickable .lg-grid :deep(.ag-row) {
  cursor: pointer;
}

.lg-grid :deep(.sub) {
  font-size: 12px;
  line-height: 16px;
  color: var(--muted);
}

.lg-grid :deep(.amt),
.lg-grid :deep(.num) {
  font-variant-numeric: tabular-nums;
}

.lg-grid :deep(.late) {
  color: var(--red);
  font-weight: 600;
}

.lg-grid :deep(.link) {
  color: var(--teal-ink, var(--teal));
  text-decoration: underline dotted;
  cursor: pointer;
}

.lg-grid :deep(.acts) {
  display: flex;
  flex-direction: row;
  gap: 6px;
}

.lg-grid :deep(.act-btn) {
  font: inherit;
  font-size: 13px;
  border: 1px solid var(--teal);
  color: var(--teal);
  background: var(--surface);
  border-radius: var(--radius-m);
  padding: 3px 9px;
  cursor: pointer;
  white-space: nowrap;
}

.lg-grid :deep(.act-btn.primary) {
  background: var(--teal);
  color: #fff;
}

.lg-grid :deep(.act-btn.danger) {
  border-color: var(--red);
  color: var(--red);
}

.lg-grid :deep(.act-btn:hover:not(:disabled)) {
  filter: brightness(0.95);
}

.lg-grid :deep(.act-btn:disabled) {
  border-color: var(--line);
  color: var(--muted);
  background: var(--surface);
  cursor: not-allowed;
}

.lg-grid :deep(.row-dim) {
  color: var(--muted);
}
</style>

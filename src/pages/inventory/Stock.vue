<script setup lang="ts">
import { computed, ref, onMounted, nextTick, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { stock, stockHolds, deals, TODAY, addDays, type StockHold } from '../../mock/data'
import { useAppStore } from '../../stores/app'
import { money } from '../../utils/format'
import ListGrid from '../../components/ListGrid.vue'
import type { ListCol } from '../../utils/listGrid'
import { esc } from '../../utils/html'
import { moneyBucket, MONEY_BUCKETS, pickFilter } from '../../utils/checkFilter'
import type { GridApi } from 'ag-grid-community'

const store = useAppStore()
/* 業務看得到數量，看不到成本 */
const q = ref('')
const showCost = computed(() => store.role !== '業務')

/* 從 SO 抽屜點批次號過來：捲到那一批並點亮（拆批後的 B-xxx-001 也算） */
const route = useRoute()
const router = useRouter()
const hl = ref<string | null>(null)
const isHl = (batch: string) => !!hl.value && (batch === hl.value || batch.startsWith(hl.value + '-'))
onMounted(async () => {
  const batch = route.query.batch as string | undefined
  if (!batch) return
  hl.value = batch
  router.replace({ query: {} })
  await nextTick()
  /* 表格畫好列之後才找得到那一批 */
  setTimeout(() => document.querySelector('.stock-grid .ag-row.hl')?.scrollIntoView({ block: 'center' }), 300)
  setTimeout(() => (hl.value = null), 2500)
})
/* 預留貨：採購核准（可縮短天數）或退回；保留中可提前釋放 */
const canHandle = computed(() => ['採購', '採購主管'].includes(store.role) && store.can('/inventory', 'edit'))
const holds = computed(() => stockHolds.filter((h) => h.status === '待核准' || h.status === '保留中').sort((a, b) => (a.status === b.status ? a.requestedAt.localeCompare(b.requestedAt) : a.status === '待核准' ? -1 : 1)))
const customerOf = (h: StockHold) => deals.find((d) => d.id === h.dealId)?.customer ?? ''
const soon = (h: StockHold) => !!h.expiresAt && h.expiresAt <= addDays(TODAY, 3)
const approveDays = ref<Record<string, number>>({})
const daysOf = (h: StockHold) => approveDays.value[h.id] ?? h.days
function approve(h: StockHold) {
  if (store.approveHold(h, daysOf(h))) ElMessage.success(`已核准，保留到 ${h.expiresAt}`)
  else ElMessage.warning('可用庫存不足，無法保留')
}
function reject(h: StockHold) {
  store.rejectHold(h, '')
  ElMessage.info('已退回')
}
function release(h: StockHold) {
  store.releaseHold(h, '採購提前釋放')
  ElMessage.info('已釋放')
}
const groups = computed(() => {
  const k = q.value.trim()
  const m = new Map<string, typeof stock>()
  stock.forEach((s) => {
    if (k && ![s.sku, s.name, s.batch].some((x) => x.includes(k))) return
    if (!m.has(s.sku)) m.set(s.sku, [])
    m.get(s.sku)!.push(s)
  })
  return [...m.entries()].map(([sku, rows]) => ({ sku, name: rows[0]!.name, rows: rows.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt)) }))
})

/* 批次列表（共用 ListGrid）：每個料號依進貨日先進先出，出庫順序在料號內編號 */
type StockRow = (typeof stock)[number] & { order: number }
const rows = computed<StockRow[]>(() => groups.value.flatMap((g) => g.rows.map((r, i) => ({ ...r, order: i + 1 }))))
type Cell = { data?: StockRow }
const qtyBucket = (n: number) => (n <= 0 ? '0' : n <= 5 ? '1–5' : n <= 20 ? '6–20' : '21 以上')
const columns: ListCol<StockRow>[] = [
  { field: 'name', headerName: '品名', pinned: 'left', cellRenderer: (p: Cell) => (p.data ? `${esc(p.data.name)}<div class="sub num">${esc(p.data.sku)}</div>` : '') },
  { field: 'batch', headerName: '單號', cellRenderer: (p: Cell) => `<span class="num">${esc(p.data?.batch)}</span>` },
  { field: 'receivedAt', headerName: '進貨日', filterBy: (r) => r.receivedAt.slice(0, 7), cellRenderer: (p: Cell) => `<span class="num">${esc(p.data?.receivedAt)}</span>` },
  { colId: 'free', headerName: '可用數量', type: 'rightAligned', valueGetter: (p) => (p.data ? p.data.qty - p.data.reserved : 0), ...pickFilter<StockRow>((r) => qtyBucket(r.qty - r.reserved), ['0', '1–5', '6–20', '21 以上']), cellRenderer: (p: Cell) => (p.data ? `<span class="num">${p.data.qty - p.data.reserved}</span>` : '') },
  { field: 'unitCost', headerName: '單位成本', type: 'rightAligned', hide: !showCost.value, ...pickFilter<StockRow>((r) => (showCost.value ? (r.unitCost < 10_000 ? '1 萬以下' : r.unitCost < 100_000 ? '1–10 萬' : '10 萬以上') : null), ['1 萬以下', '1–10 萬', '10 萬以上']), cellRenderer: (p: Cell) => (!p.data ? '' : showCost.value ? `<span class="amt">${money(p.data.unitCost)}</span>` : '—') },
  { colId: 'batchCost', headerName: '批次成本', type: 'rightAligned', hide: !showCost.value, valueGetter: (p) => (p.data && showCost.value ? p.data.qty * p.data.unitCost : 0), ...pickFilter<StockRow>((r) => (showCost.value ? moneyBucket(r.qty * r.unitCost) : null), MONEY_BUCKETS), cellRenderer: (p: Cell) => (!p.data ? '' : showCost.value ? `<span class="amt">${money(p.data.qty * p.data.unitCost)}</span>` : '—') },
  { field: 'order', headerName: '出庫順序', type: 'rightAligned', cellRenderer: (p: Cell) => `<span class="num">${p.data?.order ?? ''}</span>` },
]
const grid = ref<{ api: GridApi<StockRow> | null } | null>(null)
watch(hl, () => grid.value?.api?.redrawRows())
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>庫存查詢</h1>
      </div>
      <div class="actions">
        <el-input v-model="q" placeholder="料號、品名、批次單號" clearable style="width: 260px" />
      </div>
    </div>
    <section v-if="holds.length" class="panel sku holds">
      <div class="panel-head"><h2>預留貨</h2></div>
      <table class="plain-table">
        <thead><tr><th>狀態</th><th>料號</th><th class="num">數量</th><th>商機</th><th>申請人</th><th>天數</th><th>保留到</th><th v-if="canHandle"></th></tr></thead>
        <tbody>
          <tr v-for="h in holds" :key="h.id">
            <td><span class="tag" :class="h.status === '待核准' ? 'amber' : 'olive'">{{ h.status }}</span></td>
            <td class="id">{{ h.sku }}</td>
            <td class="num">{{ h.qty }}</td>
            <td>{{ customerOf(h) }}<div class="muted small id">{{ h.dealNo }}</div></td>
            <td>{{ h.requester }}</td>
            <td>
              <el-select v-if="canHandle && h.status === '待核准'" :model-value="daysOf(h)" size="small" style="width: 92px" @change="(v: number) => (approveDays[h.id] = v)">
                <el-option v-for="d in [7, 15, 30].filter((x) => x <= h.days)" :key="d" :value="d" :label="`${d} 天`" />
              </el-select>
              <template v-else>{{ h.days }} 天</template>
            </td>
            <td class="id"><span v-if="h.expiresAt" :class="{ warn: soon(h) }">{{ h.expiresAt }}</span><span v-else class="muted">—</span></td>
            <td v-if="canHandle" class="acts">
              <template v-if="h.status === '待核准'">
                <el-button size="small" type="primary" @click="approve(h)">核准</el-button>
                <el-button size="small" @click="reject(h)">退回</el-button>
              </template>
              <el-button v-else size="small" text @click="release(h)">釋放</el-button>
            </td>
          </tr>
        </tbody>
      </table>
    </section>
    <ListGrid :clickable="false" ref="grid" class="stock-grid" :rows="rows" :columns="columns" storage-key="stock-batches" empty-text="沒有符合的庫存" :row-class="(r: StockRow) => (isHl(r.batch) ? 'hl' : undefined)" />
  </div>
</template>

<style scoped>
.sku {
  margin-bottom: 14px;
}

.sub {
  font-weight: 400;
  font-size: 13px;
  margin-left: 10px;
}

.totals {
  display: flex;
  gap: 16px;
  font-size: 13px;
}

.warn {
  color: var(--amber);
  font-weight: 600;
}

.acts {
  white-space: nowrap;
}

.stock-grid :deep(.ag-row.hl) {
  background: color-mix(in srgb, var(--amber, #d49a1a) 14%, var(--surface));
  transition: background 0.4s;
}
</style>

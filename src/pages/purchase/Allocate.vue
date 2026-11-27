<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { useAppStore } from '../../stores/app'
import { useJump } from '../../composables/useJump'
import { orders, quotes, stock, purchaseOrders, type StockItem } from '../../mock/data'
import { warehouseShortOf } from '../../utils/execProgress'
import { money } from '../../utils/format'
import ListGrid from '../../components/ListGrid.vue'
import type { ListCol } from '../../utils/listGrid'
import { esc } from '../../utils/html'
import { pickFilter } from '../../utils/checkFilter'

/* 等貨中的訂單：還沒驗收的訂單，逐料號列需要量、已保留、在途（PO 已下單未到）、缺量 */
const store = useAppStore()
const { goSo } = useJump()
const waiting = computed(() =>
  orders
    .filter((o) => !o.acceptedAt && !o.voidedAt)
    .map((o) => {
      const q = quotes.find((x) => x.id === o.quoteId)
      const items = (q?.lines ?? [])
        .filter((l) => l.vendor !== '自有工程')
        .map((l) => {
          const held = stock.filter((s) => s.sku === l.intSku && s.reservedFor === o.soNo).reduce((s, x) => s + x.reserved, 0)
          const short = warehouseShortOf(o, l.intSku)
          const inTransit = purchaseOrders
            .filter((p) => p.soNo === o.soNo && p.status === '已下單')
            .flatMap((p) => p.lines.filter((x) => x.intSku === l.intSku && x.route !== '直送').map((x) => x.qty - (x.received ?? 0)))
            .reduce((s, n) => s + n, 0)
          return { sku: l.intSku, name: l.extName, need: l.qty, held, inTransit, short }
        })
      return { order: o, items, ready: items.every((i) => i.short === 0) }
    })
    /* 只列還要進公司倉的訂單 */
    .filter((w) => w.items.some((i) => i.short > 0 || i.held > 0)),
)

/* 可分配的批次：還有未保留數量的庫存 */
const free = computed(() => stock.filter((s) => s.qty - s.reserved > 0).sort((a, b) => a.receivedAt.localeCompare(b.receivedAt)))
const held = computed(() => stock.filter((s) => s.reserved > 0 && s.reservedFor))

/* 分配對話框 */
const assigning = ref<StockItem | null>(null)
const target = ref('')
const qty = ref(1)
const targetOptions = computed(() => {
  if (!assigning.value) return []
  const sku = assigning.value.sku
  return waiting.value
    .map((w) => ({ w, item: w.items.find((i) => i.sku === sku) }))
    .filter((x) => x.item && x.item.short > 0)
    .map((x) => ({ value: x.w.order.soNo, label: `${x.w.order.soNo} ${x.w.order.customer}（缺 ${x.item!.short}）`, short: x.item!.short }))
})
function startAssign(s: StockItem) {
  assigning.value = s
  target.value = targetOptions.value[0]?.value ?? ''
  qty.value = Math.min(s.qty - s.reserved, targetOptions.value[0]?.short ?? 1)
}
function assign() {
  const s = assigning.value
  const t = targetOptions.value.find((x) => x.value === target.value)
  if (!s || !t) return
  const freeQty = s.qty - s.reserved
  if (qty.value <= 0 || qty.value > freeQty || qty.value > t.short) {
    ElMessage.warning(`數量要在 1 到 ${Math.min(freeQty, t.short)} 之間`)
    return
  }
  if (s.reserved === 0 && qty.value === s.qty) {
    s.reserved = qty.value
    s.reservedFor = t.value
  } else {
    s.qty -= qty.value
    stock.push({ ...s, batch: `${s.batch}-${t.value.slice(-3)}`, qty: qty.value, reserved: qty.value, reservedFor: t.value })
  }
  const w = waiting.value.find((x) => x.order.soNo === t.value)
  if (w) store.logOrder(w.order, '執行', `保留批次 ${s.batch} ${qty.value} 台${w.ready ? '，料齊' : ''}`)
  ElMessage.success(`已保留 ${qty.value} 台給 ${t.value}${w?.ready ? '，料齊可出貨' : ''}`)
  assigning.value = null
}
function release(s: StockItem) {
  const so = s.reservedFor
  s.reserved = 0
  s.reservedFor = undefined
  const o = orders.find((x) => x.soNo === so)
  if (o) store.logOrder(o, '執行', `釋放批次 ${s.batch} 回公司庫存`)
  ElMessage.info(`${s.batch} 已釋放回公司庫存`)
}

/* 三張列表（共用 ListGrid）：等貨中的訂單攤平成每個料號一列 */
type WaitRow = { key: string; soNo: string; customer: string; product: string; ready: boolean; sku: string; name: string; need: number; held: number; inTransit: number; short: number }
const waitRows = computed<WaitRow[]>(() => waiting.value.flatMap((w) => w.items.map((it) => ({ key: `${w.order.id}-${it.sku}`, soNo: w.order.soNo, customer: w.order.customer, product: w.order.product, ready: w.ready, ...it }))))
const canEditAlloc = computed(() => store.can('/purchase/allocate', 'edit'))
const qtyBucket = (n: number) => (n <= 0 ? '無' : n <= 5 ? '1–5' : n <= 20 ? '6–20' : '21 以上')
const QTY_ORDER = ['無', '1–5', '6–20', '21 以上']
const numCol = <R,>(colId: string, headerName: string, get: (r: R) => number, dash = false, cls = ''): ListCol<R> => ({
  colId,
  headerName,
  type: 'rightAligned',
  valueGetter: (p) => (p.data ? get(p.data) : 0),
  ...pickFilter<R>((r) => qtyBucket(get(r)), QTY_ORDER),
  cellRenderer: (p: { data?: R }) => {
    if (!p.data) return ''
    const n = get(p.data)
    return `<span class="num${cls && n ? ` ${cls}` : ''}">${dash && !n ? '—' : n}</span>`
  },
})
const waitCols: ListCol<WaitRow>[] = [
  { field: 'soNo', headerName: 'SO', pinned: 'left', cellRenderer: (p: { data?: WaitRow }) => (p.data ? `<a class="link num" data-act="so">${esc(p.data.soNo)}</a>` : '') },
  { field: 'customer', headerName: '客戶', getQuickFilterText: (p) => `${p.data.customer} ${p.data.product}`, cellRenderer: (p: { data?: WaitRow }) => (p.data ? `${esc(p.data.customer)}<div class="sub">${esc(p.data.product)}</div>` : '') },
  { field: 'name', headerName: '料號', getQuickFilterText: (p) => `${p.data.name} ${p.data.sku}`, cellRenderer: (p: { data?: WaitRow }) => (p.data ? `${esc(p.data.name)}<div class="sub">${esc(p.data.sku)}</div>` : '') },
  numCol<WaitRow>('need', '需要', (r) => r.need),
  numCol<WaitRow>('held', '已保留', (r) => r.held),
  numCol<WaitRow>('inTransit', '在途', (r) => r.inTransit, true),
  numCol<WaitRow>('short', '缺', (r) => r.short, true, 'short'),
  { colId: 'ready', headerName: '狀態', valueGetter: (p) => (p.data?.ready ? '料齊' : '等貨'), filterBy: (r) => (r.ready ? '料齊' : '等貨'), cellRenderer: (p: { data?: WaitRow }) => (p.data ? `<span class="tag ${p.data.ready ? 'olive' : 'amber'}">${p.data.ready ? '料齊' : '等貨'}</span>` : '') },
]
const itemCol: ListCol<StockItem> = { field: 'name', headerName: '料號', pinned: 'left', getQuickFilterText: (p) => `${p.data.name} ${p.data.sku}`, cellRenderer: (p: { data?: StockItem }) => (p.data ? `${esc(p.data.name)}<div class="sub">${esc(p.data.sku)}</div>` : '') }
const freeCols: ListCol<StockItem>[] = [
  itemCol,
  { field: 'batch', headerName: '批次', cellRenderer: (p: { data?: StockItem }) => (p.data ? `<span class="num">${esc(p.data.batch)}</span>${p.data.poNo ? `<div class="sub">PO ${esc(p.data.poNo)}</div>` : ''}` : '') },
  { field: 'receivedAt', headerName: '進貨日', filterBy: (r) => r.receivedAt.slice(0, 7), cellRenderer: (p: { data?: StockItem }) => `<span class="num">${esc(p.data?.receivedAt)}</span>` },
  numCol<StockItem>('free', '可用', (r) => r.qty - r.reserved),
  { field: 'unitCost', headerName: '批次成本', type: 'rightAligned', filterBy: (r) => (r.unitCost < 10_000 ? '1 萬以下' : r.unitCost < 100_000 ? '1–10 萬' : '10 萬以上'), cellRenderer: (p: { data?: StockItem }) => (p.data ? `<span class="amt">${money(p.data.unitCost)}</span>` : '') },
  { colId: 'act', headerName: '', filter: false, sortable: false, cellRenderer: () => (canEditAlloc.value ? '<span class="acts"><button type="button" class="act-btn" data-act="assign">分配給 SO</button></span>' : '') },
]
const heldCols: ListCol<StockItem>[] = [
  itemCol,
  { field: 'batch', headerName: '批次', cellRenderer: (p: { data?: StockItem }) => `<span class="num">${esc(p.data?.batch)}</span>` },
  numCol<StockItem>('reserved', '保留', (r) => r.reserved),
  { field: 'reservedFor', headerName: '保留給', cellRenderer: (p: { data?: StockItem }) => `<span class="num">${esc(p.data?.reservedFor)}</span>` },
  { colId: 'act', headerName: '', filter: false, sortable: false, cellRenderer: () => (canEditAlloc.value ? '<span class="acts"><button type="button" class="act-btn" data-act="release">釋放回庫存</button></span>' : '') },
]
function onStockAction(act: string, s: StockItem) {
  if (act === 'assign') startAssign(s)
  else if (act === 'release') release(s)
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>PO 分配</h1>
      </div>
    </div>

    <section class="panel">
      <div class="panel-head"><h2>等貨中的訂單</h2></div>
      <ListGrid :clickable="false" :rows="waitRows" :columns="waitCols" storage-key="alloc-waiting" empty-text="目前沒有等貨中的訂單" @action="(act: string, r: WaitRow) => act === 'so' && goSo(r.soNo)" />
    </section>

    <div class="two">
      <section class="panel">
        <div class="panel-head"><h2>可分配的庫存</h2></div>
        <ListGrid :clickable="false" :rows="free" :columns="freeCols" storage-key="alloc-free" empty-text="沒有可分配的庫存" @action="onStockAction" />
      </section>
      <section class="panel">
        <div class="panel-head"><h2>已保留給 SO 的批次</h2></div>
        <ListGrid :clickable="false" :rows="held" :columns="heldCols" storage-key="alloc-held" empty-text="目前沒有保留中的批次" @action="onStockAction" />
      </section>
    </div>

    <el-dialog :model-value="!!assigning" title="分配給 SO" width="520px" @update:model-value="(v: boolean) => { if (!v) assigning = null }">
      <template v-if="assigning">
        <p class="muted small">{{ assigning.name }} · {{ assigning.batch }} · 可用 {{ assigning.qty - assigning.reserved }}</p>
        <el-form label-position="top">
          <el-form-item label="保留給">
            <el-select v-model="target" style="width: 100%" placeholder="沒有訂單需要這個料號">
              <el-option v-for="t in targetOptions" :key="t.value" :value="t.value" :label="t.label" />
            </el-select>
          </el-form-item>
          <el-form-item label="數量">
            <el-input-number v-model="qty" :min="1" :max="assigning.qty - assigning.reserved" />
          </el-form-item>
        </el-form>
        <p v-if="!targetOptions.length" class="muted small">目前沒有等貨中的訂單需要這個料號。</p>
      </template>
      <template #footer>
        <el-button @click="assigning = null">取消</el-button>
        <el-button type="primary" :disabled="!target" @click="assign">保留</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.panel {
  margin-bottom: 14px;
}

.sub {
  font-weight: 400;
  font-size: 13px;
  margin-left: 10px;
}

.two {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}

.short,
.panel :deep(.short) {
  color: var(--red);
  font-weight: 600;
}

.two > .panel {
  min-width: 0;
}

.small {
  font-size: 12px;
}

@media (max-width: 1100px) {
  .two {
    grid-template-columns: 1fr;
  }
}
</style>

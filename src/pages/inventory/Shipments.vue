<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { shipments, type Shipment } from '../../mock/data'
import { useAppStore } from '../../stores/app'
import ShipmentDetailDrawer from '../../components/ShipmentDetailDrawer.vue'
import { useJump } from '../../composables/useJump'
import ListGrid from '../../components/ListGrid.vue'
import type { ListCol } from '../../utils/listGrid'
import { esc } from '../../utils/html'

/** 出貨單一覽：點列開明細抽屜；簽收從 SO 抽屜或簽核中心的等待簽收走 */
const store = useAppStore()
const q = ref('')
const list = computed(() => {
  const mine = new Set(store.scopedOrders.map((o) => o.soNo))
  const k = q.value.trim()
  return shipments
    .filter((s) => mine.has(s.soNo))
    .filter((s) => !k || [s.shipNo, s.customer, s.soNo, ...s.lines.map((l) => l.name)].some((x) => x.includes(k)))
    .sort((a, b) => b.at.localeCompare(a.at))
})
/* 點列開明細抽屜；帶 ?ship= 進來就直接開那一張 */
const detail = ref<Shipment | null>(null)
const route = useRoute()
const router = useRouter()
const { goSo, canSo } = useJump()
onMounted(() => {
  const ship = route.query.ship as string | undefined
  if (!ship) return
  detail.value = shipments.find((x) => x.shipNo === ship) ?? null
  router.replace({ query: {} })
})

/* 列表欄位（共用 ListGrid） */
type Cell = { data?: Shipment }
const itemsText = (s: Shipment) => s.lines.map((l) => `${l.name} × ${l.qty}`).join('、')
const columns: ListCol<Shipment>[] = [
  { field: 'shipNo', headerName: '單號', pinned: 'left', cellRenderer: (p: Cell) => `<span class="num">${esc(p.data?.shipNo)}</span>` },
  { colId: 'customer', field: 'customer', headerName: '客戶 / SO', getQuickFilterText: (p) => `${p.data.customer} ${p.data.soNo}`, cellRenderer: (p: Cell) => (p.data ? `<b>${esc(p.data.customer)}</b><div class="sub">${canSo.value ? `<a class="link num" data-act="so">${esc(p.data.soNo)}</a>` : `<span class="num">${esc(p.data.soNo)}</span>`}</div>` : '') },
  { colId: 'items', headerName: '品項', valueGetter: (p) => (p.data ? itemsText(p.data) : ''), filterBy: (r) => (r.lines.length === 1 ? r.lines[0]!.name : `${r.lines.length} 項`), cellRenderer: (p: Cell) => esc(p.data ? itemsText(p.data) : '') },
  { field: 'at', headerName: '出貨日', filterBy: (r) => r.at.slice(0, 7), cellRenderer: (p: Cell) => `<span class="num">${esc(p.data?.at)}</span>` },
]
function onAction(act: string, row: Shipment) {
  if (act === 'so') goSo(row.soNo)
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>出貨單</h1>
      </div>
      <div class="actions">
        <el-input v-model="q" placeholder="單號、客戶、SO、品項" clearable style="width: 260px" />
      </div>
    </div>
    <ListGrid :rows="list" :columns="columns" storage-key="shipment-list" empty-text="沒有符合的出貨單" @row-click="(s: Shipment) => (detail = s)" @action="onAction" />
    <ShipmentDetailDrawer :shipment="detail" @close="detail = null" />
  </div>
</template>


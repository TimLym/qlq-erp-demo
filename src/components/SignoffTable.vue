<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { orders, type Shipment } from '../mock/data'
import { useAppStore } from '../stores/app'
import ShipmentDrawer from './ShipmentDrawer.vue'
import ListGrid from './ListGrid.vue'
import type { ListCol } from '../utils/listGrid'
import { esc } from '../utils/html'

/* 等待簽收：已出貨、還沒拿到客戶簽收的出貨單。簽收完成訂單進到「驗收」，這裡就消失（簽核中心的頁簽） */
const store = useAppStore()
const list = computed(() => store.waitingSignoffs)
type Row = (typeof list.value)[number]
const signing = ref<(typeof orders)[number] | null>(null)
function sign(s: Shipment) {
  const o = orders.find((x) => x.id === s.orderId)
  if (o) signing.value = o
}
function onSigned(orderId: string, method: string, file: string) {
  const o = orders.find((x) => x.id === orderId)
  if (!o) return
  if (!store.signOff(o, method, undefined, file)) return
  ElMessage.success(`${o.customer} 已簽收（${method}），訂單進到「驗收」`)
}

const ownerOf = (s: Shipment) => orders.find((o) => o.id === s.orderId)?.owner ?? '—'
const columns: ListCol<Row>[] = [
  { colId: 'type', headerName: '類型', sortable: false, filterBy: () => '出貨簽收', cellRenderer: () => '<span class="tag teal">出貨簽收</span>' },
  { colId: 'shipNo', headerName: '單號', valueGetter: (p) => p.data?.s.shipNo, filterBy: (r) => r.s.shipNo, cellRenderer: (p: { data?: Row }) => `<span class="num">${esc(p.data?.s.shipNo)}</span>` },
  { colId: 'customer', headerName: '客戶／廠商', valueGetter: (p) => p.data?.s.customer, filterBy: (r) => r.s.customer, cellRenderer: (p: { data?: Row }) => (p.data ? `<b>${esc(p.data.s.customer)}</b><div class="sub">${esc(p.data.s.soNo)}</div>` : '') },
  { colId: 'at', headerName: '日期', valueGetter: (p) => p.data?.s.at, filterBy: (r) => (r.s.at ? r.s.at.slice(0, 7) : null), cellRenderer: (p: { data?: Row }) => `<span class="num">${esc(p.data?.s.at)}</span>` },
  {
    colId: 'days',
    headerName: '已等待',
    valueGetter: (p) => p.data?.days,
    filterBy: (r) => (r.days > 14 ? '超過 14 天' : r.days > 7 ? '8–14 天' : '7 天以內'),
    cellRenderer: (p: { data?: Row }) => (p.data ? `<span class="tag ${p.data.days > 14 ? 'red' : p.data.days > 7 ? 'amber' : 'slate'}">${p.data.days} 天</span>` : ''),
  },
  { colId: 'owner', headerName: '負責業務', valueGetter: (p) => (p.data ? ownerOf(p.data.s) : ''), filterBy: (r) => ownerOf(r.s), cellRenderer: (p: { data?: Row }) => (p.data ? esc(ownerOf(p.data.s)) : '') },
  { colId: 'act', headerName: '', sortable: false, filter: false, resizable: false, cellRenderer: () => (store.role !== '採購' ? '<span class="acts"><button type="button" class="act-btn primary" data-act="sign">簽收</button></span>' : '') },
]
function onAction(act: string, row: Row) {
  if (act === 'sign') sign(row.s)
}
</script>

<template>
  <ListGrid :clickable="false" class="signoff-grid" :rows="list" :columns="columns" storage-key="approvals-signoff" empty-text="沒有等待簽收的出貨單。" @action="onAction" />
  <ShipmentDrawer :order="signing" @close="signing = null" @signed="onSigned" />
</template>

<style scoped>
</style>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { stock, quotes, purchaseOrders, transferPrices, transferChanges, requiresRegistration, type TransferChange } from '../../mock/data'
import { useAppStore } from '../../stores/app'
import { money, dateTime } from '../../utils/format'
import { evaluate } from '../../mock/routing'
import ListGrid from '../../components/ListGrid.vue'
import type { ListCol } from '../../utils/listGrid'
import { esc } from '../../utils/html'
import type { GridApi } from 'ag-grid-community'

const store = useAppStore()
const canEdit = computed(() => (store.role === '採購' || store.role === '採購主管' || store.role === '執行長') && store.can('/purchase/transfer-prices', 'edit'))

/* 料號清單：庫存、報價單、PO 出現過的對內 SKU 聯集 */
const rows = computed(() => {
  const names = new Map<string, string>()
  stock.forEach((s) => names.set(s.sku, s.name))
  quotes.forEach((q) => q.lines.forEach((l) => l.intSku && !names.has(l.intSku) && l.vendor !== '自有工程' && names.set(l.intSku, l.extName)))
  purchaseOrders.forEach((p) => p.lines.forEach((l) => !names.has(l.intSku) && names.set(l.intSku, l.extName)))
  return [...names.entries()]
    .map(([sku, name]) => {
      const batches = stock.filter((s) => s.sku === sku).sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))
      const qty = batches.reduce((n, b) => n + b.qty, 0)
      const fifo = batches.find((b) => b.qty - b.reserved > 0)?.unitCost ?? batches[0]?.unitCost
      const avg = qty ? Math.round(batches.reduce((n, b) => n + b.qty * b.unitCost, 0) / qty) : undefined
      const lastPo = purchaseOrders
        .filter((p) => p.status !== '待核准' && p.lines.some((l) => l.intSku === sku))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
      const lastPoCost = lastPo?.lines.find((l) => l.intSku === sku)?.unitCost
      const price = transferPrices[sku]
      const ref = fifo ?? lastPoCost
      const gap = price !== undefined && ref ? (price - ref) / ref : undefined
      const pending = transferChanges.find((c) => c.sku === sku && c.status === '待核准')
      const last = transferChanges.filter((c) => c.sku === sku && c.status === '已核准').sort((a, b) => b.at.localeCompare(a.at))[0]
      return { sku, name, price, fifo, avg, lastPoCost, gap, qty, pending, last }
    })
    .sort((a, b) => (a.price === undefined ? 1 : 0) - (b.price === undefined ? 1 : 0) || a.sku.localeCompare(b.sku))
})

/* 料號主檔「出貨後需工程師登錄」：勾了的料號送達客戶後進待註冊設備（照現行 Product.requiresRegistration） */
function setReg(sku: string, on: boolean) {
  if (!canEdit.value) return
  if (on) requiresRegistration[sku] = true
  else delete requiresRegistration[sku]
}

/* 提出變更 */
const editing = ref<(typeof rows.value)[number] | null>(null)
const form = ref({ price: 0, reason: '', promoUntil: '' })
function startEdit(r: (typeof rows.value)[number]) {
  editing.value = r
  form.value = { price: r.price ?? r.fifo ?? r.lastPoCost ?? 0, reason: '', promoUntil: '' }
}
function submit() {
  const r = editing.value
  if (!r) return
  if (form.value.price <= 0 || !form.value.reason.trim()) {
    ElMessage.warning('品項參考成本要大於 0，原因必填')
    return
  }
  const now = new Date()
  const id = `tp-${now.getTime()}`
  const approvalId = `a-${now.getTime()}-tp`
  const ev = evaluate('品項參考成本', { applicantId: store.currentUserId, facts: { amount: form.value.price, changePct: r.price ? (Math.abs(form.value.price - r.price) / r.price) * 100 : 0 } })
  const change: TransferChange = {
    id,
    sku: r.sku,
    name: r.name,
    from: r.price,
    to: form.value.price,
    reason: form.value.reason.trim(),
    promoUntil: form.value.promoUntil || undefined,
    requestedBy: store.currentUser.name,
    at: now.toISOString(),
    status: '待核准',
    approvalId,
  }
  transferChanges.unshift(change)
  store.approvals.unshift({
    id: approvalId,
    type: '品項參考成本',
    title: `品項參考成本：${r.name}（${r.sku}）${r.price !== undefined ? `${money(r.price)} → ` : ''}${money(form.value.price)}${form.value.promoUntil ? `，促銷至 ${form.value.promoUntil}` : ''}`,
    refNo: r.sku,
    submitterId: store.currentUserId,
    submitter: store.currentUser.name,
    submittedAt: now.toISOString(),
    amount: form.value.price,
    route: ev.route,
    steps: ev.steps,
    flags: r.price && Math.abs(form.value.price - r.price) / r.price >= 0.1 ? ['異動逾 10%'] : undefined,
    currentStep: 0,
    status: '待簽核',
    reason: change.reason,
    diff: [
      { field: '品項參考成本', before: r.price !== undefined ? money(r.price) : '（未設定）', after: money(form.value.price) },
      ...(r.fifo !== undefined ? [{ field: '目前先進先出批次成本', before: money(r.fifo), after: money(r.fifo) }] : []),
      ...(r.lastPoCost !== undefined ? [{ field: '最近 PO 成本', before: money(r.lastPoCost), after: money(r.lastPoCost) }] : []),
    ],
    history: [{ role: store.role, name: store.currentUser.name, action: '送出', at: now.toISOString() }],
  })
  store.todos.unshift({ id: `t-${now.getTime()}-tp`, kind: '簽核', title: `品項參考成本：${r.name} ${money(form.value.price)}`, refNo: r.sku, forRoles: [ev.route[0]!], forUserIds: ev.steps[0]?.candidateIds, approvalId, createdAt: now.toISOString() })
  editing.value = null
  ElMessage.success('已送財務主管核准；核准前送審的案仍用舊價，核准後新送審的案才用新價')
}
const gapClass = (g: number | undefined) => (g === undefined ? '' : Math.abs(g) >= 0.1 ? 'gap-big' : '')
const history = computed(() => [...transferChanges].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 10))

/* 列表欄位（共用 ListGrid：每欄勾選篩選、欄寬依內容、欄位顯示與固定） */
type Row = (typeof rows.value)[number]
const costBucket = (v: number | undefined) => (v === undefined ? null : v < 100_000 ? '10 萬以下' : v < 500_000 ? '10–50 萬' : '50 萬以上')
const moneyOr = (v: number | undefined) => (v !== undefined ? `<span class="amt">${money(v)}</span>` : '—')
const columns: ListCol<Row>[] = [
  { colId: 'sku', headerName: '料號', pinned: 'left', valueGetter: (p) => p.data?.name, filterBy: (r) => r.name, cellRenderer: (p: { data?: Row }) => (p.data ? `<b>${esc(p.data.name)}</b><div class="sub">${esc(p.data.sku)}</div>` : '') },
  {
    field: 'price', headerName: '品項參考成本', type: 'rightAligned',
    filterBy: (r) => (r.price === undefined ? '未設定' : r.pending ? '有待核准' : '已設定'),
    cellRenderer: (p: { data?: Row }) => (!p.data ? '' : `${p.data.price !== undefined ? `<b class="amt">${money(p.data.price)}</b>` : '<span class="tag amber">未設定</span>'}${p.data.pending ? `<div class="sub">待核准 → ${money(p.data.pending.to)}</div>` : ''}`),
  },
  { field: 'fifo', headerName: '先進先出批次成本', type: 'rightAligned', filterBy: (r) => costBucket(r.fifo), cellRenderer: (p: { data?: Row }) => moneyOr(p.data?.fifo) },
  { field: 'avg', headerName: '加權平均', type: 'rightAligned', filterBy: (r) => costBucket(r.avg), cellRenderer: (p: { data?: Row }) => moneyOr(p.data?.avg) },
  { field: 'lastPoCost', headerName: '最近 PO 成本', type: 'rightAligned', filterBy: (r) => costBucket(r.lastPoCost), cellRenderer: (p: { data?: Row }) => moneyOr(p.data?.lastPoCost) },
  {
    field: 'gap', headerName: '差異', type: 'rightAligned',
    filterBy: (r) => (r.gap === undefined ? null : Math.abs(r.gap) >= 0.1 ? '差異 10% 以上' : '差異 10% 以內'),
    cellClass: (p) => gapClass(p.data?.gap),
    cellRenderer: (p: { data?: Row }) => (!p.data || p.data.gap === undefined ? '—' : `<span class="num">${p.data.gap >= 0 ? '+' : ''}${(p.data.gap * 100).toFixed(1)}%</span>`),
  },
  { field: 'qty', headerName: '庫存', type: 'rightAligned', filterBy: (r) => (r.qty ? '有庫存' : '無庫存'), cellRenderer: (p: { data?: Row }) => `<span class="num">${p.data?.qty || '—'}</span>` },
  {
    colId: 'reg', headerName: '出貨後需工程師登錄', cellClass: 'center-cell', sortable: false,
    filterBy: (r) => (requiresRegistration[r.sku] ? '需要' : '不需要'),
    cellRenderer: (p: { data?: Row }) => (p.data ? `<input type="checkbox" class="reg-check" data-act="reg"${requiresRegistration[p.data.sku] ? ' checked' : ''}${canEdit.value ? '' : ' disabled'} aria-label="${esc(p.data.sku)} 出貨後需工程師登錄">` : ''),
  },
  {
    colId: 'last', headerName: '最後更新', valueGetter: (p) => p.data?.last?.at, filterBy: (r) => r.last?.requestedBy,
    cellRenderer: (p: { data?: Row }) => (!p.data ? '' : p.data.last ? `<span class="small">${esc(p.data.last.requestedBy)} · ${esc(dateTime(p.data.last.at))}</span><div class="sub">${esc(p.data.last.reason)}</div>` : '<span class="muted">—</span>'),
  },
  {
    colId: 'act', headerName: '', pinned: 'right', filter: false, sortable: false,
    cellRenderer: (p: { data?: Row }) => (p.data && canEdit.value ? `<button type="button" class="act-btn" data-act="edit"${p.data.pending ? ' disabled' : ''}>${p.data.price === undefined ? '設定' : '調整'}</button>` : ''),
  },
]
function onAction(act: string, row: Row, el: HTMLElement) {
  if (act === 'edit') startEdit(row)
  else if (act === 'reg') setReg(row.sku, (el as HTMLInputElement).checked)
}
const grid = ref<{ api: GridApi<Row> | null } | null>(null)
/* 切換身分（可不可以改）或勾選改變時重畫儲存格 */
watch([canEdit, () => ({ ...requiresRegistration })], () => grid.value?.api?.refreshCells({ force: true }))

type Change = (typeof history.value)[number]
const changeTag = (s: string) => (s === '已核准' ? 'olive' : s === '已退回' ? 'red' : 'amber')
const historyColumns: ListCol<Change>[] = [
  { field: 'at', headerName: '時間', filterBy: (r) => r.at.slice(0, 7), cellRenderer: (p: { data?: Change }) => `<span class="num">${esc(p.data?.at.slice(0, 10))}</span>` },
  { colId: 'sku', headerName: '料號', valueGetter: (p) => p.data?.name, filterBy: (r) => r.name, cellRenderer: (p: { data?: Change }) => (p.data ? `${esc(p.data.name)}<div class="sub">${esc(p.data.sku)}</div>` : '') },
  { field: 'from', headerName: '原價', type: 'rightAligned', filterBy: (r) => costBucket(r.from), cellRenderer: (p: { data?: Change }) => moneyOr(p.data?.from) },
  { field: 'to', headerName: '新價', type: 'rightAligned', filterBy: (r) => costBucket(r.to), cellRenderer: (p: { data?: Change }) => (p.data ? `<span class="amt">${money(p.data.to)}</span>${p.data.promoUntil ? `（促銷至 ${esc(p.data.promoUntil)}）` : ''}` : '') },
  { field: 'reason', headerName: '原因', cellRenderer: (p: { data?: Change }) => esc(p.data?.reason) },
  { field: 'requestedBy', headerName: '提出', cellRenderer: (p: { data?: Change }) => esc(p.data?.requestedBy) },
  { field: 'status', headerName: '狀態', cellRenderer: (p: { data?: Change }) => (p.data ? `<span class="tag ${changeTag(p.data.status)}">${esc(p.data.status)}</span>` : '') },
]
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>料號與品項參考成本</h1>
      </div>
    </div>

    <section class="panel">
      <ListGrid :clickable="false" ref="grid" :rows="rows" :columns="columns" storage-key="transfer-prices" empty-text="沒有料號。" @action="onAction" />
    </section>

    <section class="panel">
      <div class="panel-head"><h2>異動紀錄</h2></div>
      <ListGrid :clickable="false" :rows="history" :columns="historyColumns" storage-key="transfer-changes" empty-text="還沒有異動" />
    </section>

    <el-dialog :model-value="!!editing" :title="editing ? `${editing.price === undefined ? '設定' : '調整'}品項參考成本：${editing.name}` : ''" width="520px" @update:model-value="(v: boolean) => { if (!v) editing = null }">
      <template v-if="editing">
        <dl class="ref">
          <dt>目前品項參考成本</dt><dd class="num">{{ editing.price !== undefined ? money(editing.price) : '未設定' }}</dd>
          <dt>先進先出批次成本</dt><dd class="num">{{ editing.fifo !== undefined ? money(editing.fifo) : '—' }}</dd>
          <dt>最近 PO 成本</dt><dd class="num">{{ editing.lastPoCost !== undefined ? money(editing.lastPoCost) : '—' }}</dd>
        </dl>
        <el-form label-position="top">
          <el-form-item label="新品項參考成本" required><el-input-number v-model="form.price" :min="0" :step="1000" style="width: 100%" /></el-form-item>
          <el-form-item label="原因" required><el-input v-model="form.reason" placeholder="例：原廠 11 月牌價調整；出清 2026-03 批次" /></el-form-item>
          <el-form-item label="促銷有效期（到期自動回復）"><el-date-picker v-model="form.promoUntil" type="date" value-format="YYYY-MM-DD" style="width: 100%" /></el-form-item>
        </el-form>
      </template>
      <template #footer>
        <el-button @click="editing = null">取消</el-button>
        <el-button type="primary" @click="submit">送財務主管核准</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.panel {
  margin-bottom: 14px;
}

.panel :deep(.center-cell) {
  align-items: center;
}

.panel :deep(.reg-check) {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--teal);
  cursor: pointer;
}

.panel :deep(.reg-check:disabled) {
  cursor: not-allowed;
}

.panel :deep(.small) {
  font-size: 12px;
}

.panel :deep(.gap-big) {
  color: var(--amber);
  font-weight: 600;
}

.foot {
  margin: 10px 0 0;
}

.ref {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 16px;
  margin: 0 0 12px;
  font-size: 13px;
}

.ref dt {
  color: var(--muted);
}

.ref dd {
  margin: 0;
}

.small {
  font-size: 12px;
}
</style>

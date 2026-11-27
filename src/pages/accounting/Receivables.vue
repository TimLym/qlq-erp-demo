<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { isGuarantee, milestoneTaxes, type Milestone, type Order } from '../../mock/data'
import { useAppStore } from '../../stores/app'
import { useJump } from '../../composables/useJump'
import { useArActions } from '../../composables/useArActions'
import { money, localToday } from '../../utils/format'
import ListGrid from '../../components/ListGrid.vue'
import { month, type ListCol } from '../../utils/listGrid'
import { esc } from '../../utils/html'
import { moneyBucket } from '../../utils/checkFilter'

/*
 * 應收／開票：會計、財務主管的工作頁（執行長檢視）。
 * 資料是 SO 的請款期別，只存一份；業務在 SO「通知開票」後出現在「待開票」，
 * 開立發票、收款入帳、退回請款都在這裡做，結果回寫 SO。
 */
const store = useAppStore()
const route = useRoute()
const router = useRouter()
const { goSo, canSo } = useJump()
const canEdit = computed(() => store.can('/accounting/ar', 'edit'))
const today = localToday()

type Row = { o: Order; i: number; m: Milestone; tax: number; overdue: boolean }
const all = computed<Row[]>(() =>
  store.scopedOrders
    .filter((o) => !isGuarantee(o) && !o.voidedAt)
    .flatMap((o) => {
      const taxes = milestoneTaxes(o)
      return o.milestones.map((m, i) => ({ o, i, m, tax: taxes[i] ?? 0, overdue: m.status === '已開票' && !!m.planPayAt && m.planPayAt < today }))
    }),
)
const VIEWS = ['待開票', '已開票未收', '逾期未收', '已收款', '尚未請款'] as const
type View = (typeof VIEWS)[number]
const match = (r: Row, v: View) =>
  v === '待開票' ? r.m.status === '已申請' : v === '已開票未收' ? r.m.status === '已開票' : v === '逾期未收' ? r.overdue : v === '已收款' ? r.m.status === '已收款' : r.m.status === '待請款'
const view = ref<View>('待開票')
const soFilter = ref('')
/* 從 SO 抽屜「到應收處理」、首頁收件匣進來：?so= 只看那一張、?view= 切頁簽；已在這頁時再點也要生效 */
watch(
  () => [route.query.so, route.query.view],
  ([so, v]) => {
    if (typeof v === 'string' && (VIEWS as readonly string[]).includes(v)) view.value = v as View
    if (typeof so === 'string') {
      soFilter.value = so
      const first = all.value.find((r) => r.o.soNo === so && (r.m.status === '已申請' || r.m.status === '已開票'))
      if (first) view.value = first.m.status === '已申請' ? '待開票' : first.overdue ? '逾期未收' : '已開票未收'
    }
    if (so || v) router.replace({ query: {} })
  },
  { immediate: true },
)
const q = ref('')
const rows = computed(() =>
  all.value
    .filter((r) => match(r, view.value))
    .filter((r) => !soFilter.value || r.o.soNo === soFilter.value)
    .filter((r) => {
      const k = q.value.trim()
      return !k || [r.o.customer, r.o.soNo, r.o.owner, r.m.label, r.m.invoiceNo ?? ''].some((x) => x.includes(k))
    })
    .sort((a, b) => (view.value === '待開票' ? (a.m.requestedAt ?? '').localeCompare(b.m.requestedAt ?? '') : (a.m.planPayAt ?? '').localeCompare(b.m.planPayAt ?? ''))),
)
const mmdd = (d?: string) => (d ? d.slice(5).replace('-', '/') : '—')
const daysLate = (d?: string) => (d ? Math.max(0, Math.round((new Date(today).getTime() - new Date(d).getTime()) / 86400000)) : 0)

const ar = useArActions()
const issue = (r: Row) => ar.issue(r.o, r.i)
const paid = (r: Row) => ar.paid(r.o, r.i)
async function sendBack(r: Row) {
  const { value } = await ElMessageBox.prompt('退回原因（業務會收到通知，改好期別再重新通知開票）', `退回請款｜${r.o.soNo} 第 ${r.i + 1} 期`, { confirmButtonText: '退回', cancelButtonText: '取消', inputValidator: (v) => !!v.trim() || '請填退回原因' }).catch(() => ({ value: '' }))
  if (!value) return
  if (store.returnBilling(r.o, r.i, value)) ElMessage.success('已退回業務')
}
/* 改預計收款日：客戶付款條件變動時由會計更新，逾期判斷跟著變 */
async function editPayAt(r: Row) {
  const { value } = await ElMessageBox.prompt('預計收款日（YYYY-MM-DD）', `${r.o.soNo} 第 ${r.i + 1} 期`, { inputValue: r.m.planPayAt ?? '', confirmButtonText: '更新', cancelButtonText: '取消', inputValidator: (v) => /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) || '格式：YYYY-MM-DD' }).catch(() => ({ value: '' }))
  if (!value) return
  r.m.planPayAt = value.trim()
  ElMessage.success('預計收款日已更新')
}

/* 列表欄位（共用 ListGrid）；「通知開票／預計開票」欄名跟頁簽變，換頁簽時重建表格 */
type P = { data?: Row }
const isReq = computed(() => view.value === '待開票')
const gridKey = computed(() => `${isReq.value ? 'req' : 'plan'}-${canEdit.value ? 'e' : 'v'}`)
const LATE_BUCKETS = ['未逾期', '逾期 30 天內', '逾期 31–90 天', '逾期 90 天以上']
const lateBucket = (r: Row) => {
  if (!r.overdue) return LATE_BUCKETS[0]!
  const d = daysLate(r.m.planPayAt)
  return d <= 30 ? LATE_BUCKETS[1]! : d <= 90 ? LATE_BUCKETS[2]! : LATE_BUCKETS[3]!
}
function invoiceCell(r: Row) {
  let s = `<span class="num">${esc(r.m.invoiceNo ?? '—')}</span>`
  if (r.m.paidAt) s += `<div class="sub">收款 ${esc(mmdd(r.m.paidAt))}</div>`
  else if (r.m.status === '已開票' && r.m.collectRequestedAt) s += `<div class="small notice"${r.m.collectNote ? ` title="${esc(r.m.collectNote)}"` : ''}>業務已通知收款 ${esc(mmdd(r.m.collectRequestedAt))}${r.m.collectNote ? `：${esc(r.m.collectNote)}` : ''}</div>`
  return s
}
function actsCell(r: Row) {
  if (r.m.status === '已申請') return '<div class="acts"><button type="button" class="act-btn primary" data-act="issue">開立發票</button><button type="button" class="act-btn" data-act="sendBack">退回</button></div>'
  if (r.m.status === '已開票') return '<div class="acts"><button type="button" class="act-btn primary" data-act="paid">收款入帳</button><button type="button" class="act-btn" data-act="payAt">改收款日</button></div>'
  return ''
}
const columns = computed<ListCol<Row>[]>(() => [
  { colId: 'customer', headerName: '客戶 / SO', pinned: 'left', filterBy: (r) => r.o.customer, cellRenderer: (p: P) => (p.data ? `<b>${esc(p.data.o.customer)}</b><div class="sub">${canSo.value ? `<a class="link num" data-act="so">${esc(p.data.o.soNo)}</a>` : `<span class="num">${esc(p.data.o.soNo)}</span>`}</div>` : '') },
  { colId: 'period', headerName: '期別', filterBy: (r) => r.m.label, cellRenderer: (p: P) => (p.data ? `第 ${p.data.i + 1} 期<div class="sub">${esc(p.data.m.label)}</div>` : '') },
  { colId: 'amount', headerName: '未稅', type: 'rightAligned', filterBy: (r) => moneyBucket(r.m.amount), cellRenderer: (p: P) => (p.data ? `<span class="amt">${money(p.data.m.amount)}</span>` : '') },
  { field: 'tax', headerName: '含稅', type: 'rightAligned', filterBy: (r) => moneyBucket(r.tax), cellRenderer: (p: P) => (p.data ? `<b class="amt">${money(p.data.tax)}</b>` : '') },
  isReq.value
    ? { colId: 'requestedAt', headerName: '通知開票', filterBy: (r) => month(r.m.requestedAt), cellRenderer: (p: P) => `<span class="num">${esc(mmdd(p.data?.m.requestedAt))}</span>` }
    : { colId: 'planInvoiceAt', headerName: '預計開票', filterBy: (r) => month(r.m.planInvoiceAt), cellRenderer: (p: P) => `<span class="num">${esc(mmdd(p.data?.m.planInvoiceAt))}</span>` },
  {
    colId: 'planPayAt',
    headerName: '預計收款',
    filterBy: lateBucket,
    cellRenderer: (p: P) => (p.data ? `<span class="num${p.data.overdue ? ' over' : ''}">${esc(mmdd(p.data.m.planPayAt))}</span>${p.data.overdue ? `<div class="small over">逾期 ${daysLate(p.data.m.planPayAt)} 天</div>` : ''}` : ''),
  },
  { colId: 'invoice', headerName: '發票', filterBy: (r) => (r.m.invoiceNo ? '已開立' : '未開立'), cellRenderer: (p: P) => (p.data ? invoiceCell(p.data) : '') },
  { colId: 'owner', headerName: '業務', filterBy: (r) => r.o.owner, cellRenderer: (p: P) => esc(p.data?.o.owner) },
  ...(canEdit.value ? [{ colId: 'act', headerName: '', filter: false, sortable: false, pinned: 'right' as const, cellRenderer: (p: P) => (p.data ? actsCell(p.data) : '') }] : []),
])
function onAction(act: string, r: Row) {
  if (act === 'so') goSo(r.o.soNo)
  else if (act === 'issue') issue(r)
  else if (act === 'sendBack') sendBack(r)
  else if (act === 'paid') paid(r)
  else if (act === 'payAt') editPayAt(r)
}
/* 合計跟著欄位篩選後的列 */
const grid = ref<{ api: { forEachNodeAfterFilter: (cb: (n: { data?: Row }) => void) => void } | null } | null>(null)
const shown = ref<{ n: number; sum: number }>({ n: 0, sum: 0 })
function onFiltered() {
  let n = 0
  let sum = 0
  grid.value?.api?.forEachNodeAfterFilter((node) => {
    if (!node.data) return
    n++
    sum += node.data.tax
  })
  shown.value = { n, sum }
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>應收／開票</h1>
      </div>
      <div class="actions">
        <el-input v-model="q" placeholder="客戶、SO、業務、發票號碼" clearable style="width: 260px" />
      </div>
    </div>
    <div class="chips">
      <button v-for="v in VIEWS" :key="v" type="button" class="chip" :class="{ on: view === v }" :aria-pressed="view === v" @click="view = v">{{ v }}<span class="count">{{ all.filter((r) => match(r, v)).length }}</span></button>
      <span v-if="soFilter" class="tag slate so-filter">只看 {{ soFilter }} <a class="link" @click="soFilter = ''">清除</a></span>
    </div>
    <ListGrid :clickable="false" :key="gridKey" ref="grid" :rows="rows" :columns="columns" :storage-key="`ar-${gridKey}`" empty-text="沒有符合的期別" class="ar-grid" @action="onAction" @filtered="onFiltered" />
    <p v-if="shown.n" class="ar-foot muted">共 {{ shown.n }} 期<span class="sum">含稅合計 <b class="amt">{{ money(shown.sum) }}</b></span></p>
  </div>
</template>

<style scoped>
.ar-grid :deep(.notice) {
  color: var(--amber);
  font-weight: 600;
}

.ar-grid :deep(.small) {
  font-size: 12px;
  line-height: 16px;
}


.ar-foot {
  margin: 8px 2px 0;
  font-size: 13px;
}

.ar-foot .sum {
  margin-left: 16px;
}

.ar-foot .amt {
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}

.so-filter {
  margin-left: 8px;
}

.ar-grid :deep(.over) {
  color: var(--red);
}
</style>

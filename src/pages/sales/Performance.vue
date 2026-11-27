<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { GridApi } from 'ag-grid-community'
import { useAppStore } from '../../stores/app'
import { orders } from '../../mock/data'
import { YEAR, YEARS, BONUS_RATE, lastMonthOf, repsFor, repSummary, repsSummary, repMonths, historyFor, monthKey, monthOfSo, yearOfSo, type SalesRep, type Summary, type MonthRow } from '../../mock/performance'
import { money, pct } from '../../utils/format'
import ListGrid from '../../components/ListGrid.vue'
import type { ListCol } from '../../utils/listGrid'
import { moneyBucket, marginBucket } from '../../utils/checkFilter'
import { esc } from '../../utils/html'

/*
 * 業績與獎金：和首頁儀表板同一份資料（src/mock/performance.ts）。
 * 業績以 SO 成立月份認列，Demo 只建了幾張 SO，其餘月份是舊 ERP 轉入的接單紀錄；獎金依業務毛利 × 8%，收款後才發放。
 * 三張表用共用 ListGrid；合計列固定在表格底部（AG Grid pinnedBottomRowData），有篩選時改算篩選後的列。
 */
const store = useAppStore()
const year = ref<number>(YEAR)
const lastMonth = computed(() => lastMonthOf(year.value))
const reps = computed(() => repsFor(store.currentUserId, store.role))
const salesOnly = computed(() => store.role === '業務')
const bonusOf = (margin: number) => Math.round(margin * BONUS_RATE)
/** 達成率顏色：和首頁的卡片一致，達標綠、八成以上黃、不到八成紅 */
const rateClass = (rate: number) => (rate >= 1 ? 'ok' : rate >= 0.8 ? 'warn' : 'low')

type Grid<R> = { api: GridApi<R> | null } | null
/** 有篩選時回傳篩選後的列，沒篩選回 null */
function shownRows<R>(api: GridApi<R> | null | undefined): R[] | null {
  if (!api || !api.isAnyFilterPresent()) return null
  const list: R[] = []
  api.forEachNodeAfterFilter((n) => n.data && list.push(n.data))
  return list
}

/* 篩選用區間 */
const yearBucket = (v: number) => (v < 5_000_000 ? '500 萬以下' : v < 10_000_000 ? '500–1,000 萬' : '1,000 萬以上')
const bonusBucket = (v: number) => (v <= 0 ? '0' : v < 50_000 ? '5 萬以下' : v < 100_000 ? '5–10 萬' : '10 萬以上')
const RATE_ORDER = ['達標', '八成以上', '未達八成']
const rateBucket = (rate: number) => (rate >= 1 ? RATE_ORDER[0]! : rate >= 0.8 ? RATE_ORDER[1]! : RATE_ORDER[2]!)
const amt = (v: number) => `<span class="amt">${money(v)}</span>`

/* 依業務彙總：每人一列，多於一人時加合計列，數字和首頁的卡片一樣 */
type RepRow = { rep: SalesRep | null; s: Summary }
const byRep = computed<RepRow[]>(() => reps.value.map((r) => ({ rep: r, s: repSummary(r.id, year.value)! })))
const repGrid = ref<Grid<RepRow>>(null)
const repShown = ref<SalesRep[] | null>(null)
function onRepFiltered() {
  repShown.value = shownRows(repGrid.value?.api)?.flatMap((r) => (r.rep ? [r.rep] : [])) ?? null
}
const total = computed(() => {
  const list = repShown.value ?? reps.value
  return list.length > 1 ? repsSummary(list, year.value) : null
})
watch([total, () => repGrid.value?.api], ([t, api]) => api?.setGridOption('pinnedBottomRowData', t ? [{ rep: null, s: t }] : []), { immediate: true })
const repRate = (s: Summary) => s.ytdActual / s.yearTarget
const repColumns = computed<ListCol<RepRow>[]>(() => [
  {
    colId: 'rep', headerName: '業務', pinned: 'left', valueGetter: (p) => p.data?.rep?.name, filterBy: (r) => r.rep?.name,
    cellRenderer: (p: { data?: RepRow }) => (!p.data ? '' : p.data.rep ? `<span><b>${esc(p.data.rep.name)}</b>${p.data.rep.role === '業務主管' ? '<span class="muted small"> 主管</span>' : ''}</span>` : '<b>合計</b>'),
  },
  ...(salesOnly.value ? [] : [{ colId: 'dept', headerName: '事業部', valueGetter: (p: { data?: RepRow }) => p.data?.rep?.dept ?? '', filterBy: (r: RepRow) => r.rep?.dept } as ListCol<RepRow>]),
  {
    colId: 'month', headerName: `${year.value === YEAR ? '本月' : `${lastMonth.value} 月`}業績 / KPI`, type: 'rightAligned', valueGetter: (p) => p.data?.s.month.actual,
    filterBy: (r) => rateBucket(r.s.month.target ? r.s.month.actual / r.s.month.target : 0),
    cellRenderer: (p: { data?: RepRow }) => (p.data ? `${amt(p.data.s.month.actual)}<div class="sub">/ ${money(p.data.s.month.target)}</div>` : ''),
  },
  { colId: 'ytd', headerName: '年度業績', type: 'rightAligned', valueGetter: (p) => p.data?.s.ytdActual, filterBy: (r) => yearBucket(r.s.ytdActual), cellRenderer: (p: { data?: RepRow }) => (p.data ? amt(p.data.s.ytdActual) : '') },
  { colId: 'target', headerName: '年度 KPI', type: 'rightAligned', valueGetter: (p) => p.data?.s.yearTarget, filterBy: (r) => yearBucket(r.s.yearTarget), cellRenderer: (p: { data?: RepRow }) => (p.data ? amt(p.data.s.yearTarget) : '') },
  {
    colId: 'rate', headerName: '達成率', type: 'rightAligned', valueGetter: (p) => (p.data ? repRate(p.data.s) : null),
    filterBy: (r) => rateBucket(repRate(r.s)), cellClass: (p) => (p.data ? rateClass(repRate(p.data.s)) : ''),
    cellRenderer: (p: { data?: RepRow }) => (p.data ? `<span class="num">${pct(repRate(p.data.s), 0)}</span>` : ''),
  },
  { colId: 'margin', headerName: '業務毛利', type: 'rightAligned', valueGetter: (p) => p.data?.s.margin, filterBy: (r) => moneyBucket(r.s.margin), cellRenderer: (p: { data?: RepRow }) => (p.data ? amt(p.data.s.margin) : '') },
  {
    colId: 'marginRate', headerName: '毛利率', type: 'rightAligned', valueGetter: (p) => (p.data?.s.ytdActual ? p.data.s.margin / p.data.s.ytdActual : 0),
    filterBy: (r) => marginBucket(r.s.ytdActual ? r.s.margin / r.s.ytdActual : 0),
    cellRenderer: (p: { data?: RepRow }) => (p.data ? `<span class="num">${pct(p.data.s.ytdActual ? p.data.s.margin / p.data.s.ytdActual : 0)}</span>` : ''),
  },
  { colId: 'paid', headerName: '已發放獎金', type: 'rightAligned', cellClass: 'ok', valueGetter: (p) => p.data?.s.bonusPaid, filterBy: (r) => bonusBucket(r.s.bonusPaid), cellRenderer: (p: { data?: RepRow }) => (p.data ? amt(p.data.s.bonusPaid) : '') },
  { colId: 'pending', headerName: '待收款獎金', type: 'rightAligned', cellClass: 'muted', valueGetter: (p) => p.data?.s.bonusPending, filterBy: (r) => bonusBucket(r.s.bonusPending), cellRenderer: (p: { data?: RepRow }) => (p.data ? amt(p.data.s.bonusPending) : '') },
  { colId: 'estimate', headerName: '預估年度獎金', type: 'rightAligned', valueGetter: (p) => p.data?.s.bonusEstimate, filterBy: (r) => bonusBucket(r.s.bonusEstimate), cellRenderer: (p: { data?: RepRow }) => (p.data ? amt(p.data.s.bonusEstimate) : '') },
])

/* 逐月：選一個人（業務固定是自己），看每個月的 KPI、業績、毛利與獎金 */
const monthlyRepId = ref(reps.value[0]?.id ?? '')
watch(reps, (list) => { if (!list.some((r) => r.id === monthlyRepId.value)) monthlyRepId.value = list[0]?.id ?? '' })
const monthlyRep = computed<SalesRep | undefined>(() => reps.value.find((r) => r.id === monthlyRepId.value))
const monthly = computed<MRow[]>(() => (monthlyRep.value ? repMonths(monthlyRep.value, year.value).filter((m) => m.month <= lastMonth.value) : []))
const monthlyTotal = computed(() => (monthlyRep.value ? repSummary(monthlyRep.value.id, year.value) : null))
/** 逐月表的列：合計列帶標題與獎金（年初至今用彙總算好的獎金） */
type MRow = MonthRow & { label?: string; paid?: number; pending?: number }
const monthGrid = ref<Grid<MRow>>(null)
const monthShown = ref<MRow[] | null>(null)
function onMonthFiltered() {
  monthShown.value = shownRows(monthGrid.value?.api)
}
const monthTotalRow = computed<MRow | null>(() => {
  const t = monthlyTotal.value
  if (!t) return null
  const list = monthShown.value
  if (!list) return { label: '年初至今', month: 0, target: t.ytdTarget, actual: t.ytdActual, margin: t.margin, collectedMargin: t.collectedMargin, paid: t.bonusPaid, pending: t.bonusPending }
  const sum = (f: (m: MRow) => number) => list.reduce((n, m) => n + f(m), 0)
  return {
    label: '篩選合計', month: 0,
    target: sum((m) => m.target), actual: sum((m) => m.actual), margin: sum((m) => m.margin), collectedMargin: sum((m) => m.collectedMargin),
    paid: sum((m) => bonusOf(m.collectedMargin)), pending: sum((m) => bonusOf(m.margin - m.collectedMargin)),
  }
})
watch([monthTotalRow, () => monthGrid.value?.api], ([t, api]) => api?.setGridOption('pinnedBottomRowData', t ? [t] : []), { immediate: true })
const isNow = (m: MRow) => !m.label && year.value === YEAR && m.month === lastMonth.value
const mRate = (m: MRow) => (m.target ? m.actual / m.target : 0)
const monthColumns: ListCol<MRow>[] = [
  {
    colId: 'month', headerName: '月份', pinned: 'left', valueGetter: (p) => p.data?.month, filterBy: (r) => monthKey(r.month, year.value),
    cellRenderer: (p: { data?: MRow }) => (!p.data ? '' : p.data.label ? `<b>${esc(p.data.label)}</b>` : `<span><span class="num">${monthKey(p.data.month, year.value)}</span>${isNow(p.data) ? '<span class="tag teal now-tag">本月</span>' : ''}</span>`),
  },
  { field: 'target', headerName: 'KPI', type: 'rightAligned', filterBy: (r) => moneyBucket(r.target), cellRenderer: (p: { data?: MRow }) => (p.data ? amt(p.data.target) : '') },
  { field: 'actual', headerName: '業績', type: 'rightAligned', filterBy: (r) => moneyBucket(r.actual), cellRenderer: (p: { data?: MRow }) => (p.data ? amt(p.data.actual) : '') },
  {
    colId: 'rate', headerName: '達成率', type: 'rightAligned', valueGetter: (p) => (p.data ? mRate(p.data) : null),
    filterBy: (r) => (r.target ? rateBucket(mRate(r)) : null), cellClass: (p) => (p.data ? rateClass(mRate(p.data)) : ''),
    cellRenderer: (p: { data?: MRow }) => (p.data ? `<span class="num">${p.data.target ? pct(mRate(p.data), 0) : '—'}</span>` : ''),
  },
  { field: 'margin', headerName: '業務毛利', type: 'rightAligned', filterBy: (r) => moneyBucket(r.margin), cellRenderer: (p: { data?: MRow }) => (p.data ? amt(p.data.margin) : '') },
  { field: 'collectedMargin', headerName: '已收款毛利', type: 'rightAligned', filterBy: (r) => moneyBucket(r.collectedMargin), cellRenderer: (p: { data?: MRow }) => (p.data ? amt(p.data.collectedMargin) : '') },
  {
    colId: 'paid', headerName: '已發放獎金', type: 'rightAligned', cellClass: 'ok', valueGetter: (p) => (p.data ? (p.data.paid ?? bonusOf(p.data.collectedMargin)) : null),
    filterBy: (r) => bonusBucket(bonusOf(r.collectedMargin)), cellRenderer: (p: { data?: MRow }) => (p.data ? amt(p.data.paid ?? bonusOf(p.data.collectedMargin)) : ''),
  },
  {
    colId: 'pending', headerName: '待收款獎金', type: 'rightAligned', cellClass: 'muted', valueGetter: (p) => (p.data ? (p.data.pending ?? bonusOf(p.data.margin - p.data.collectedMargin)) : null),
    filterBy: (r) => bonusBucket(bonusOf(r.margin - r.collectedMargin)), cellRenderer: (p: { data?: MRow }) => (p.data ? amt(p.data.pending ?? bonusOf(p.data.margin - p.data.collectedMargin)) : ''),
  },
]

/* 逐案明細：系統內的 SO 一張一列；舊 ERP 轉入的接單按人、按月一列，兩種加起來才等於上面的彙總 */
const detail = computed(() => {
  const names = new Map(reps.value.map((r) => [r.name, r]))
  const ids = new Set(reps.value.map((r) => r.id))
  const soRows = orders
    .filter((o) => names.has(o.owner) && yearOfSo(o.soNo) === year.value)
    .map((o) => {
      const received = o.milestones.filter((m) => m.status === '已收款').reduce((s, m) => s + m.amount, 0)
      const margin = o.amount - o.cost
      const collected = received >= o.amount
      return { key: o.id, month: monthKey(monthOfSo(o.soNo), year.value), source: 'SO' as const, title: o.customer, sub: `${o.soNo} · ${o.product}`, owner: o.owner, amount: o.amount, margin, received, collected }
    })
  const histRows = reps.value
    .flatMap((r) => historyFor(r.id, year.value))
    .filter((e) => ids.has(e.userId))
    .map((e, i) => ({ key: `h-${i}`, month: e.month, source: '轉入' as const, title: '舊 ERP 轉入接單', sub: '該月彙總', owner: reps.value.find((r) => r.id === e.userId)?.name ?? '', amount: e.amount, margin: e.margin, received: e.collected ? e.amount : 0, collected: e.collected }))
  return [...soRows, ...histRows].sort((a, b) => b.month.localeCompare(a.month) || a.owner.localeCompare(b.owner))
})
type DRow = (typeof detail.value)[number]
const collectText = (r: DRow) => (r.collected ? '已收款' : r.received ? `部分 ${money(r.received)}` : '待收款')
const detailColumns = computed<ListCol<DRow>[]>(() => [
  { field: 'month', headerName: '月份', cellRenderer: (p: { data?: DRow }) => `<span class="num">${esc(p.data?.month)}</span>` },
  { field: 'source', headerName: '來源', cellRenderer: (p: { data?: DRow }) => (p.data ? `<span class="tag ${p.data.source === 'SO' ? 'teal' : 'slate'}">${esc(p.data.source)}</span>` : '') },
  { field: 'title', headerName: 'SO / 客戶', cellRenderer: (p: { data?: DRow }) => (p.data ? `<b>${esc(p.data.title)}</b><div class="sub">${esc(p.data.sub)}</div>` : '') },
  ...(salesOnly.value ? [] : [{ field: 'owner', headerName: '業務' } as ListCol<DRow>]),
  { field: 'amount', headerName: '金額', type: 'rightAligned', filterBy: (r) => moneyBucket(r.amount), cellRenderer: (p: { data?: DRow }) => (p.data ? amt(p.data.amount) : '') },
  {
    field: 'margin', headerName: '業務毛利', type: 'rightAligned', filterBy: (r) => marginBucket(r.amount ? r.margin / r.amount : 0),
    cellRenderer: (p: { data?: DRow }) => (p.data ? `${amt(p.data.margin)}<div class="sub">${pct(p.data.margin / p.data.amount)}</div>` : ''),
  },
  {
    colId: 'collect', headerName: '收款', valueGetter: (p) => p.data?.received, filterBy: (r) => (r.collected ? '已收款' : r.received ? '部分收款' : '待收款'),
    cellRenderer: (p: { data?: DRow }) => (p.data ? `<span class="tag ${p.data.collected ? 'olive' : p.data.received ? 'amber' : 'slate'}">${esc(collectText(p.data))}</span>` : ''),
  },
  {
    colId: 'bonus', headerName: '獎金', type: 'rightAligned', valueGetter: (p) => (p.data ? bonusOf(p.data.margin) : null),
    filterBy: (r) => (r.collected ? '已發放' : '待收款'), cellClass: (p) => (p.data?.collected ? 'ok' : 'muted'),
    cellRenderer: (p: { data?: DRow }) => (p.data ? `${amt(bonusOf(p.data.margin))}${p.data.collected ? '' : '（待收款）'}` : ''),
  },
])
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>業績與獎金</h1>
      </div>
      <div class="actions">
        <el-select v-model="year" style="width: 110px" aria-label="年度">
          <el-option v-for="y in YEARS" :key="y" :value="y" :label="`${y} 年`" />
        </el-select>
      </div>
    </div>

    <section class="panel">
      <div class="panel-head"><h2>{{ salesOnly ? '我的彙總' : '依業務彙總' }}</h2></div>
      <ListGrid :clickable="false"
        ref="repGrid"
        :key="`rep-${salesOnly}-${year}`"
        :rows="byRep"
        :columns="repColumns"
        storage-key="perf-by-rep"
        empty-text="沒有業績責任額的人員"
        :row-class="(r: RepRow) => (r.rep ? undefined : 'total-row')"
        @filtered="onRepFiltered"
      />
    </section>

    <section v-if="monthlyRep && monthlyTotal" class="panel">
      <div class="panel-head">
        <h2>{{ salesOnly ? '我的逐月' : `${monthlyRep.name} 逐月` }}</h2>
        <el-select v-if="!salesOnly" v-model="monthlyRepId" size="small" style="width: 160px" aria-label="選擇業務">
          <el-option v-for="r in reps" :key="r.id" :value="r.id" :label="`${r.name}（${r.dept}）`" />
        </el-select>
      </div>
      <ListGrid :clickable="false"
        ref="monthGrid"
        :rows="monthly"
        :columns="monthColumns"
        storage-key="perf-monthly"
        :row-class="(m: MRow) => (m.label ? 'total-row' : isNow(m) ? 'now' : undefined)"
        @filtered="onMonthFiltered"
      />
    </section>

    <section class="panel">
      <div class="panel-head"><h2>逐案明細</h2></div>
      <ListGrid :clickable="false" :key="`detail-${salesOnly}`" :rows="detail" :columns="detailColumns" storage-key="perf-detail" empty-text="這一年沒有接單" />
    </section>
  </div>
</template>

<style scoped>
.panel { margin-bottom: 14px; }
.panel-head { display: flex; justify-content: space-between; align-items: center; }
.panel :deep(.ok) { color: var(--olive); font-weight: 600; }
.panel :deep(.warn) { color: var(--amber); font-weight: 600; }
.panel :deep(.low) { color: var(--red); font-weight: 600; }
.panel :deep(.small) { font-size: 12px; }
.panel :deep(.ag-row.total-row) { background: var(--paper); font-weight: 500; }
.panel :deep(.ag-row.now) { background: var(--teal-soft); }
.panel :deep(.now-tag) { margin-left: 6px; }
</style>

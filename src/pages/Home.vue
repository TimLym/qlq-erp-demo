<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAppStore } from '../stores/app'
import { orders, type Device, type Order } from '../mock/data'
import { useTodoGroups, type TodoItem } from '../composables/useTodoGroups'
import { useArActions } from '../composables/useArActions'
import ApprovalDrawer from '../components/ApprovalDrawer.vue'
import ShipmentDrawer from '../components/ShipmentDrawer.vue'
import BillingRequestDialog from '../components/BillingRequestDialog.vue'
import CollectNoticeDialog from '../components/CollectNoticeDialog.vue'
import DeviceDrawer from '../components/DeviceDrawer.vue'
import DeviceRegisterDialog from '../components/DeviceRegisterDialog.vue'
import { YEAR, YEARS, depts, deptOf, repSummary, deptSummary, companySummary, type Dept, type Summary } from '../mock/performance'
import { ElMessage } from 'element-plus'
import { money, pct, dateTime } from '../utils/format'
import KpiBars from '../components/KpiBars.vue'
import KpiCard from '../components/KpiCard.vue'

const store = useAppStore()

/*
 * 首頁版面（由上到下）：現在的四張卡 → 待辦與公告（固定高度）→ 業績詳情（逐月圖 + 群組卡）。
 * 第一列四張卡永遠是「現在」：業務與主管是自己、執行長是全公司，今年到本月。
 * 業績詳情可以切年度（Demo 存五年）；執行長還可以切事業部。群組卡放在圖的下面：主管看自己事業部的團隊，執行長看各事業部。
 * 數字和「業務 › 業績與獎金」頁同一份（src/mock/performance.ts）。
 */
const monthLabels = Array.from({ length: 12 }, (_, i) => `${i + 1}月`)
const chartOf = (s: Summary) => ({
  actual: s.months.map((r) => (r.month <= s.lastMonth ? r.actual : null)),
  target: s.months.map((r) => r.target),
})
const ytdNote = (s: Summary) => `年初至今目標 ${money(s.ytdTarget)}，達 ${Math.round((s.ytdActual / s.ytdTarget) * 100)}%`
/** 今年叫「本月」，往年就是 12 月 */
const monthWord = (s: Summary) => (s.year === YEAR ? '本月' : ` ${s.lastMonth} 月`)

const isCeo = computed(() => store.role === '執行長')
const myDept = computed(() => deptOf(store.currentUserId))
const primary = computed<Summary | null>(() => (isCeo.value ? companySummary() : repSummary(store.currentUserId)))

const year = ref<number>(YEAR)
const scope = ref<'all' | Dept>('all')
const chartKey = ref<'me' | 'team'>('me')
/* 群組卡：主管看自己事業部的團隊；執行長看選的事業部，選全公司就每個事業部一組 */
const groups = computed(() => {
  if (store.role === '業務主管' && myDept.value) return [{ key: 'team', label: `${myDept.value}團隊`, s: deptSummary(myDept.value, year.value) }]
  if (isCeo.value) return (scope.value === 'all' ? [...depts] : [scope.value]).map((d) => ({ key: d, label: d, s: deptSummary(d, year.value) }))
  return []
})
/* 逐月圖：業務看自己；主管可切我的／團隊；執行長看選的範圍 */
const chartSummary = computed<Summary | null>(() => {
  if (isCeo.value) return scope.value === 'all' ? companySummary(year.value) : deptSummary(scope.value, year.value)
  if (chartKey.value === 'team' && groups.value[0]) return groups.value[0].s
  return repSummary(store.currentUserId, year.value)
})
/* 執行長：各事業部一列的表，事業部再多也只是多一列；點一列就把圖切到那個事業部 */
const rate = (a: number, t: number) => (t ? a / t : 0)
/* 事業部依年度達成率排序，全公司固定最後；選到的那一列移到第一列（TransitionGroup 做位移動畫） */
const deptRows = computed(() => {
  if (!isCeo.value) return []
  const rows = depts
    .map((d) => ({ key: d as string, label: d as string, s: deptSummary(d, year.value), company: false }))
    .sort((a, b) => rate(b.s.ytdActual, b.s.yearTarget) - rate(a.s.ytdActual, a.s.yearTarget))
  rows.push({ key: 'all', label: '全公司', s: companySummary(year.value), company: true })
  const i = rows.findIndex((r) => r.key === scope.value)
  if (i > 0) rows.unshift(...rows.splice(i, 1))
  return rows
})
const companyRow = computed(() => (isCeo.value ? companySummary(year.value) : null))
function pickRow(key: string) {
  scope.value = key === 'all' || scope.value === key ? 'all' : (key as Dept)
}
const rateClass = (r: number) => (r >= 1 ? 'hit' : r >= 0.8 ? 'near' : 'low')
/* 換示範身分時把選項歸零 */
watch(() => store.currentUserId, () => { year.value = YEAR; scope.value = 'all'; chartKey.value = 'me' })

/* ---------- 待辦：一類一組、一件一列（標題＋日期），點一件就在首頁打開抽屜或對話框處理 ---------- */
const route = useRoute()
const router = useRouter()
const { groups: todoGroups } = useTodoGroups()
const ar = useArActions()
const arWork = computed(() => store.can('/accounting/ar', 'edit'))
const openApproval = ref<string | null>(null)
const signing = ref<Order | null>(null)
const billing = ref<{ o: Order; i: number } | null>(null)
const collecting = ref<Order | null>(null)
const devOpen = ref<Device | null>(null)
const devReg = ref<Device | null>(null)
function act(x: TodoItem) {
  const a = x.act
  if (a.type === 'approval') openApproval.value = a.id
  else if (a.type === 'ship') signing.value = orders.find((o) => o.id === a.s.orderId) ?? null
  else if (a.type === 'bill') arWork.value ? ar.issue(a.o, a.i) : (billing.value = { o: a.o, i: a.i })
  else if (a.type === 'collect') arWork.value ? ar.paid(a.o, a.i) : (collecting.value = a.o)
  else if (a.type === 'license') devOpen.value = a.d
  else if (a.type === 'reg') devReg.value = a.d
  else router.push(a.to)
}
function onSigned(orderId: string, method: string, file: string) {
  const o = orders.find((x) => x.id === orderId)
  if (!o) return
  if (!store.signOff(o, method, undefined, file)) return
  ElMessage.success(`${o.customer} 已簽收（${method}）`)
}
/* 鈴鐺「待辦」點一件：帶 ?todo= 回首頁，直接打開那一件 */
watch(
  () => route.query.todo,
  (k) => {
    if (typeof k !== 'string') return
    const x = todoGroups.value.flatMap((g) => g.items).find((i) => i.key === k)
    router.replace({ query: {} })
    if (x) act(x)
  },
  { immediate: true },
)

const expandedAnn = ref<string | null>(null)
</script>

<template>
  <div class="page home">
    <div class="page-head">
      <div>
        <h1>{{ store.currentUser.name }}，早安</h1>
      </div>
    </div>

    <div v-if="primary" class="cards four">
      <KpiCard :label="isCeo ? '公司本月業績' : '本月業績'" :value="primary.month.actual" :target="primary.month.target" target-label="本月 KPI" />
      <KpiCard :label="isCeo ? '公司年度業績' : '年度業績'" :value="primary.ytdActual" :target="primary.yearTarget" target-label="年度 KPI" :sub="ytdNote(primary)" />
      <KpiCard label="已發放獎金" :value="primary.bonusPaid" />
      <KpiCard label="預估年度獎金" :value="primary.bonusEstimate" />
    </div>

    <!-- 待辦收件匣與公告並排，高度固定，公告多了在面板內捲 -->
    <div class="bottom">
      <section class="panel inbox-panel">
        <div class="panel-head"><h2>待辦</h2></div>
        <div class="todo">
          <div v-for="g in todoGroups" :key="g.key" class="t-group">
            <h3 class="t-head">{{ g.label }}</h3>
            <button v-for="x in g.items" :key="x.key" type="button" class="t-row" @click="act(x)">
              <span class="t-title">{{ x.title }}</span>
              <span class="t-at num" :class="{ late: x.late }">{{ x.at }}</span>
            </button>
            <p v-if="!g.items.length" class="t-empty muted">目前沒有</p>
          </div>
        </div>
      </section>

      <section class="panel ann-panel">
        <div class="panel-head">
          <h2>公司公告</h2>
        </div>
        <ul class="anns">
          <li v-for="a in store.myAnnouncements" :key="a.id">
            <div class="ann-row">
              <button type="button" class="ann-title" @click="expandedAnn = expandedAnn === a.id ? null : a.id">
                <span v-if="a.pinned" class="tag amber">置頂</span>
                <span class="ann-text">{{ a.title }}</span>
              </button>
              <span class="ann-meta muted small">{{ a.author }} · {{ dateTime(a.at) }}</span>
            </div>
            <div v-if="expandedAnn === a.id" class="ann-body">
              <p>{{ a.body }}</p>
            </div>
          </li>
          <li v-if="!store.myAnnouncements.length" class="muted small">目前沒有公告。</li>
        </ul>
      </section>
    </div>

    <!-- 業績詳情：年度（執行長加事業部）在面板標題列，逐月圖在上，群組卡在圖下面 -->
    <section v-if="primary && chartSummary" class="panel detail">
      <div class="panel-head">
        <h2>業績詳情</h2>
        <div class="tools">
          <el-radio-group v-if="!isCeo && groups.length" v-model="chartKey" size="small">
            <el-radio-button value="me">我的</el-radio-button>
            <el-radio-button value="team">團隊</el-radio-button>
          </el-radio-group>
          <el-select v-if="isCeo" v-model="scope" size="small" style="width: 130px" aria-label="事業部">
            <el-option value="all" label="全公司" />
            <el-option v-for="d in depts" :key="d" :value="d" :label="d" />
          </el-select>
          <el-select v-model="year" size="small" style="width: 100px" aria-label="年度">
            <el-option v-for="y in YEARS" :key="y" :value="y" :label="`${y} 年`" />
          </el-select>
        </div>
      </div>
      <div class="panel-body chart-body">
        <KpiBars :categories="monthLabels" v-bind="chartOf(chartSummary)" :highlight="chartSummary.year === YEAR ? chartSummary.lastMonth - 1 : -1" show-rate :height="250" />
      </div>
      <div v-if="!isCeo && groups.length" class="group-cards two">
        <template v-for="g in groups" :key="g.key">
          <KpiCard :label="`${g.label}${monthWord(g.s)}業績`" :value="g.s.month.actual" :target="g.s.month.target" :target-label="`${monthWord(g.s).trim()} KPI`" />
          <KpiCard :label="`${g.label}年度業績`" :value="g.s.ytdActual" :target="g.s.yearTarget" target-label="年度 KPI" :sub="ytdNote(g.s)" />
        </template>
      </div>
      <table v-if="isCeo && companyRow" class="plain-table dept-table">
        <thead>
          <tr><th>事業部</th><th class="num">{{ monthWord(companyRow).trim() }}業績</th><th class="num">{{ monthWord(companyRow).trim() }} KPI</th><th class="bar">達成率</th><th class="num">年度業績</th><th class="num">年度 KPI</th><th class="bar">達成率</th></tr>
        </thead>
        <TransitionGroup tag="tbody" name="rows">
          <tr v-for="r in deptRows" :key="r.key" class="dept-row" :class="{ on: scope === r.key, company: r.company }" @click="pickRow(r.key)">
            <td><b>{{ r.label }}</b></td>
            <td class="num">{{ money(r.s.month.actual) }}</td>
            <td class="num muted">{{ money(r.s.month.target) }}</td>
            <td class="bar"><span class="track" :class="rateClass(rate(r.s.month.actual, r.s.month.target))"><i :style="{ width: `${Math.min(rate(r.s.month.actual, r.s.month.target), 1) * 100}%` }"></i></span><span class="pct num" :class="rateClass(rate(r.s.month.actual, r.s.month.target))">{{ pct(rate(r.s.month.actual, r.s.month.target), 0) }}</span></td>
            <td class="num">{{ money(r.s.ytdActual) }}</td>
            <td class="num muted">{{ money(r.s.yearTarget) }}</td>
            <td class="bar"><span class="track" :class="rateClass(rate(r.s.ytdActual, r.s.yearTarget))"><i :style="{ width: `${Math.min(rate(r.s.ytdActual, r.s.yearTarget), 1) * 100}%` }"></i></span><span class="pct num" :class="rateClass(rate(r.s.ytdActual, r.s.yearTarget))">{{ pct(rate(r.s.ytdActual, r.s.yearTarget), 0) }}</span></td>
          </tr>
        </TransitionGroup>
      </table>
    </section>

    <ApprovalDrawer :approval-id="openApproval" @close="openApproval = null" @open-deal="(id) => router.push(`/sales/pipeline?deal=${id}`)" />
    <ShipmentDrawer :order="signing" @close="signing = null" @signed="onSigned" />
    <BillingRequestDialog :order="billing?.o ?? null" :index="billing?.i" @close="billing = null" />
    <CollectNoticeDialog :order="collecting" @close="collecting = null" />
    <DeviceDrawer :device="devOpen" @close="devOpen = null" />
    <DeviceRegisterDialog :device="devReg" @close="devReg = null" />
  </div>
</template>

<style scoped>
.cards {
  display: grid;
  gap: 12px;
  margin-bottom: 14px;
}

.cards.four {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

/* ---------- 待辦與公告：固定高度，不往下長 ---------- */
.bottom {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 14px;
  margin-bottom: 14px;
}

.bottom .panel {
  display: flex;
  flex-direction: column;
  height: 340px;
  margin: 0;
  min-height: 0;
}

.bottom .panel-head {
  flex: none;
  padding: 10px 16px;
}

.todo {
  /* 待辦多於面板高度時在面板內捲動，不壓到下面的業績詳情 */
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 2px 8px 8px;
}

.t-group {
  padding: 6px 0;
}

.t-group + .t-group {
  border-top: 1px solid var(--line);
}

.t-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  padding: 4px 8px;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}

.t-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  height: 32px;
  padding: 0 8px 0 20px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--ink);
  font: inherit;
  font-size: 14px;
  text-align: left;
  cursor: pointer;
}

.t-row:hover,
.t-row:focus-visible {
  background: var(--paper);
}

.t-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.t-at {
  flex: none;
  font-size: 13px;
  color: var(--muted);
}

.t-at.late {
  color: var(--red);
  font-weight: 600;
}

.t-empty {
  margin: 0;
  padding: 4px 8px 4px 20px;
  font-size: 13px;
}

.anns {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  list-style: none;
  margin: 0;
  padding: 0 16px 6px;
}

.anns li {
  padding: 9px 0;
  border-bottom: 1px solid var(--line);
}

.anns li:last-child {
  border-bottom: none;
}

.ann-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.ann-title {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
  padding: 0;
  border: none;
  background: none;
  color: var(--ink);
  font: inherit;
  font-size: 14px;
  text-align: left;
  cursor: pointer;
}

.ann-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ann-meta {
  white-space: nowrap;
}

.ann-body {
  margin-top: 8px;
  font-size: 13px;
}

.ann-body p {
  margin: 0;
  white-space: pre-line;
}

/* ---------- 業績詳情 ---------- */
.detail {
  margin: 0;
}

.detail .panel-head {
  padding: 10px 16px;
}

.sub {
  font-weight: 400;
  font-size: 12px;
  margin-left: 10px;
}

.tools {
  display: flex;
  align-items: center;
  gap: 8px;
}

.chart-body {
  padding: 8px 12px 6px;
}

.group-cards {
  display: grid;
  gap: 12px;
  padding: 12px 16px 16px;
  border-top: 1px solid var(--line);
  background: var(--paper);
  border-radius: 0 0 var(--radius-m) var(--radius-m);
}

.group-cards.two {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.dept-table {
  border-top: 1px solid var(--line);
}

.dept-table th.bar,
.dept-table td.bar {
  width: 180px;
}

.dept-row {
  cursor: pointer;
}

.dept-row:hover td {
  background: var(--paper);
}

.dept-row.on td {
  background: var(--teal-soft);
}

.dept-row.on td:first-child {
  box-shadow: inset 3px 0 0 var(--teal);
}

.dept-row.company td {
  font-weight: 600;
}

.rows-move {
  transition: transform 0.4s ease;
}

.bar {
  white-space: nowrap;
}

.track {
  display: inline-block;
  vertical-align: middle;
  width: 110px;
  height: 6px;
  margin-right: 8px;
  border-radius: 3px;
  background: var(--surface-2);
  overflow: hidden;
}

.track i {
  display: block;
  height: 100%;
  border-radius: 3px;
  background: var(--amber);
}

.track.hit i {
  background: var(--teal);
}

.pct {
  display: inline-block;
  vertical-align: middle;
  min-width: 36px;
  font-weight: 700;
  color: var(--amber);
}

.pct.hit {
  color: var(--teal-ink, var(--teal));
}

.pct.low {
  color: var(--red);
}

.small {
  font-size: 12px;
}

@media (max-width: 1100px) {
  .cards.four {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .bottom {
    grid-template-columns: 1fr;
  }
}
</style>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAppStore } from '../../stores/app'
import { dateTime } from '../../utils/format'
import ApprovalDrawer from '../../components/ApprovalDrawer.vue'
import DealDrawer from '../../components/DealDrawer.vue'
import SignoffTable from '../../components/SignoffTable.vue'
import AttachmentsBrowser from '../../components/AttachmentsBrowser.vue'
import ListGrid from '../../components/ListGrid.vue'
import { month, type ListCol } from '../../utils/listGrid'
import { esc } from '../../utils/html'
import type { Approval } from '../../mock/data'

const route = useRoute()
const router = useRouter()
const store = useAppStore()

const tab = ref<string>((route.meta.tab as string) ?? 'pending')
watch(() => route.meta.tab, (t) => (tab.value = (t as string) ?? 'pending'))
function onTab(name: string | number) {
  const map: Record<string, string> = { pending: '/approvals', mine: '/approvals/mine', history: '/approvals/history', signoff: '/approvals/signoff', files: '/approvals/files' }
  router.push(map[String(name)])
}

const openApproval = ref<string | null>((route.query.open as string | undefined) ?? null)
if (route.query.open) router.replace({ query: {} })
const openDeal = ref<string | null>(null)
/* 等待簽收的數量跟首頁、導覽列同一個算法 */
const signoffCount = computed(() => store.waitingSignoffs.length)

/* 類型篩選只對前三個簽核頁簽有意義 */
const typeFilter = ref<string>('')
const filterable = computed(() => ['pending', 'mine', 'history'].includes(tab.value))
function filterType(list: Approval[]) {
  return typeFilter.value ? list.filter((a) => a.type === typeFilter.value) : list
}
const pending = computed(() => filterType(store.pendingForMe))
const returned = computed(() => filterType(store.returnedToMe))
const pendingCount = computed(() => store.pendingForMe.length + store.returnedToMe.length)
const mine = computed(() => filterType(store.waitingOnOthers).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)))
type HistoryRow = { a: Approval; h: Approval['history'][number] }
const history = computed<HistoryRow[]>(() =>
  filterType(store.approvals)
    .flatMap((a) => a.history.map((h) => ({ a, h })))
    .sort((x, y) => y.h.at.localeCompare(x.h.at)),
)

const typeTag: Record<string, string> = { 上單: 'teal', PO: 'slate', 預付: 'amber', 供應商建檔: 'olive', 品項參考成本: 'slate', 申請: 'slate' }
const statusTag: Record<string, string> = { 待簽核: 'amber', 已核准: 'olive', 已退回: 'red', 已收回: 'slate', 已取消: 'slate' }

/* 列表（共用 ListGrid）：被退回的列排在我待簽核最上面 */
type PendingRow = { a: Approval; ret: boolean }
const pendingRows = computed<PendingRow[]>(() => [...returned.value.map((a) => ({ a, ret: true })), ...pending.value.map((a) => ({ a, ret: false }))])

const typeName = (t: string) => (t === '申請' ? '行政申請' : t)
const typeHtml = (a: Approval) => `<span class="tag ${typeTag[a.type] ?? ''}">${esc(a.type)}</span>`
/* 簽核進度：和 ApprovalRoute 同一套畫法（HTML 字串版） */
function routeHtml(a: Approval) {
  const stopped = a.status === '已退回' || a.status === '已收回' || a.status === '已取消'
  const items = a.route.map((r, i) => {
    const cls = [
      i < a.currentStep && !stopped ? 'done' : '',
      i === a.currentStep && a.status === '待簽核' ? 'now' : '',
      i === a.currentStep && (a.status === '已退回' || a.status === '已取消') ? 'rejected' : '',
      i === a.currentStep && a.status === '已收回' ? 'recalled' : '',
    ]
      .filter(Boolean)
      .join(' ')
    return `<li class="${cls}"><span class="step">${esc(r)}</span>${i < a.route.length - 1 ? '<span class="arrow" aria-hidden="true"></span>' : ''}</li>`
  })
  return `<ol class="route">${items.join('')}</ol>`
}
/* 簽核進度的篩選值：停在哪一關，或最後狀態 */
const progressOf = (a: Approval) => (a.status === '待簽核' ? `待${a.route[a.currentStep] ?? ''}` : a.status)
const timeHtml = (iso: string) => `<span class="muted num">${esc(dateTime(iso))}</span>`

function pendingTitle(r: PendingRow) {
  const { a, ret } = r
  if (ret) {
    const n = store.returnNote(a)
    return `<div class="title">${esc(a.title)}<span class="tag red">被退回</span></div><div class="sub"><span class="num">${esc(a.refNo)}</span> · ${esc(n?.name)}：${esc(n?.note)}</div>`
  }
  const tags =
    (a.postHoc ? '<span class="tag red">事後追認</span>' : '') +
    (a.flags ?? []).map((f) => `<span class="tag amber">${esc(f)}</span>`).join('') +
    (a.diff && a.type === '上單' ? '<span class="tag amber">重審</span>' : '') +
    (a.diff && a.type === 'PO' ? '<span class="tag red">成本異動</span>' : '')
  return `<div class="title">${esc(a.title)}${tags}</div><div class="sub"><span class="num">${esc(a.refNo)}</span> · ${esc(a.submitter)}</div>`
}
/* 標題欄的篩選值：被退回／事後追認／重審／成本異動／審核標示，都沒有就是一般 */
function pendingMark(r: PendingRow) {
  const a = r.a
  if (r.ret) return '被退回'
  if (a.postHoc) return '事後追認'
  if (a.diff && a.type === '上單') return '重審'
  if (a.diff && a.type === 'PO') return '成本異動'
  if (a.flags?.length) return a.flags.join('、')
  return '一般'
}

const pendingCols: ListCol<PendingRow>[] = [
  { colId: 'type', headerName: '類型', valueGetter: (p) => p.data?.a.type, filterBy: (r) => typeName(r.a.type), cellRenderer: (p: { data?: PendingRow }) => (p.data ? typeHtml(p.data.a) : '') },
  { colId: 'title', headerName: '標題', valueGetter: (p) => p.data?.a.title, filterBy: pendingMark, cellRenderer: (p: { data?: PendingRow }) => (p.data ? pendingTitle(p.data) : '') },
  { colId: 'at', headerName: '送出時間', valueGetter: (p) => p.data?.a.submittedAt, filterBy: (r) => month(r.a.submittedAt), cellRenderer: (p: { data?: PendingRow }) => (p.data ? timeHtml(p.data.a.submittedAt) : '') },
  { colId: 'route', headerName: '簽核進度', sortable: false, filterBy: (r) => progressOf(r.a), cellRenderer: (p: { data?: PendingRow }) => (p.data ? routeHtml(p.data.a) : '') },
]

const mineCols: ListCol<Approval>[] = [
  { field: 'type', headerName: '類型', filterBy: (a) => typeName(a.type), cellRenderer: (p: { data?: Approval }) => (p.data ? typeHtml(p.data) : '') },
  { field: 'title', headerName: '標題', cellRenderer: (p: { data?: Approval }) => (p.data ? `<div class="title">${esc(p.data.title)}</div><div class="sub num">${esc(p.data.refNo)}</div>` : '') },
  { field: 'submittedAt', headerName: '送出時間', filterBy: (a) => month(a.submittedAt), cellRenderer: (p: { data?: Approval }) => (p.data ? timeHtml(p.data.submittedAt) : '') },
  {
    colId: 'route',
    headerName: '簽核進度',
    sortable: false,
    filterBy: progressOf,
    cellRenderer: (p: { data?: Approval }) => (p.data ? `<div class="progress">${routeHtml(p.data)}${p.data.status !== '待簽核' ? `<span class="tag ${statusTag[p.data.status] ?? ''}">${esc(p.data.status)}</span>` : ''}</div>` : ''),
  },
]

function actionHtml(x: string) {
  const cls = x === '退回' || x === '收回' || x === '取消' ? ' reject' : x === '駁回' ? ' back' : ''
  return `<span class="action${cls}">${esc(x)}</span>`
}
const historyCols: ListCol<HistoryRow>[] = [
  { colId: 'at', headerName: '時間', valueGetter: (p) => p.data?.h.at, filterBy: (r) => month(r.h.at), cellRenderer: (p: { data?: HistoryRow }) => (p.data ? timeHtml(p.data.h.at) : '') },
  { colId: 'action', headerName: '動作', valueGetter: (p) => p.data?.h.action, filterBy: (r) => r.h.action, cellRenderer: (p: { data?: HistoryRow }) => (p.data ? actionHtml(p.data.h.action) : '') },
  { colId: 'name', headerName: '人員', valueGetter: (p) => p.data?.h.name, filterBy: (r) => r.h.name, cellRenderer: (p: { data?: HistoryRow }) => (p.data ? `<span>${esc(p.data.h.name)}<span class="muted">（${esc(p.data.h.role)}）</span></span>` : '') },
  { colId: 'doc', headerName: '單據', valueGetter: (p) => p.data?.a.title, filterBy: (r) => typeName(r.a.type), cellRenderer: (p: { data?: HistoryRow }) => (p.data ? `<span>${typeHtml(p.data.a)} ${esc(p.data.a.title)}</span>` : '') },
  { colId: 'note', headerName: '備註', valueGetter: (p) => p.data?.h.note ?? '', filterBy: (r) => r.h.note || null, cellRenderer: (p: { data?: HistoryRow }) => `<span class="muted">${esc(p.data?.h.note ?? '')}</span>` },
]
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>簽核中心</h1>
      </div>
      <div v-if="filterable" class="actions">
        <el-select v-model="typeFilter" clearable placeholder="全部類型" style="width: 150px">
          <el-option value="上單" label="上單" />
          <el-option value="PO" label="PO" />
          <el-option value="預付" label="預付" />
          <el-option value="供應商建檔" label="供應商建檔" />
          <el-option value="品項參考成本" label="品項參考成本" />
          <el-option value="申請" label="行政申請" />
        </el-select>
      </div>
    </div>

    <el-tabs v-model="tab" @tab-change="onTab">
      <el-tab-pane name="pending">
        <template #label>我待簽核<span v-if="pendingCount" class="count tab-count">{{ pendingCount }}</span></template>
        <ListGrid v-if="tab === 'pending'" class="approval-grid" :rows="pendingRows" :columns="pendingCols" storage-key="approvals-pending" empty-text="目前沒有等你簽核的單據。" @row-click="(r: PendingRow) => (openApproval = r.a.id)" />
      </el-tab-pane>

      <el-tab-pane name="mine">
        <template #label>等待他人<span v-if="store.waitingOnOthers.length" class="count tab-count">{{ store.waitingOnOthers.length }}</span></template>
        <ListGrid v-if="tab === 'mine'" class="approval-grid" :rows="mine" :columns="mineCols" storage-key="approvals-mine" empty-text="目前沒有等別人簽核的單據。" @row-click="(a: Approval) => (openApproval = a.id)" />
      </el-tab-pane>

      <el-tab-pane name="history" label="簽核歷程">
        <ListGrid v-if="tab === 'history'" class="approval-grid" :rows="history" :columns="historyCols" storage-key="approvals-history" empty-text="目前沒有簽核紀錄。" @row-click="(r: HistoryRow) => (openApproval = r.a.id)" />
      </el-tab-pane>

      <el-tab-pane name="signoff">
        <template #label>等待簽收<span v-if="signoffCount" class="count tab-count">{{ signoffCount }}</span></template>
        <SignoffTable v-if="tab === 'signoff'" />
      </el-tab-pane>

      <el-tab-pane name="files" label="附件總覽">
        <AttachmentsBrowser v-if="tab === 'files'" />
      </el-tab-pane>
    </el-tabs>

    <ApprovalDrawer :approval-id="openApproval" @close="openApproval = null" @open-deal="(id) => { openApproval = null; openDeal = id }" />
    <DealDrawer :deal-id="openDeal" @close="openDeal = null" />
  </div>
</template>

<style scoped>
.tab-count {
  margin-left: 6px;
}

/* 儲存格內容（ListGrid 以 HTML 字串渲染） */
.approval-grid :deep(.title) {
  display: flex;
  gap: 6px;
  align-items: center;
  white-space: nowrap;
}

.approval-grid :deep(.progress) {
  display: flex;
  align-items: center;
  gap: 8px;
}

/* 簽核進度：和 ApprovalRoute 同一組樣式 */
.approval-grid :deep(.route) {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  align-items: center;
}

.approval-grid :deep(.route li) {
  display: flex;
  align-items: center;
}

.approval-grid :deep(.route .step) {
  display: inline-block;
  padding: 2px 9px;
  border-radius: 3px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--muted);
  font-size: 13px;
  line-height: 18px;
  white-space: nowrap;
}

.approval-grid :deep(.route li.done .step) {
  border-color: var(--teal);
  background: var(--teal-soft);
  color: var(--teal-ink);
}

.approval-grid :deep(.route li.now .step) {
  border-color: var(--amber);
  background: var(--amber-soft);
  color: var(--amber);
  font-weight: 500;
}

.approval-grid :deep(.route li.rejected .step) {
  border-color: var(--red);
  background: var(--red-soft);
  color: var(--red);
}

.approval-grid :deep(.route li.recalled .step) {
  border-style: dashed;
  color: var(--muted);
}

.approval-grid :deep(.route .arrow) {
  width: 14px;
  height: 1px;
  background: var(--line-strong);
  margin: 0 3px;
}

.approval-grid :deep(.action) {
  font-weight: 500;
  color: var(--teal-ink);
}

.approval-grid :deep(.action.reject) {
  color: var(--red);
}

.approval-grid :deep(.action.back) {
  color: var(--amber);
}
</style>

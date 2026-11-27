<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { orders, engGroups, isOrderClosed, devices, REG_CHASE_DAYS, type Deal, type EngRequest, type Device, type Order } from '../../mock/data'
import DeviceRegisterDialog from '../../components/DeviceRegisterDialog.vue'
import { useAppStore } from '../../stores/app'
import { useJump } from '../../composables/useJump'
import EngSupportCard from '../../components/EngSupportCard.vue'
import ListGrid from '../../components/ListGrid.vue'
import type { ListCol } from '../../utils/listGrid'
import { esc } from '../../utils/html'
import { deployTickets } from '../../utils/execProgress'
import { localToday } from '../../utils/format'

/*
 * 工程服務：工程主管、工程師的工作頁（執行長檢視）。
 * 一列一張服務單（案件的待登錄設備也各一列）；「案件」欄是商機階段或已成立 SO 的同一個案件，點列開案件抽屜。
 * 待登錄設備、待結案是案件的狀態；派工、回報、登錄、結案都在案件抽屜裡做。
 * 服務單存在商機上、起算與結案存在 SO 上（同一份資料），商機與 SO 抽屜裡做的也會同步。
 */
const store = useAppStore()
const route = useRoute()
const router = useRouter()
const { goSo, goDealNo, canSo, canDeal } = useJump()
const canEdit = computed(() => store.can('/engineering/services', 'edit'))

/* 工程師只看派給自己的服務單；組長另看派給本組的（由組長再派人）；工程主管、執行長看全部 */
const mine = (t: EngRequest) => store.canSeeTicket(t)
const DONE = ['已完成', '已取消']
type Case = { d: Deal; o?: Order; tickets: EngRequest[]; all: EngRequest[]; pendingReg: Device[]; toClose: boolean; closed: boolean }
const cases = computed<Case[]>(() =>
  store.scopedDeals
    .map((d) => {
      const all = d.engRequests ?? []
      const tickets = all.filter(mine)
      const o = orders.find((x) => x.dealId === d.id && !x.voidedAt)
      return {
        d,
        o,
        tickets,
        all,
        pendingReg: o ? devices.filter((x) => x.orderId === o.id && !x.registeredAt) : [],
        toClose: !!o && !o.engClosedAt && deployTickets(o).length > 0 && deployTickets(o).every((t) => DONE.includes(t.status)),
        closed: !!o?.engClosedAt,
      }
    })
    .filter((c) => c.tickets.length > 0),
)
const VIEWS = ['待派工', '待接受', '進行中', '待登錄', '待結案', '已結案', '全部'] as const
type View = (typeof VIEWS)[number]
/* 表格的列：服務單一列，待登錄設備一列；頁簽篩的是列（待派工、待接受、進行中看服務單狀態，待登錄看設備，待結案、已結案看案件） */
type Line = { key: string; c: Case; t?: EngRequest; x?: Device }
const lines = computed<Line[]>(() => cases.value.flatMap((c) => [...c.tickets.map((t) => ({ key: t.id, c, t })), ...c.pendingReg.map((x) => ({ key: `dev-${x.id}`, c, x }))]))
const lineMatch = (l: Line, v: View) =>
  v === '全部'
    ? true
    : v === '待登錄'
      ? !!l.x
      : v === '待結案'
        ? !!l.t && l.c.toClose
        : v === '已結案'
          ? !!l.t && l.c.closed
          : !!l.t && l.t.status === (v === '進行中' ? '已派工' : v)
const count = (v: View) => lines.value.filter((l) => lineMatch(l, v)).length
const view = ref<View>(store.role === '工程師' ? (count('待接受') ? '待接受' : '進行中') : '待派工')
const q = ref('')
const activeUrgent = (l: Line) => !!l.t?.urgent && !DONE.includes(l.t.status)
const isDone = (l: Line) => !!l.t && DONE.includes(l.t.status)
const dueOf = (l: Line) => l.t?.dueDate ?? l.x?.deliveredAt ?? ''
const rows = computed(() =>
  lines.value
    .filter((l) => lineMatch(l, view.value))
    .filter((l) => {
      const k = q.value.trim()
      return !k || [l.c.d.customer, l.c.d.dealNo, l.c.o?.soNo ?? '', l.t ? `${l.t.requestNo} ${l.t.title}` : (l.x?.name ?? '')].some((x) => x.includes(k))
    })
    .sort((a, b) => Number(activeUrgent(b)) - Number(activeUrgent(a)) || Number(isDone(a)) - Number(isDone(b)) || dueOf(a).localeCompare(dueOf(b))),
)
const nameOf = (id: string) => store.users.find((u) => u.id === id)?.name ?? id
const groupOf = (id?: string) => engGroups.find((g) => g.id === id)?.name
const statusTag = (s: string) => (s === '已完成' ? 'teal' : s === '待派工' || s === '待接受' ? 'amber' : s === '已退回' ? 'red' : 'slate')

/* 案件抽屜 */
const openDealId = ref<string | null>(null)
const openCase = computed(() => cases.value.find((c) => c.d.id === openDealId.value) ?? null)
const drawerOpen = computed({ get: () => !!openCase.value, set: (v: boolean) => { if (!v) openDealId.value = null } })
/* 從通知、待辦進來：?deal= 直接開那個案件（已在這頁時再點也要生效） */
watch(
  () => route.query.deal,
  (id) => {
    if (typeof id !== 'string') return
    if (cases.value.some((c) => c.d.id === id)) openDealId.value = id
    router.replace({ query: {} })
  },
  { immediate: true },
)
/* 從抽屜跳去商機、SO：先關掉這頁的抽屜，避免兩層 */
function jumpDeal(no: string) {
  openDealId.value = null
  goDealNo(no)
}
function jumpSo(no: string) {
  openDealId.value = null
  goSo(no)
}
const openCount = (c: Case) => c.all.filter((t) => !DONE.includes(t.status)).length

/* 設備登錄：序號／金鑰＋到期日（有「登錄序號／金鑰」功能權限才能按） */
const regDevice = ref<Device | null>(null)
const canRegister = computed(() => store.canFeature('registerDevice'))
const overdueDays = (d: Device) => Math.round((new Date(localToday()).getTime() - new Date(d.deliveredAt).getTime()) / 86400000)
async function engClose(o: Order) {
  const ok = await ElMessageBox.confirm(`${o.soNo} 工程結案？`, '工程結案', { confirmButtonText: '結案', cancelButtonText: '取消' }).then(() => true, () => false)
  if (!ok) return
  if (!store.closeEngineering(o)) {
    ElMessage.warning('還有部署服務單沒完成，不能工程結案')
    return
  }
  ElMessage.success(isOrderClosed(o) ? '工程已結案，訂單結案' : '工程已結案')
}

/* 列表欄位（共用 ListGrid） */
type P = { data?: Line }
const whoOf = (t: EngRequest) => (t.assigneeIds.length ? t.assigneeIds.map(nameOf).join('、') : (groupOf(t.groupId) ?? '—'))
function caseCell(c: Case) {
  const deal = canDeal.value ? `<a class="link num" data-act="deal">${esc(c.d.dealNo)}</a>` : `<span class="num">${esc(c.d.dealNo)}</span>`
  const so = c.o ? ` · ${canSo.value ? `<a class="link num" data-act="so">${esc(c.o.soNo)}</a>` : `<span class="num">${esc(c.o.soNo)}</span>`}` : '（商機階段）'
  const flags = `${c.toClose ? ' <span class="tag slate mini">待結案</span>' : ''}${c.closed ? ' <span class="tag teal mini">已結案</span>' : ''}`
  return `<div><b>${esc(c.d.customer)}</b> <span class="muted">${esc(c.d.customerDept)}</span>${flags}</div><div class="sub">${deal}${so} · ${esc(c.d.product)}</div>`
}
function typeCell(l: Line) {
  if (l.t) return `<div>${esc(l.t.type)}${l.t.urgent ? ' <span class="tag red mini">急件</span>' : ''}</div><div class="sub">${esc(l.t.title)}</div>`
  const x = l.x!
  return `<div>${esc(x.name)}${x.qty > 1 ? ` × ${x.qty}` : ''}</div><div class="sub">送達 ${esc(x.deliveredAt)}，已 ${overdueDays(x)} 天</div>`
}
function statusCell(l: Line) {
  if (l.t) return `<span class="tag ${statusTag(l.t.status)}">${esc(l.t.status)}</span>`
  return `<span class="tag ${overdueDays(l.x!) > REG_CHASE_DAYS ? 'red' : 'amber'}">待登錄</span>`
}
const columns: ListCol<Line>[] = [
  { colId: 'no', headerName: '單號', pinned: 'left', filter: false, cellRenderer: (p: P) => `<span class="num">${esc(p.data?.t?.requestNo ?? '—')}</span>` },
  { colId: 'case', headerName: '案件', maxWidth: 360, tooltipValueGetter: (p: P) => p.data?.c.d.product, filterBy: (l) => l.c.d.customer, cellRenderer: (p: P) => (p.data ? caseCell(p.data.c) : '') },
  { colId: 'type', headerName: '類型與標題', minWidth: 190, filterBy: (l) => (l.t ? l.t.type : '待登錄設備'), cellRenderer: (p: P) => (p.data ? typeCell(p.data) : '') },
  { colId: 'due', headerName: '希望完成日', filterBy: (l) => (l.t ? l.t.dueDate.slice(0, 7) : null), cellRenderer: (p: P) => `<span class="num">${esc(p.data?.t?.dueDate ?? '—')}</span>` },
  { colId: 'who', headerName: '負責', filterBy: (l) => (l.t ? whoOf(l.t) : null), cellRenderer: (p: P) => esc(p.data?.t ? whoOf(p.data.t) : '—') },
  { colId: 'status', headerName: '狀態', filterBy: (l) => (l.t ? l.t.status : '待登錄'), cellRenderer: (p: P) => (p.data ? statusCell(p.data) : '') },
]
function onAction(act: string, l: Line) {
  if (act === 'deal') goDealNo(l.c.d.dealNo)
  else if (act === 'so' && l.c.o) goSo(l.c.o.soNo)
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>工程服務</h1>
      </div>
      <div class="actions">
        <el-input v-model="q" placeholder="客戶、商機、SO、服務單" clearable style="width: 260px" />
      </div>
    </div>
    <div class="chips">
      <button v-for="v in VIEWS" :key="v" type="button" class="chip" :class="{ on: view === v }" :aria-pressed="view === v" @click="view = v">{{ v }}<span class="count">{{ count(v) }}</span></button>
    </div>
    <ListGrid :rows="rows" :columns="columns" storage-key="eng-services" empty-text="沒有符合的服務單" class="svc-grid" @row-click="(l: Line) => (openDealId = l.c.d.id)" @action="onAction" />

    <el-drawer v-model="drawerOpen" size="560px" :with-header="false" destroy-on-close append-to-body>
      <div v-if="openCase" class="svc-drawer">
        <header>
          <h2>{{ openCase.d.customer }} {{ openCase.d.customerDept }}</h2>
          <p class="muted small">
            <a v-if="canDeal" class="link id" @click="jumpDeal(openCase.d.dealNo)">{{ openCase.d.dealNo }}</a><span v-else class="id">{{ openCase.d.dealNo }}</span>
            <template v-if="openCase.o"> · <a v-if="canSo" class="link id" @click="jumpSo(openCase.o.soNo)">{{ openCase.o.soNo }}</a><span v-else class="id">{{ openCase.o.soNo }}</span></template>
            · {{ openCase.d.product }}
          </p>
        </header>
        <EngSupportCard :deal="openCase.d" :can-edit="false" :readonly="!canEdit" />
        <section v-if="openCase.o" class="close-out">
          <h3>工程收尾</h3>
          <div v-for="x in devices.filter((y) => y.orderId === openCase!.o!.id)" :key="x.id" class="line">
            <span>{{ x.name }}<template v-if="x.qty > 1"> × {{ x.qty }}</template></span>
            <span v-if="x.registeredAt" class="muted small">{{ x.kind === '硬體' ? `序號 ${x.serial}，保固` : '授權' }}到期 {{ x.expires }}</span>
            <template v-else>
              <span class="tag mini" :class="overdueDays(x) > REG_CHASE_DAYS ? 'red' : 'amber'">待登錄 {{ overdueDays(x) }} 天</span>
              <el-button v-if="canRegister" size="small" type="primary" plain @click="regDevice = x">登錄</el-button>
            </template>
          </div>
          <div class="line">
            <span>工程結案</span>
            <span v-if="openCase.closed" class="muted small">已於 {{ openCase.o.engClosedAt }} 結案</span>
            <template v-else>
              <span v-if="openCount(openCase)" class="muted small">還有 {{ openCount(openCase) }} 張服務單未完成</span>
              <el-button v-if="canEdit" size="small" type="primary" :disabled="openCount(openCase) > 0" @click="engClose(openCase.o!)">工程結案</el-button>
            </template>
          </div>
        </section>
      </div>
    </el-drawer>

    <DeviceRegisterDialog :device="regDevice" @close="regDevice = null" />
  </div>
</template>

<style scoped>
.svc-grid :deep(.ag-cell[col-id="case"] .sub) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.svc-drawer {
  padding: 20px 24px;
}

.svc-drawer h2 {
  margin: 0 0 4px;
  font-size: 18px;
}

.svc-drawer header {
  margin-bottom: 16px;
}

.close-out {
  margin-top: 20px;
  border-top: 1px solid var(--line);
  padding-top: 12px;
}

.close-out h3 {
  margin: 0 0 8px;
  font-size: 14px;
}

.close-out .line {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 0;
}

.close-out .line > span:first-child {
  flex: 1;
}
</style>

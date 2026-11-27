<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { moneyBucket } from '../../utils/checkFilter'
import { useRoute, useRouter } from 'vue-router'
import { expiryKinds, maskKey, REG_CHASE_DAYS, type Device, type ServiceContract } from '../../mock/data'
import { useAppStore } from '../../stores/app'
import DeviceDrawer from '../../components/DeviceDrawer.vue'
import DeviceRegisterDialog from '../../components/DeviceRegisterDialog.vue'
import ContractDrawer from '../../components/ContractDrawer.vue'
import ContractDialog from '../../components/ContractDialog.vue'
import ListGrid from '../../components/ListGrid.vue'
import { month, type ListCol } from '../../utils/listGrid'
import { esc } from '../../utils/html'

/*
 * 到期管控（照現行 ERP「到期／設備管控」，收斂成三頁簽）：
 * 到期提醒＝已登錄的設備（保固、授權）＋生效中的合約；待註冊設備＝送達後等工程師登錄；合約管理＝服務合約清單。
 */
const store = useAppStore()
const route = useRoute()
const router = useRouter()
type Tab = 'expiry' | 'reg' | 'contracts'
const tab = ref<Tab>('expiry')
const q = ref('')
const hit = (...xs: (string | undefined)[]) => {
  const k = q.value.trim().toLowerCase()
  return !k || xs.some((x) => (x ?? '').toLowerCase().includes(k))
}
const kindLabel = (key: string) => expiryKinds.find((k) => k.key === key)?.label ?? key
const soLink = computed(() => store.can('/sales/orders', 'link'))
const goSo = (soNo: string) => router.push({ path: '/sales/orders', query: { so: soNo } })

/* 到期提醒 */
const kind = ref('')
const soonOnly = ref(false)
const expRows = computed(() =>
  store.expiryRows
    .filter((r) => !kind.value || r.kind === kind.value)
    .filter((r) => !soonOnly.value || r.left <= store.remindDaysOf(r.kind))
    .filter((r) => hit(r.customer, r.soNo, r.name, r.owner)),
)
const kindCount = (key: string) => store.expiryRows.filter((r) => r.kind === key).length

/* 待註冊設備 */
const regView = ref<'待登錄' | '已登錄'>('待登錄')
const regAll = computed(() => store.scopedDevices.map((d) => ({ d, days: -store.daysLeft(d.deliveredAt) })))
const regRows = computed(() =>
  regAll.value
    .filter((x) => (regView.value === '待登錄' ? !x.d.registeredAt : !!x.d.registeredAt))
    .filter((x) => hit(x.d.customer, x.d.soNo, x.d.name, x.d.sku, x.d.serial, x.d.source))
    .sort((a, b) => (regView.value === '待登錄' ? b.days - a.days : (b.d.registeredAt ?? '').localeCompare(a.d.registeredAt ?? ''))),
)
const pendingCount = computed(() => regAll.value.filter((x) => !x.d.registeredAt).length)
const overdueCount = computed(() => regAll.value.filter((x) => !x.d.registeredAt && x.days > REG_CHASE_DAYS).length)
const canRegister = computed(() => store.canFeature('registerDevice'))
const registering = ref<Device | null>(null)

/* 合約管理 */
const cView = ref<'全部' | '草稿' | '生效' | '已到期' | '已終止'>('全部')
const cStatus = (c: ServiceContract) => (c.status === '生效' && store.daysLeft(c.end) < 0 ? '已到期' : c.status)
const TONE: Record<string, string> = { 草稿: 'slate', 生效: 'olive', 已到期: 'red', 已終止: 'slate' }
const cTone = (s: string) => TONE[s] ?? 'slate'
const cRows = computed(() =>
  store.scopedContracts
    .filter((c) => cView.value === '全部' || cStatus(c) === cView.value)
    .filter((c) => hit(c.contractNo, c.customer, c.soNo, c.type, c.owner, ...c.lines.map((l) => l.name)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
)
const cCount = (v: string) => store.scopedContracts.filter((c) => v === '全部' || cStatus(c) === v).length
const creating = ref(false)

const device = ref<Device | null>(null)
const contract = ref<ServiceContract | null>(null)
/* 列表欄位（共用 ListGrid：每欄勾選篩選、欄寬依內容、欄位顯示與固定） */
type ExpRow = (typeof expRows.value)[number]
type RegRow = (typeof regRows.value)[number]
type P<R> = { data?: R }
const soCell = (soNo?: string) => (!soNo ? '' : soLink.value ? `<a class="link num" data-act="so">${esc(soNo)}</a>` : `<span class="num">${esc(soNo)}</span>`)
const custCell = (customer: string, soNo?: string, owner?: string) => `<b>${esc(customer)}</b><div class="sub">${[soCell(soNo), owner ? esc(owner) : ''].filter(Boolean).join(' · ')}</div>`
const LEFT_BUCKETS = ['已到期', '30 天內', '31–90 天', '91–180 天', '181 天以上']
const leftBucket = (d: number) => (d < 0 ? LEFT_BUCKETS[0]! : d <= 30 ? LEFT_BUCKETS[1]! : d <= 90 ? LEFT_BUCKETS[2]! : d <= 180 ? LEFT_BUCKETS[3]! : LEFT_BUCKETS[4]!)
const PASSED_BUCKETS = [`${REG_CHASE_DAYS} 天內`, `逾 ${REG_CHASE_DAYS} 天`]
const devName = (d: Device) => `${esc(d.name)}${d.qty > 1 ? ` × ${d.qty}` : ''}<div class="sub num">${esc(d.sku)} · ${d.kind === '硬體' ? '硬體' : '授權'}</div>`

const expCols: ListCol<ExpRow>[] = [
  { colId: 'customer', headerName: '客戶 / SO', pinned: 'left', filterBy: (r) => r.customer, cellRenderer: (p: P<ExpRow>) => (p.data ? custCell(p.data.customer, p.data.soNo, p.data.owner) : '') },
  { colId: 'kind', headerName: '類型', filterBy: (r) => kindLabel(r.kind), cellRenderer: (p: P<ExpRow>) => (p.data ? `<span class="tag teal">${esc(kindLabel(p.data.kind))}</span>` : '') },
  { colId: 'name', headerName: '項目', filterBy: (r) => r.name, cellRenderer: (p: P<ExpRow>) => (p.data ? `${esc(p.data.name)}${p.data.device && p.data.device.qty > 1 ? ` × ${p.data.device.qty}` : ''}` : '') },
  { field: 'expires', headerName: '到期日', filterBy: (r) => month(r.expires), cellRenderer: (p: P<ExpRow>) => `<span class="num">${esc(p.data?.expires)}</span>` },
  {
    field: 'left',
    headerName: '剩餘天數',
    type: 'rightAligned',
    filterBy: (r) => leftBucket(r.left),
    cellRenderer: (p: P<ExpRow>) => {
      if (!p.data) return ''
      const r = p.data
      const cls = r.left < 0 ? ' over' : r.left <= store.remindDaysOf(r.kind) ? ' warn' : ''
      return `<span class="num${cls}">${r.left}</span>`
    },
  },
]
const regBase: ListCol<RegRow>[] = [
  { colId: 'device', headerName: '設備', pinned: 'left', filterBy: (x) => x.d.name, cellRenderer: (p: P<RegRow>) => (p.data ? devName(p.data.d) : '') },
  { colId: 'customer', headerName: '客戶 / SO', filterBy: (x) => x.d.customer, cellRenderer: (p: P<RegRow>) => (p.data ? custCell(p.data.d.customer, p.data.d.soNo) : '') },
]
const regPendingCols: ListCol<RegRow>[] = [
  ...regBase,
  { colId: 'source', headerName: '出貨單／PO', filterBy: (x) => x.d.source, cellRenderer: (p: P<RegRow>) => `<span class="num">${esc(p.data?.d.source)}</span>` },
  { colId: 'deliveredAt', headerName: '送達', filterBy: (x) => month(x.d.deliveredAt), cellRenderer: (p: P<RegRow>) => `<span class="num">${esc(p.data?.d.deliveredAt)}</span>` },
  { field: 'days', headerName: '已過天數', type: 'rightAligned', filterBy: (x) => (x.days > REG_CHASE_DAYS ? PASSED_BUCKETS[1]! : PASSED_BUCKETS[0]!), cellRenderer: (p: P<RegRow>) => (p.data ? `<span class="num${p.data.days > REG_CHASE_DAYS ? ' over' : ''}">${p.data.days}</span>` : '') },
  { colId: 'act', headerName: '', filter: false, sortable: false, cellRenderer: () => (canRegister.value ? '<div class="acts"><button type="button" class="act-btn primary" data-act="register">登錄</button></div>' : '') },
]
const regDoneCols: ListCol<RegRow>[] = [
  ...regBase,
  { colId: 'key', headerName: '序號／金鑰', filter: false, cellRenderer: (p: P<RegRow>) => (p.data ? `<span class="num">${esc(p.data.d.kind === '硬體' ? p.data.d.serial : maskKey(p.data.d.licenseKey))}</span>` : '') },
  { colId: 'expires', headerName: '到期日', filterBy: (x) => month(x.d.expires), cellRenderer: (p: P<RegRow>) => `<span class="num">${esc(p.data?.d.expires)}</span>` },
  { colId: 'registered', headerName: '登錄', filterBy: (x) => x.d.registeredBy, cellRenderer: (p: P<RegRow>) => (p.data ? `${esc(p.data.d.registeredBy)}<div class="sub num">${esc(p.data.d.registeredAt)}</div>` : '') },
]
const cCols: ListCol<ServiceContract>[] = [
  { field: 'contractNo', headerName: '合約編號', pinned: 'left', cellRenderer: (p: P<ServiceContract>) => `<span class="num">${esc(p.data?.contractNo)}</span>` },
  { colId: 'customer', headerName: '客戶 / SO', filterBy: (c) => c.customer, cellRenderer: (p: P<ServiceContract>) => (p.data ? custCell(p.data.customer, p.data.soNo, p.data.owner) : '') },
  { field: 'type', headerName: '類型', cellRenderer: (p: P<ServiceContract>) => (p.data ? `<span class="tag teal">${esc(p.data.type)}</span>` : '') },
  { colId: 'lines', headerName: '項目', filterBy: (c) => c.lines.map((l) => l.name).join('、'), cellRenderer: (p: P<ServiceContract>) => esc(p.data?.lines.map((l) => l.name).join('、')) },
  { colId: 'range', headerName: '起訖', filterBy: (c) => month(c.end), cellRenderer: (p: P<ServiceContract>) => (p.data ? `<div class="num small">${esc(p.data.start)}</div><div class="num small">${esc(p.data.end)}</div>` : '') },
  { field: 'amount', headerName: '金額（未稅）', type: 'rightAligned', filterBy: (c) => moneyBucket(c.amount), cellRenderer: (p: P<ServiceContract>) => `<span class="amt">${p.data ? p.data.amount.toLocaleString() : ''}</span>` },
  { colId: 'status', headerName: '狀態', filterBy: (c) => cStatus(c), cellRenderer: (p: P<ServiceContract>) => (p.data ? `<span class="tag ${cTone(cStatus(p.data))}">${esc(cStatus(p.data))}</span>` : '') },
]
function onExpAction(act: string, r: ExpRow) {
  if (act === 'so' && r.soNo) goSo(r.soNo)
}
function onRegAction(act: string, x: RegRow) {
  if (act === 'so') goSo(x.d.soNo)
  else if (act === 'register') registering.value = x.d
}
function onCAction(act: string, c: ServiceContract) {
  if (act === 'so' && c.soNo) goSo(c.soNo)
}

onMounted(() => {
  const t = route.query.tab as string | undefined
  if (t === 'reg' || t === 'contracts') tab.value = t
  const id = route.query.id as string | undefined
  if (id) {
    /* 只開自己範圍內的 */
    device.value = store.scopedDevices.find((d) => d.id === id) ?? null
    contract.value = device.value ? null : (store.scopedContracts.find((c) => c.id === id) ?? null)
  }
  if (route.query.so) q.value = String(route.query.so)
  if (t || id || route.query.so) router.replace({ query: {} })
})
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>到期管控</h1>
      </div>
      <div class="actions">
        <el-input v-model="q" placeholder="客戶、SO、品名、序號、合約編號" clearable style="width: 280px" />
        <el-button v-if="tab === 'contracts' && store.canEditContract()" type="primary" @click="creating = true">建立合約</el-button>
      </div>
    </div>

    <el-tabs v-model="tab" class="tabs">
      <el-tab-pane name="expiry" :label="`到期提醒（${store.expiryRows.length}）`" />
      <el-tab-pane name="reg" :label="`待註冊設備（${pendingCount}）`" />
      <el-tab-pane name="contracts" :label="`合約管理（${store.scopedContracts.length}）`" />
    </el-tabs>

    <template v-if="tab === 'expiry'">
      <div class="bar">
        <div class="chips">
          <button type="button" class="chip" :class="{ on: kind === '' }" @click="kind = ''">全部<span class="count">{{ store.expiryRows.length }}</span></button>
          <button v-for="k in expiryKinds" :key="k.key" type="button" class="chip" :class="{ on: kind === k.key }" @click="kind = k.key">{{ k.label }}<span class="count">{{ kindCount(k.key) }}</span></button>
        </div>
        <el-checkbox v-model="soonOnly">只看提醒期內</el-checkbox>
      </div>
      <ListGrid :rows="expRows" :columns="expCols" storage-key="licenses-expiry" empty-text="沒有符合的項目" @row-click="(r: ExpRow) => (r.device ? (device = r.device) : (contract = r.contract ?? null))" @action="onExpAction" />
    </template>

    <template v-else-if="tab === 'reg'">
      <div class="bar">
        <div class="chips">
          <button type="button" class="chip" :class="{ on: regView === '待登錄' }" @click="regView = '待登錄'">待登錄<span class="count">{{ pendingCount }}</span></button>
          <button type="button" class="chip" :class="{ on: regView === '已登錄' }" @click="regView = '已登錄'">已登錄<span class="count">{{ regAll.length - pendingCount }}</span></button>
        </div>
        <span v-if="overdueCount" class="tag red">逾 {{ REG_CHASE_DAYS }} 天未登錄 {{ overdueCount }}</span>
      </div>
      <ListGrid v-if="regView === '待登錄'" key="reg-pending" :rows="regRows" :columns="regPendingCols" storage-key="licenses-reg-pending" empty-text="沒有符合的設備" @row-click="(x: RegRow) => (device = x.d)" @action="onRegAction" />
      <ListGrid v-else key="reg-done" :rows="regRows" :columns="regDoneCols" storage-key="licenses-reg-done" empty-text="沒有符合的設備" @row-click="(x: RegRow) => (device = x.d)" @action="onRegAction" />
    </template>

    <template v-else>
      <div class="bar">
        <div class="chips">
          <button v-for="v in (['全部', '草稿', '生效', '已到期', '已終止'] as const)" :key="v" type="button" class="chip" :class="{ on: cView === v }" @click="cView = v">{{ v }}<span class="count">{{ cCount(v) }}</span></button>
        </div>
      </div>
      <ListGrid :rows="cRows" :columns="cCols" storage-key="licenses-contracts" empty-text="沒有符合的合約" @row-click="(c: ServiceContract) => (contract = c)" @action="onCAction" />
    </template>

    <DeviceDrawer :device="device" @close="device = null" />
    <DeviceRegisterDialog :device="registering" @close="registering = null" />
    <ContractDrawer :contract="contract" @close="contract = null" />
    <ContractDialog :open="creating" @close="creating = false" @saved="(c) => (contract = c)" />
  </div>
</template>

<style scoped>
.tabs { margin-bottom: 4px; }
.bar { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
.bar .chips { margin: 0; }
.list-grid :deep(.warn) { color: var(--amber); font-weight: 600; }
.list-grid :deep(.over) { color: var(--red); font-weight: 600; }
.list-grid :deep(.small) { font-size: 12px; line-height: 16px; }
</style>

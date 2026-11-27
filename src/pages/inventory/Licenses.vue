<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { expiryKinds, maskKey, REG_CHASE_DAYS, type Device, type ServiceContract } from '../../mock/data'
import { useAppStore } from '../../stores/app'
import DeviceDrawer from '../../components/DeviceDrawer.vue'
import DeviceRegisterDialog from '../../components/DeviceRegisterDialog.vue'
import ContractDrawer from '../../components/ContractDrawer.vue'
import ContractDialog from '../../components/ContractDialog.vue'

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
      <section class="panel">
        <table class="plain-table fixed">
          <colgroup><col class="c-cust" /><col class="c-kind" /><col /><col class="c-date" /><col class="c-left" /></colgroup>
          <thead><tr><th>客戶 / SO</th><th>類型</th><th>項目</th><th>到期日</th><th class="num">剩餘天數</th></tr></thead>
          <tbody>
            <tr v-for="r in expRows" :key="r.key" class="row" @click="r.device ? (device = r.device) : (contract = r.contract ?? null)">
              <td><b>{{ r.customer }}</b><div class="muted small"><template v-if="r.soNo"><a v-if="soLink" class="link" @click.stop="goSo(r.soNo)">{{ r.soNo }}</a><template v-else>{{ r.soNo }}</template> · </template>{{ r.owner }}</div></td>
              <td><span class="tag teal">{{ kindLabel(r.kind) }}</span></td>
              <td>{{ r.name }}<template v-if="r.device && r.device.qty > 1"> × {{ r.device.qty }}</template></td>
              <td class="id">{{ r.expires }}</td>
              <td class="num" :class="{ warn: r.left <= store.remindDaysOf(r.kind) && r.left >= 0, over: r.left < 0 }">{{ r.left }}</td>
            </tr>
            <tr v-if="!expRows.length"><td colspan="5" class="muted">沒有符合的項目</td></tr>
          </tbody>
        </table>
      </section>
    </template>

    <template v-else-if="tab === 'reg'">
      <div class="bar">
        <div class="chips">
          <button type="button" class="chip" :class="{ on: regView === '待登錄' }" @click="regView = '待登錄'">待登錄<span class="count">{{ pendingCount }}</span></button>
          <button type="button" class="chip" :class="{ on: regView === '已登錄' }" @click="regView = '已登錄'">已登錄<span class="count">{{ regAll.length - pendingCount }}</span></button>
        </div>
        <span v-if="overdueCount" class="tag red">逾 {{ REG_CHASE_DAYS }} 天未登錄 {{ overdueCount }}</span>
      </div>
      <section class="panel">
        <table class="plain-table fixed">
          <colgroup v-if="regView === '待登錄'"><col /><col class="c-cust" /><col class="c-src" /><col class="c-date" /><col class="c-left" /><col class="c-act" /></colgroup>
          <colgroup v-else><col /><col class="c-cust" /><col class="c-id" /><col class="c-date" /><col class="c-who" /></colgroup>
          <thead>
            <tr v-if="regView === '待登錄'"><th>設備</th><th>客戶 / SO</th><th>出貨單／PO</th><th>送達</th><th class="num">已過天數</th><th></th></tr>
            <tr v-else><th>設備</th><th>客戶 / SO</th><th>序號／金鑰</th><th>到期日</th><th>登錄</th></tr>
          </thead>
          <tbody>
            <tr v-for="x in regRows" :key="x.d.id" class="row" @click="device = x.d">
              <td>{{ x.d.name }}<template v-if="x.d.qty > 1"> × {{ x.d.qty }}</template><div class="muted small id">{{ x.d.sku }} · {{ x.d.kind === '硬體' ? '硬體' : '授權' }}</div></td>
              <td><b>{{ x.d.customer }}</b><div class="muted small"><a v-if="soLink" class="link" @click.stop="goSo(x.d.soNo)">{{ x.d.soNo }}</a><template v-else>{{ x.d.soNo }}</template></div></td>
              <template v-if="regView === '待登錄'">
                <td class="id">{{ x.d.source }}</td>
                <td class="id">{{ x.d.deliveredAt }}</td>
                <td class="num" :class="{ over: x.days > REG_CHASE_DAYS }">{{ x.days }}</td>
                <td class="right"><el-button v-if="canRegister" size="small" type="primary" @click.stop="registering = x.d">登錄</el-button></td>
              </template>
              <template v-else>
                <td class="id">{{ x.d.kind === '硬體' ? x.d.serial : maskKey(x.d.licenseKey) }}</td>
                <td class="id">{{ x.d.expires }}</td>
                <td>{{ x.d.registeredBy }}<div class="muted small id">{{ x.d.registeredAt }}</div></td>
              </template>
            </tr>
            <tr v-if="!regRows.length"><td :colspan="regView === '待登錄' ? 6 : 5" class="muted">沒有符合的設備</td></tr>
          </tbody>
        </table>
      </section>
    </template>

    <template v-else>
      <div class="bar">
        <div class="chips">
          <button v-for="v in (['全部', '草稿', '生效', '已到期', '已終止'] as const)" :key="v" type="button" class="chip" :class="{ on: cView === v }" @click="cView = v">{{ v }}<span class="count">{{ cCount(v) }}</span></button>
        </div>
      </div>
      <section class="panel">
        <table class="plain-table fixed">
          <colgroup><col class="c-no" /><col class="c-cust" /><col class="c-kind" /><col /><col class="c-range" /><col class="c-amt" /><col class="c-st" /></colgroup>
          <thead><tr><th>合約編號</th><th>客戶 / SO</th><th>類型</th><th>項目</th><th>起訖</th><th class="num">金額（未稅）</th><th>狀態</th></tr></thead>
          <tbody>
            <tr v-for="c in cRows" :key="c.id" class="row" @click="contract = c">
              <td class="id">{{ c.contractNo }}</td>
              <td><b>{{ c.customer }}</b><div class="muted small"><template v-if="c.soNo"><a v-if="soLink" class="link" @click.stop="goSo(c.soNo)">{{ c.soNo }}</a><template v-else>{{ c.soNo }}</template> · </template>{{ c.owner }}</div></td>
              <td><span class="tag teal">{{ c.type }}</span></td>
              <td>{{ c.lines.map((l) => l.name).join('、') }}</td>
              <td class="id small">{{ c.start }}<br />{{ c.end }}</td>
              <td class="num">{{ c.amount.toLocaleString() }}</td>
              <td><span class="tag" :class="cTone(cStatus(c))">{{ cStatus(c) }}</span></td>
            </tr>
            <tr v-if="!cRows.length"><td colspan="7" class="muted">沒有符合的合約</td></tr>
          </tbody>
        </table>
      </section>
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
.fixed { table-layout: fixed; }
.c-cust { width: 24%; }
.c-kind { width: 11%; }
.c-date { width: 13%; }
.c-left { width: 10%; }
.c-src { width: 17%; }
.c-act { width: 90px; }
.c-id { width: 20%; }
.c-who { width: 14%; }
.c-no { width: 14%; }
.c-range { width: 13%; }
.c-amt { width: 12%; }
.c-st { width: 9%; }
.row { cursor: pointer; }
.row:hover td { background: var(--surface-2); }
.right { text-align: right; }
.warn { color: var(--amber); font-weight: 600; }
.over { color: var(--red); font-weight: 600; }
.small { font-size: 12px; }
</style>

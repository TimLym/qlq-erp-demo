<script setup lang="ts">
import NextHistory from './NextHistory.vue'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Upload, Paperclip } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { orderActualCost, orders, quotes, deals, customers, shipments, purchaseOrders, isOrderClosed, isGuarantee, milestoneProblems, milestoneTaxes, withTax, TAX_RATE, type Order, type Quote, type Milestone, type Shipment, maskKey, REG_CHASE_DAYS, type Device, type ServiceContract } from '../mock/data'
import DeviceDrawer from './DeviceDrawer.vue'
import DeviceRegisterDialog from './DeviceRegisterDialog.vue'
import ContractDrawer from './ContractDrawer.vue'
import ContractDialog from './ContractDialog.vue'
import { useAppStore } from '../stores/app'
import { money, pct, dateTime, localToday } from '../utils/format'
import DealDrawer from './DealDrawer.vue'
import ShipmentCreateDialog from './ShipmentCreateDialog.vue'
import ShipmentDrawer from './ShipmentDrawer.vue'
import MilestoneEditor from './MilestoneEditor.vue'
import ShipmentDetailDrawer from './ShipmentDetailDrawer.vue'
import SignReceiptPreview from './SignReceiptPreview.vue'
import CaseComments from './CaseComments.vue'
import EngSupportCard from './EngSupportCard.vue'
import MembersDialog from './MembersDialog.vue'
import UploadDialog from './UploadDialog.vue'
import BillingRequestDialog from './BillingRequestDialog.vue'
import CollectNoticeDialog from './CollectNoticeDialog.vue'
import AcceptDialog from './AcceptDialog.vue'
import { canAccept, remainingToShip, deployTickets, execStages, finStages } from '../utils/execProgress'
import SoStageBar from './SoStageBar.vue'

/*
 * 單張訂單的抽屜（2026-11-27 排版）：表頭右上依狀態只亮一顆主要按鈕；下方一行階段列（執行階段＋財務階段，滑過看明細）；
 * 左邊頁簽、右欄（下一步、合約、毛利、留言）各自捲動。驗收在「交付與授權」頁簽。
 * 由下往上滑入、只蓋主內容區，全站抽屜統一（Pipeline、CRM、訂單）。
 */
const props = defineProps<{ orderId: string | null }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const store = useAppStore()
const router = useRouter()

const open = computed({
  get: () => !!props.orderId,
  set: (v) => {
    if (!v) emit('close')
  },
})
const o = computed(() => orders.find((x) => x.id === props.orderId))
/*
 * SO 是案件成立後的資料主體：訂單明細（成立時快照）、請款、交付、工程、留言、附件都在這裡，
 * 各角色打開同一張 SO，只看到和自己工作有關的頁簽與欄位，不用回 Pipeline。
 */
type Tab = 'lines' | 'finance' | 'delivery' | 'eng' | 'records'
const tab = ref<Tab>('lines')
/* 頁面權限：銷售訂單只有「檢視」時，商務、財務動作都不開；工程動作（起算、結案）仍依派工關係 */
const canOperatePage = computed(() => store.can('/sales/orders', 'edit'))
const canShipPage = computed(() => store.can('/inventory/shipments', 'edit'))
const seeMoney = computed(() => !!o.value && store.canSeeOrderMoney(o.value))
const showTab = computed<Record<Tab, boolean>>(() => {
  const r = store.role
  return {
    lines: true,
    /* 保證單不請款（草案假設） */
    finance: !isG.value && ['業務', '業務主管', '執行長', '財務主管', '會計'].includes(r),
    delivery: ['業務', '業務主管', '執行長', '採購', '工程主管', '工程師'].includes(r),
    eng: ['業務', '業務主管', '執行長', '工程主管', '工程師'].includes(r),
    records: true,
  }
})
/* 會計、財務主管不看商機來源 */
const showDealLink = computed(() => !['會計', '財務主管'].includes(store.role))
/* 跨頁連結：角色沒有目標頁的檢視權限就不給點 */
const canPoPage = computed(() => store.can('/purchase/po'))
const canDealPage = computed(() => store.can('/sales/pipeline', 'link'))
watch(() => props.orderId, () => {
  tab.value = 'lines'
})

const deal = computed(() => (o.value ? deals.find((d) => d.id === o.value!.dealId) : undefined))
/* 階段列：執行階段（接單→下單→進貨→入庫→出貨→到貨）＋財務階段（開票→收款）；百分比照未稅售價加權 */
const today = localToday()
const acc = computed(() => (o.value ? canAccept(o.value) : { ok: false, reason: '' }))
/* 金額看含稅或未稅：跟 SO 列表同一個個人設定 */
const taxOn = computed(() => store.soTaxView === '含稅')
const amt = (n: number) => (taxOn.value ? withTax(n) : n)
const stages = computed(() => (o.value ? execStages(o.value) : []))
const fin = computed(() => (o.value && seeMoney.value && !isG.value ? finStages(o.value, taxOn.value) : null))
const msTax = computed(() => (o.value ? milestoneTaxes(o.value) : []))
const billing = ref<{ order: Order; index?: number } | null>(null)
const collecting = ref<Order | null>(null)
const accepting = ref<Order | null>(null)

/* 保證單：不計業績、可派工；不請款、不出貨、不合約變更；議價完上單核准轉正式 SO */
const isG = computed(() => !!o.value && isGuarantee(o.value))
const voided = computed(() => !!o.value?.voidedAt)
const voidOpen = ref(false)
const voidForm = ref<{ reason: '客戶未下單' | '改由其他案件承接'; dealId: string; note: string }>({ reason: '客戶未下單', dealId: '', note: '' })
const successorOptions = computed(() => (o.value ? deals.filter((d) => d.customer === o.value!.customer && d.id !== o.value!.dealId && d.stage !== '未成交') : []))
function startVoid() {
  voidForm.value = { reason: '客戶未下單', dealId: '', note: '' }
  voidOpen.value = true
}
function submitVoid() {
  const x = o.value
  if (!x) return
  if (voidForm.value.reason === '改由其他案件承接' && !voidForm.value.dealId) {
    ElMessage.warning('請選承接的商機')
    return
  }
  store.voidGuarantee(x, voidForm.value.reason, voidForm.value.note, voidForm.value.reason === '改由其他案件承接' ? voidForm.value.dealId : undefined)
  voidOpen.value = false
  ElMessage.success(`保證單 ${x.soNo} 已作廢，商機轉為未成交`)
}
/* 角色：負責業務、業務主管、執行長可做交付與請款的動作；會計、財務主管、執行長做開票與收款 */
const canOps = computed(() => !!o.value && canOperatePage.value && (['業務主管', '執行長'].includes(store.role) || (store.role === '業務' && o.value.owner === store.currentUser.name)))
void TAX_RATE
const lineRows = computed(() => o.value?.lines ?? [])
const linesTotal = computed(() => lineRows.value.reduce((n, l) => n + l.qty * l.unitPrice, 0))
/* 實際成本：PO 實際成本、出貨批次成本、自有工程標準成本；還沒下單或出貨的部分用預估補上 */
const actualInfo = computed(() => (o.value ? orderActualCost(o.value) : { cost: 0, settled: false }))
const actualCost = computed(() => actualInfo.value.cost)

/* 下一步：只存一份，商機與 SO 都能改 */
const nextEditing = ref(false)
const nextDraft = ref('')
function editNext() {
  nextDraft.value = deal.value?.nextAction ?? ''
  nextEditing.value = true
}
function saveNext() {
  if (deal.value && store.setNextAction(deal.value, nextDraft.value)) ElMessage.success('下一步已更新')
  nextEditing.value = false
}

/* 工程服務：服務單在 SO 繼續開；工程提出結案，SO 才能整案結案 */
/* 工程結案只看自有工程項次對應的部署服務單；售前諮詢、POC、勘查不擋 */
const deploy = computed(() => (o.value ? deployTickets(o.value) : []))
const openTickets = computed(() => deploy.value.filter((t) => ['待派工', '待接受', '已派工', '已退回'].includes(t.status)))
const canEngClose = computed(() => !!o.value && !o.value.engClosedAt && (['工程主管', '執行長'].includes(store.role) || (store.role === '工程師' && deploy.value.some((t) => t.assigneeIds.includes(store.currentUserId))) || (canOps.value && !deploy.value.length)))
async function engClose() {
  const x = o.value
  if (!x) return
  const ok = await ElMessageBox.confirm(`${x.soNo} 工程結案？`, '工程結案', { confirmButtonText: '結案', cancelButtonText: '取消' }).then(() => true, () => false)
  if (!ok) return
  if (!store.closeEngineering(x)) {
    ElMessage.warning('還有部署服務單沒完成，不能工程結案')
    return
  }
  ElMessage.success(isOrderClosed(x) ? '工程已結案，訂單結案' : '工程已結案')
}

/* 協作成員：沿用商機的成員（同一個案件） */
const membersOpen = ref(false)
const canManageMembers = computed(() => !!deal.value && canOperatePage.value && store.canManageMembers(deal.value))

/* 附件：這個案件的全部附件（商機、SO、PO、出貨單），上傳掛在 SO */
const uploading = ref(false)
const caseFiles = computed(() => {
  const x = o.value
  if (!x) return []
  const refs = new Set([...purchaseOrders.filter((po) => po.soNo === x.soNo).map((po) => po.poNo), ...shipments.filter((sh) => sh.orderId === x.id).map((sh) => sh.shipNo)])
  return store.attachments.filter((a) => !a.voided && (a.refNo.startsWith(x.dealNo) || a.refNo.startsWith(x.soNo) || (!!x.guaranteeNo && a.refNo.startsWith(x.guaranteeNo)) || refs.has(a.refNo))).sort((a, b) => b.at.localeCompare(a.at))
})
const quoteLabel = computed(() => {
  const q = o.value ? quotes.find((x) => x.id === o.value!.quoteId) : undefined
  return q ? `報價 v${q.version}${q.signbackFile ? `　·　客戶回簽 ${q.signbackFile}` : ''}` : ''
})
const kb = (n: number) => (n >= 1024 ? `${(n / 1024).toFixed(1)} MB` : `${n} KB`)
const isRenewal = computed(() => !!deal.value?.renewalOfDealId)
const closed = computed(() => !!o.value && isOrderClosed(o.value))
/* 行動列裡的精簡雙進度：抽屜可能從通知直接打開，使用者未必看過列表 */
/* 結案時名稱保留最後走到的階段（驗收／已收款），右側另標「✓ 結案」，使用者仍看得到結案前走到哪 */
const nextIdx = computed(() => (o.value ? o.value.milestones.findIndex((m) => m.status !== '已收款') : -1))
const rows = computed(() => (o.value ? o.value.milestones.map((m, i) => ({ m, i })) : []))
const orderShipments = computed(() => (o.value ? shipments.filter((s) => s.orderId === o.value!.id).sort((a, b) => b.at.localeCompare(a.at)) : []))
/* 流程紀錄：新的在前；內容裡的單號可點：PO→採購單列表展開、出貨單→出貨單頁展開、批次→庫存查詢點亮、發票→預覽 */
const logRows = computed(() => [...(o.value?.log ?? [])].sort((a, b) => b.at.localeCompare(a.at)))
const trackTag: Record<string, string> = { 執行: 'teal', 財務: 'olive', 合約: 'amber' }
type Seg = { text: string; to?: string; invoice?: string; ship?: string }
const TOKEN = /(\b\d{4}-\d{2}-\d{2}-\d{3}\b|\bS-\d{4}-\d{4}-\d{3}\b|\bB-\d{4}-\d{4}-\d{2}(?:-\d{3})?\b|\bAB-\d{8}\b)/g
function linkify(text: string): Seg[] {
  const out: Seg[] = []
  let last = 0
  for (const m of text.matchAll(TOKEN)) {
    const t = m[0]
    if (m.index! > last) out.push({ text: text.slice(last, m.index) })
    if (t.startsWith('S-')) out.push({ text: t, ship: t })
    else if (t.startsWith('B-')) out.push({ text: t, to: `/inventory?batch=${t}` })
    else if (t.startsWith('AB-')) out.push({ text: t, invoice: t })
    else out.push({ text: t, to: `/purchase/po?po=${t}` })
    last = m.index! + t.length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}
/* 這張 SO 的採購單：已掛 SO 的，加上保證單階段先開的預下單 PO（上單核准後才改掛 SO） */
const soPos = computed(() => (o.value ? purchaseOrders.filter((p) => p.soNo === o.value!.soNo || p.orderId === o.value!.id || (isGuarantee(o.value!) && p.dealId === o.value!.dealId && p.soNo === `預下單 ${o.value!.dealNo}`)) : []))
/* 設備與合約（照現行 ERP）：設備送達後由工程師登錄序號／金鑰＋到期日；服務合約由業務另建、關聯這張 SO */
const soDevices = computed(() => (o.value ? store.devicesOf(o.value) : []))
const soContracts = computed(() => (o.value ? store.contractsOf(o.value) : []))
const needContract = computed(() => !!o.value && store.missingContract(o.value))
const canNewContract = computed(() => !!o.value && store.canEditContract({ ownerId: store.users.find((u) => u.name === o.value!.owner)?.id ?? '' }))
const waitedDays = (d: Device) => -store.daysLeft(d.deliveredAt)
const contractState = (c: ServiceContract) => (c.status === '生效' && store.daysLeft(c.end) < 0 ? '已到期' : c.status)
const CTONE: Record<string, string> = { 草稿: 'slate', 生效: 'olive', 已到期: 'red', 已終止: 'slate' }
const devOpen = ref<Device | null>(null)
const devReg = ref<Device | null>(null)
const ctrOpen = ref<ServiceContract | null>(null)
const ctrNew = ref(false)
function openDeal(id: string) {
  if (!canDealPage.value) return
  router.push({ path: '/sales/pipeline', query: { deal: id } })
  emit('close')
}
/* 交貨紀錄：公司倉出貨單與直送送達放同一張表，一列一筆交貨（簽收在出貨單那一列） */
const deliveries = computed(() =>
  [
    ...orderShipments.value.map((sh) => ({ key: sh.id, no: sh.shipNo, content: sh.lines.map((l) => `${l.name} × ${l.qty}`).join('、'), at: sh.at, ship: sh as Shipment | undefined, proof: undefined as string | undefined })),
    ...soPos.value.flatMap((p) =>
      p.lines
        .filter((l) => l.route === '直送' && (l.delivered ?? 0) > 0)
        /* 分批送達一次一列；舊資料沒有逐次紀錄時以合計一列呈現 */
        .flatMap((l) => (l.deliveries?.length ? l.deliveries : [{ qty: l.delivered ?? 0, at: l.deliveredAt ?? '', proof: l.deliveryProof }]).map((d, i) => ({ key: `${p.poNo}-${l.no}-${i}`, no: p.poNo, content: `${l.extName} × ${d.qty}`, at: d.at, ship: undefined as Shipment | undefined, proof: d.proof }))),
    ),
  ].sort((a, b) => b.at.localeCompare(a.at)),
)
/* 出貨單：開明細抽屜，不跳頁 */
const shipDetail = ref<Shipment | null>(null)
function openShipment(no: string) {
  shipDetail.value = shipments.find((x) => x.shipNo === no) ?? null
}
function go(to: string) {
  router.push(to)
  emit('close')
}
/* 發票預覽（示範用） */
const invoiceNo = ref<string | null>(null)
const invoiceMs = computed(() => o.value?.milestones.find((m) => m.invoiceNo === invoiceNo.value))
const invoiceTax = computed(() => (o.value && invoiceMs.value ? (msTax.value[o.value.milestones.indexOf(invoiceMs.value)] ?? withTax(invoiceMs.value.amount)) : 0))
function previewInvoice(no: string) {
  invoiceNo.value = no
}
const mmdd = (d?: string) => (d ? d.slice(5).replace('-', '/') : '—')

const msTag: Record<string, string> = { 待請款: 'slate', 已申請: 'amber', 已開票: 'teal', 已收款: 'olive' }

/* 合約變更：已核准版本要改，單一入口在這裡（接單到已入庫之間） */
const changeDeal = ref<string | null>(null)
const changeQuoteId = ref<string | undefined>()
/* 合約變更：結案前都可以（1112 會議：收款後也可能要變更）；沒有變更中的版本；負責業務、業務主管、執行長可做 */
const canChange = computed(() => !!o.value && canOperatePage.value && !o.value.changeQuoteId && !closed.value)
const orderStatus = computed(() => (!o.value ? '' : voided.value ? '已作廢' : isG.value ? '保證單' : closed.value ? '結案' : o.value.changeQuoteId ? '合約變更中' : o.value.acceptedAt ? `已驗收 ${o.value.acceptedAt}` : '執行中'))
const statusCls = computed(() => (voided.value ? 'slate' : isG.value ? 'amber' : closed.value ? 'olive' : o.value?.changeQuoteId ? 'amber' : o.value?.acceptedAt ? 'olive' : 'teal'))
function startChange() {
  const x = o.value
  if (!x) return
  const base = quotes.find((q) => q.id === x.quoteId) ?? quotes.filter((q) => q.dealId === x.dealId).sort((a, b) => b.version - a.version)[0]
  if (!base) return
  const version = Math.max(...quotes.filter((q) => q.dealId === x.dealId).map((q) => q.version)) + 1
  const draft: Quote = {
    id: `q-${Date.now()}`,
    dealId: x.dealId,
    version,
    date: localToday(),
    status: '草稿',
    note: `合約變更：自 v${base.version} 複製`,
    items: base.items.map((i) => ({ ...i })),
    lines: base.lines.map((l) => ({ ...l })),
  }
  quotes.push(draft)
  x.changeQuoteId = draft.id
  store.logOrder(x, '合約', `開始合約變更，自 v${base.version} 複製為 v${version} 草稿`)
  const d = deals.find((y) => y.id === x.dealId)
  if (d) d.quoteVersions = quotes.filter((q) => q.dealId === x.dealId).length
  openChange()
}
function openChange() {
  if (!o.value) return
  changeQuoteId.value = o.value.changeQuoteId
  changeDeal.value = o.value.dealId
}

/* 出貨與驗收 */
const shipping = ref<Order | null>(null)
const creatingShipment = ref<Order | null>(null)
/* 出貨單由採購（倉管）建立，業務只做客戶簽收 */
const canCreateShip = computed(() => !isG.value && canShipPage.value && ['採購', '採購主管', '執行長'].includes(store.role))
const canShip = computed(() => !!o.value && remainingToShip(o.value) > 0 && !o.value.changeQuoteId)
/* 客戶簽收出貨單：交貨證明，簽了公司倉的貨才算到客戶；驗收另外按 */
const canSign = computed(() => !!o.value && !isG.value && unsignedShipments.value > 0 && !o.value.changeQuoteId)
const shipHint = computed(() => (!o.value ? '' : o.value.changeQuoteId ? '合約變更期間暫停出貨' : remainingToShip(o.value) === 0 ? '已全部出貨' : ''))
const signHint = computed(() => (!o.value ? '' : o.value.changeQuoteId ? '合約變更期間暫停簽收' : ''))
const unsignedShipments = computed(() => (o.value ? shipments.filter((s) => s.orderId === o.value!.id && s.status === '已出貨').length : 0))
function onSigned(orderId: string, method: string, file: string) {
  const x = orders.find((y) => y.id === orderId)
  if (!x) return
  if (!store.signOff(x, method, undefined, file)) return
  ElMessage.success(`${x.customer} 已簽收出貨單（${method}），貨算到客戶`)
}

/* 簽收檔：點檔名預覽（示範用紙本）；重新簽收走同一個簽收抽屜（iPad／連結／掃描），舊檔作廢並寫一筆流程紀錄 */
const signPreview = ref<Shipment | null>(null)
const resign = ref<Shipment | null>(null)
function onResigned(orderId: string, shipmentId: string, method: string, file: string) {
  const x = orders.find((y) => y.id === orderId)
  const s = shipments.find((y) => y.id === shipmentId)
  if (!x || !s) return
  if (!store.resign(x, s, method, undefined, file)) return
  ElMessage.success(`${s.shipNo} 已重新簽收（${method}）`)
}

/* 請款：業務在這裡通知開票；開立發票、收款入帳在「應收／開票」頁（會計、財務主管） */
const canArPage = computed(() => store.can('/accounting/ar', 'edit'))
function goAr(soNo: string) {
  router.push({ path: '/accounting/ar', query: { so: soNo } })
  emit('close')
}

/* 請款條件：負責業務、業務主管、財務主管、會計、執行長可改；結案後不行；已請款的期數在編輯器裡鎖定 */
const msEditing = ref(false)
const msDraft = ref<Milestone[]>([])
const canEditMs = computed(() => !!o.value && canOperatePage.value && !closed.value && (['業務主管', '執行長'].includes(store.role) || (store.role === '業務' && o.value.owner === store.currentUser.name)))
function editMs() {
  if (!o.value) return
  msDraft.value = o.value.milestones.map((m) => ({ ...m }))
  msEditing.value = true
}
const msProblems = computed(() => (msEditing.value && o.value ? milestoneProblems(msDraft.value, o.value.amount, true) : []))
function saveMs() {
  const x = o.value
  if (!x || msProblems.value.length) return
  x.milestones = msDraft.value.map((m) => ({ ...m }))
  store.logOrder(x, '財務', `請款條件更新為 ${x.milestones.length} 期`)
  msEditing.value = false
  ElMessage.success(`${x.soNo} 請款條件已更新為 ${x.milestones.length} 期，財務會收到通知`)
}

/* 結案後：右上角「續約」建立續約商機；已有進行中的續約商機就顯示它 */
const renewalDeal = computed(() => (o.value ? store.activeRenewalOf(o.value.dealId) : undefined))
async function renewFromSo() {
  const x = o.value
  if (!x) return
  const lic = store.renewalSources(x).map((r) => r.label.replace(/\s+/g, ' ')).join('、')
  const ok = await ElMessageBox.confirm(`為 ${x.customer} ${x.soNo} 建立續約商機？${lic ? `續約項目：${lic}。` : ''}`, '建立續約商機', { confirmButtonText: '建立', cancelButtonText: '取消' }).then(() => true, () => false)
  if (!ok) return
  const r = store.createRenewalDeal(x)
  if (r.existing) {
    openDeal(r.existing.id)
    return
  }
  if (r.deal) {
    ElMessage.success(`已建立續約商機 ${r.deal.dealNo}，負責 ${r.deal.owner}`)
    openDeal(r.deal.id)
  }
}

/* 右上角：依狀態只亮一顆主要按鈕（待簽收 → 客戶簽收；到開票日 → 通知開票；過了預計收款日 → 通知收款），其他收進「⋯」 */
type Act = { key: string; label: string; run: () => void }
const billIdx = computed(() => (o.value ? o.value.milestones.findIndex((m) => m.status === '待請款') : -1))
const dueBillIdx = computed(() => (o.value ? o.value.milestones.findIndex((m) => m.status === '待請款' && !!m.planInvoiceAt && m.planInvoiceAt <= today) : -1))
const lateCollect = computed(() => !!o.value && o.value.milestones.some((m) => m.status === '已開票' && !!m.planPayAt && m.planPayAt < today))
const opsLive = computed(() => !!o.value && canOps.value && !isG.value && !closed.value && !voided.value)
const primaryAct = computed<Act | null>(() => {
  const x = o.value
  if (!x || !opsLive.value) return null
  if (canSign.value) return { key: 'sign', label: '客戶簽收', run: () => (shipping.value = x) }
  if (dueBillIdx.value >= 0) return { key: 'bill', label: '通知開票', run: () => (billing.value = { order: x, index: dueBillIdx.value }) }
  if (lateCollect.value) return { key: 'collect', label: '通知收款', run: () => (collecting.value = x) }
  return null
})
const moreActs = computed<Act[]>(() => {
  const x = o.value
  if (!x || !opsLive.value) return []
  const list: Act[] = []
  if (billIdx.value >= 0 && primaryAct.value?.key !== 'bill') list.push({ key: 'bill', label: '通知開票', run: () => (billing.value = { order: x, index: billIdx.value }) })
  if (x.milestones.some((m) => m.status === '已開票') && primaryAct.value?.key !== 'collect') list.push({ key: 'collect', label: '通知收款', run: () => (collecting.value = x) })
  return list
})
function runMore(key: string) {
  moreActs.value.find((a) => a.key === key)?.run()
}
</script>

<template>
  <el-drawer v-model="open" direction="btt" size="100%" :with-header="false" destroy-on-close class="deal-drawer" modal-class="deal-drawer-mask">
    <div v-if="o" class="drawer">
      <header class="head">
        <div class="head-main">
          <div class="eyebrow">
            <span class="num">{{ o.soNo }}</span>
            <span class="tag" :class="statusCls">{{ orderStatus }}</span>
            <span v-if="isRenewal" class="tag slate">續約</span>
            <span v-for="r in isG ? o.guaranteeReasons ?? [] : []" :key="r" class="tag amber" :title="r === '廠商議價中' && o.bargainLines ? `議價中：${o.bargainLines.join('、')}` : ''">{{ r }}</span>
            <span v-if="!isG && o.guaranteeNo" class="muted">原保證單 {{ o.guaranteeNo }}</span>
            <span v-if="showDealLink" class="muted">商機 <a v-if="canDealPage" class="link" @click="openDeal(o.dealId)">{{ o.dealNo }}</a><template v-else>{{ o.dealNo }}</template></span>
            <span class="muted">業務 <b class="owner">{{ o.owner }}</b></span>
          </div>
          <h2>{{ o.customer }}</h2>
          <p class="muted">{{ o.product }}</p>
        </div>
        <div class="head-actions">
          <template v-if="canOps && isG">
            <el-button v-if="!voided" @click="startVoid">作廢</el-button>
          </template>
          <template v-else-if="canOps">
            <template v-if="closed">
              <el-button v-if="renewalDeal" type="primary" @click="openDeal(renewalDeal.id)">續約商機 {{ renewalDeal.dealNo }}</el-button>
              <el-button v-else type="primary" @click="renewFromSo">續約</el-button>
            </template>
            <template v-else>
              <el-button v-if="primaryAct" type="primary" @click="primaryAct.run()">{{ primaryAct.label }}</el-button>
              <el-button v-if="o.changeQuoteId" @click="openChange">繼續合約變更</el-button>
              <el-button v-else :disabled="!canChange" @click="startChange">合約變更</el-button>
              <el-dropdown v-if="moreActs.length" trigger="click" @command="runMore">
                <el-button aria-label="更多動作" class="more-btn">⋯</el-button>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item v-for="a in moreActs" :key="a.key" :command="a.key">{{ a.label }}</el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </template>
          </template>
          <el-button @click="emit('close')">關閉</el-button>
        </div>
      </header>

      <!-- 階段列：所有頁簽都看得到 -->
      <div class="summary" :class="{ done: closed }">
        <SoStageBar :exec="stages" :fin="fin" />
      </div>

      <div class="body">
      <div class="body-main">
      <el-tabs v-model="tab" class="tabs">
        <el-tab-pane label="訂單明細" name="lines">
          <div class="section lines-page">
            <div class="lines-main">
              <div class="sub-head">
                <h3 class="sub">訂單明細</h3>
                <span class="muted small">{{ quoteLabel }}</span>
              </div>
              <table v-if="lineRows.length" class="plain-table inner lines">
                <thead>
                  <tr>
                    <th class="c-no">項次</th>
                    <th>品項</th>
                    <th class="num c-qty">數量</th>
                    <template v-if="seeMoney"><th class="num c-amt">單價（{{ store.soTaxView }}）</th><th class="num c-amt">小計（{{ store.soTaxView }}）</th></template>
                  </tr>
                </thead>
                <tbody>
                  <template v-for="l in lineRows" :key="l.no">
                    <tr class="ext">
                      <td class="c-no">{{ l.no }}</td>
                      <td><b>{{ l.name }}</b><div v-if="l.sku || l.desc" class="muted small">{{ [l.sku, l.desc].filter(Boolean).join('　·　') }}</div></td>
                      <td class="num">{{ l.qty }}</td>
                      <template v-if="seeMoney"><td class="num">{{ money(amt(l.unitPrice)) }}</td><td class="num">{{ money(amt(l.qty * l.unitPrice)) }}</td></template>
                    </tr>
                    <tr v-for="x in l.internal" :key="`${l.no}-${x.no}`" class="int">
                      <td class="c-no muted small">{{ l.no }}.{{ x.no }}</td>
                      <td class="muted small">{{ x.intSku }}　·　{{ x.nature }}<template v-if="seeMoney">　·　{{ x.vendor === '自有工程' ? '自有工程' : x.stockQty && x.stockQty >= x.qty ? '使用庫存' : x.vendor || '供應商未定' }}</template></td>
                      <td class="num muted small">{{ x.qty }}</td>
                      <template v-if="seeMoney"><td class="num muted small" title="成本（未稅）">{{ x.unitCost === null ? '—' : money(x.unitCost) }}</td><td></td></template>
                    </tr>
                  </template>
                </tbody>
                <tfoot v-if="seeMoney">
                  <tr><td></td><td>合計</td><td></td><td></td><td class="num">{{ money(amt(linesTotal)) }}</td></tr>
                </tfoot>
              </table>
              <p v-else class="muted small">尚無訂單明細。</p>
            </div>
          </div>
        </el-tab-pane>

        <el-tab-pane v-if="showTab.finance" label="請款與財務" name="finance">
          <div class="section">
            <div class="sub-head">
              <h3 class="sub">請款里程碑</h3>
              <el-button v-if="canEditMs" size="small" @click="editMs">編輯請款條件</el-button>
            </div>
            <table v-if="rows.length" class="plain-table inner ms">
              <thead><tr><th>期次 / 名稱</th><th class="num">金額（{{ store.soTaxView }}）</th><th>預計開票</th><th>預計付款</th><th>狀態</th><th>發票 / 收款</th><th></th></tr></thead>
              <tbody>
                <tr v-for="r in rows" :key="r.i" :class="{ next: r.i === nextIdx && !closed }">
                  <td><span class="idx">{{ r.i + 1 }}</span>{{ r.m.label }}</td>
                  <td class="num"><b>{{ money(taxOn ? (msTax[r.i] ?? withTax(r.m.amount)) : r.m.amount) }}</b></td>
                  <td class="id" :class="{ late: r.m.status === '待請款' && r.m.planInvoiceAt && r.m.planInvoiceAt <= today }">{{ mmdd(r.m.planInvoiceAt) }}</td>
                  <td class="id" :class="{ late: r.m.status !== '已收款' && r.m.planPayAt && r.m.planPayAt < today }">{{ mmdd(r.m.planPayAt) }}</td>
                  <td><span class="tag" :class="msTag[r.m.status]">{{ r.m.status === '已收款' ? '已收款' : r.m.status === '已開票' ? '待收款（已開票）' : '待開票' }}</span><div v-if="r.m.status === '已申請' && r.m.requestedAt" class="muted small">已通知會計 {{ mmdd(r.m.requestedAt) }}</div><div v-if="r.m.status === '已開票' && r.m.collectRequestedAt" class="muted small">已通知收款 {{ mmdd(r.m.collectRequestedAt) }}</div><div v-if="r.m.status === '已開票' && r.m.planPayAt && r.m.planPayAt < today" class="late small">逾期未收</div></td>
                  <td class="id">
                    <template v-if="r.m.invoiceNo"><div :title="r.m.invoicedAt">{{ r.m.invoiceNo }} · {{ mmdd(r.m.invoicedAt) }}</div><div class="muted small" :title="r.m.paidAt">{{ r.m.paidAt ? `收款 ${mmdd(r.m.paidAt)}` : '未收款' }}</div></template>
                    <template v-else>—</template>
                  </td>
                  <td class="acts">
                    <el-button v-if="r.m.status === '待請款' && canOps" size="small" type="primary" @click="billing = { order: o, index: r.i }">開票</el-button>
                    <el-button v-else-if="r.m.status === '已開票' && canOps" size="small" @click="collecting = o">收款</el-button>
                    <el-button v-else-if="(r.m.status === '已申請' || r.m.status === '已開票') && canArPage" size="small" type="primary" plain @click="goAr(o.soNo)">到應收處理</el-button>
                    <span v-else-if="r.m.status === '已申請'" class="muted small">等會計開票</span>
                    <span v-else-if="r.m.status === '已開票'" class="muted small">等客戶付款</span>
                  </td>
                </tr>
              </tbody>
            </table>
            <p v-else class="muted small">尚未設定請款條件。</p>
          </div>
        </el-tab-pane>

        <el-tab-pane v-if="showTab.delivery" label="交付與授權" name="delivery">
          <div class="section">
            <div v-if="!isG" class="sub-head accept-head">
              <h3 class="sub">驗收</h3>
              <div class="sub-acts">
                <template v-if="o.acceptedAt"><span class="tag olive">已驗收 {{ o.acceptedAt }}</span><span v-if="o.acceptedBy" class="muted small">{{ o.acceptedBy }}</span></template>
                <template v-else-if="canOps && !closed">
                  <span v-if="!acc.ok" class="muted small">{{ acc.reason }}</span>
                  <el-button size="small" type="primary" :disabled="!acc.ok" @click="accepting = o">驗收</el-button>
                </template>
                <span v-else class="muted small">未驗收</span>
              </div>
            </div>
            <h3 class="sub">採購單</h3>
            <table v-if="soPos.length" class="plain-table inner">
              <thead><tr><th>採購單（PO）</th><th>供應商</th><th>項次</th><th>狀態</th><th>預計交期</th></tr></thead>
              <tbody>
                <tr v-for="p in soPos" :key="p.id" :class="{ 'click-row': canPoPage }" @click="canPoPage && router.push({ path: '/purchase/po', query: { po: p.poNo } })">
                  <td class="id">{{ p.poNo }}<span v-if="p.preOrder" class="tag amber">預下單</span></td>
                  <td>{{ p.vendor }}</td>
                  <td>{{ p.lines.map((l) => `${l.extName} × ${l.qty}`).join('、') }}</td>
                  <td><span class="tag" :class="p.status === '待核准' ? 'amber' : p.status === '已到貨' ? 'olive' : 'teal'">{{ p.status }}</span></td>
                  <td class="id">{{ p.expectedAt ?? '—' }}</td>
                </tr>
              </tbody>
            </table>
            <p v-else class="muted small">尚無採購單。</p>
            <div class="sub-head">
              <h3 class="sub">交貨紀錄</h3>
              <div class="sub-acts">
                <el-button v-if="canCreateShip" size="small" :disabled="!canShip" :title="shipHint" @click="creatingShipment = o">{{ orderShipments.length && remainingToShip(o) > 0 ? '出貨剩餘項次' : '建立出貨單' }}</el-button>
              </div>
            </div>
            <table v-if="deliveries.length" class="plain-table inner">
              <thead><tr><th>單號</th><th>內容</th><th>日期</th><th>簽收／送達</th></tr></thead>
              <tbody>
                <tr v-for="d in deliveries" :key="d.key">
                  <td class="id"><a v-if="d.ship" class="link" @click="shipDetail = d.ship">{{ d.no }}</a><template v-else>{{ d.no }}</template></td>
                  <td>{{ d.content }}</td>
                  <td class="id">{{ d.at }}</td>
                  <td class="sign-cell">
                    <template v-if="d.ship">
                      <div v-if="d.ship.status === '已簽收'" class="sign-wrap">
                        <a class="link file" :title="d.ship.signFile" @click="signPreview = d.ship">{{ d.ship.signFile ?? '簽收檔' }}</a>
                        <el-button v-if="canOps" text size="small" class="re-up" @click="resign = d.ship">重新簽收</el-button>
                      </div>
                      <el-button v-else-if="canOps" size="small" type="primary" :disabled="!canSign" :title="signHint" @click="shipping = o">客戶簽收</el-button>
                      <span v-else class="muted small">待簽收</span>
                    </template>
                    <template v-else><span class="small">已送達</span><span v-if="d.proof" class="muted small">　{{ d.proof }}</span></template>
                  </td>
                </tr>
              </tbody>
            </table>
            <p v-else class="muted small">還沒有交貨。公司倉的貨由採購建立出貨單、客戶簽收；直送的貨由採購在採購單登記送達。</p>

            <h3 class="sub">設備</h3>
            <table v-if="soDevices.length" class="plain-table inner">
              <thead><tr><th>品名</th><th>序號／金鑰</th><th>到期日</th><th>登錄</th></tr></thead>
              <tbody>
                <tr v-for="x in soDevices" :key="x.id" class="click-row" @click="devOpen = x">
                  <td>{{ x.name }}<template v-if="x.qty > 1"> × {{ x.qty }}</template><div class="muted small">{{ x.kind === '硬體' ? '硬體保固' : '軟體授權' }}</div></td>
                  <td class="id">{{ x.kind === '硬體' ? (x.serial ?? '—') : x.licenseKey ? maskKey(x.licenseKey) : '—' }}</td>
                  <td class="id">{{ x.expires ?? '—' }}</td>
                  <td>
                    <template v-if="x.registeredAt">{{ x.registeredBy }}</template>
                    <template v-else>
                      <span class="tag" :class="waitedDays(x) > REG_CHASE_DAYS ? 'red' : 'amber'">待登錄 {{ waitedDays(x) }} 天</span>
                      <el-button v-if="store.canFeature('registerDevice')" size="small" text type="primary" @click.stop="devReg = x">登錄</el-button>
                    </template>
                  </td>
                </tr>
              </tbody>
            </table>
            <p v-else class="muted small">尚無需登錄的設備。</p>
            <div class="sub-head">
              <h3 class="sub">服務合約</h3>
              <div class="sub-acts">
                <span v-if="needContract" class="tag amber">有維護／服務項次，尚未建合約</span>
                <el-button v-if="canNewContract" size="small" :type="needContract ? 'primary' : 'default'" @click="ctrNew = true">建立合約</el-button>
              </div>
            </div>
            <table v-if="soContracts.length" class="plain-table inner">
              <thead><tr><th>合約編號</th><th>類型</th><th>起訖</th><th>狀態</th></tr></thead>
              <tbody>
                <tr v-for="c in soContracts" :key="c.id" class="click-row" @click="ctrOpen = c">
                  <td class="id">{{ c.contractNo }}</td>
                  <td>{{ c.type }}</td>
                  <td class="id">{{ c.start }} ～ {{ c.end }}</td>
                  <td><span class="tag" :class="CTONE[contractState(c)]">{{ contractState(c) }}</span></td>
                </tr>
              </tbody>
            </table>
            <p v-else class="muted small">尚無服務合約。</p>
          </div>
        </el-tab-pane>

        <el-tab-pane v-if="showTab.eng && deal" label="工程服務" name="eng">
          <div class="section">
            <div v-if="!isG" class="sub-head eng-head">
              <h3 class="sub">工程結案</h3>
              <div class="sub-acts">
                <span v-if="o.engClosedAt" class="tag olive">已結案 {{ o.engClosedAt }}</span>
                <el-button v-else-if="canEngClose" size="small" type="primary" :disabled="openTickets.length > 0" :title="openTickets.length ? `還有 ${openTickets.length} 張部署服務單未完成` : ''" @click="engClose">工程結案</el-button>
                <span v-else class="muted small">未結案</span>
              </div>
            </div>
            <EngSupportCard :deal="deal" :can-edit="canOps && !closed && !voided" />
          </div>
        </el-tab-pane>

        <el-tab-pane label="附件與紀錄" name="records">
          <div class="section">
            <div class="sub-head">
              <h3 class="sub">附件</h3>
              <el-button size="small" :icon="Upload" @click="uploading = true">上傳附件</el-button>
            </div>
            <table v-if="caseFiles.length" class="plain-table inner">
              <thead><tr><th>類型</th><th>檔案</th><th>單號</th><th>上傳者</th><th>時間</th><th class="num">大小</th></tr></thead>
              <tbody>
                <tr v-for="f in caseFiles" :key="f.id">
                  <td><span class="tag slate">{{ f.type }}</span></td>
                  <td><span class="file"><el-icon><Paperclip /></el-icon>{{ f.title ?? f.fileName }}</span></td>
                  <td class="id">{{ f.refNo }}</td>
                  <td>{{ f.uploader }}</td>
                  <td class="id nowrap">{{ dateTime(f.at) }}</td>
                  <td class="num">{{ kb(f.sizeKb) }}</td>
                </tr>
              </tbody>
            </table>
            <p v-else class="muted small">還沒有附件。</p>

            <h3 class="sub">流程紀錄</h3>
            <table v-if="logRows.length" class="plain-table inner">
              <thead><tr><th>時間</th><th>階段</th><th>內容</th><th>操作人</th></tr></thead>
              <tbody>
                <tr v-for="(l, i) in logRows" :key="i">
                  <td class="muted small nowrap">{{ dateTime(l.at) }}</td>
                  <td><span class="tag" :class="trackTag[l.track]">{{ l.track }}</span></td>
                  <td><template v-for="(seg, k) in linkify(l.text)" :key="k"><a v-if="seg.to" class="link" @click="go(seg.to)">{{ seg.text }}</a><a v-else-if="seg.ship" class="link" @click="openShipment(seg.ship)">{{ seg.text }}</a><a v-else-if="seg.invoice" class="link" @click="previewInvoice(seg.invoice)">{{ seg.text }}</a><template v-else>{{ seg.text }}</template></template></td>
                  <td>{{ l.by }}</td>
                </tr>
              </tbody>
            </table>
            <p v-else class="muted small">尚無流程紀錄。</p>
          </div>
        </el-tab-pane>
      </el-tabs>
      </div>

      <!-- 右欄：下一步、合約、毛利固定在上方；留言清單自己捲動、輸入框在底部 -->
      <aside class="side">
        <div class="side-info">
          <dl class="side-kv">
            <template v-if="showDealLink">
              <dt>下一步</dt>
              <dd>
                <span class="next-text">{{ deal?.nextAction || '—' }}</span><NextHistory v-if="deal" :deal="deal" />
                <a v-if="canOps" class="link small edit-link" @click="editNext">編輯</a>
              </dd>
            </template>
            <template v-if="!isG">
              <dt>合約</dt>
              <dd>
                <div v-for="c in soContracts" :key="c.id" class="ctr-row">
                  <div class="ctr-main">
                    <span>{{ c.type }}</span>
                    <span class="id">至 {{ c.end }}</span>
                    <span v-if="contractState(c) !== '生效'" class="tag" :class="CTONE[contractState(c)]">{{ contractState(c) }}</span>
                    <a class="link small edit-link" @click="ctrOpen = c">編輯</a>
                  </div>
                  <div class="muted small id">{{ c.contractNo }}</div>
                </div>
                <span v-if="!soContracts.length && !canNewContract" class="muted">—</span>
                <a v-if="canNewContract" class="link small" @click="ctrNew = true">建立合約</a>
              </dd>
            </template>
            <template v-if="seeMoney">
              <dt>毛利</dt>
              <dd class="num"><b>{{ pct((o.amount - actualCost) / o.amount) }}</b><span class="muted small">　實際成本 {{ money(actualCost) }}</span></dd>
            </template>
          </dl>
        </div>
        <div class="side-comments">
          <h3 class="sub">留言</h3>
          <CaseComments v-if="deal" :deal="deal" fill :can-manage-members="canManageMembers" @add-member="membersOpen = true" />
        </div>
      </aside>
      </div>
    </div>

    <ShipmentDrawer :order="shipping ?? (resign ? o ?? null : null)" :shipment="resign" @close="shipping = null; resign = null" @signed="onSigned" @resigned="onResigned" />
    <ShipmentDetailDrawer :shipment="shipDetail" @close="shipDetail = null" />
    <MembersDialog v-model="membersOpen" :deal="deal ?? null" />
    <BillingRequestDialog :order="billing?.order ?? null" :index="billing?.index" @close="billing = null" />
    <CollectNoticeDialog :order="collecting" @close="collecting = null" />
    <AcceptDialog :order="accepting" @close="accepting = null" />
    <el-dialog v-model="voidOpen" :title="o ? `作廢保證單 ${o.soNo}` : ''" width="520px" append-to-body>
      <el-form label-position="top">
        <el-form-item label="原因" required>
          <el-radio-group v-model="voidForm.reason">
            <el-radio-button value="客戶未下單">客戶未下單</el-radio-button>
            <el-radio-button value="改由其他案件承接">改由其他案件承接</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item v-if="voidForm.reason === '改由其他案件承接'" label="承接的商機" required>
          <el-select v-model="voidForm.dealId" placeholder="同客戶的商機" style="width: 100%">
            <el-option v-for="d in successorOptions" :key="d.id" :value="d.id" :label="`${d.dealNo}　${d.customerDept}　${d.product}`" />
          </el-select>
        </el-form-item>
        <el-form-item label="備註">
          <el-input v-model="voidForm.note" type="textarea" :rows="2" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="voidOpen = false">取消</el-button>
        <el-button type="danger" @click="submitVoid">作廢</el-button>
      </template>
    </el-dialog>
    <UploadDialog v-if="o" v-model="uploading" :ref-no="o.soNo" :party="o.customer" simple title="上傳附件" />
    <el-dialog v-model="nextEditing" title="下一步" width="520px" append-to-body>
      <el-input v-model="nextDraft" type="textarea" :rows="3" />
      <template #footer>
        <el-button @click="nextEditing = false">取消</el-button>
        <el-button type="primary" @click="saveNext">儲存</el-button>
      </template>
    </el-dialog>
    <ShipmentCreateDialog :order="creatingShipment" @close="creatingShipment = null" />
    <DealDrawer :deal-id="changeDeal" initial-tab="quotes" :initial-quote-id="changeQuoteId" @close="changeDeal = null" @open="(id: string) => { changeQuoteId = undefined; changeDeal = id }" />
    <SignReceiptPreview v-if="o" :shipment="signPreview" :customer="o.customer" :so-no="o.soNo" @close="signPreview = null" />
    <el-dialog :model-value="!!invoiceNo" title="發票預覽" width="560px" append-to-body @close="invoiceNo = null">
      <div v-if="o && invoiceNo" class="invoice">
        <div class="inv-head"><b>電子發票證明聯</b><span class="id">{{ invoiceNo }}</span></div>
        <dl class="kv">
          <dt>開立日期</dt><dd>{{ invoiceMs?.invoicedAt ?? '—' }}</dd>
          <dt>買受人</dt><dd>{{ o.customer }}</dd>
          <dt>品名</dt><dd>{{ o.product }}{{ invoiceMs ? `（${invoiceMs.label}）` : '' }}</dd>
          <dt>銷售額</dt><dd class="num">{{ money(invoiceMs?.amount ?? 0) }}</dd>
          <dt>營業稅</dt><dd class="num">{{ money(invoiceTax - (invoiceMs?.amount ?? 0)) }}</dd>
          <dt>總計</dt><dd class="num"><b>{{ money(invoiceTax) }}</b></dd>
        </dl>
      </div>
      <template #footer><el-button @click="invoiceNo = null">關閉</el-button></template>
    </el-dialog>
    <el-dialog v-model="msEditing" :title="o ? `${o.soNo} 請款條件` : ''" width="640px">
      <MilestoneEditor v-if="msEditing && o" v-model="msDraft" :total="o.amount" with-dates :pay-days="customers.find((c) => c.name === o!.customer)?.payDays" />
      <template #footer>
        <el-button @click="msEditing = false">取消</el-button>
        <el-button type="primary" :disabled="msProblems.length > 0" :title="msProblems.join('、')" @click="saveMs">確定</el-button>
      </template>
    </el-dialog>
    <DeviceDrawer :device="devOpen" @close="devOpen = null" />
    <DeviceRegisterDialog :device="devReg" @close="devReg = null" />
    <ContractDrawer :contract="ctrOpen" @close="ctrOpen = null" />
    <ContractDialog :open="ctrNew" :from-order="o" @close="ctrNew = false" @saved="(c) => (ctrOpen = c)" />
  </el-drawer>
</template>

<style scoped>
.drawer {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  overflow: hidden;
}

.head,
.summary {
  flex: none;
}

/* 左邊頁簽、右欄各自捲動，互不影響 */
.body {
  flex: 1;
  min-height: 0;
  display: flex;
}

.body-main {
  flex: 1 1 auto;
  min-width: 0;
  overflow-y: auto;
}

.body-main .tabs :deep(.el-tabs__header) {
  position: sticky;
  top: 0;
  z-index: 2;
  background: var(--surface);
}

.side {
  flex: 0 0 380px;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-left: 1px solid var(--line);
  background: var(--paper);
}

.side-info {
  flex: none;
  max-height: 45%;
  overflow-y: auto;
  padding: 16px 20px 14px;
  border-bottom: 1px solid var(--line);
}

.side-kv {
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);
  gap: 10px 12px;
  margin: 0;
  font-size: 14px;
}

.side-kv dt {
  color: var(--muted);
}

.side-kv dd {
  margin: 0;
  min-width: 0;
}

.ctr-row {
  margin-bottom: 8px;
}

.ctr-main {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.edit-link {
  margin-left: 8px;
}

.ctr-row .edit-link {
  margin-left: auto;
}

.side-comments {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 4px 20px 16px;
}

.side-comments > .sub {
  flex: none;
  margin: 10px 0 10px;
}

.side-comments > :deep(.case-comments) {
  flex: 1;
  min-height: 0;
}

.more-btn {
  padding: 8px 12px;
  font-size: 16px;
  line-height: 1;
}

.accept-head {
  margin-bottom: 4px;
}

.accept-head .sub {
  margin-top: 0;
}

@media (max-width: 1000px) {
  .drawer {
    overflow-y: auto;
  }

  .body {
    flex-direction: column;
    flex: none;
  }

  .body-main {
    overflow: visible;
  }

  .side {
    flex: none;
    border-left: 0;
    border-top: 1px solid var(--line);
  }

  .side-comments {
    height: 480px;
  }
}

.head {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  padding: 20px 24px 16px;
  border-bottom: 1px solid var(--line);
}

.head-main {
  min-width: 0;
}

.eyebrow {
  display: flex;
  gap: 8px;
  align-items: center;
  color: var(--muted);
  font-size: 13px;
  margin-bottom: 6px;
}

.head h2 {
  font-size: 20px;
}

.head p {
  font-size: 13px;
}



.head-actions {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  flex: none;
}

.tabs {
  flex: 1;
}

.tabs :deep(.el-tabs__header) {
  margin: 0;
  padding: 0 24px;
}

.section {
  padding: 20px 24px 32px;
  max-width: 1320px;
}

.sub {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.sub {
  margin: 22px 0 8px;
}

.sub-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.sub-head .sub {
  margin-bottom: 0;
}

.sub-head + .ms,
.sub-head + table,
.sub-head + p {
  margin-top: 8px;
}

.sub-acts {
  display: flex;
  gap: 8px;
}

.action-bar {
  display: flex;
  align-items: center;
  gap: 24px;
  min-height: 56px;
  padding: 12px 24px;
  background: var(--paper);
  border-bottom: 1px solid var(--line);
}

.action-bar.done {
  background: var(--olive-soft, var(--paper));
}

.action-text {
  flex: 1;
  min-width: 0;
}

.mini-tracks {
  display: grid;
  gap: 8px;
  flex: none;
}

.mini {
  display: grid;
  grid-template-columns: 36px 84px 98px max-content;
  align-items: center;
  column-gap: 8px;
  min-height: 20px;
}

.mini-domain {
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
  line-height: 16px;
}

.mini-name {
  display: inline-flex;
  align-items: center;
  overflow: hidden;
  color: var(--teal-ink, var(--teal));
  font-size: 13px;
  font-weight: 600;
  line-height: 16px;
  white-space: nowrap;
}

.mini--initial .mini-name {
  color: var(--muted);
}

.mini--waiting .mini-name {
  color: var(--amber);
}

.mini--waiting .stage-state-dot,
.mini--exception .stage-state-dot {
  display: inline-block;
  background: var(--amber);
}

.mini--complete .mini-name,
.mini--closed .mini-name {
  color: var(--olive);
}

.mini--complete .stage-state-dot,
.mini--closed .stage-state-dot {
  display: inline-block;
  background: var(--olive);
}

.mini-terminal {
  color: var(--olive);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

.mini-terminal.amber {
  color: var(--amber);
}

.action-next {
  font-size: 15px;
  font-weight: 600;
}

.done-mark {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--olive, var(--teal));
  color: #fff;
  font-weight: 700;
}


.inner {
  background: var(--surface);
}

.ms th,
.ms td {
  font-size: 13px;
  white-space: nowrap;
  padding-left: 8px;
  padding-right: 8px;
}

.ms td:nth-child(2) {
  white-space: normal;
}

.ms tr.next td {
  background: var(--teal-soft);
}

.ms .idx {
  display: inline-block;
  width: 22px;
  color: var(--muted);
}

.ms .acts {
  text-align: right;
}

.bars {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  margin-bottom: 6px;
}

.bar-head {
  display: flex;
  justify-content: space-between;
  font-size: 13px;
  margin-bottom: 6px;
}

.bar-track {
  height: 8px;
  border-radius: 4px;
  background: var(--slate-soft);
  overflow: hidden;
}

.bar-fill {
  height: 100%;
  border-radius: 4px;
}

.bar-fill.teal {
  background: var(--teal);
}

.bar-fill.olive {
  background: var(--olive, var(--teal));
}

.note {
  margin-top: 12px;
}

.nowrap {
  white-space: nowrap;
}

/* 簽收表與序號表共用欄寬，兩張表對齊 */
.four {
  table-layout: fixed;
}

.four .c2 {
  width: 22%;
}

.four .c3 {
  width: 16%;
}

.four .c4 {
  width: 26%;
}

.grid2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 12px;
}

.click-row {
  cursor: pointer;
}

.click-row:hover td {
  background: var(--surface-2);
}

.sign-cell .sign-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.sign-cell .file {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sign-cell .re-up {
  flex: none;
  padding: 0 4px;
}

.link {
  color: var(--teal-ink, var(--teal));
  text-decoration: underline dotted;
  cursor: pointer;
}

.link:hover {
  text-decoration: underline;
}

.invoice .inv-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-bottom: 8px;
  margin-bottom: 8px;
  border-bottom: 1px solid var(--line);
}

.worse {
  color: var(--red);
  font-weight: 600;
}

.better {
  color: var(--olive, var(--teal));
  font-weight: 600;
}

.small {
  font-size: 12px;
}

/* 摘要列：執行檢查點＋財務三個金額 */
.summary {
  display: flex;
  align-items: center;
  gap: 28px;
  flex-wrap: wrap;
  padding: 12px 24px;
  background: var(--paper);
  border-bottom: 1px solid var(--line);
}

.summary.done {
  background: var(--olive-soft, var(--paper));
}

.sum-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}




.cp.part {
  border-color: var(--teal);
  color: var(--teal);
}


.sum-label {
  color: var(--muted);
  font-size: 12px;
}

.cps {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  align-items: center;
}

.cp {
  padding: 3px 9px;
  border-radius: var(--radius-s);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--muted);
  font-size: 13px;
}

.cp.done {
  background: var(--teal-soft);
  border-color: var(--teal-soft);
  color: var(--teal-ink, var(--teal));
}

.cp.wait {
  background: var(--amber-soft);
  border: 1px dashed var(--amber);
  color: var(--amber);
}

.cp.gap {
  border-color: var(--amber);
  color: var(--amber);
}

.fin-bar {
  display: flex;
  height: 8px;
  border-radius: 4px;
  overflow: hidden;
  background: var(--slate-soft);
}

.fin-bar .paid {
  background: var(--olive, var(--teal));
}

.fin-bar .inv {
  background: var(--teal);
}

.fin-nums {
  display: flex;
  gap: 18px;
  flex-wrap: wrap;
  font-size: 13px;
}

.fin-nums .un {
  color: var(--amber);
}

.late {
  color: var(--red);
  font-weight: 600;
}

.end-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
  align-items: flex-start;
}

/* 訂單明細：左表右側欄 */
.lines-page {
  display: flex;
  gap: 20px;
  flex-wrap: wrap;
  align-items: flex-start;
}

.lines-main {
  flex: 999 1 640px;
  min-width: 0;
}

.lines-side {
  flex: 1 1 280px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  margin-top: 22px;
}

.side-card {
  border: 1px solid var(--line);
  border-radius: var(--radius-m);
  padding: 12px 14px;
}

.side-card .sub {
  margin: 0 0 8px;
}

.side-card .sub-head .sub {
  margin: 0;
}

.next-text {
  margin: 8px 0 0;
  line-height: 1.6;
  white-space: pre-wrap;
}

.kv-rows {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 6px 12px;
  margin: 0;
  font-size: 13px;
}

.kv-rows dt {
  color: var(--muted);
}

.kv-rows dd {
  margin: 0;
}

.lines {
  margin-top: 8px;
}

.lines .c-no {
  width: 56px;
}

.lines .c-qty {
  width: 64px;
}

.lines .c-amt {
  width: 120px;
}

.lines tr.int td {
  padding-top: 2px;
  padding-bottom: 6px;
  border-top: none;
}

.lines tfoot td {
  font-weight: 600;
  border-top: 2px solid var(--line-strong);
}

.eng-head {
  margin-bottom: 12px;
}

.eng-head .sub {
  margin-top: 0;
}

.file {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

@media (max-width: 1100px) {
  .bars {
    grid-template-columns: 1fr;
  }
}
</style>

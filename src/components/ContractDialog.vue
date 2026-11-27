<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { CONTRACT_TYPES, customers, orders, type ContractType, type Order, type ServiceContract } from '../mock/data'
import { useAppStore } from '../stores/app'

/*
 * 建立／編輯服務合約（照現行 ERP 合約管理，收斂成基本欄位）。
 * 從 SO 建：帶入客戶、關聯 SO、性質是維護合約／服務合約的項次與金額；類型依項次預設（可改）。
 * 只有草稿能改；啟用、終止在合約抽屜。
 */
const props = defineProps<{ open: boolean; contract?: ServiceContract | null; fromOrder?: Order | null }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'saved', c: ServiceContract): void }>()
const store = useAppStore()
const visible = computed({ get: () => props.open, set: (v) => { if (!v) emit('close') } })

type Form = { type: ContractType; customer: string; orderId: string; start: string; end: string; amount: number; file: string; note: string; lines: { name: string; amount: number }[] }
const blank = (): Form => ({ type: '硬體維護', customer: '', orderId: '', start: '', end: '', amount: 0, file: '', note: '', lines: [{ name: '', amount: 0 }] })
const form = ref<Form>(blank())
const tried = ref(false)
watch(
  () => props.open,
  (v) => {
    if (!v) return
    tried.value = false
    const c = props.contract
    const o = props.fromOrder
    if (c) form.value = { type: c.type, customer: c.customer, orderId: c.orderId ?? '', start: c.start, end: c.end, amount: c.amount, file: c.file ?? '', note: c.note ?? '', lines: c.lines.map((l) => ({ ...l })) }
    else if (o) {
      const lines = store.contractLinesFor(o)
      form.value = { ...blank(), type: lines[0]?.type ?? '硬體維護', customer: o.customer, orderId: o.id, lines: lines.length ? lines.map((l) => ({ name: l.name, amount: l.amount })) : [{ name: '', amount: 0 }], amount: lines.reduce((n, l) => n + l.amount, 0) }
    } else form.value = blank()
  },
  { immediate: true },
)
/* 關聯 SO：同客戶、看得到的訂單（可不關聯） */
const soOptions = computed(() => store.scopedOrders.filter((o) => o.customer === form.value.customer && !o.voidedAt))
watch(() => form.value.customer, (c) => { if (form.value.orderId && orders.find((o) => o.id === form.value.orderId)?.customer !== c) form.value.orderId = '' })
const lineTotal = computed(() => form.value.lines.reduce((n, l) => n + (l.amount || 0), 0))
watch(lineTotal, (n) => { form.value.amount = n })
const err = computed(() => ({
  customer: !form.value.customer,
  start: !form.value.start,
  end: !form.value.end || (!!form.value.start && form.value.end < form.value.start),
  lines: !form.value.lines.some((l) => l.name.trim()),
}))
function pickFile() {
  form.value.file = `${form.value.customer || '合約'}-${form.value.type}合約.pdf`
}
function save() {
  tried.value = true
  if (Object.values(err.value).some(Boolean)) return
  const payload = { type: form.value.type, customer: form.value.customer, orderId: form.value.orderId || undefined, start: form.value.start, end: form.value.end, amount: form.value.amount, file: form.value.file, note: form.value.note, lines: form.value.lines }
  if (props.contract) {
    if (!store.updateContract(props.contract, payload)) return ElMessage.error('只有草稿能改，或沒有權限')
    ElMessage.success(`${props.contract.contractNo} 已更新`)
    emit('saved', props.contract)
  } else {
    const c = store.createContract(payload)
    if (!c) return ElMessage.error('沒有建立合約的權限')
    ElMessage.success(`已建立 ${c.contractNo}（草稿），補齊附件後按「啟用」`)
    emit('saved', c)
  }
  emit('close')
}
</script>

<template>
  <el-dialog v-model="visible" :title="contract ? `編輯合約｜${contract.contractNo}` : '建立服務合約'" width="640px" append-to-body>
    <el-form label-position="top" class="form">
      <div class="grid2">
        <el-form-item label="類型" required>
          <el-select v-model="form.type" style="width: 100%">
            <el-option v-for="t in CONTRACT_TYPES" :key="t" :value="t" :label="t" />
          </el-select>
        </el-form-item>
        <el-form-item label="客戶" required :error="tried && err.customer ? '必填' : ''">
          <el-select v-model="form.customer" filterable :disabled="!!fromOrder" style="width: 100%">
            <el-option v-for="c in customers" :key="c.name" :value="c.name" :label="c.name" />
          </el-select>
        </el-form-item>
      </div>
      <el-form-item label="關聯 SO">
        <el-select v-model="form.orderId" clearable :disabled="!!fromOrder || !form.customer" placeholder="可不關聯" style="width: 100%">
          <el-option v-for="o in soOptions" :key="o.id" :value="o.id" :label="`${o.soNo}　${o.product}`" />
        </el-select>
      </el-form-item>
      <div class="grid2">
        <el-form-item label="起日" required :error="tried && err.start ? '必填' : ''">
          <el-date-picker v-model="form.start" type="date" value-format="YYYY-MM-DD" style="width: 100%" />
        </el-form-item>
        <el-form-item label="迄日" required :error="tried && err.end ? (form.end ? '迄日早於起日' : '必填') : ''">
          <el-date-picker v-model="form.end" type="date" value-format="YYYY-MM-DD" style="width: 100%" />
        </el-form-item>
      </div>
      <el-form-item label="項目（未稅）" required :error="tried && err.lines ? '至少一項' : ''">
        <div class="lines">
          <div v-for="(l, i) in form.lines" :key="i" class="line">
            <el-input v-model="l.name" placeholder="項目名稱" />
            <el-input-number v-model="l.amount" :min="0" :step="10000" :controls="false" class="amt" />
            <el-button text :disabled="form.lines.length === 1" @click="form.lines.splice(i, 1)">移除</el-button>
          </div>
          <div class="line-foot">
            <el-button size="small" @click="form.lines.push({ name: '', amount: 0 })">新增項目</el-button>
            <span class="total">合計 {{ lineTotal.toLocaleString() }}</span>
          </div>
        </div>
      </el-form-item>
      <el-form-item label="合約附件">
        <div class="file">
          <el-button size="small" @click="pickFile">選擇檔案</el-button>
          <span v-if="form.file" class="id">{{ form.file }}</span>
          <span v-else class="muted small">尚未上傳（啟用前要附）</span>
        </div>
      </el-form-item>
      <el-form-item label="備註">
        <el-input v-model="form.note" type="textarea" :rows="2" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="emit('close')">取消</el-button>
      <el-button type="primary" @click="save">{{ contract ? '儲存' : '建立草稿' }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0 14px; }
.lines { display: flex; flex-direction: column; gap: 6px; width: 100%; }
.line { display: grid; grid-template-columns: 1fr 140px auto; gap: 8px; align-items: center; }
.amt { width: 140px; }
.line-foot { display: flex; justify-content: space-between; align-items: center; }
.total { font-weight: 600; font-variant-numeric: tabular-nums; }
.file { display: flex; gap: 10px; align-items: center; }
</style>

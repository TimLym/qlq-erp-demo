<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { expiryKinds, type ServiceContract } from '../mock/data'
import { useAppStore } from '../stores/app'
import { useJump } from '../composables/useJump'
import ContractDialog from './ContractDialog.vue'

/* 服務合約抽屜：看內容、草稿可編輯與啟用、生效可終止（填原因）。迄日過了顯示已到期，狀態不自動改（照現行） */
const props = defineProps<{ contract: ServiceContract | null }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const store = useAppStore()
const { goSo, canSo } = useJump()
const open = computed({ get: () => !!props.contract, set: (v) => { if (!v) emit('close') } })
const canEdit = computed(() => !!props.contract && store.canEditContract(props.contract))
const left = computed(() => (props.contract ? store.daysLeft(props.contract.end) : 0))
const remind = computed(() => (props.contract ? store.remindDaysOf(props.contract.type) : 0))
const statusText = computed(() => (!props.contract ? '' : props.contract.status === '生效' && left.value < 0 ? '已到期' : props.contract.status))
const TONE: Record<string, string> = { 草稿: 'slate', 生效: 'olive', 已到期: 'red', 已終止: 'slate' }
const statusTone = computed(() => TONE[statusText.value] ?? 'slate')
const kindLabel = computed(() => expiryKinds.find((k) => k.key === props.contract?.type)?.label ?? props.contract?.type)
const missing = computed(() => {
  const c = props.contract
  if (!c) return []
  return [!c.file && '合約附件', !(c.amount > 0) && '金額', (!c.start || !c.end) && '起訖'].filter(Boolean) as string[]
})
const editing = ref(false)
function activate() {
  const c = props.contract
  if (!c) return
  if (!store.activateContract(c)) return ElMessage.error(`還缺：${missing.value.join('、')}`)
  ElMessage.success(`${c.contractNo} 已生效，到期前 ${remind.value} 天提醒`)
}
async function terminate() {
  const c = props.contract
  if (!c) return
  const r = await ElMessageBox.prompt('終止原因', `終止 ${c.contractNo}`, { confirmButtonText: '終止', cancelButtonText: '取消', inputValidator: (v) => !!v?.trim() || '必填' }).catch(() => null)
  if (!r) return
  if (store.terminateContract(c, r.value)) ElMessage.success(`${c.contractNo} 已終止`)
}
function jumpSo(no: string) {
  emit('close')
  goSo(no)
}
</script>

<template>
  <el-drawer v-model="open" size="560px" :with-header="false" destroy-on-close append-to-body>
    <div v-if="contract" class="drawer">
      <header class="head">
        <div>
          <div class="eyebrow"><span class="tag teal">{{ kindLabel }}</span><span class="tag" :class="statusTone">{{ statusText }}</span><span class="id">{{ contract.contractNo }}</span></div>
          <h2>{{ contract.customer }}</h2>
          <p class="muted">
            <template v-if="contract.soNo"><a v-if="canSo" class="link" @click="jumpSo(contract.soNo)">{{ contract.soNo }}</a><template v-else>{{ contract.soNo }}</template> · </template>業務 {{ contract.owner }}
          </p>
        </div>
        <div class="head-actions">
          <template v-if="canEdit && contract.status === '草稿'">
            <el-button @click="editing = true">編輯</el-button>
            <el-button type="primary" :disabled="missing.length > 0" :title="missing.length ? `還缺：${missing.join('、')}` : ''" @click="activate">啟用</el-button>
          </template>
          <el-button v-if="canEdit && contract.status === '生效'" type="danger" plain @click="terminate">終止</el-button>
          <el-button @click="emit('close')">關閉</el-button>
        </div>
      </header>
      <div class="body">
        <dl class="kv">
          <dt>起訖</dt><dd class="id">{{ contract.start }} ～ {{ contract.end }}</dd>
          <template v-if="contract.status === '生效'"><dt>剩餘天數</dt><dd class="num" :class="{ warn: left <= remind && left >= 0, over: left < 0 }">{{ left }}</dd></template>
          <dt>金額（未稅）</dt><dd class="num">{{ contract.amount.toLocaleString() }}</dd>
          <dt>附件</dt><dd><span v-if="contract.file" class="id">{{ contract.file }}</span><span v-else class="muted">尚未上傳</span></dd>
          <template v-if="contract.terminateReason"><dt>終止原因</dt><dd>{{ contract.terminateReason }}<span class="muted small">　{{ contract.terminatedAt?.slice(0, 10) }}</span></dd></template>
          <template v-if="contract.note"><dt>備註</dt><dd>{{ contract.note }}</dd></template>
        </dl>
        <h3 class="sub">項目</h3>
        <table class="plain-table">
          <tbody>
            <tr v-for="(l, i) in contract.lines" :key="i"><td>{{ l.name }}</td><td class="num">{{ l.amount.toLocaleString() }}</td></tr>
          </tbody>
        </table>
      </div>
    </div>
    <ContractDialog :open="editing" :contract="contract" @close="editing = false" />
  </el-drawer>
</template>

<style scoped>
.drawer { display: flex; flex-direction: column; height: 100%; }
.head { display: flex; justify-content: space-between; gap: 16px; padding: 20px 24px 14px; border-bottom: 1px solid var(--line); }
.head-actions { display: flex; gap: 8px; align-items: flex-start; }
.head-actions .el-button + .el-button { margin-left: 0; }
.eyebrow { display: flex; gap: 8px; align-items: center; color: var(--muted); font-size: 13px; margin-bottom: 6px; }
.head h2 { margin: 0; font-size: 20px; }
.head p { margin: 4px 0 0; }
.body { flex: 1; overflow-y: auto; padding: 16px 24px 24px; }
.kv { display: grid; grid-template-columns: 100px 1fr; gap: 12px; align-items: center; margin: 0; font-size: 14px; }
.kv dt { color: var(--muted); }
.kv dd { margin: 0; }
.sub { font-size: 14px; margin: 22px 0 8px; }
.warn { color: var(--amber); font-weight: 600; }
.over { color: var(--red); font-weight: 600; }
.small { font-size: 12px; }
</style>

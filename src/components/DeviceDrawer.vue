<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { maskKey, REG_CHASE_DAYS, orders, type Device } from '../mock/data'
import { dateTime } from '../utils/format'
import { useAppStore } from '../stores/app'
import { useJump } from '../composables/useJump'
import DeviceRegisterDialog from './DeviceRegisterDialog.vue'

/* 設備抽屜：硬體看序號與保固到期，授權看金鑰（遮罩，有「看完整授權金鑰」才能顯示）與授權到期、原廠續約規則 */
const props = defineProps<{ device: Device | null }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const store = useAppStore()
const { goSo, canSo } = useJump()
const open = computed({ get: () => !!props.device, set: (v) => { if (!v) emit('close') } })
const showKey = ref(false)
watch(() => props.device, () => (showKey.value = false))
const isHw = computed(() => props.device?.kind === '硬體')
const kindKey = computed(() => (isHw.value ? '保固' : '授權'))
const left = computed(() => (props.device?.expires ? store.daysLeft(props.device.expires) : null))
const remind = computed(() => store.remindDaysOf(kindKey.value))
const waited = computed(() => (props.device ? -store.daysLeft(props.device.deliveredAt) : 0))
const lic = computed(() => (props.device && !isHw.value && props.device.expires ? store.licenseStatus(props.device) : null))
const registering = ref(false)
/* 軟體授權快到期：業務按「已通知客戶」或「建立續約商機」，首頁待辦就拿掉 */
const router = useRouter()
const order = computed(() => (props.device ? orders.find((o) => o.id === props.device!.orderId) : undefined))
const canFollow = computed(() => !!props.device && !isHw.value && !!props.device.expires && ['業務', '業務主管', '執行長'].includes(store.role))
async function notified() {
  const d = props.device
  if (!d) return
  const { value, action } = await ElMessageBox.prompt('備註（選填）', `已通知客戶｜${d.customer} ${d.name}`, { confirmButtonText: '已通知', cancelButtonText: '取消', inputPlaceholder: '例：已寄續約報價，客戶月底回覆' })
    .then((r) => ({ value: r.value ?? '', action: 'confirm' }))
    .catch(() => ({ value: '', action: 'cancel' }))
  if (action !== 'confirm') return
  if (store.markCustomerNotified(d, value)) ElMessage.success('已記錄通知客戶')
}
async function renew() {
  const o = order.value
  if (!o) return
  const ok = await ElMessageBox.confirm(`為 ${o.customer} ${o.soNo} 建立續約商機？`, '建立續約商機', { confirmButtonText: '建立', cancelButtonText: '取消' }).then(() => true, () => false)
  if (!ok) return
  const r = store.createRenewalDeal(o)
  const deal = r.deal ?? r.existing
  if (!deal) return
  if (r.deal) ElMessage.success(`已建立續約商機 ${deal.dealNo}`)
  emit('close')
  router.push(`/sales/pipeline?deal=${deal.id}`)
}
function jumpSo(no: string) {
  emit('close')
  goSo(no)
}
</script>

<template>
  <el-drawer v-model="open" size="520px" :with-header="false" destroy-on-close append-to-body>
    <div v-if="device" class="drawer">
      <header class="head">
        <div>
          <div class="eyebrow">
            <span class="tag teal">{{ isHw ? '硬體保固' : '軟體授權' }}</span>
            <span v-if="!device.registeredAt" class="tag" :class="waited > REG_CHASE_DAYS ? 'red' : 'amber'">待登錄 {{ waited }} 天</span>
            <span class="id">{{ device.sku }}</span>
          </div>
          <h2>{{ device.name }}<span v-if="device.qty > 1" class="dept">× {{ device.qty }}</span></h2>
          <p class="muted">{{ device.customer }} · <a v-if="canSo" class="link" @click="jumpSo(device.soNo)">{{ device.soNo }}</a><template v-else>{{ device.soNo }}</template></p>
        </div>
        <div class="head-actions">
          <template v-if="canFollow">
            <el-button v-if="!lic?.renewal" type="primary" @click="renew">建立續約商機</el-button>
            <el-button v-if="!device.customerNotifiedAt" @click="notified">已通知客戶</el-button>
          </template>
          <el-button v-if="store.canFeature('registerDevice')" :type="device.registeredAt ? 'default' : 'primary'" @click="registering = true">{{ device.registeredAt ? '更新登錄' : '登錄' }}</el-button>
          <el-button @click="emit('close')">關閉</el-button>
        </div>
      </header>
      <div class="body">
        <dl class="kv">
          <dt>送達</dt><dd class="id">{{ device.deliveredAt }}<span class="muted small">　{{ device.source }}</span></dd>
          <template v-if="isHw"><dt>序號</dt><dd class="id">{{ device.serial ?? '—' }}</dd></template>
          <template v-else>
            <dt>授權金鑰</dt>
            <dd class="id">
              <template v-if="device.licenseKey">
                {{ showKey ? device.licenseKey : maskKey(device.licenseKey) }}
                <el-button v-if="store.canFeature('viewLicenseKey')" text size="small" @click="showKey = !showKey">{{ showKey ? '隱藏' : '顯示' }}</el-button>
              </template>
              <template v-else>—</template>
            </dd>
            <template v-if="device.linkedSerial"><dt>裝在</dt><dd class="id">{{ device.linkedSerial }}</dd></template>
          </template>
          <dt>{{ isHw ? '保固到期' : '授權到期' }}</dt><dd class="id">{{ device.expires ?? '—' }}</dd>
          <template v-if="left !== null"><dt>剩餘天數</dt><dd class="num" :class="{ warn: left <= remind && left >= 0, over: left < 0 }">{{ left }}</dd></template>
          <template v-if="device.registeredAt"><dt>登錄</dt><dd>{{ device.registeredBy }}<span class="muted small">　{{ device.registeredAt }}</span></dd></template>
          <template v-if="lic">
            <dt>原廠</dt><dd>{{ lic.rule.brand }}<span v-if="lic.notice" class="muted small">　{{ lic.notice }}</span></dd>
            <template v-if="lic.renewal"><dt>續約商機</dt><dd class="id">{{ lic.renewal.dealNo }}</dd></template>
          </template>
          <template v-if="device.customerNotifiedAt"><dt>通知客戶</dt><dd>{{ device.customerNotifiedBy }}<span class="muted small">　{{ dateTime(device.customerNotifiedAt) }}</span><div v-if="device.customerNotifyNote" class="muted small">{{ device.customerNotifyNote }}</div></dd></template>
        </dl>
      </div>
    </div>
    <DeviceRegisterDialog :device="registering ? device : null" @close="registering = false" />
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
.dept { margin-left: 8px; font-weight: 400; font-size: 15px; color: var(--muted); }
.body { flex: 1; overflow-y: auto; padding: 16px 24px 24px; }
.kv { display: grid; grid-template-columns: 90px 1fr; gap: 12px; align-items: center; margin: 0; font-size: 14px; }
.kv dt { color: var(--muted); }
.kv dd { margin: 0; }
.warn { color: var(--amber); font-weight: 600; }
.over { color: var(--red); font-weight: 600; }
.small { font-size: 12px; }
</style>

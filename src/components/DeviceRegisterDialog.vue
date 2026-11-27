<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { devices, type Device } from '../mock/data'
import { useAppStore } from '../stores/app'

/*
 * 工程師登錄設備（照現行「待註冊設備」）：硬體填序號＋保固到期日，授權填金鑰＋授權到期日（可選填裝在哪一台）。
 * 到期日只由工程師填，不自動算。到期管控、SO 抽屜、工程服務共用。
 */
const props = defineProps<{ device: Device | null }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const store = useAppStore()
const open = computed({ get: () => !!props.device, set: (v) => { if (!v) emit('close') } })
const form = ref({ id: '', expires: '', linkedSerial: '' })
const tried = ref(false)
watch(
  () => props.device,
  (d) => {
    tried.value = false
    form.value = d ? { id: (d.kind === '硬體' ? d.serial : store.canFeature('viewLicenseKey') ? d.licenseKey : '') ?? '', expires: d.expires ?? '', linkedSerial: d.linkedSerial ?? '' } : { id: '', expires: '', linkedSerial: '' }
  },
  { immediate: true },
)
const isHw = computed(() => props.device?.kind === '硬體')
/* 同一張 SO 已登錄的硬體序號：授權可選裝在哪一台 */
const serials = computed(() => (props.device ? devices.filter((x) => x.orderId === props.device!.orderId && x.kind === '硬體' && x.serial).map((x) => x.serial!) : []))
function save() {
  tried.value = true
  const d = props.device
  if (!d || !form.value.id.trim() || !form.value.expires) return
  const ok = store.registerDevice(d, isHw.value ? { serial: form.value.id, expires: form.value.expires } : { licenseKey: form.value.id, linkedSerial: form.value.linkedSerial, expires: form.value.expires })
  if (!ok) {
    ElMessage.error('沒有登錄權限')
    return
  }
  ElMessage.success(`${d.name} 已登錄，${isHw.value ? '保固' : '授權'}到期 ${form.value.expires}`)
  emit('close')
}
</script>

<template>
  <el-dialog v-model="open" :title="device ? `${device.registeredAt ? '更新' : '登錄'}${isHw ? '設備' : '授權'}｜${device.name}` : ''" width="460px" append-to-body>
    <template v-if="device">
      <p class="muted small">{{ device.customer }} · {{ device.soNo }} · {{ device.source }} · 送達 {{ device.deliveredAt }}<template v-if="device.qty > 1"> · 數量 {{ device.qty }}</template></p>
      <el-form label-position="top">
        <el-form-item :label="isHw ? '序號' : '授權金鑰'" required :error="tried && !form.id.trim() ? '必填' : ''">
          <el-input v-model="form.id" :placeholder="isHw ? '設備背板或包裝上的 S/N' : device.licenseKey && !store.canFeature('viewLicenseKey') ? '已登錄（重新輸入才會覆蓋）' : '原廠授權金鑰'" />
        </el-form-item>
        <el-form-item :label="isHw ? '保固到期日' : '授權到期日'" required :error="tried && !form.expires ? '必填' : ''">
          <el-date-picker v-model="form.expires" type="date" value-format="YYYY-MM-DD" style="width: 100%" />
        </el-form-item>
        <el-form-item v-if="!isHw" label="裝在哪一台">
          <el-select v-model="form.linkedSerial" clearable filterable allow-create placeholder="選填，設備序號" style="width: 100%">
            <el-option v-for="s in serials" :key="s" :value="s" :label="s" />
          </el-select>
        </el-form-item>
      </el-form>
    </template>
    <template #footer>
      <el-button @click="emit('close')">取消</el-button>
      <el-button type="primary" @click="save">{{ device?.registeredAt ? '更新' : '登錄' }}</el-button>
    </template>
  </el-dialog>
</template>

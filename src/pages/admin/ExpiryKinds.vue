<script setup lang="ts">
import { computed } from 'vue'
import { expiryKinds, devices, contracts } from '../../mock/data'
import { useAppStore } from '../../stores/app'

/** 到期類型：照現行 ERP 三路（硬體保固、軟體授權、服務合約五類），清單固定；系統管理員只改預設提醒天數，個人設定可以覆寫 */
const store = useAppStore()
const canEdit = computed(() => ['執行長', '系統管理員'].includes(store.role) && store.can('/admin/expiry-kinds', 'edit'))
const inUse = (key: string) =>
  key === '保固' ? devices.filter((d) => d.kind === '硬體').length : key === '授權' ? devices.filter((d) => d.kind === '授權').length : contracts.filter((c) => c.type === key && c.status !== '已終止').length
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>到期類型</h1>
      </div>
    </div>
    <section class="panel">
      <table class="plain-table">
        <thead><tr><th>類型</th><th>來源</th><th class="num">預設提醒天數</th><th class="num">使用中</th></tr></thead>
        <tbody>
          <tr v-for="k in expiryKinds" :key="k.key">
            <td>{{ k.label }}</td>
            <td class="muted">{{ k.key === '保固' || k.key === '授權' ? '設備登錄' : '服務合約' }}</td>
            <td class="num"><el-input-number v-if="canEdit" v-model="k.defaultRemindDays" :min="0" :max="365" :controls="false" size="small" style="width: 90px" /><template v-else>{{ k.defaultRemindDays }}</template></td>
            <td class="num">{{ inUse(k.key) }}</td>
          </tr>
        </tbody>
      </table>
    </section>
  </div>
</template>

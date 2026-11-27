<script setup lang="ts">
import { computed, ref } from 'vue'
import { applications, vendors, type Attachment, type AttachmentType } from '../mock/data'
import { useAppStore } from '../stores/app'
import { dateTime } from '../utils/format'
import ListGrid from './ListGrid.vue'
import type { ListCol } from '../utils/listGrid'
import { esc } from '../utils/html'

/*
 * 附件總覽（簽核中心的頁簽）：所有簽核類型的附件統一查詢，只查不傳。
 * 案件附件來自附件庫；行政申請（報帳發票、合約）與供應商建檔文件掛在各自的單據上，這裡一併列出（1112 會議 #18）。
 */
const store = useAppStore()
const fromApps = computed<Attachment[]>(() =>
  applications.flatMap((a) => a.files.map((f, i) => ({ id: `app-${a.id}-${i}`, type: '行政申請' as const, refNo: a.appNo, party: `${a.type}・${a.applicant}`, fileName: f, uploader: a.applicant, at: a.at, sizeKb: 420, scan: '通過' as const, hash: '' }))),
)
const fromVendors = computed<Attachment[]>(() =>
  vendors.flatMap((v) => (v.docs ?? []).map((f, i) => ({ id: `ven-${v.id}-${i}`, type: '供應商文件' as const, refNo: v.vendorNo, party: v.name, fileName: f, uploader: v.appliedBy ?? '採購', at: v.appliedAt ?? '', sizeKb: 680, scan: '通過' as const, hash: '' }))),
)
const attachments = computed(() => [...store.attachments, ...fromApps.value, ...fromVendors.value])

const types: AttachmentType[] = ['客戶回簽', '廠商報價單', '廠商簽回', '出貨簽收', '報價單 PDF', '行政申請', '供應商文件', '其他']
const type = ref<AttachmentType | ''>('')
const q = ref('')

const rows = computed(() => {
  const s = q.value.trim().toLowerCase()
  return attachments.value
    .filter((a) => !type.value || a.type === type.value)
    .filter((a) => !a.voided)
    .filter((a) => !s || a.refNo.toLowerCase().includes(s) || a.party.toLowerCase().includes(s) || a.fileName.toLowerCase().includes(s))
    .sort((a, b) => b.at.localeCompare(a.at))
})
const countOf = (t: AttachmentType) => attachments.value.filter((a) => a.type === t && !a.voided).length

const typeTag: Record<AttachmentType, string> = { 客戶回簽: 'teal', 廠商報價單: 'slate', 廠商簽回: 'olive', 出貨簽收: 'teal', 驗收單: 'olive', '報價單 PDF': 'slate', 行政申請: 'amber', 供應商文件: 'olive', 其他: 'slate' }

/* 迴紋針圖示（同 Element Plus Paperclip） */
const CLIP = '<svg class="clip" viewBox="0 0 1024 1024" width="1em" height="1em" aria-hidden="true"><path fill="currentColor" d="M602.496 240.448A192 192 0 1 1 874.048 512l-316.8 316.8A256 256 0 0 1 195.2 466.752L602.496 59.456l45.248 45.248L240.448 512A192 192 0 0 0 512 783.552l316.8-316.8a128 128 0 1 0-181.056-181.056L353.6 579.904a32 32 0 1 0 45.248 45.248l294.144-294.144 45.312 45.248L444.096 670.4a96 96 0 1 1-135.744-135.744z"/></svg>'
const sizeText = (kb: number) => (kb >= 1024 ? (kb / 1024).toFixed(1) + ' MB' : kb + ' KB')
const columns: ListCol<Attachment>[] = [
  { field: 'type', headerName: '類型', cellRenderer: (p: { data?: Attachment }) => (p.data ? `<span class="tag ${typeTag[p.data.type] ?? ''}">${esc(p.data.type)}</span>` : '') },
  { field: 'refNo', headerName: '單號', cellRenderer: (p: { data?: Attachment }) => `<span class="num">${esc(p.data?.refNo)}</span>` },
  { field: 'party', headerName: '客戶 / 廠商' },
  { field: 'fileName', headerName: '檔名', cellRenderer: (p: { data?: Attachment }) => (p.data ? `<span class="file">${CLIP}${esc(p.data.fileName)}</span>` : '') },
  { field: 'uploader', headerName: '上傳者' },
  { field: 'at', headerName: '時間', filterBy: (a) => (a.at ? a.at.slice(0, 7) : null), cellRenderer: (p: { data?: Attachment }) => `<span class="num">${p.data?.at ? esc(dateTime(p.data.at)) : ''}</span>` },
  { field: 'sizeKb', headerName: '大小', type: 'rightAligned', filterBy: (a) => (a.sizeKb >= 1024 ? '1 MB 以上' : '1 MB 以下'), cellRenderer: (p: { data?: Attachment }) => `<span class="num">${p.data ? sizeText(p.data.sizeKb) : ''}</span>` },
]
</script>

<template>
  <div class="toolbar chips">
    <button type="button" class="chip" :class="{ on: type === '' }" @click="type = ''">全部<span class="count">{{ attachments.filter((a) => !a.voided).length }}</span></button>
    <button v-for="t in types" :key="t" type="button" class="chip" :class="{ on: type === t }" @click="type = t">{{ t }}<span class="count">{{ countOf(t) }}</span></button>
    <span class="spacer"></span>
    <el-input v-model="q" placeholder="單號、客戶或廠商、檔名" clearable class="q" />
  </div>

  <ListGrid :clickable="false" class="att-grid" :rows="rows" :columns="columns" storage-key="approvals-files" empty-text="沒有符合條件的附件。" />
</template>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}



.spacer {
  flex: 1;
}

.q {
  width: 260px;
}

.att-grid :deep(.file) {
  display: inline-flex;
  flex-direction: row;
  align-items: center;
  gap: 4px;
  color: var(--teal);
  margin-right: 6px;
}


</style>

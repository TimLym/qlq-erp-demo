<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Bell } from '@element-plus/icons-vue'
import { useAppStore } from '../stores/app'
import { useTodoGroups, type TodoItem } from '../composables/useTodoGroups'
import { dateTime } from '../utils/format'

/*
 * 頂欄鈴鐺：全部、待辦、提及、到期。
 * 待辦＝首頁同一份（每類列前 3 件，點了回首頁打開那一件）；提及＝留言與通知裡提到我的；
 * 到期＝軟體授權以外的保固與合約，加上 3 天內到期的預留貨。數字只算未讀提及＋沒看過的到期。
 * 其他事件通知（退回、核准、收款到帳…）在通知中心頁看。
 */
const store = useAppStore()
const router = useRouter()
const { groups, total } = useTodoGroups()
const TABS = ['全部', '待辦', '提及', '到期'] as const
type Tab = (typeof TABS)[number]
const open = ref(false)
const tab = ref<Tab>('全部')
const PEEK = 3
const show = (t: Tab) => tab.value === '全部' || tab.value === t
const mentionUnread = computed(() => store.bellMentions.filter((x) => x.unread).length)
const expiryUnread = computed(() => store.bellExpiry.filter((x) => x.unread).length)
const tabCount = (t: Tab) => (t === '待辦' ? total.value : t === '提及' ? mentionUnread.value : t === '到期' ? expiryUnread.value : store.bellCount)
const ymdOrTime = (at: string) => (at.length > 10 ? dateTime(at).slice(0, 16) : at)
function goTodo(x: TodoItem) {
  open.value = false
  router.push({ path: '/', query: { todo: x.key } })
}
function goItem(key: string, to: string) {
  store.markBellRead(key)
  open.value = false
  router.push(to)
}
function all() {
  open.value = false
  router.push('/notifications')
}
</script>

<template>
  <el-popover v-model:visible="open" placement="bottom-end" :width="440" trigger="click" popper-class="bell-pop">
    <template #reference>
      <button type="button" class="bell" :aria-label="`通知，未讀 ${store.bellCount}`">
        <el-icon><Bell /></el-icon>
        <span v-if="store.bellCount" class="badge">{{ store.bellCount > 99 ? '99+' : store.bellCount }}</span>
      </button>
    </template>
    <div class="bell-tabs">
      <button v-for="t in TABS" :key="t" type="button" :class="{ on: tab === t }" @click="tab = t">{{ t }}<span v-if="tabCount(t)" class="n" :class="{ calm: t === '待辦' }">{{ tabCount(t) }}</span></button>
    </div>
    <div class="bell-body">
      <template v-if="show('待辦')">
        <p v-if="tab === '全部'" class="sec">待辦</p>
        <template v-for="g in groups" :key="g.key">
          <div v-if="g.items.length" class="grp">
            <p class="grp-head">{{ g.label }}<span class="muted">{{ g.items.length }}</span></p>
            <button v-for="x in g.items.slice(0, PEEK)" :key="x.key" type="button" class="it" @click="goTodo(x)">
              <span class="t">{{ x.title }}</span><span class="d num" :class="{ late: x.late }">{{ x.at }}</span>
            </button>
            <p v-if="g.items.length > PEEK" class="more muted">還有 {{ g.items.length - PEEK }} 件</p>
          </div>
        </template>
        <p v-if="!total" class="empty muted">沒有待辦</p>
      </template>
      <template v-if="show('提及')">
        <p v-if="tab === '全部'" class="sec">提及</p>
        <button v-for="x in store.bellMentions" :key="x.key" type="button" class="it" :class="{ unread: x.unread }" @click="goItem(x.key, x.to)">
          <span class="t">{{ x.title }}</span><span class="d num">{{ ymdOrTime(x.at) }}</span>
        </button>
        <p v-if="!store.bellMentions.length" class="empty muted">沒有提及</p>
      </template>
      <template v-if="show('到期')">
        <p v-if="tab === '全部'" class="sec">到期</p>
        <button v-for="x in store.bellExpiry" :key="x.key" type="button" class="it" :class="{ unread: x.unread }" @click="goItem(x.key, x.to)">
          <span class="t"><span class="k">{{ x.label }}</span>{{ x.title }}</span><span class="d num" :class="{ late: x.late }">{{ x.at }}</span>
        </button>
        <p v-if="!store.bellExpiry.length" class="empty muted">沒有到期項目</p>
      </template>
    </div>
    <div class="bell-foot">
      <button type="button" class="link" :disabled="!store.bellCount" @click="store.markBellAllRead">全部標示已讀</button>
      <button type="button" class="link" @click="all">通知中心</button>
    </div>
  </el-popover>
</template>

<style scoped>
.bell {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: 1px solid var(--line);
  border-radius: 50%;
  background: var(--surface);
  color: var(--ink);
  font-size: 17px;
  cursor: pointer;
}

.bell:hover {
  border-color: var(--teal);
  color: var(--teal);
}

.badge {
  position: absolute;
  top: -4px;
  right: -6px;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 9px;
  background: var(--red);
  color: #fff;
  font-size: 11px;
  line-height: 18px;
  text-align: center;
}

.bell-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--line);
}

.bell-tabs button {
  border: 0;
  border-radius: 4px;
  padding: 3px 8px;
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.bell-tabs button.on {
  background: var(--teal-soft);
  color: var(--ink);
  font-weight: 600;
}

.bell-tabs .n {
  margin-left: 4px;
  color: var(--red);
  font-size: 12px;
}

.bell-tabs .n.calm {
  color: var(--muted);
}

.bell-body {
  max-height: 420px;
  overflow: auto;
  padding: 4px 0;
}

.sec {
  margin: 8px 4px 2px;
  font-size: 12px;
  font-weight: 600;
  color: var(--muted);
}

.grp-head {
  display: flex;
  gap: 6px;
  margin: 6px 4px 0;
  font-size: 13px;
  font-weight: 600;
}

.it {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 6px 4px;
  border: 0;
  border-bottom: 1px solid var(--line);
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}

.it:hover {
  background: var(--paper);
}

.grp .it {
  color: var(--ink);
}

.it.unread {
  color: var(--ink);
  font-weight: 500;
}

.it .t {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.it .k {
  margin-right: 6px;
  color: var(--muted);
  font-weight: 400;
}

.it .d {
  flex: none;
  font-size: 12px;
  color: var(--muted);
  font-weight: 400;
}

.it .d.late {
  color: var(--red);
  font-weight: 600;
}

.more {
  margin: 2px 4px 0;
  font-size: 12px;
}

.empty {
  margin: 0;
  padding: 10px 4px;
  font-size: 12px;
}

.bell-foot {
  display: flex;
  justify-content: space-between;
  padding-top: 8px;
}

.link {
  border: 0;
  background: none;
  color: var(--teal);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.link:disabled {
  color: var(--muted);
  cursor: default;
}
</style>

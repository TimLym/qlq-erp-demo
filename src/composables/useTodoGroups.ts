import { computed } from 'vue'
import { useAppStore } from '../stores/app'
import type { Device, Order, Shipment } from '../mock/data'
import { dateTime } from '../utils/format'

/*
 * 首頁待辦與鈴鐺「待辦」頁簽共用：一類一組，每件只有標題與日期，點一件在首頁打開抽屜／對話框處理。
 * 業務、主管、會計：我待簽核、等待簽收、等待開票、等待收款、到期項目（軟體授權）。
 * 工程主管、工程師：我待簽核、待派工（工程師是工程支援）、待註冊設備。
 */
export type TodoAct =
  | { type: 'approval'; id: string }
  | { type: 'ship'; s: Shipment }
  | { type: 'bill'; o: Order; i: number }
  | { type: 'collect'; o: Order; i: number }
  | { type: 'license'; d: Device }
  | { type: 'reg'; d: Device }
  | { type: 'go'; to: string }
export type TodoItem = { key: string; title: string; at: string; late: boolean; act: TodoAct }
export type TodoGroup = { key: string; label: string; items: TodoItem[] }

export function useTodoGroups() {
  const store = useAppStore()
  const ymd = (s?: string) => (s ? s.slice(0, 10) : '')
  const minute = (iso: string) => dateTime(iso).slice(0, 16)
  const groups = computed<TodoGroup[]>(() => {
    const pending: TodoGroup = {
      key: 'pending',
      label: '我待簽核',
      items: [
        ...store.returnedToMe.map((a) => ({ key: `rt-${a.id}`, title: `（被退回）${a.title}`, at: minute(store.returnNote(a)?.at ?? a.submittedAt), late: true, act: { type: 'approval' as const, id: a.id } })),
        ...store.pendingForMe.map((a) => ({ key: `ap-${a.id}`, title: a.title, at: minute(a.submittedAt), late: false, act: { type: 'approval' as const, id: a.id } })),
      ],
    }
    if (store.role === '工程主管' || store.role === '工程師') {
      const lead = store.role === '工程主管'
      const jobs = store.myTodos.filter((t) => (lead ? t.kind === '派工' : t.kind === '工程' || t.kind === '派工'))
      const out: TodoGroup[] = [
        pending,
        {
          key: 'dispatch',
          label: lead ? '待派工' : '工程支援',
          items: jobs.map((t) => ({ key: `t-${t.id}`, title: t.title, at: ymd(t.createdAt) || ymd(t.due), late: t.title.includes('急件'), act: { type: 'go', to: t.route ?? '/engineering/services' } })),
        },
      ]
      if (store.canFeature('registerDevice'))
        out.push({
          key: 'reg',
          label: '待註冊設備',
          items: store.pendingDevices.map((x) => ({ key: `reg-${x.d.id}`, title: `${x.d.customer} ${x.d.name}${x.d.qty > 1 ? ` × ${x.d.qty}` : ''}`, at: x.d.deliveredAt, late: x.overdue, act: { type: 'reg', d: x.d } })),
        })
      return out
    }
    const sales = ['業務', '業務主管', '執行長'].includes(store.role)
    const ar = store.can('/accounting/ar', 'edit')
    const out: TodoGroup[] = [pending]
    if (store.can('/approvals/signoff'))
      out.push({
        key: 'signoff',
        label: '等待簽收',
        items: store.waitingSignoffs.map(({ s, days }) => ({ key: `sh-${s.id}`, title: `${s.customer} ${s.shipNo}`, at: s.at, late: days > 14, act: { type: 'ship', s } })),
      })
    if (sales || ar) {
      const ms = (x: { o: Order; i: number }) => `（第 ${x.i + 1} 期）${x.o.customer} ${x.o.soNo}`
      out.push({ key: 'bill', label: '等待開票', items: store.billingTodos.map((x) => ({ key: `bill-${x.o.id}-${x.i}`, title: ms(x), at: ymd(x.at), late: x.late, act: { type: 'bill', o: x.o, i: x.i } })) })
      out.push({ key: 'collect', label: '等待收款', items: store.collectTodos.map((x) => ({ key: `col-${x.o.id}-${x.i}`, title: ms(x), at: ymd(x.at), late: x.late, act: { type: 'collect', o: x.o, i: x.i } })) })
    }
    if (sales)
      out.push({ key: 'expiry', label: '到期項目', items: store.licenseTodos.map((r) => ({ key: `lic-${r.key}`, title: `${r.customer} ${r.name}`, at: r.expires, late: r.left < 0, act: { type: 'license', d: r.device! } })) })
    return out
  })
  const total = computed(() => groups.value.reduce((n, g) => n + g.items.length, 0))
  return { groups, total }
}

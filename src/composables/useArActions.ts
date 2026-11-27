import { ElMessage, ElMessageBox } from 'element-plus'
import { isOrderClosed, milestoneTaxes, type Order } from '../mock/data'
import { useAppStore } from '../stores/app'
import { money } from '../utils/format'

/* 會計的開立發票、收款入帳：應收頁與首頁待辦共用 */
export function useArActions() {
  const store = useAppStore()
  /* 權限與資料範圍由 store 在確認當下檢查（對話框開著時可能換了身分） */
  async function issue(o: Order, i: number) {
    const m = o.milestones[i]
    if (!m) return
    const { value } = await ElMessageBox.prompt('發票號碼', `開立發票｜${o.soNo} 第 ${i + 1} 期 ${m.label}`, { inputValue: 'AB-', inputPlaceholder: '例：AB-12345678', confirmButtonText: '已開立', cancelButtonText: '取消', inputValidator: (v) => /^[A-Z]{2}-\d{8}$/.test(v.trim()) || '格式：兩碼英文加 8 碼數字' }).catch(() => ({ value: '' }))
    if (!value || !store.issueInvoice(o, i, value.trim())) return
    ElMessage.success(`第 ${i + 1} 期發票已開立，業務會收到通知`)
  }
  async function paid(o: Order, i: number) {
    const m = o.milestones[i]
    if (!m) return
    const tax = milestoneTaxes(o)[i] ?? 0
    const ok = await ElMessageBox.confirm(`確認 ${o.soNo} 第 ${i + 1} 期 ${m.label} 已收款 ${money(tax)}（含稅）？`, '收款入帳', { confirmButtonText: '已收款', cancelButtonText: '取消' }).then(() => true, () => false)
    if (!ok || !store.confirmPaid(o, i)) return
    ElMessage.success(isOrderClosed(o) ? '已收款，訂單結案' : '已收款，業務會收到通知')
  }
  return { issue, paid }
}

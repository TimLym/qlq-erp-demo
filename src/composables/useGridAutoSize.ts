import type { Ref, ShallowRef } from 'vue'
import type { GridApi } from 'ag-grid-community'

/*
 * AG Grid 表格欄寬依內容與表頭自動調整（全站規則：新表格也要接；列表頁直接用 ListGrid 就已經接好）。
 * - 欄位加起來比表格窄時，等比例撐滿表格寬度（右邊不留白）；比表格寬時維持內容寬度，下方出現水平捲軸。
 * - 固定在左右的欄位不受影響。
 * - 套用了個人視圖或使用者調過欄位（activeView 有值）時，保留原本的寬度，不自動調整。
 * 用法：AgGridVue 加 :suppress-column-virtualisation="true"、@first-data-rendered="onFirstData"；
 *       欄位不要用 flex（flex 欄不會依內容調寬）；顯示新欄、重設時呼叫 fit()。
 */
export function useGridAutoSize<T>(api: ShallowRef<GridApi<T> | null>, activeView?: Ref<string>, after?: () => void) {
  function fit(ids?: string[]) {
    const a = api.value
    if (!a) return
    requestAnimationFrame(() => {
      if (a.isDestroyed()) return
      if (ids) a.autoSizeColumns(ids, false)
      else a.autoSizeAllColumns(false)
      /* 內容比表格窄：撐滿寬度。表格還沒顯示（寬度 0，例如在沒選中的頁簽裡）時不動 */
      const range = a.getHorizontalPixelRange()
      const room = range.right - range.left
      const cols = a.getDisplayedCenterColumns()
      const used = cols.reduce((n, c) => n + c.getActualWidth(), 0)
      if (room > 0 && used > 0 && used < room - 1) {
        /* 依內容寬度等比例放大（不用 sizeColumnsToFit：它會把各欄拉成差不多寬，內容反而被切掉） */
        const k = room / used
        let left = Math.floor(room)
        a.setColumnWidths(
          cols.map((c, i) => {
            const w = i === cols.length - 1 ? left : Math.floor(c.getActualWidth() * k)
            left -= w
            return { key: c.getColId(), newWidth: w }
          }),
        )
      }
      after?.()
    })
  }
  /* 沒套個人視圖時才自動調整 */
  function fitUnlessView(ids?: string[]) {
    if (!activeView?.value) fit(ids)
    else after?.()
  }
  function onFirstData() {
    fitUnlessView()
  }
  return { fit, fitUnlessView, onFirstData }
}

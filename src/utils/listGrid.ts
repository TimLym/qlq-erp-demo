import type { ColDef } from 'ag-grid-community'

/** ListGrid 的欄位：AG Grid 欄位設定＋勾選篩選用的值（文字或區間名稱；回傳 null 歸「（空白）」） */
export type ListCol<R> = ColDef<R> & {
  filterBy?: (row: R) => string | null | undefined
}

/* 各頁共用的篩選分組 */
/** 日期或時間 → 年月（YYYY-MM）；沒有值回 null（歸「（空白）」） */
export const month = (d?: string | null) => (d ? d.slice(0, 7) : null)
/** 筆數區間：無／1–2／3–5／6 以上 */
export const COUNT_BUCKETS = ['無', '1–2', '3–5', '6 以上']
export const countBucket = (n: number) => (n === 0 ? COUNT_BUCKETS[0]! : n <= 2 ? COUNT_BUCKETS[1]! : n <= 5 ? COUNT_BUCKETS[2]! : COUNT_BUCKETS[3]!)

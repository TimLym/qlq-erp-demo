import type { GridApi, IDoesFilterPassParams, IFilterComp, IFilterParams } from 'ag-grid-community'

/*
 * 欄位標題上的勾選式篩選（AG Grid 自訂篩選）：列出選項，勾了就只看符合任一個的列；選項旁顯示全部筆數中符合的數量。
 * 選項可以固定（例如執行進度），也可以從資料算出來（客戶、負責業務…，見 pickFilter）；選項多時上方有搜尋框。
 * 訂單與 Pipeline 的所有欄位篩選都用這一個，不再讓使用者自己打字比對。
 */
export interface CheckFilterParams<T = unknown> {
  options: string[] | ((api: GridApi<T>) => string[])
  match: (data: T, option: string) => boolean
}
export interface CheckFilterModel {
  values: string[]
}

const SEARCH_FROM = 8

export class CheckFilter<T = unknown> implements IFilterComp<T> {
  private params!: IFilterParams<T> & CheckFilterParams<T>
  private selected = new Set<string>()
  private gui!: HTMLDivElement
  private keyword = ''

  init(params: IFilterParams<T> & CheckFilterParams<T>) {
    this.params = params
    this.gui = document.createElement('div')
    this.gui.className = 'check-filter'
    this.render()
  }

  private opts(): string[] {
    const o = this.params.options
    return typeof o === 'function' ? o(this.params.api) : o
  }

  private count(option: string) {
    let n = 0
    this.params.api.forEachNode((node) => {
      if (node.data && this.params.match(node.data, option)) n++
    })
    return n
  }

  private render() {
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
    let total = 0
    this.params.api.forEachNode((node) => {
      if (node.data) total++
    })
    const options = this.opts()
    const search = options.length > SEARCH_FROM ? `<input type="search" class="cf-search" placeholder="找選項" value="${esc(this.keyword)}">` : ''
    this.gui.innerHTML =
      `<p class="cf-head">全部 ${total} 筆中符合</p>` +
      search +
      `<div class="cf-list">` +
      options
        .map((o) => `<label class="cf-opt" data-v="${esc(o)}"><input type="checkbox" value="${esc(o)}"${this.selected.has(o) ? ' checked' : ''}><span>${esc(o)}</span><i>${this.count(o)}</i></label>`)
        .join('') +
      `</div><button type="button" class="cf-clear"${this.selected.size ? '' : ' disabled'}>清除</button>`
    this.gui.querySelectorAll<HTMLInputElement>('input[type=checkbox]').forEach((el) =>
      el.addEventListener('change', () => {
        if (el.checked) this.selected.add(el.value)
        else this.selected.delete(el.value)
        this.params.filterChangedCallback()
        this.gui.querySelector<HTMLButtonElement>('.cf-clear')!.disabled = !this.selected.size
      }),
    )
    const box = this.gui.querySelector<HTMLInputElement>('.cf-search')
    const applyKeyword = () => {
      const k = this.keyword.trim().toLowerCase()
      this.gui.querySelectorAll<HTMLLabelElement>('.cf-opt').forEach((l) => (l.hidden = !!k && !(l.dataset.v ?? '').toLowerCase().includes(k)))
    }
    box?.addEventListener('input', () => {
      this.keyword = box.value
      applyKeyword()
    })
    applyKeyword()
    this.gui.querySelector('.cf-clear')!.addEventListener('click', () => {
      this.selected.clear()
      this.params.filterChangedCallback()
      this.render()
    })
  }

  getGui() {
    return this.gui
  }

  afterGuiAttached() {
    this.render()
    this.gui.querySelector<HTMLInputElement>('.cf-search')?.focus()
  }

  doesFilterPass(p: IDoesFilterPassParams<T>) {
    if (!this.selected.size || !p.data) return true
    return [...this.selected].some((o) => this.params.match(p.data!, o))
  }

  isFilterActive() {
    return this.selected.size > 0
  }

  getModel(): CheckFilterModel | null {
    return this.selected.size ? { values: [...this.selected] } : null
  }

  setModel(model: CheckFilterModel | null) {
    /* 舊視圖可能存著文字篩選的格式，沒有 values 就當沒篩選 */
    const vals = Array.isArray(model?.values) ? model!.values.filter((v): v is string => typeof v === 'string') : []
    /* 固定選項才檢查值合不合法；從資料算的選項可能還沒資料，先照存的保留 */
    const o = this.params.options
    this.selected = new Set(typeof o === 'function' ? vals : vals.filter((v) => o.includes(v)))
    if (this.gui) this.render()
  }
}

export const BLANK = '（空白）'

/**
 * 從資料算選項的勾選篩選：get 回傳這一列落在哪個選項（文字、或區間名稱）。
 * order 給了就照它排（區間用），沒給就依中文排序；沒有值的列歸「（空白）」。
 */
export function pickFilter<T>(get: (row: T) => string | null | undefined, order?: string[]) {
  const key = (row: T) => {
    const v = get(row)
    return v === null || v === undefined || v === '' ? BLANK : v
  }
  return {
    filter: CheckFilter,
    filterParams: {
      options: (api: GridApi<T>) => {
        const seen = new Set<string>()
        api.forEachNode((n) => {
          if (n.data) seen.add(key(n.data))
        })
        const list = [...seen]
        if (order) return [...order.filter((o) => seen.has(o)), ...list.filter((o) => !order.includes(o))]
        return list.sort((a, b) => (a === BLANK ? 1 : b === BLANK ? -1 : a.localeCompare(b, 'zh-Hant')))
      },
      match: (row: T, o: string) => key(row) === o,
    } satisfies CheckFilterParams<T>,
  }
}

/* 常用區間 */
export const MONEY_BUCKETS = ['50 萬以下', '50–100 萬', '100–300 萬', '300 萬以上']
export const moneyBucket = (v: number | null | undefined) => (v === null || v === undefined ? null : v < 500_000 ? MONEY_BUCKETS[0]! : v < 1_000_000 ? MONEY_BUCKETS[1]! : v < 3_000_000 ? MONEY_BUCKETS[2]! : MONEY_BUCKETS[3]!)
export const MARGIN_BUCKETS = ['負毛利', '0–10%', '10–20%', '20% 以上']
export const marginBucket = (v: number | null | undefined) => (v === null || v === undefined ? null : v < 0 ? MARGIN_BUCKETS[0]! : v < 0.1 ? MARGIN_BUCKETS[1]! : v < 0.2 ? MARGIN_BUCKETS[2]! : MARGIN_BUCKETS[3]!)
export const AGE_BUCKETS = ['7 天內', '8–30 天', '31–89 天', '90 天以上']
export const PCT_BUCKETS = ['0%', '1–49%', '50–99%', '100%']
export const pctBucket = (v: number | null | undefined) => (v === null || v === undefined ? null : v <= 0 ? PCT_BUCKETS[0]! : v < 0.5 ? PCT_BUCKETS[1]! : v < 1 ? PCT_BUCKETS[2]! : PCT_BUCKETS[3]!)
export const ageBucket = (days: number) => (days <= 7 ? AGE_BUCKETS[0]! : days <= 30 ? AGE_BUCKETS[1]! : days < 90 ? AGE_BUCKETS[2]! : AGE_BUCKETS[3]!)

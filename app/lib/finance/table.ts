/** Column and filter definitions for FinDataTable. */
export interface Column<R = any> {
  key: string
  label: string
  format?: 'money' | 'date' | 'datetime' | 'number' | 'percent' | 'status' | 'text'
  align?: 'left' | 'right' | 'center'
  sortable?: boolean
  /** Hidden until switched on in "Columns". */
  hidden?: boolean
  /** Value for display, sorting, searching and exporting (defaults to row[key]). */
  value?: (row: R) => unknown
  /** Sum this column in the totals row. */
  total?: boolean
  class?: string
}
export interface Filter<R = any> { key: string; label: string; options: string[]; value?: (row: R) => string }

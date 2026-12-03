import type { ReactNode } from 'react'

export interface TableColumn<T> {
  key: string
  header: string
  render: (row: T) => ReactNode
}

export interface TableProps<T> {
  columns: TableColumn<T>[]
  rows: T[]
  /** Accessible name for the table, announced to screen readers. */
  caption: string
  emptyMessage?: string
}

/**
 * Table — a semantic <table> with scope="col" headers and a caption.
 * Rows are rendered by caller-supplied render functions, so any cell
 * content (badges, buttons, mono IDs) stays typed.
 */
export default function Table<T extends { id: string }>({ columns, rows, caption, emptyMessage }: TableProps<T>) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-surface">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-muted">
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" className="px-4 py-2 font-semibold">
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-t border-line">
              {columns.map((column) => (
                <td key={column.key} className="px-4 py-2 align-top">
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
          {rows.length === 0 && (
            <tr className="border-t border-line">
              <td colSpan={columns.length} className="px-4 py-3 text-text-soft">
                {emptyMessage ?? 'No rows to show.'}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

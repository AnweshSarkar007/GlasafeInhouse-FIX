import type { ReactNode } from "react";

export function DataTable({ columns, rows, empty = "No records" }: { columns: string[]; rows: ReactNode[][]; empty?: string }) {
  return <div className="founder-table-wrap"><table className="founder-table"><thead><tr>{columns.map(column => <th key={column}>{column}</th>)}</tr></thead><tbody>{rows.length ? rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>) : <tr><td colSpan={columns.length} className="founder-table__empty">{empty}</td></tr>}</tbody></table></div>;
}

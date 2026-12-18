import { dialog, shell } from 'electron'
import { writeFileSync } from 'fs'
import * as XLSX from 'xlsx'

export interface Sheet { name: string; headers: string[]; widths: number[]; rows: Record<string, unknown>[] }

/** Écrit un classeur Excel (colonnes dimensionnées, filtres actifs) à l'emplacement choisi par l'utilisateur. */
export async function saveWorkbook(defaultName: string, sheets: Sheet[]): Promise<string | null> {
  const wb = XLSX.utils.book_new()
  for (const s of sheets) {
    const ws = XLSX.utils.json_to_sheet(s.rows, { header: s.headers })
    ws['!cols'] = s.widths.map((wch) => ({ wch }))
    ws['!autofilter'] = { ref: ws['!ref'] ?? 'A1' }
    XLSX.utils.book_append_sheet(wb, ws, s.name)
  }
  const res = await dialog.showSaveDialog({ defaultPath: defaultName, filters: [{ name: 'Excel', extensions: ['xlsx'] }] })
  if (res.canceled || !res.filePath) return null
  writeFileSync(res.filePath, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }))
  shell.showItemInFolder(res.filePath)
  return res.filePath
}

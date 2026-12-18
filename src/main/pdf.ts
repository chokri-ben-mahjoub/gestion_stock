import { BrowserWindow, dialog, shell } from 'electron'
import { writeFileSync } from 'fs'
import type { CompanySettings } from '@shared/types'

export const esc = (s: unknown): string =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
export const dt = (n: number): string => n.toLocaleString('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + ' DT'
export const qtyFmt = (n: number): string => n.toLocaleString('fr-TN', { maximumFractionDigits: 3 })
export const fmtDay = (s: string): string => s.split('-').reverse().join('/')
export const fmtStamp = (s: string): string => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`

/** Feuille de style commune aux documents A4 (bon de commande, bon de livraison). */
export const DOC_CSS = `
    * { box-sizing: border-box; }
    body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 11pt; color: #111; margin: 0; }
    .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #0f8a73; padding-bottom: 12px; }
    .co { display: flex; gap: 14px; align-items: center; margin-bottom: 18px; }
    .co img { max-height: 70px; max-width: 160px; object-fit: contain; }
    .co .n { font-size: 15pt; font-weight: 700; }
    h1 { margin: 0; font-size: 24pt; color: #0f8a73; letter-spacing: 1px; }
    .num { font-size: 13pt; font-weight: 600; text-align: right; }
    .muted { color: #555; font-size: 10pt; }
    .boxes { display: flex; gap: 24px; margin: 20px 0; }
    .box { flex: 1; border: 1px solid #ccc; border-radius: 6px; padding: 10px 14px; }
    .box h2 { margin: 0 0 6px; font-size: 9pt; text-transform: uppercase; color: #777; letter-spacing: .5px; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; }
    th { background: #f0f3f2; text-align: left; font-size: 9pt; text-transform: uppercase; color: #555; padding: 7px 8px; border-bottom: 2px solid #ccc; }
    td { padding: 7px 8px; border-bottom: 1px solid #e3e3e3; vertical-align: top; }
    .r { text-align: right; white-space: nowrap; } .mono { font-family: Consolas, monospace; font-size: 9.5pt; }
    tr { page-break-inside: avoid; }
    .total { margin-top: 14px; margin-left: auto; width: 260px; border: 2px solid #0f8a73; border-radius: 6px; padding: 8px 14px; display: flex; justify-content: space-between; font-size: 13pt; font-weight: 700; }
    .note { margin-top: 18px; padding: 10px 14px; background: #f7f7f7; border-radius: 6px; }
    .sign { margin-top: 50px; display: flex; justify-content: space-between; }
    .stamp { position: fixed; top: 42%; left: 50%; transform: translate(-50%, -50%) rotate(-18deg); text-align: center; font-weight: 800;
      letter-spacing: 4px; line-height: 1.1; padding: 8px 30px; border: 6px double; border-radius: 12px; opacity: .45; pointer-events: none; }
    .stamp.recue { color: #0f8a3c; font-size: 60pt; }
    .stamp.partielle { color: #d97706; font-size: 34pt; }
    .stamp small { display: block; font-size: 14pt; font-weight: 600; letter-spacing: 1px; margin-top: 4px; }
    .sign img { display: block; margin: 0 auto 6px; max-height: 110px; max-width: 200px; object-fit: contain; }
    .sign div { width: 45%; border-top: 1px solid #999; padding-top: 6px; text-align: center; font-size: 10pt; color: #555; }
  
    .stamp.livre { color: #1d4ed8; font-size: 60pt; }
  `

/** En-tête société (logo, nom, coordonnées) ; vide si rien n'est renseigné. */
export const companyBlock = (co: CompanySettings): string => `${co.name || co.logo ? `<div class="co">${co.logo ? `<img src="${co.logo}">` : ''}<div>
      ${co.name ? `<div class="n">${esc(co.name)}</div>` : ''}
      ${co.address ? `<div class="muted">${esc(co.address)}</div>` : ''}
      <div class="muted">${[co.phone && 'Tél : ' + esc(co.phone), co.email && esc(co.email), co.taxId && 'MF : ' + esc(co.taxId)].filter(Boolean).join(' · ')}</div></div></div>` : ''}`

/** Rend un document HTML en PDF A4 : demande l'emplacement, écrit le fichier et l'affiche dans l'explorateur. */
export async function savePdf(html: string, defaultName: string): Promise<string | null> {
  const res = await dialog.showSaveDialog({ defaultPath: defaultName, filters: [{ name: 'PDF', extensions: ['pdf'] }] })
  if (res.canceled || !res.filePath) return null
  // Fenêtre invisible, sans accès à Node : elle sert uniquement à rendre le HTML en PDF.
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } })
  try {
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
    const pdf = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.6, bottom: 0.6, left: 0.6, right: 0.6 } })
    writeFileSync(res.filePath, pdf)
  } finally {
    win.destroy()
  }
  shell.showItemInFolder(res.filePath)
  return res.filePath
}

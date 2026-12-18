import { ipcMain } from 'electron'
import { getDb } from './db'
import { getCompany } from './settings'
import { saveWorkbook } from './excel'
import { DOC_CSS, companyBlock, esc, fmtStamp, qtyFmt, savePdf } from './pdf'
import { DELIVERY_STATUS_LABEL, type Client, type ClientDelivery, type ClientInput, type ClientSheet, type Result } from '@shared/types'

function handle<T>(channel: string, fn: (...args: any[]) => T): void {
  ipcMain.handle(channel, (_e, ...args): Result<T> => {
    try {
      return { ok: true, data: fn(...args) }
    } catch (err: any) {
      return { ok: false, error: String(err?.message ?? err) }
    }
  })
}

const CLIENT_SQL = `SELECT c.*, (SELECT COUNT(*) FROM deliveries d WHERE d.client_id = c.id AND d.status <> 'annule') AS n FROM clients c`
const toClient = (r: any): Client => ({ id: r.id, name: r.name, phone: r.phone, email: r.email, address: r.address, taxId: r.tax_id, note: r.note, deliveryCount: r.n })

/** Document A4 de la fiche client : coordonnées, indicateurs, articles les plus livrés, historique. */
function sheetHtml(s: ClientSheet): string {
  const c = s.client
  const co = getCompany()
  const delivered = s.deliveries.filter((d) => d.status === 'livre')
  const last = delivered[0]?.deliveredAt
  const today = new Date().toISOString().slice(0, 10)
  const rows = s.deliveries.map((d) => `<tr><td class="mono">${esc(d.number)}</td><td class="r">${esc(fmtStamp(d.deliveredAt ?? d.createdAt))}</td>
    <td>${d.lines.map((l) => `${esc(l.name)} × ${qtyFmt(l.quantity)} ${esc(l.unit)}`).join('<br>')}</td><td>${esc(DELIVERY_STATUS_LABEL[d.status])}</td></tr>`).join('')
  const top = s.topArticles.map((a) => `<tr><td class="mono">${esc(a.code)}</td><td>${esc(a.name)}</td><td class="r">${qtyFmt(a.quantity)} ${esc(a.unit)}</td></tr>`).join('')
  const kpi = (label: string, v: string) => `<div class="box"><h2>${label}</h2><b>${v}</b></div>`
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><style>${DOC_CSS}
    h3 { margin: 22px 0 4px; font-size: 12pt; color: #0f8a73; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 24px; }
  </style></head><body>
    ${companyBlock(co)}
    <div class="head">
      <div><h1>FICHE CLIENT</h1><div class="muted">Éditée le ${esc(fmtStamp(today))}</div></div>
      <div class="num">${esc(c.name)}</div>
    </div>
    <div class="box" style="margin-top:18px"><h2>Coordonnées</h2><div class="grid">
      ${c.phone ? `<div>Téléphone : ${esc(c.phone)}</div>` : ''}${c.email ? `<div>Email : ${esc(c.email)}</div>` : ''}
      ${c.address ? `<div>Adresse : ${esc(c.address)}</div>` : ''}${c.taxId ? `<div>Matricule fiscal : ${esc(c.taxId)}</div>` : ''}
      ${c.note ? `<div style="grid-column:1/3">Note : ${esc(c.note)}</div>` : ''}</div></div>
    <div class="boxes">${kpi('Livraisons effectuées', String(delivered.length))}${kpi('Dernière livraison', last ? esc(fmtStamp(last)) : '—')}
      ${kpi('Bons en brouillon', String(s.deliveries.filter((d) => d.status === 'brouillon').length))}</div>
    ${top ? `<h3>Articles les plus livrés</h3><table><thead><tr><th>Code</th><th>Désignation</th><th class="r">Quantité</th></tr></thead><tbody>${top}</tbody></table>` : ''}
    <h3>Historique des livraisons</h3>
    <table><thead><tr><th>N°</th><th class="r">Date</th><th>Contenu</th><th>Statut</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="4" class="muted">Aucune livraison.</td></tr>'}</tbody></table>
  </body></html>`
}

/** Classeur Excel : une feuille « Clients » (fiche + indicateurs) et une feuille « Livraisons » (une ligne par article livré). */
async function exportExcel(): Promise<string | null> {
  const db = getDb()
  const day = (s: string | null): string => (s ? fmtStamp(s) : '')
  const clients = (db.prepare(`SELECT c.*,
      (SELECT COUNT(*) FROM deliveries d WHERE d.client_id = c.id AND d.status = 'livre') AS delivered,
      (SELECT MAX(d.delivered_at) FROM deliveries d WHERE d.client_id = c.id AND d.status = 'livre') AS last
    FROM clients c ORDER BY c.name COLLATE NOCASE`).all() as any[])
    .map((c) => ({ 'Nom': c.name, 'Téléphone': c.phone ?? '', 'Email': c.email ?? '', 'Adresse': c.address ?? '', 'Matricule fiscal': c.tax_id ?? '',
      'Note': c.note ?? '', 'Livraisons effectuées': c.delivered, 'Dernière livraison': day(c.last) }))
  const lines = (db.prepare(`SELECT c.name AS client, d.number, d.created_at, d.delivered_at, d.status, a.code, a.name AS article, i.quantity, a.unit
    FROM deliveries d JOIN clients c ON c.id = d.client_id JOIN delivery_items i ON i.delivery_id = d.id JOIN articles a ON a.id = i.article_id
    WHERE d.status <> 'annule' ORDER BY c.name COLLATE NOCASE, d.id DESC, i.id`).all() as any[])
    .map((l) => ({ 'Client': l.client, 'Bon': l.number, 'Date': day(l.delivered_at ?? l.created_at), 'Statut': DELIVERY_STATUS_LABEL[l.status as keyof typeof DELIVERY_STATUS_LABEL],
      'Code': l.code, 'Désignation': l.article, 'Quantité': l.quantity, 'Unité': l.unit }))

  return saveWorkbook(`clients-${new Date().toISOString().slice(0, 10)}.xlsx`, [
    { name: 'Clients', rows: clients, widths: [30, 16, 28, 36, 18, 30, 12, 18],
      headers: ['Nom', 'Téléphone', 'Email', 'Adresse', 'Matricule fiscal', 'Note', 'Livraisons effectuées', 'Dernière livraison'] },
    { name: 'Livraisons', rows: lines, widths: [30, 14, 12, 10, 12, 36, 10, 8],
      headers: ['Client', 'Bon', 'Date', 'Statut', 'Code', 'Désignation', 'Quantité', 'Unité'] }
  ])
}

export function registerClientHandlers(): void {
  const db = getDb()

  ipcMain.handle('clients:export', async (): Promise<Result<string | null>> => {
    try { return { ok: true, data: await exportExcel() } } catch (err: any) { return { ok: false, error: String(err?.message ?? err) } }
  })

  // Fiche client : coordonnées, historique des livraisons (avec leurs lignes) et articles les plus livrés.
  const getSheet = (id: number): ClientSheet => {
    const row = db.prepare(`${CLIENT_SQL} WHERE c.id = ?`).get(id)
    if (!row) throw new Error('Client introuvable.')
    const lineStmt = db.prepare(`SELECT a.name, a.unit, i.quantity FROM delivery_items i JOIN articles a ON a.id = i.article_id WHERE i.delivery_id = ? ORDER BY i.id`)
    const deliveries = (db.prepare(`SELECT id, number, status, created_at, delivered_at FROM deliveries WHERE client_id = ? ORDER BY id DESC`).all(id) as any[])
      .map((d): ClientDelivery => ({ id: d.id, number: d.number, status: d.status, createdAt: d.created_at, deliveredAt: d.delivered_at, lines: lineStmt.all(d.id) as any[] }))
    const topArticles = db.prepare(`SELECT a.code, a.name, a.unit, SUM(i.quantity) AS quantity
      FROM delivery_items i JOIN deliveries d ON d.id = i.delivery_id JOIN articles a ON a.id = i.article_id
      WHERE d.client_id = ? AND d.status = 'livre' GROUP BY a.id ORDER BY quantity DESC LIMIT 5`).all(id) as any[]
    return { client: toClient(row), deliveries, topArticles }
  }
  handle('clients:get', getSheet)

  ipcMain.handle('clients:pdf', async (_e, id: number): Promise<Result<string | null>> => {
    try {
      const s = getSheet(id)
      const safe = s.client.name.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60)
      return { ok: true, data: await savePdf(sheetHtml(s), `Fiche client - ${safe}.pdf`) }
    } catch (err: any) {
      return { ok: false, error: String(err?.message ?? err) }
    }
  })

  handle('clients:list', (): Client[] =>
    (db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM deliveries d WHERE d.client_id = c.id AND d.status <> 'annule') AS n
      FROM clients c ORDER BY c.name COLLATE NOCASE`).all() as any[])
      .map((r) => ({ id: r.id, name: r.name, phone: r.phone, email: r.email, address: r.address, taxId: r.tax_id, note: r.note, deliveryCount: r.n })))

  handle('clients:save', (id: number | null, c: ClientInput) => {
    if (!c.name.trim()) throw new Error('Le nom du client est obligatoire.')
    const v = [c.name.trim(), c.phone.trim() || null, c.email.trim() || null, c.address.trim() || null, c.taxId.trim() || null, c.note.trim() || null]
    if (id) db.prepare('UPDATE clients SET name=?, phone=?, email=?, address=?, tax_id=?, note=? WHERE id=?').run(...v, id)
    else db.prepare('INSERT INTO clients(name, phone, email, address, tax_id, note) VALUES (?,?,?,?,?,?)').run(...v)
  })

  // Les bons de livraison déjà émis gardent le nom et l'adresse copiés : seul le lien est retiré (ON DELETE SET NULL).
  handle('clients:delete', (id: number) => db.prepare('DELETE FROM clients WHERE id = ?').run(id))
}

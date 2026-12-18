import { ipcMain } from 'electron'
import { getDb } from './db'
import { currentUser } from './auth'
import { insertMovement } from './ipc'
import { getCompany } from './settings'
import { saveWorkbook } from './excel'
import { DOC_CSS, companyBlock, esc, fmtStamp, qtyFmt, savePdf } from './pdf'
import { DELIVERY_STATUS_LABEL, type Delivery, type DeliveryInput, type DeliveryLine, type DeliverySummary, type Result } from '@shared/types'

function handle<T>(channel: string, fn: (...args: any[]) => T): void {
  ipcMain.handle(channel, (_e, ...args): Result<T> => {
    try {
      return { ok: true, data: fn(...args) }
    } catch (err: any) {
      return { ok: false, error: String(err?.message ?? err) }
    }
  })
}

const SUMMARY_SQL = `
  SELECT d.id, d.number, d.recipient_name, d.status, d.created_at, d.delivered_at, d.user_name,
         (SELECT COUNT(*) FROM delivery_items i WHERE i.delivery_id = d.id) AS line_count,
         (SELECT v.id     FROM invoices v WHERE v.delivery_id = d.id AND v.status <> 'annulee' ORDER BY v.id DESC LIMIT 1) AS invoice_id,
         (SELECT v.number FROM invoices v WHERE v.delivery_id = d.id AND v.status <> 'annulee' ORDER BY v.id DESC LIMIT 1) AS invoice_number,
         (SELECT v.status FROM invoices v WHERE v.delivery_id = d.id AND v.status <> 'annulee' ORDER BY v.id DESC LIMIT 1) AS invoice_status
  FROM deliveries d`

const toSummary = (r: any): DeliverySummary => ({
  id: r.id, number: r.number, recipientName: r.recipient_name, status: r.status, lineCount: r.line_count,
  createdAt: r.created_at, deliveredAt: r.delivered_at, userName: r.user_name,
  invoiceId: r.invoice_id, invoiceNumber: r.invoice_number, invoiceStatus: r.invoice_status
})

function getDelivery(id: number): Delivery {
  const db = getDb()
  const r = db.prepare(`${SUMMARY_SQL} WHERE d.id = ?`).get(id) as any
  if (!r) throw new Error('Bon de livraison introuvable.')
  const extra = db.prepare('SELECT recipient_address, recipient_phone, note, client_id FROM deliveries WHERE id = ?').get(id) as any
  const lines = (db.prepare(`SELECT i.id, i.article_id, a.code, a.name, a.unit, i.quantity
    FROM delivery_items i JOIN articles a ON a.id = i.article_id WHERE i.delivery_id = ? ORDER BY i.id`).all(id) as any[])
    .map((l): DeliveryLine => ({ id: l.id, articleId: l.article_id, code: l.code, name: l.name, unit: l.unit, quantity: l.quantity }))
  return { ...toSummary(r), clientId: extra.client_id, recipientAddress: extra.recipient_address, recipientPhone: extra.recipient_phone, note: extra.note, lines }
}

export function nextNumber(): string {
  const year = new Date().getFullYear()
  const last = getDb().prepare(`SELECT number FROM deliveries WHERE number LIKE ? ORDER BY number DESC LIMIT 1`).get(`BL-${year}-%`) as { number: string } | undefined
  return `BL-${year}-${String(last ? Number(last.number.split('-')[2]) + 1 : 1).padStart(4, '0')}`
}

function statusOf(id: number): string {
  const r = getDb().prepare('SELECT status FROM deliveries WHERE id = ?').get(id) as { status: string } | undefined
  if (!r) throw new Error('Bon de livraison introuvable.')
  return r.status
}

function validate(d: DeliveryInput): void {
  if (!d.recipientName.trim()) throw new Error('Le nom du destinataire est obligatoire.')
  if (d.lines.length === 0) throw new Error('Ajoutez au moins un article.')
  const seen = new Set<number>()
  for (const l of d.lines) {
    if (!(l.quantity > 0)) throw new Error('Chaque quantité doit être supérieure à zéro.')
    if (seen.has(l.articleId)) throw new Error('Un article apparaît deux fois dans le bon.')
    seen.add(l.articleId)
  }
}

/** Passe un bon à « livré » : chaque ligne sort du stock dans la même transaction (tout passe ou rien). */
export function deliver(id: number): void {
  const db = getDb()
  db.transaction(() => {
    if (statusOf(id) !== 'brouillon') throw new Error('Ce bon a déjà été validé.')
    const d = getDelivery(id)
    if (d.lines.length === 0) throw new Error('Le bon ne contient aucun article.')
    for (const l of d.lines) {
      try { insertMovement(l.articleId, 'sortie', -l.quantity, `Livraison ${d.number} — ${d.recipientName}`) }
      catch (e: any) { throw new Error(`${l.name} : ${e.message}`) }
    }
    db.prepare(`UPDATE deliveries SET status = 'livre', delivered_at = datetime('now','localtime') WHERE id = ?`).run(id)
  })()
}

function deliveryHtml(d: Delivery): string {
  const co = getCompany()
  const rows = d.lines.map((l, i) => `<tr><td>${i + 1}</td><td class="mono">${esc(l.code)}</td><td>${esc(l.name)}</td>
    <td class="r">${qtyFmt(l.quantity)} ${esc(l.unit)}</td></tr>`).join('')
  const stamp = d.status === 'livre'
    ? `<div class="stamp livre">LIVRÉ${d.deliveredAt ? `<small>le ${fmtStamp(d.deliveredAt)}</small>` : ''}</div>` : ''
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><style>${DOC_CSS}</style></head><body>
    ${stamp}
    ${companyBlock(co)}
    <div class="head">
      <div><h1>BON DE LIVRAISON</h1><div class="muted">${esc(DELIVERY_STATUS_LABEL[d.status])}</div></div>
      <div class="num">${esc(d.number)}<div class="muted">Date : ${esc(fmtStamp(d.createdAt))}</div></div>
    </div>
    <div class="boxes">
      <div class="box"><h2>Destinataire</h2><b>${esc(d.recipientName)}</b>
        ${d.recipientAddress ? `<div>${esc(d.recipientAddress)}</div>` : ''}${d.recipientPhone ? `<div>Tél : ${esc(d.recipientPhone)}</div>` : ''}</div>
      <div class="box"><h2>Livraison</h2>
        <div>Date de livraison : <b>${d.deliveredAt ? esc(fmtStamp(d.deliveredAt)) : 'à confirmer'}</b></div>
        ${d.userName ? `<div class="muted">Établi par ${esc(d.userName)}</div>` : ''}</div>
    </div>
    <table><thead><tr><th>#</th><th>Code</th><th>Désignation</th><th class="r">Quantité livrée</th></tr></thead><tbody>${rows}</tbody></table>
    ${d.note ? `<div class="note"><b>Note :</b> ${esc(d.note)}</div>` : ''}
    <div class="sign"><div>${co.stamp ? `<img src="${co.stamp}">` : '<div style="height:80px"></div>'}Cachet et signature de l'expéditeur</div>
      <div><div style="height:80px"></div>Signature du destinataire (reçu en bon état)</div></div>
  </body></html>`
}

/** Export Excel : feuille « Bons » (un bon par ligne) et feuille « Lignes » (un article livré par ligne). Filtrable par statut. */
async function exportExcel(status?: string): Promise<string | null> {
  const db = getDb()
  const where = status ? 'WHERE d.status = ?' : ''
  const args = status ? [status] : []
  const day = (s: string | null): string => (s ? fmtStamp(s) : '')
  const label = (s: string): string => DELIVERY_STATUS_LABEL[s as keyof typeof DELIVERY_STATUS_LABEL]

  const bons = (db.prepare(`SELECT d.*, c.name AS client_name, (SELECT COUNT(*) FROM delivery_items i WHERE i.delivery_id = d.id) AS n
    FROM deliveries d LEFT JOIN clients c ON c.id = d.client_id ${where} ORDER BY d.id DESC`).all(...args) as any[])
    .map((d) => ({ 'Bon': d.number, 'Date de création': day(d.created_at), 'Date de livraison': day(d.delivered_at), 'Statut': label(d.status),
      'Destinataire': d.recipient_name, 'Adresse': d.recipient_address ?? '', 'Téléphone': d.recipient_phone ?? '', 'Client lié': d.client_name ?? '',
      'Nombre de lignes': d.n, 'Établi par': d.user_name ?? '', 'Note': d.note ?? '' }))
  const lignes = (db.prepare(`SELECT d.number, d.created_at, d.delivered_at, d.status, d.recipient_name, a.code, a.name AS article, i.quantity, a.unit
    FROM deliveries d JOIN delivery_items i ON i.delivery_id = d.id JOIN articles a ON a.id = i.article_id ${where} ORDER BY d.id DESC, i.id`).all(...args) as any[])
    .map((l) => ({ 'Bon': l.number, 'Date': day(l.delivered_at ?? l.created_at), 'Statut': label(l.status), 'Destinataire': l.recipient_name,
      'Code': l.code, 'Désignation': l.article, 'Quantité': l.quantity, 'Unité': l.unit }))

  return saveWorkbook(`bons-de-livraison-${new Date().toISOString().slice(0, 10)}.xlsx`, [
    { name: 'Bons', rows: bons, widths: [14, 16, 16, 10, 28, 32, 16, 26, 10, 20, 30],
      headers: ['Bon', 'Date de création', 'Date de livraison', 'Statut', 'Destinataire', 'Adresse', 'Téléphone', 'Client lié', 'Nombre de lignes', 'Établi par', 'Note'] },
    { name: 'Lignes', rows: lignes, widths: [14, 12, 10, 28, 12, 36, 10, 8],
      headers: ['Bon', 'Date', 'Statut', 'Destinataire', 'Code', 'Désignation', 'Quantité', 'Unité'] }
  ])
}

export function registerDeliveryHandlers(): void {
  const db = getDb()

  ipcMain.handle('deliveries:export', async (_e, status?: string): Promise<Result<string | null>> => {
    try {
      if (status && !(status in DELIVERY_STATUS_LABEL)) throw new Error('Statut invalide.')
      return { ok: true, data: await exportExcel(status || undefined) }
    } catch (err: any) { return { ok: false, error: String(err?.message ?? err) } }
  })

  handle('deliveries:list', (): DeliverySummary[] => (db.prepare(`${SUMMARY_SQL} ORDER BY d.id DESC`).all() as any[]).map(toSummary))
  handle('deliveries:get', (id: number) => getDelivery(id))

  handle('deliveries:save', (id: number | null, d: DeliveryInput): number => {
    validate(d)
    return db.transaction(() => {
      let did = id
      const v = [d.recipientName.trim(), d.recipientAddress.trim() || null, d.recipientPhone.trim() || null, d.note.trim() || null]
      if (id) {
        if (statusOf(id) !== 'brouillon') throw new Error('Seul un brouillon peut être modifié.')
        db.prepare('UPDATE deliveries SET recipient_name=?, recipient_address=?, recipient_phone=?, note=?, client_id=? WHERE id=?').run(...v, d.clientId, id)
        db.prepare('DELETE FROM delivery_items WHERE delivery_id = ?').run(id)
      } else {
        did = Number(db.prepare('INSERT INTO deliveries(recipient_name, recipient_address, recipient_phone, note, client_id, number, user_name) VALUES (?,?,?,?,?,?,?)')
          .run(...v, d.clientId, nextNumber(), currentUser()?.fullName ?? null).lastInsertRowid)
      }
      const ins = db.prepare('INSERT INTO delivery_items(delivery_id, article_id, quantity) VALUES (?,?,?)')
      for (const l of d.lines) ins.run(did, l.articleId, l.quantity)
      return did!
    })()
  })

  handle('deliveries:validate', (id: number) => deliver(id))

  // Annuler un bon livré remet les quantités en stock (entrées « Annulation BL-… »).
  handle('deliveries:cancel', (id: number) => {
    db.transaction(() => {
      const st = statusOf(id)
      if (st === 'annule') throw new Error('Ce bon est déjà annulé.')
      if (st === 'livre') {
        const d = getDelivery(id)
        for (const l of d.lines) insertMovement(l.articleId, 'entree', l.quantity, `Annulation ${d.number}`)
      }
      db.prepare(`UPDATE deliveries SET status = 'annule' WHERE id = ?`).run(id)
    })()
  })

  handle('deliveries:delete', (id: number) => {
    if (statusOf(id) !== 'brouillon') throw new Error('Seul un brouillon peut être supprimé (annulez les autres).')
    db.prepare('DELETE FROM deliveries WHERE id = ?').run(id)
  })

  ipcMain.handle('deliveries:pdf', async (_e, id: number): Promise<Result<string | null>> => {
    try {
      const d = getDelivery(id)
      if (d.status === 'annule') throw new Error('Un bon annulé ne s\'imprime pas.')
      return { ok: true, data: await savePdf(deliveryHtml(d), `${d.number}.pdf`) }
    } catch (err: any) {
      return { ok: false, error: String(err?.message ?? err) }
    }
  })
}

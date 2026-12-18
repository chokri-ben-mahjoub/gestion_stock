import { ipcMain } from 'electron'
import { getDb } from './db'
import { currentUser } from './auth'
import { getCompany } from './settings'
import { saveWorkbook } from './excel'
import { DOC_CSS, companyBlock, dt, esc, fmtDay, fmtStamp, qtyFmt, savePdf } from './pdf'
import { insertMovement } from './ipc'
import { ORDER_STATUS_LABEL, type Order, OrderInput, OrderLine, OrderLineInput, OrderSummary, Result } from '@shared/types'

function handle<T>(channel: string, fn: (...args: any[]) => T): void {
  ipcMain.handle(channel, (_e, ...args): Result<T> => {
    try {
      return { ok: true, data: fn(...args) }
    } catch (err: any) {
      return { ok: false, error: String(err?.message ?? err) }
    }
  })
}

const round3 = (n: number): number => Math.round(n * 1000) / 1000

const SUMMARY_SQL = `
  SELECT o.id, o.number, o.supplier_id, s.name AS supplier_name, o.status, o.expected_date, o.created_at, o.user_name,
         (SELECT COUNT(*) FROM purchase_order_items i WHERE i.order_id = o.id) AS line_count,
         (SELECT COALESCE(SUM(i.quantity * i.unit_price), 0) FROM purchase_order_items i WHERE i.order_id = o.id) AS total
  FROM purchase_orders o JOIN suppliers s ON s.id = o.supplier_id`

const toSummary = (r: any): OrderSummary => ({
  id: r.id, number: r.number, supplierId: r.supplier_id, supplierName: r.supplier_name, status: r.status,
  expectedDate: r.expected_date, total: round3(r.total), lineCount: r.line_count, createdAt: r.created_at, userName: r.user_name
})

function getOrder(id: number): Order {
  const db = getDb()
  const r = db.prepare(`${SUMMARY_SQL} WHERE o.id = ?`).get(id) as any
  if (!r) throw new Error('Bon de commande introuvable.')
  const lines = (db.prepare(`SELECT i.id, i.article_id, a.code, a.name, a.unit, i.quantity, i.received, i.unit_price
    FROM purchase_order_items i JOIN articles a ON a.id = i.article_id WHERE i.order_id = ? ORDER BY i.id`).all(id) as any[])
    .map((l): OrderLine => ({ id: l.id, articleId: l.article_id, code: l.code, name: l.name, unit: l.unit, quantity: l.quantity, received: l.received, unitPrice: l.unit_price }))
  const note = (db.prepare('SELECT note FROM purchase_orders WHERE id = ?').get(id) as { note: string | null }).note
  return { ...toSummary(r), note, lines }
}

export function nextNumber(): string {
  const year = new Date().getFullYear()
  const last = getDb().prepare(`SELECT number FROM purchase_orders WHERE number LIKE ? ORDER BY number DESC LIMIT 1`).get(`BC-${year}-%`) as { number: string } | undefined
  const n = last ? Number(last.number.split('-')[2]) + 1 : 1
  return `BC-${year}-${String(n).padStart(4, '0')}`
}

function validate(o: OrderInput): void {
  if (!o.supplierId) throw new Error('Choisissez un fournisseur.')
  if (o.lines.length === 0) throw new Error('Ajoutez au moins un article.')
  const seen = new Set<number>()
  for (const l of o.lines) {
    if (!(l.quantity > 0)) throw new Error('Chaque quantité doit être supérieure à zéro.')
    if (l.unitPrice < 0) throw new Error('Un prix ne peut pas être négatif.')
    if (seen.has(l.articleId)) throw new Error('Un article apparaît deux fois dans la commande.')
    seen.add(l.articleId)
  }
}

function statusOf(id: number): string {
  const r = getDb().prepare('SELECT status FROM purchase_orders WHERE id = ?').get(id) as { status: string } | undefined
  if (!r) throw new Error('Bon de commande introuvable.')
  return r.status
}

/** Document HTML du bon (mis en page A4, converti en PDF par Chromium). */
function orderHtml(o: Order): string {
  const sup = getDb().prepare('SELECT phone, email, address FROM suppliers WHERE id = ?').get(o.supplierId) as
    { phone: string | null; email: string | null; address: string | null }
  const co = getCompany()
  // Tampon de réception : « REÇU » (vert) ou « REÇU PARTIELLEMENT » (orange), daté du dernier mouvement de réception.
  let stamp = ''
  if (o.status === 'recue' || o.status === 'partielle') {
    const last = getDb().prepare(`SELECT MAX(created_at) AS d FROM movements WHERE type = 'entree' AND note LIKE ?`).get(`Réception ${o.number}%`) as { d: string | null }
    const day = last.d ? `${last.d.slice(8, 10)}/${last.d.slice(5, 7)}/${last.d.slice(0, 4)}` : ''
    stamp = `<div class="stamp ${o.status}">${o.status === 'recue' ? 'REÇU' : 'REÇU<br>PARTIELLEMENT'}${day ? `<small>le ${day}</small>` : ''}</div>`
  }
  const rows = o.lines.map((l, i) => `<tr><td>${i + 1}</td><td class="mono">${esc(l.code)}</td><td>${esc(l.name)}</td>
    <td class="r">${qtyFmt(l.quantity)} ${esc(l.unit)}</td><td class="r">${dt(l.unitPrice)}</td><td class="r">${dt(l.quantity * l.unitPrice)}</td></tr>`).join('')
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><style>${DOC_CSS}</style></head><body>
    ${stamp}
    ${companyBlock(co)}
    <div class="head">
      <div><h1>BON DE COMMANDE</h1><div class="muted">${esc(ORDER_STATUS_LABEL[o.status])}</div></div>
      <div class="num">${esc(o.number)}<div class="muted">Date : ${esc(o.createdAt.slice(8, 10) + '/' + o.createdAt.slice(5, 7) + '/' + o.createdAt.slice(0, 4))}</div></div>
    </div>
    <div class="boxes">
      <div class="box"><h2>Fournisseur</h2><b>${esc(o.supplierName)}</b>
        ${sup.address ? `<div>${esc(sup.address)}</div>` : ''}${sup.phone ? `<div>Tél : ${esc(sup.phone)}</div>` : ''}${sup.email ? `<div>${esc(sup.email)}</div>` : ''}</div>
      <div class="box"><h2>Livraison</h2>
        <div>Date souhaitée : <b>${o.expectedDate ? esc(fmtDay(o.expectedDate)) : 'dès que possible'}</b></div>
        ${o.userName ? `<div class="muted">Établi par ${esc(o.userName)}</div>` : ''}</div>
    </div>
    <table><thead><tr><th>#</th><th>Code</th><th>Désignation</th><th class="r">Quantité</th><th class="r">Prix unit.</th><th class="r">Total</th></tr></thead>
      <tbody>${rows}</tbody></table>
    <div class="total"><span>Total</span><span>${dt(o.total)}</span></div>
    ${o.note ? `<div class="note"><b>Note :</b> ${esc(o.note)}</div>` : ''}
    <div class="sign"><div>${co.stamp ? `<img src="${co.stamp}">` : '<div style="height:80px"></div>'}Cachet et signature de l'acheteur</div><div>Accusé de réception du fournisseur</div></div>
  </body></html>`
}

async function exportOrderPdf(id: number): Promise<string | null> {
  const o = getOrder(id)
  if (o.status === 'annulee') throw new Error('Un bon annulé ne s\'imprime pas.')
  return savePdf(orderHtml(o), `${o.number}.pdf`)
}

/** Export Excel : feuille « Bons » (un bon par ligne) et feuille « Lignes » (un article commandé par ligne). Filtrable par statut. */
async function exportExcel(status?: string): Promise<string | null> {
  const db = getDb()
  const where = status ? 'WHERE o.status = ?' : ''
  const args = status ? [status] : []
  const day = (s: string | null): string => (s ? fmtStamp(s) : '')
  const label = (s: string): string => ORDER_STATUS_LABEL[s as keyof typeof ORDER_STATUS_LABEL]

  const bons = (db.prepare(`${SUMMARY_SQL} ${where} ORDER BY o.id DESC`).all(...args) as any[]).map((r) => {
    const o = toSummary(r)
    const note = (db.prepare('SELECT note FROM purchase_orders WHERE id = ?').get(o.id) as { note: string | null }).note
    return { 'Bon': o.number, 'Date': day(o.createdAt), 'Fournisseur': o.supplierName, 'Livraison souhaitée': day(o.expectedDate), 'Statut': label(o.status),
      'Nombre de lignes': o.lineCount, 'Total (DT)': o.total, 'Établi par': o.userName ?? '', 'Note': note ?? '' }
  })
  const lignes = (db.prepare(`SELECT o.number, o.created_at, o.status, s.name AS supplier, a.code, a.name AS article, a.unit, i.quantity, i.received, i.unit_price
    FROM purchase_orders o JOIN suppliers s ON s.id = o.supplier_id JOIN purchase_order_items i ON i.order_id = o.id JOIN articles a ON a.id = i.article_id
    ${where} ORDER BY o.id DESC, i.id`).all(...args) as any[])
    .map((l) => ({ 'Bon': l.number, 'Date': day(l.created_at), 'Fournisseur': l.supplier, 'Statut': label(l.status), 'Code': l.code, 'Désignation': l.article,
      'Unité': l.unit, 'Quantité commandée': l.quantity, 'Quantité reçue': l.received, 'Reste à recevoir': round3(Math.max(l.quantity - l.received, 0)),
      'Prix unitaire (DT)': l.unit_price, 'Total ligne (DT)': round3(l.quantity * l.unit_price) }))

  return saveWorkbook(`bons-de-commande-${new Date().toISOString().slice(0, 10)}.xlsx`, [
    { name: 'Bons', rows: bons, widths: [15, 12, 28, 18, 20, 10, 14, 20, 30],
      headers: ['Bon', 'Date', 'Fournisseur', 'Livraison souhaitée', 'Statut', 'Nombre de lignes', 'Total (DT)', 'Établi par', 'Note'] },
    { name: 'Lignes', rows: lignes, widths: [15, 12, 28, 20, 12, 36, 8, 12, 12, 12, 14, 14],
      headers: ['Bon', 'Date', 'Fournisseur', 'Statut', 'Code', 'Désignation', 'Unité', 'Quantité commandée', 'Quantité reçue', 'Reste à recevoir', 'Prix unitaire (DT)', 'Total ligne (DT)'] }
  ])
}

export function registerOrderHandlers(): void {
  const db = getDb()

  ipcMain.handle('orders:export', async (_e, status?: string): Promise<Result<string | null>> => {
    try {
      if (status && !(status in ORDER_STATUS_LABEL)) throw new Error('Statut invalide.')
      return { ok: true, data: await exportExcel(status || undefined) }
    } catch (err: any) { return { ok: false, error: String(err?.message ?? err) } }
  })

  handle('orders:list', (): OrderSummary[] => (db.prepare(`${SUMMARY_SQL} ORDER BY o.id DESC`).all() as any[]).map(toSummary))
  handle('orders:get', (id: number) => getOrder(id))
  ipcMain.handle('orders:pdf', async (_e, id: number): Promise<Result<string | null>> => {
    try { return { ok: true, data: await exportOrderPdf(id) } }
    catch (err: any) { return { ok: false, error: String(err?.message ?? err) } }
  })

  // Création ou modification (uniquement tant que le bon est en brouillon).
  handle('orders:save', (id: number | null, o: OrderInput): number => {
    validate(o)
    return db.transaction(() => {
      let orderId = id
      if (id) {
        if (statusOf(id) !== 'brouillon') throw new Error('Seul un brouillon peut être modifié.')
        db.prepare('UPDATE purchase_orders SET supplier_id=?, expected_date=?, note=? WHERE id=?')
          .run(o.supplierId, o.expectedDate || null, o.note.trim() || null, id)
        db.prepare('DELETE FROM purchase_order_items WHERE order_id = ?').run(id)
      } else {
        orderId = Number(db.prepare('INSERT INTO purchase_orders(number, supplier_id, expected_date, note, user_name) VALUES (?,?,?,?,?)')
          .run(nextNumber(), o.supplierId, o.expectedDate || null, o.note.trim() || null, currentUser()?.fullName ?? null).lastInsertRowid)
      }
      const ins = db.prepare('INSERT INTO purchase_order_items(order_id, article_id, quantity, unit_price) VALUES (?,?,?,?)')
      for (const l of o.lines) ins.run(orderId, l.articleId, l.quantity, l.unitPrice)
      return orderId!
    })()
  })

  handle('orders:send', (id: number) => {
    if (statusOf(id) !== 'brouillon') throw new Error('Ce bon a déjà été envoyé.')
    db.prepare(`UPDATE purchase_orders SET status = 'envoyee' WHERE id = ?`).run(id)
  })

  // Réception (totale ou partielle) : chaque ligne reçue crée une entrée de stock dans la même transaction.
  handle('orders:receive', (id: number, qty: Record<number, number>, note: string) => {
    db.transaction(() => {
      const st = statusOf(id)
      if (st !== 'envoyee' && st !== 'partielle') throw new Error('Ce bon ne peut pas être réceptionné dans son état actuel.')
      const number = (db.prepare('SELECT number FROM purchase_orders WHERE id = ?').get(id) as { number: string }).number
      const lines = db.prepare('SELECT id, article_id, quantity, received FROM purchase_order_items WHERE order_id = ?').all(id) as any[]
      let any = false
      for (const l of lines) {
        const q = Number(qty[l.id] ?? 0)
        if (!(q > 0)) continue
        if (round3(l.received + q) > l.quantity) throw new Error('Quantité reçue supérieure à la quantité restante.')
        insertMovement(l.article_id, 'entree', q, `Réception ${number}${note.trim() ? ' — ' + note.trim() : ''}`)
        db.prepare('UPDATE purchase_order_items SET received = ? WHERE id = ?').run(round3(l.received + q), l.id)
        any = true
      }
      if (!any) throw new Error('Saisissez au moins une quantité reçue.')
      const left = (db.prepare('SELECT COUNT(*) n FROM purchase_order_items WHERE order_id = ? AND received < quantity').get(id) as { n: number }).n
      db.prepare('UPDATE purchase_orders SET status = ? WHERE id = ?').run(left === 0 ? 'recue' : 'partielle', id)
    })()
  })

  // Annulation : un bon déjà partiellement reçu ne s'annule pas (le stock est entré) ; on laisse l'état tel quel.
  handle('orders:cancel', (id: number) => {
    const st = statusOf(id)
    if (st !== 'brouillon' && st !== 'envoyee') throw new Error('Seul un bon brouillon ou envoyé (sans réception) peut être annulé.')
    db.prepare(`UPDATE purchase_orders SET status = 'annulee' WHERE id = ?`).run(id)
  })

  handle('orders:delete', (id: number) => {
    if (statusOf(id) !== 'brouillon') throw new Error('Seul un brouillon peut être supprimé (annulez les autres).')
    db.prepare('DELETE FROM purchase_orders WHERE id = ?').run(id)
  })

  // Suggestion : articles du fournisseur dont le stock est sous le seuil, pour atteindre 2 × le seuil.
  handle('orders:suggest', (supplierId: number): OrderLineInput[] =>
    (db.prepare(`SELECT id, stock, min_stock, purchase_price FROM articles
      WHERE active = 1 AND supplier_id = ? AND stock <= min_stock ORDER BY name COLLATE NOCASE`).all(supplierId) as any[])
      .map((a) => ({ articleId: a.id, quantity: Math.max(round3(a.min_stock * 2 - a.stock), 1), unitPrice: a.purchase_price })))
}

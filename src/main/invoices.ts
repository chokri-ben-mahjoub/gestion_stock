import { ipcMain } from 'electron'
import { getDb } from './db'
import { currentUser } from './auth'
import { getCompany } from './settings'
import { DOC_CSS, companyBlock, dt, esc, fmtDay, fmtStamp, qtyFmt, savePdf } from './pdf'
import {
  INVOICE_STATUS_LABEL, PAYMENT_LABEL,
  type Invoice, type InvoiceInput, type InvoiceLine, type InvoiceSummary, type InvoiceTotals, type PaymentMethod, type Result
} from '@shared/types'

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

/** Totaux : HT, TVA ventilée par taux, TTC. La TVA est calculée par taux (sur la base cumulée), pas ligne par ligne. */
export function totalsOf(lines: InvoiceLine[]): InvoiceTotals {
  const byRate = new Map<number, number>()
  for (const l of lines) byRate.set(l.vatRate, (byRate.get(l.vatRate) ?? 0) + l.quantity * l.unitPrice)
  const vat = [...byRate.entries()].sort((a, b) => a[0] - b[0]).map(([rate, base]) => ({ rate, base: round3(base), amount: round3((base * rate) / 100) }))
  const ht = round3(vat.reduce((s, v) => s + v.base, 0))
  const tva = round3(vat.reduce((s, v) => s + v.amount, 0))
  return { ht, vat, tva, ttc: round3(ht + tva) }
}

const linesOf = (id: number): InvoiceLine[] =>
  (getDb().prepare('SELECT article_id, description, quantity, unit_price, vat_rate FROM invoice_items WHERE invoice_id = ? ORDER BY id').all(id) as any[])
    .map((l) => ({ articleId: l.article_id, description: l.description, quantity: l.quantity, unitPrice: l.unit_price, vatRate: l.vat_rate }))

function getInvoice(id: number): Invoice {
  const r = getDb().prepare('SELECT * FROM invoices WHERE id = ?').get(id) as any
  if (!r) throw new Error('Facture introuvable.')
  const lines = linesOf(id)
  const totals = totalsOf(lines)
  return {
    id: r.id, number: r.number, clientName: r.customer_name, status: r.status, issueDate: r.issue_date, dueDate: r.due_date,
    totalHt: totals.ht, totalTtc: totals.ttc, createdAt: r.created_at,
    clientId: r.client_id, customerAddress: r.customer_address, customerPhone: r.customer_phone, customerTaxId: r.customer_tax_id, note: r.note,
    paymentMethod: r.payment_method, paidAt: r.paid_at, userName: r.user_name, lines, totals
  }
}

function nextNumber(): string {
  const year = new Date().getFullYear()
  const last = getDb().prepare(`SELECT number FROM invoices WHERE number LIKE ? ORDER BY number DESC LIMIT 1`).get(`FAC-${year}-%`) as { number: string } | undefined
  return `FAC-${year}-${String(last ? Number(last.number.split('-')[2]) + 1 : 1).padStart(4, '0')}`
}

function statusOf(id: number): string {
  const r = getDb().prepare('SELECT status FROM invoices WHERE id = ?').get(id) as { status: string } | undefined
  if (!r) throw new Error('Facture introuvable.')
  return r.status
}

const isDay = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s)

function validate(i: InvoiceInput): void {
  if (!i.customerName.trim()) throw new Error('Le nom du client est obligatoire.')
  if (!isDay(i.issueDate)) throw new Error('Date de facture invalide.')
  if (i.dueDate && (!isDay(i.dueDate) || i.dueDate < i.issueDate)) throw new Error("L'échéance ne peut pas précéder la date de facture.")
  if (i.lines.length === 0) throw new Error('Ajoutez au moins une ligne.')
  for (const l of i.lines) {
    if (!l.description.trim()) throw new Error('Chaque ligne doit avoir une désignation.')
    if (!(l.quantity > 0)) throw new Error('Chaque quantité doit être supérieure à zéro.')
    if (l.unitPrice < 0 || l.vatRate < 0) throw new Error('Prix et TVA ne peuvent pas être négatifs.')
  }
}

function invoiceHtml(inv: Invoice): string {
  const co = getCompany()
  const rows = inv.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.description)}</td><td class="r">${qtyFmt(l.quantity)}</td>
    <td class="r">${dt(l.unitPrice)}</td><td class="r">${qtyFmt(l.vatRate)} %</td><td class="r">${dt(l.quantity * l.unitPrice)}</td></tr>`).join('')
  const vatRows = inv.totals.vat.map((v) => `<tr><td>TVA ${qtyFmt(v.rate)} % <span class="muted">(base ${dt(v.base)})</span></td><td class="r">${dt(v.amount)}</td></tr>`).join('')
  const stamp = inv.status === 'payee'
    ? `<div class="stamp recue">PAYÉE${inv.paidAt ? `<small>le ${fmtStamp(inv.paidAt)}</small>` : ''}</div>`
    : inv.status === 'brouillon' ? '<div class="stamp brouillon">BROUILLON</div>' : ''
  const title = inv.number ?? 'Brouillon'
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><style>${DOC_CSS}
    .stamp.brouillon { color: #777; font-size: 56pt; }
    .tot { width: 320px; margin-left: auto; margin-top: 14px; }
    .tot td { border: 0; padding: 4px 8px; }
    .tot tr.ttc td { border-top: 2px solid #0f8a73; font-size: 13pt; font-weight: 700; padding-top: 8px; }
  </style></head><body>
    ${stamp}
    ${companyBlock(co)}
    <div class="head">
      <div><h1>FACTURE</h1><div class="muted">${esc(INVOICE_STATUS_LABEL[inv.status])}</div></div>
      <div class="num">${esc(title)}<div class="muted">Date : ${esc(fmtDay(inv.issueDate))}</div>${inv.dueDate ? `<div class="muted">Échéance : ${esc(fmtDay(inv.dueDate))}</div>` : ''}</div>
    </div>
    <div class="boxes">
      <div class="box"><h2>Facturé à</h2><b>${esc(inv.clientName)}</b>
        ${inv.customerAddress ? `<div>${esc(inv.customerAddress)}</div>` : ''}${inv.customerPhone ? `<div>Tél : ${esc(inv.customerPhone)}</div>` : ''}${inv.customerTaxId ? `<div>MF : ${esc(inv.customerTaxId)}</div>` : ''}</div>
      <div class="box"><h2>Règlement</h2>
        ${inv.status === 'payee' ? `<div>Payée${inv.paymentMethod ? ` par <b>${esc(PAYMENT_LABEL[inv.paymentMethod])}</b>` : ''}${inv.paidAt ? ` le ${esc(fmtStamp(inv.paidAt))}` : ''}</div>`
          : `<div>À régler${inv.dueDate ? ` avant le <b>${esc(fmtDay(inv.dueDate))}</b>` : ' à réception'}</div>`}
        ${inv.userName ? `<div class="muted">Établie par ${esc(inv.userName)}</div>` : ''}</div>
    </div>
    <table><thead><tr><th>#</th><th>Désignation</th><th class="r">Qté</th><th class="r">PU HT</th><th class="r">TVA</th><th class="r">Total HT</th></tr></thead><tbody>${rows}</tbody></table>
    <table class="tot"><tbody>
      <tr><td>Total HT</td><td class="r">${dt(inv.totals.ht)}</td></tr>
      ${vatRows}
      <tr class="ttc"><td>Total TTC</td><td class="r">${dt(inv.totals.ttc)}</td></tr>
    </tbody></table>
    ${inv.note ? `<div class="note"><b>Note :</b> ${esc(inv.note)}</div>` : ''}
    <div class="sign"><div>${co.stamp ? `<img src="${co.stamp}">` : '<div style="height:80px"></div>'}Cachet et signature</div><div></div></div>
  </body></html>`
}

export function registerInvoiceHandlers(): void {
  const db = getDb()

  handle('invoices:list', (): InvoiceSummary[] => {
    const ids = db.prepare('SELECT id FROM invoices ORDER BY id DESC').all() as { id: number }[]
    return ids.map(({ id }) => {
      const { clientId, customerAddress, customerPhone, customerTaxId, note, paymentMethod, paidAt, userName, lines, totals, ...summary } = getInvoice(id)
      return summary
    })
  })
  handle('invoices:get', (id: number) => getInvoice(id))

  // Crée un brouillon de facture à partir d'un bon LIVRÉ : client, lignes (prix de vente actuels, TVA 19 % par défaut) et lien vers le bon.
  handle('invoices:fromDelivery', (deliveryId: number): number => {
    return db.transaction(() => {
      const d = db.prepare(`SELECT d.*, c.tax_id FROM deliveries d LEFT JOIN clients c ON c.id = d.client_id WHERE d.id = ?`).get(deliveryId) as any
      if (!d) throw new Error('Bon de livraison introuvable.')
      if (d.status !== 'livre') throw new Error('Seul un bon livré peut être facturé.')
      const existing = db.prepare(`SELECT id, number, status FROM invoices WHERE delivery_id = ? AND status <> 'annulee' ORDER BY id DESC LIMIT 1`).get(deliveryId) as any
      if (existing) throw new Error(`Ce bon est déjà facturé (${existing.number ?? 'brouillon de facture'}).`)
      const items = db.prepare(`SELECT a.id AS article_id, a.name, a.sale_price, i.quantity FROM delivery_items i JOIN articles a ON a.id = i.article_id WHERE i.delivery_id = ? ORDER BY i.id`).all(deliveryId) as any[]
      if (items.length === 0) throw new Error('Le bon ne contient aucun article.')
      const id = Number(db.prepare(`INSERT INTO invoices(client_id, customer_name, customer_address, customer_phone, customer_tax_id, issue_date, note, user_name, delivery_id)
        VALUES (?,?,?,?,?,date('now','localtime'),?,?,?)`).run(d.client_id, d.recipient_name, d.recipient_address, d.recipient_phone, d.tax_id ?? null,
        `Facture du bon de livraison ${d.number}`, currentUser()?.fullName ?? null, deliveryId).lastInsertRowid)
      const ins = db.prepare('INSERT INTO invoice_items(invoice_id, article_id, description, quantity, unit_price, vat_rate) VALUES (?,?,?,?,?,19)')
      for (const it of items) ins.run(id, it.article_id, it.name, it.quantity, it.sale_price)
      return id
    })()
  })

  handle('invoices:save', (id: number | null, i: InvoiceInput): number => {
    validate(i)
    return db.transaction(() => {
      let iid = id
      const v = [i.clientId, i.customerName.trim(), i.customerAddress.trim() || null, i.customerPhone.trim() || null, i.customerTaxId.trim() || null,
        i.issueDate, i.dueDate || null, i.note.trim() || null]
      if (id) {
        if (statusOf(id) !== 'brouillon') throw new Error('Seul un brouillon peut être modifié.')
        db.prepare(`UPDATE invoices SET client_id=?, customer_name=?, customer_address=?, customer_phone=?, customer_tax_id=?, issue_date=?, due_date=?, note=? WHERE id=?`).run(...v, id)
        db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(id)
      } else {
        iid = Number(db.prepare(`INSERT INTO invoices(client_id, customer_name, customer_address, customer_phone, customer_tax_id, issue_date, due_date, note, user_name)
          VALUES (?,?,?,?,?,?,?,?,?)`).run(...v, currentUser()?.fullName ?? null).lastInsertRowid)
      }
      const ins = db.prepare('INSERT INTO invoice_items(invoice_id, article_id, description, quantity, unit_price, vat_rate) VALUES (?,?,?,?,?,?)')
      for (const l of i.lines) ins.run(iid, l.articleId, l.description.trim(), l.quantity, l.unitPrice, l.vatRate)
      return iid!
    })()
  })

  // La validation attribue le numéro définitif et fige la facture. Elle ne modifie pas le stock (les sorties se font par bon de livraison).
  handle('invoices:validate', (id: number) => {
    db.transaction(() => {
      if (statusOf(id) !== 'brouillon') throw new Error('Cette facture est déjà validée.')
      db.prepare(`UPDATE invoices SET status = 'validee', number = ? WHERE id = ?`).run(nextNumber(), id)
    })()
  })

  handle('invoices:pay', (id: number, method: PaymentMethod) => {
    if (!(method in PAYMENT_LABEL)) throw new Error('Mode de règlement invalide.')
    if (statusOf(id) !== 'validee') throw new Error('Seule une facture validée et non payée peut être réglée.')
    db.prepare(`UPDATE invoices SET status = 'payee', payment_method = ?, paid_at = date('now','localtime') WHERE id = ?`).run(method, id)
  })

  // Une facture validée ne se supprime jamais (le numéro reste utilisé) : on l'annule.
  handle('invoices:cancel', (id: number) => {
    if (statusOf(id) !== 'validee') throw new Error('Seule une facture validée et non payée peut être annulée.')
    db.prepare(`UPDATE invoices SET status = 'annulee' WHERE id = ?`).run(id)
  })

  handle('invoices:delete', (id: number) => {
    if (statusOf(id) !== 'brouillon') throw new Error('Seul un brouillon peut être supprimé (annulez les autres).')
    db.prepare('DELETE FROM invoices WHERE id = ?').run(id)
  })

  ipcMain.handle('invoices:pdf', async (_e, id: number): Promise<Result<string | null>> => {
    try {
      const inv = getInvoice(id)
      if (inv.status === 'annulee') throw new Error("Une facture annulée ne s'imprime pas.")
      return { ok: true, data: await savePdf(invoiceHtml(inv), `${inv.number ?? 'Facture-brouillon-' + inv.id}.pdf`) }
    } catch (err: any) {
      return { ok: false, error: String(err?.message ?? err) }
    }
  })
}

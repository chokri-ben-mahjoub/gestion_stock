import { useCallback, useEffect, useMemo, useState } from 'react'
import { BadgeCheck, CheckCircle2, Eye, FileDown, Plus, Trash2, Wallet, XCircle } from 'lucide-react'
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select } from '../components'
import { useCanWrite } from '../lib/auth'
import { fmtDateTime, formatMoney, unwrap } from '../lib/utils'
import {
  INVOICE_STATUS_LABEL, PAYMENT_LABEL, VAT_RATES,
  type Article, type Client, type Invoice, type InvoiceStatus, type InvoiceSummary, type PaymentMethod
} from '@shared/types'
import type { Notify } from '../App'

const TONE: Record<InvoiceStatus, 'muted' | 'warning' | 'success' | 'destructive'> = { brouillon: 'muted', validee: 'warning', payee: 'success', annulee: 'destructive' }
const num = (v: string) => Number(v.replace(',', '.')) || 0
const today = () => new Date().toISOString().slice(0, 10)
const day = (s: string | null) => (s ? s.split('-').reverse().join('/') : '')

interface Draft { articleId: number | null; description: string; quantity: string; unitPrice: string; vatRate: number }

/** Totaux affichés en direct pendant la saisie (le serveur les recalcule à l'identique). */
function liveTotals(lines: Draft[]) {
  const byRate = new Map<number, number>()
  for (const l of lines) byRate.set(l.vatRate, (byRate.get(l.vatRate) ?? 0) + num(l.quantity) * num(l.unitPrice))
  const vat = [...byRate.entries()].sort((a, b) => a[0] - b[0]).map(([rate, base]) => ({ rate, base, amount: (base * rate) / 100 }))
  const ht = vat.reduce((s, v) => s + v.base, 0)
  const tva = vat.reduce((s, v) => s + v.amount, 0)
  return { vat, ht, tva, ttc: ht + tva }
}

function InvoiceDialog({ invoice, articles, clients, onClose, onChanged, notify }: {
  invoice: Invoice | null; articles: Article[]; clients: Client[]; onClose: () => void; onChanged: () => void; notify: Notify
}) {
  const canWrite = useCanWrite()
  const editable = canWrite && (!invoice || invoice.status === 'brouillon')
  const [clientId, setClientId] = useState<number | null>(invoice?.clientId ?? null)
  const [name, setName] = useState(invoice?.clientName ?? '')
  const [address, setAddress] = useState(invoice?.customerAddress ?? '')
  const [phone, setPhone] = useState(invoice?.customerPhone ?? '')
  const [taxId, setTaxId] = useState(invoice?.customerTaxId ?? '')
  const [issueDate, setIssueDate] = useState(invoice?.issueDate ?? today())
  const [dueDate, setDueDate] = useState(invoice?.dueDate ?? '')
  const [note, setNote] = useState(invoice?.note ?? '')
  const [lines, setLines] = useState<Draft[]>(invoice?.lines.map((l) => ({ ...l, quantity: String(l.quantity), unitPrice: String(l.unitPrice) })) ?? [])
  const [pick, setPick] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('especes')
  const t = useMemo(() => liveTotals(lines), [lines])

  const patch = (i: number, p: Partial<Draft>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)))
  const addArticle = (id: number) => {
    const a = articles.find((x) => x.id === id)
    if (a) setLines((ls) => [...ls, { articleId: a.id, description: a.name, quantity: '1', unitPrice: String(a.salePrice), vatRate: 19 }])
    setPick('')
  }

  const payload = () => ({
    clientId, customerName: name, customerAddress: address, customerPhone: phone, customerTaxId: taxId, issueDate, dueDate, note,
    lines: lines.map((l) => ({ articleId: l.articleId, description: l.description, quantity: num(l.quantity), unitPrice: num(l.unitPrice), vatRate: l.vatRate }))
  })

  async function save(after?: 'validate' | 'pdf') {
    try {
      const id = await unwrap<number>(window.api.invoices.save(invoice?.id ?? null, payload()))
      if (after === 'validate') await unwrap(window.api.invoices.validate(id))
      if (after === 'pdf') { const p = await unwrap<string | null>(window.api.invoices.pdf(id)); if (p) notify(`PDF enregistré : ${p}`) }
      else notify(after === 'validate' ? 'Facture validée : numéro attribué.' : 'Facture enregistrée.')
      onChanged()
    } catch (e: any) { notify(e.message, 'error') }
  }
  async function run(p: Promise<unknown>, ok: string) {
    try { await unwrap(p); notify(ok); onChanged() } catch (e: any) { notify(e.message, 'error') }
  }
  async function pdf() {
    try { const p = await unwrap<string | null>(window.api.invoices.pdf(invoice!.id)); if (p) notify(`PDF enregistré : ${p}`) }
    catch (e: any) { notify(e.message, 'error') }
  }

  const title = invoice ? `${invoice.number ?? 'Facture brouillon'} — ${INVOICE_STATUS_LABEL[invoice.status]}` : 'Nouvelle facture'
  return (
    <Modal title={title} onClose={onClose} wide>
      <div className="space-y-4">
        {editable && (
          <Field label="Client (pré-remplit les champs)">
            <Select value={clientId ?? ''} onChange={(e) => {
              const c = clients.find((x) => x.id === Number(e.target.value))
              setClientId(c?.id ?? null)
              if (c) { setName(c.name); setAddress(c.address ?? ''); setPhone(c.phone ?? ''); setTaxId(c.taxId ?? '') }
            }}>
              <option value="">— Saisie libre —</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
        )}
        <div className="grid grid-cols-4 gap-3">
          <Field label="Nom du client *" className="col-span-2"><Input value={name} onChange={(e) => setName(e.target.value)} disabled={!editable} /></Field>
          <Field label="Téléphone"><Input value={phone} onChange={(e) => setPhone(e.target.value)} disabled={!editable} /></Field>
          <Field label="Matricule fiscal"><Input value={taxId} onChange={(e) => setTaxId(e.target.value)} disabled={!editable} /></Field>
          <Field label="Adresse" className="col-span-2"><Input value={address} onChange={(e) => setAddress(e.target.value)} disabled={!editable} /></Field>
          <Field label="Date de facture"><Input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} disabled={!editable} /></Field>
          <Field label="Échéance"><Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} disabled={!editable} /></Field>
        </div>

        {editable && (
          <div className="flex gap-2">
            <Select value={pick} onChange={(e) => e.target.value && addArticle(Number(e.target.value))}>
              <option value="">+ Ajouter un article…</option>
              {articles.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name} ({formatMoney(a.salePrice)})</option>)}
            </Select>
            <Button type="button" variant="outline" className="shrink-0" onClick={() => setLines([...lines, { articleId: null, description: '', quantity: '1', unitPrice: '0', vatRate: 19 }])}>
              + Ligne libre
            </Button>
          </div>
        )}

        <div className="max-h-64 overflow-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted text-left text-xs uppercase text-muted-foreground">
              <tr><th className="p-2">Désignation</th><th className="w-20">Qté</th><th className="w-28">PU HT (DT)</th><th className="w-24">TVA</th><th className="w-32 text-right">Total HT</th>{editable && <th className="w-10" />}</tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i} className="border-t">
                  <td className="p-1.5"><Input className="h-8" value={l.description} disabled={!editable} onChange={(e) => patch(i, { description: e.target.value })} /></td>
                  <td><Input className="h-8" inputMode="decimal" value={l.quantity} disabled={!editable} onChange={(e) => patch(i, { quantity: e.target.value })} /></td>
                  <td><Input className="h-8" inputMode="decimal" value={l.unitPrice} disabled={!editable} onChange={(e) => patch(i, { unitPrice: e.target.value })} /></td>
                  <td><Select className="h-8" value={l.vatRate} disabled={!editable} onChange={(e) => patch(i, { vatRate: Number(e.target.value) })}>
                    {VAT_RATES.map((r) => <option key={r} value={r}>{r} %</option>)}</Select></td>
                  <td className="tnum pr-2 text-right">{formatMoney(num(l.quantity) * num(l.unitPrice))}</td>
                  {editable && <td><Button type="button" variant="ghost" size="icon" onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 size={15} className="text-destructive" /></Button></td>}
                </tr>
              ))}
              {lines.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">Aucune ligne.</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="flex items-start justify-between gap-6">
          <Field label="Note" className="flex-1"><Input value={note} onChange={(e) => setNote(e.target.value)} disabled={!editable} /></Field>
          <div className="tnum w-72 space-y-1 text-sm">
            <div className="flex justify-between"><span>Total HT</span><span>{formatMoney(t.ht)}</span></div>
            {t.vat.map((v) => <div key={v.rate} className="flex justify-between text-muted-foreground"><span>TVA {v.rate} %</span><span>{formatMoney(v.amount)}</span></div>)}
            <div className="flex justify-between border-t pt-1 text-base font-semibold"><span>Total TTC</span><span>{formatMoney(t.ttc)}</span></div>
          </div>
        </div>
        {invoice && <p className="text-xs text-muted-foreground">Créée le {fmtDateTime(invoice.createdAt)}{invoice.userName && ` par ${invoice.userName}`}
          {invoice.status === 'payee' && invoice.paidAt && ` · payée le ${day(invoice.paidAt)}${invoice.paymentMethod ? ` (${PAYMENT_LABEL[invoice.paymentMethod]})` : ''}`}</p>}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {editable ? (<>
            <Button variant="outline" onClick={() => save('pdf')}><FileDown size={16} /> Enregistrer + PDF</Button>
            <Button variant="outline" onClick={() => save()}>Enregistrer le brouillon</Button>
            <Button onClick={() => confirm('Valider la facture ? Un numéro définitif est attribué et elle ne sera plus modifiable.') && save('validate')}>
              <CheckCircle2 size={16} /> Valider
            </Button>
          </>) : invoice && (<>
            {invoice.status !== 'annulee' && <Button variant="outline" onClick={pdf}><FileDown size={16} /> PDF</Button>}
            {canWrite && invoice.status === 'validee' && (<>
              <Button variant="outline" onClick={() => confirm(`Annuler ${invoice.number} ?`) && run(window.api.invoices.cancel(invoice.id), 'Facture annulée.')}><XCircle size={16} /> Annuler</Button>
              <Select className="w-44" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                {(Object.keys(PAYMENT_LABEL) as PaymentMethod[]).map((m) => <option key={m} value={m}>{PAYMENT_LABEL[m]}</option>)}
              </Select>
              <Button onClick={() => run(window.api.invoices.pay(invoice.id, method), 'Facture marquée comme payée.')}><Wallet size={16} /> Marquer payée</Button>
            </>)}
          </>)}
          <Button variant="outline" onClick={onClose}>Fermer</Button>
        </div>
      </div>
    </Modal>
  )
}

export default function InvoicesPage({ notify, openId, onOpened }: { notify: Notify; openId?: number | null; onOpened?: () => void }) {
  const canWrite = useCanWrite()
  const [rows, setRows] = useState<InvoiceSummary[]>([])
  const [articles, setArticles] = useState<Article[]>([])
  const [clients, setClients] = useState<Client[]>([])
  const [status, setStatus] = useState('')
  const [open, setOpen] = useState<Invoice | 'new' | null>(null)

  const load = useCallback(async () => {
    try {
      const [i, a, c] = await Promise.all([unwrap<InvoiceSummary[]>(window.api.invoices.list()), unwrap<Article[]>(window.api.articles.list()), unwrap<Client[]>(window.api.clients.list())])
      setRows(i); setArticles(a); setClients(c)
    } catch (e: any) { notify(e.message, 'error') }
  }, [notify])
  useEffect(() => { load() }, [load])

  // Ouverture demandée depuis une autre page (ex. facture créée à partir d'un bon de livraison).
  useEffect(() => {
    if (!openId) return
    unwrap<Invoice>(window.api.invoices.get(openId)).then(setOpen).catch((e) => notify(e.message, 'error')).finally(() => onOpened?.())
  }, [openId, notify, onOpened])

  async function show(i: InvoiceSummary) {
    try { setOpen(await unwrap<Invoice>(window.api.invoices.get(i.id))) } catch (e: any) { notify(e.message, 'error') }
  }
  async function pdf(i: InvoiceSummary) {
    try { const p = await unwrap<string | null>(window.api.invoices.pdf(i.id)); if (p) notify(`PDF enregistré : ${p}`) }
    catch (e: any) { notify(e.message, 'error') }
  }
  async function remove(i: InvoiceSummary) {
    if (!confirm('Supprimer ce brouillon de facture ?')) return
    try { await unwrap(window.api.invoices.remove(i.id)); notify('Brouillon supprimé.'); load() } catch (e: any) { notify(e.message, 'error') }
  }

  const shown = rows.filter((i) => !status || i.status === status)
  const due = rows.filter((i) => i.status === 'validee').reduce((s, i) => s + i.totalTtc, 0)

  return (
    <>
      <PageHeader title="Factures">
        <Select className="w-48" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Tous les statuts</option>
          {(Object.keys(INVOICE_STATUS_LABEL) as InvoiceStatus[]).map((s) => <option key={s} value={s}>{INVOICE_STATUS_LABEL[s]}</option>)}
        </Select>
        {canWrite && <Button onClick={() => setOpen('new')}><Plus size={16} /> Nouvelle facture</Button>}
      </PageHeader>
      <p className="mb-3 flex items-center gap-2 text-sm text-muted-foreground"><BadgeCheck size={16} /> Reste à encaisser : <b className="tnum text-foreground">{formatMoney(due)}</b> TTC</p>
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
            <tr><th className="p-3">N°</th><th>Date</th><th>Client</th><th className="text-right">Total HT</th><th className="text-right">Total TTC</th><th className="pl-4">Statut</th><th className="w-32 pr-3 text-right">Actions</th></tr>
          </thead>
          <tbody>
            {shown.map((i) => (
              <tr key={i.id} className="border-t hover:bg-muted/50" onDoubleClick={() => show(i)}>
                <td className="p-3 font-mono text-xs">{i.number ?? <span className="text-muted-foreground">Brouillon</span>}</td>
                <td className="tnum text-muted-foreground">{day(i.issueDate)}</td>
                <td className="font-medium">{i.clientName}</td>
                <td className="tnum text-right">{formatMoney(i.totalHt)}</td>
                <td className="tnum text-right font-medium">{formatMoney(i.totalTtc)}</td>
                <td className="pl-4"><Badge tone={TONE[i.status]}>{INVOICE_STATUS_LABEL[i.status]}</Badge></td>
                <td className="pr-3 text-right">
                  {i.status !== 'annulee' && <Button variant="ghost" size="icon" title="Exporter en PDF" onClick={() => pdf(i)}><FileDown size={16} /></Button>}
                  <Button variant="ghost" size="icon" title="Ouvrir" onClick={() => show(i)}><Eye size={16} /></Button>
                  {canWrite && i.status === 'brouillon' && <Button variant="ghost" size="icon" title="Supprimer" onClick={() => remove(i)}><Trash2 size={16} className="text-destructive" /></Button>}
                </td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={7} className="p-10 text-center text-muted-foreground">Aucune facture.</td></tr>}
          </tbody>
        </table>
      </Card>
      {open && <InvoiceDialog invoice={open === 'new' ? null : open} articles={articles} clients={clients} notify={notify} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); load() }} />}
    </>
  )
}

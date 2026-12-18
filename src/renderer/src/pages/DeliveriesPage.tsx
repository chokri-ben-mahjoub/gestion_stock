import { useCallback, useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Eye, FileDown, FileSpreadsheet, Plus, Receipt, Trash2, XCircle } from 'lucide-react'
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select } from '../components'
import { useCanWrite } from '../lib/auth'
import { fmtDateTime, formatQty, unwrap } from '../lib/utils'
import { DELIVERY_STATUS_LABEL, type Article, type Client, type Delivery, type DeliveryStatus, type DeliverySummary } from '@shared/types'
import type { Notify } from '../App'

const TONE: Record<DeliveryStatus, 'muted' | 'success' | 'destructive'> = { brouillon: 'muted', livre: 'success', annule: 'destructive' }
const num = (v: string) => Number(v.replace(',', '.')) || 0

/** Création / consultation d'un bon de livraison. Modifiable tant qu'il est en brouillon. */
export function DeliveryDialog({ delivery, articles, clients, initialClient, onOpenInvoice, onClose, onChanged, notify }: {
  delivery: Delivery | null; articles: Article[]; clients: Client[]; initialClient?: Client | null; onOpenInvoice?: (invoiceId: number) => void; onClose: () => void; onChanged: () => void; notify: Notify
}) {
  const canWrite = useCanWrite()
  const editable = canWrite && (!delivery || delivery.status === 'brouillon')
  const [clientId, setClientId] = useState<number | null>(delivery ? delivery.clientId : initialClient?.id ?? null)
  const [name, setName] = useState(delivery?.recipientName ?? initialClient?.name ?? '')
  const [address, setAddress] = useState(delivery?.recipientAddress ?? initialClient?.address ?? '')
  const [phone, setPhone] = useState(delivery?.recipientPhone ?? initialClient?.phone ?? '')
  const [note, setNote] = useState(delivery?.note ?? '')
  const [lines, setLines] = useState<{ articleId: number; quantity: string }[]>(delivery?.lines.map((l) => ({ articleId: l.articleId, quantity: String(l.quantity) })) ?? [])
  const [pick, setPick] = useState('')
  const byId = useMemo(() => new Map(articles.map((a) => [a.id, a])), [articles])
  const choices = articles.filter((a) => !lines.some((l) => l.articleId === a.id))

  /** Enregistre le brouillon, puis exécute éventuellement une action sur le bon enregistré. */
  async function save(after?: 'validate' | 'pdf') {
    try {
      const id = await unwrap<number>(window.api.deliveries.save(delivery?.id ?? null, {
        clientId, recipientName: name, recipientAddress: address, recipientPhone: phone, note,
        lines: lines.map((l) => ({ articleId: l.articleId, quantity: num(l.quantity) }))
      }))
      if (after === 'validate') await unwrap(window.api.deliveries.validate(id))
      if (after === 'pdf') { const p = await unwrap<string | null>(window.api.deliveries.pdf(id)); if (p) notify(`PDF enregistré : ${p}`) }
      else notify(after === 'validate' ? 'Bon validé : stock mis à jour.' : 'Bon de livraison enregistré.')
      onChanged()
    } catch (e: any) { notify(e.message, 'error') }
  }
  async function run(p: Promise<unknown>, ok: string) {
    try { await unwrap(p); notify(ok); onChanged() } catch (e: any) { notify(e.message, 'error') }
  }
  /** Crée le brouillon de facture lié à ce bon, puis l'ouvre dans la page Factures. */
  async function invoice() {
    try {
      const id = await unwrap<number>(window.api.invoices.fromDelivery(delivery!.id))
      notify('Brouillon de facture créé.')
      onOpenInvoice?.(id)
    } catch (e: any) { notify(e.message, 'error') }
  }
  async function pdf() {
    try { const p = await unwrap<string | null>(window.api.deliveries.pdf(delivery!.id)); if (p) notify(`PDF enregistré : ${p}`) }
    catch (e: any) { notify(e.message, 'error') }
  }

  const title = delivery ? `${delivery.number} — ${DELIVERY_STATUS_LABEL[delivery.status]}` : 'Nouveau bon de livraison'
  return (
    <Modal title={title} onClose={onClose} wide>
      <div className="space-y-4">
        {editable && (
          <Field label="Client (pré-remplit le destinataire)">
            <Select value={clientId ?? ''} onChange={(e) => {
              const c = clients.find((x) => x.id === Number(e.target.value))
              setClientId(c?.id ?? null)
              if (c) { setName(c.name); setAddress(c.address ?? ''); setPhone(c.phone ?? '') }
            }}>
              <option value="">— Saisie libre —</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
        )}
        <div className="grid grid-cols-3 gap-3">
          <Field label="Destinataire *"><Input value={name} onChange={(e) => setName(e.target.value)} disabled={!editable} autoFocus={editable} /></Field>
          <Field label="Adresse"><Input value={address} onChange={(e) => setAddress(e.target.value)} disabled={!editable} /></Field>
          <Field label="Téléphone"><Input value={phone} onChange={(e) => setPhone(e.target.value)} disabled={!editable} /></Field>
        </div>
        {editable && (
          <Select value={pick} onChange={(e) => { const id = Number(e.target.value); if (id) setLines([...lines, { articleId: id, quantity: '1' }]); setPick('') }}>
            <option value="">+ Ajouter un article…</option>
            {choices.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name} (stock {formatQty(a.stock)} {a.unit})</option>)}
          </Select>
        )}
        <div className="max-h-72 overflow-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted text-left text-xs uppercase text-muted-foreground">
              <tr><th className="p-2">Article</th><th className="w-24 text-right">En stock</th><th className="w-36 pl-4">Quantité livrée</th>{editable && <th className="w-10" />}</tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const a = byId.get(l.articleId)
                const short = editable && a && num(l.quantity) > a.stock
                return (
                  <tr key={l.articleId} className="border-t">
                    <td className="p-2"><div className="font-medium">{a?.name}</div><div className="text-xs text-muted-foreground">{a?.code}</div></td>
                    <td className={`tnum text-right ${short ? 'font-medium text-destructive' : ''}`}>{a ? formatQty(a.stock) : ''}</td>
                    <td className="pl-4">
                      {editable
                        ? <Input className="h-8" inputMode="decimal" value={l.quantity} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} />
                        : <span className="tnum">{formatQty(num(l.quantity))} {a?.unit}</span>}
                    </td>
                    {editable && <td><Button type="button" variant="ghost" size="icon" onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 size={15} className="text-destructive" /></Button></td>}
                  </tr>
                )
              })}
              {lines.length === 0 && <tr><td colSpan={4} className="p-6 text-center text-muted-foreground">Aucun article.</td></tr>}
            </tbody>
          </table>
        </div>
        <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} disabled={!editable} /></Field>
        {delivery && <p className="text-xs text-muted-foreground">Créé le {fmtDateTime(delivery.createdAt)}{delivery.userName && ` par ${delivery.userName}`}{delivery.deliveredAt && ` · livré le ${fmtDateTime(delivery.deliveredAt)}`}</p>}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          {editable ? (<>
            <Button variant="outline" onClick={() => save('pdf')}><FileDown size={16} /> Enregistrer + PDF</Button>
            <Button variant="outline" onClick={() => save()}>Enregistrer le brouillon</Button>
            <Button onClick={() => save('validate')}><CheckCircle2 size={16} /> Valider la livraison</Button>
          </>) : delivery && (<>
            {delivery.status !== 'annule' && <Button variant="outline" onClick={pdf}><FileDown size={16} /> PDF</Button>}
            {onOpenInvoice && delivery.status === 'livre' && delivery.invoiceId && (
              <Button variant="outline" onClick={() => onOpenInvoice(delivery.invoiceId!)}><Receipt size={16} /> Voir la facture {delivery.invoiceNumber ?? '(brouillon)'}</Button>
            )}
            {onOpenInvoice && canWrite && delivery.status === 'livre' && !delivery.invoiceId && (
              <Button onClick={invoice}><Receipt size={16} /> Créer la facture</Button>
            )}
            {canWrite && delivery.status === 'livre' && (
              <Button variant="outline" onClick={() => confirm(`Annuler ${delivery.number} ? Les quantités seront remises en stock.`) && run(window.api.deliveries.cancel(delivery.id), 'Bon annulé : stock remis.')}>
                <XCircle size={16} /> Annuler (remet en stock)
              </Button>
            )}
          </>)}
          <Button variant="outline" onClick={onClose}>Fermer</Button>
        </div>
      </div>
    </Modal>
  )
}

export default function DeliveriesPage({ notify, openInvoice }: { notify: Notify; openInvoice: (invoiceId: number) => void }) {
  const canWrite = useCanWrite()
  const [rows, setRows] = useState<DeliverySummary[]>([])
  const [articles, setArticles] = useState<Article[]>([])
  const [clients, setClients] = useState<Client[]>([])
  const [status, setStatus] = useState('')
  const [open, setOpen] = useState<Delivery | 'new' | null>(null)

  const load = useCallback(async () => {
    try {
      const [d, a, c] = await Promise.all([unwrap<DeliverySummary[]>(window.api.deliveries.list()), unwrap<Article[]>(window.api.articles.list()), unwrap<Client[]>(window.api.clients.list())])
      setRows(d); setArticles(a); setClients(c)
    } catch (e: any) { notify(e.message, 'error') }
  }, [notify])
  useEffect(() => { load() }, [load])

  async function show(d: DeliverySummary) {
    try { setOpen(await unwrap<Delivery>(window.api.deliveries.get(d.id))) } catch (e: any) { notify(e.message, 'error') }
  }
  async function invoiceFrom(d: DeliverySummary) {
    try {
      const id = await unwrap<number>(window.api.invoices.fromDelivery(d.id))
      notify('Brouillon de facture créé.')
      openInvoice(id)
    } catch (e: any) { notify(e.message, 'error') }
  }
  async function pdf(d: DeliverySummary) {
    try { const p = await unwrap<string | null>(window.api.deliveries.pdf(d.id)); if (p) notify(`PDF enregistré : ${p}`) }
    catch (e: any) { notify(e.message, 'error') }
  }
  async function exportExcel() {
    try { const p = await unwrap<string | null>(window.api.deliveries.exportExcel(status || undefined)); if (p) notify(`Excel enregistré : ${p}`) }
    catch (e: any) { notify(e.message, 'error') }
  }
  async function remove(d: DeliverySummary) {
    if (!confirm(`Supprimer le brouillon ${d.number} ?`)) return
    try { await unwrap(window.api.deliveries.remove(d.id)); notify('Brouillon supprimé.'); load() } catch (e: any) { notify(e.message, 'error') }
  }

  const shown = rows.filter((d) => !status || d.status === status)
  return (
    <>
      <PageHeader title="Bons de livraison">
        <Select className="w-48" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Tous les statuts</option>
          {(Object.keys(DELIVERY_STATUS_LABEL) as DeliveryStatus[]).map((s) => <option key={s} value={s}>{DELIVERY_STATUS_LABEL[s]}</option>)}
        </Select>
        <Button variant="outline" onClick={exportExcel} title="Exporte les bons du statut affiché"><FileSpreadsheet size={16} /> Export Excel</Button>
        {canWrite && <Button onClick={() => setOpen('new')}><Plus size={16} /> Nouveau bon</Button>}
      </PageHeader>
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
            <tr><th className="p-3">N°</th><th>Date</th><th>Destinataire</th><th className="text-right">Lignes</th><th className="pl-4">Statut</th><th>Facture</th><th className="w-40 pr-3 text-right">Actions</th></tr>
          </thead>
          <tbody>
            {shown.map((d) => (
              <tr key={d.id} className="border-t hover:bg-muted/50" onDoubleClick={() => show(d)}>
                <td className="p-3 font-mono text-xs">{d.number}</td>
                <td className="tnum text-muted-foreground">{fmtDateTime(d.createdAt)}</td>
                <td className="font-medium">{d.recipientName}</td>
                <td className="tnum text-right">{d.lineCount}</td>
                <td className="pl-4"><Badge tone={TONE[d.status]}>{DELIVERY_STATUS_LABEL[d.status]}</Badge></td>
                <td className="text-xs">
                  {d.invoiceId
                    ? <button className="font-mono text-primary hover:underline" onClick={() => openInvoice(d.invoiceId!)}>{d.invoiceNumber ?? 'Brouillon'}</button>
                    : <span className="text-muted-foreground">—</span>}
                </td>
                <td className="pr-3 text-right">
                  {canWrite && d.status === 'livre' && !d.invoiceId && <Button variant="ghost" size="icon" title="Créer la facture" onClick={() => invoiceFrom(d)}><Receipt size={16} /></Button>}
                  {d.status !== 'annule' && <Button variant="ghost" size="icon" title="Exporter en PDF" onClick={() => pdf(d)}><FileDown size={16} /></Button>}
                  <Button variant="ghost" size="icon" title="Ouvrir" onClick={() => show(d)}><Eye size={16} /></Button>
                  {canWrite && d.status === 'brouillon' && <Button variant="ghost" size="icon" title="Supprimer" onClick={() => remove(d)}><Trash2 size={16} className="text-destructive" /></Button>}
                </td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={7} className="p-10 text-center text-muted-foreground">Aucun bon de livraison.</td></tr>}
          </tbody>
        </table>
      </Card>
      {open && <DeliveryDialog delivery={open === 'new' ? null : open} articles={articles} clients={clients} notify={notify} onOpenInvoice={openInvoice} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); load() }} />}
    </>
  )
}

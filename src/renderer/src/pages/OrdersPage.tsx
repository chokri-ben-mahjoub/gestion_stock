import { useCallback, useEffect, useMemo, useState } from 'react'
import { Eye, FileDown, FileSpreadsheet, PackageCheck, Plus, Send, Sparkles, Trash2, XCircle } from 'lucide-react'
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select } from '../components'
import { useCanWrite } from '../lib/auth'
import { fmtDateTime, formatMoney, formatQty, unwrap } from '../lib/utils'
import { ORDER_STATUS_LABEL, type Article, type Order, type OrderLineInput, type OrderStatus, type OrderSummary, type Supplier } from '@shared/types'
import type { Notify } from '../App'

const TONE: Record<OrderStatus, 'muted' | 'warning' | 'success' | 'destructive'> = {
  brouillon: 'muted', envoyee: 'warning', partielle: 'warning', recue: 'success', annulee: 'destructive'
}
const num = (v: string) => Number(v.replace(',', '.')) || 0

interface DraftLine { articleId: number; quantity: string; unitPrice: string }

/** Création / modification d'un brouillon. */
function OrderEditor({ order, articles, suppliers, onClose, onSaved, notify }: {
  order: Order | null; articles: Article[]; suppliers: Supplier[]; onClose: () => void; onSaved: () => void; notify: Notify
}) {
  const [supplierId, setSupplierId] = useState<number | ''>(order?.supplierId ?? '')
  const [expected, setExpected] = useState(order?.expectedDate ?? '')
  const [note, setNote] = useState(order?.note ?? '')
  const [lines, setLines] = useState<DraftLine[]>(order?.lines.map((l) => ({ articleId: l.articleId, quantity: String(l.quantity), unitPrice: String(l.unitPrice) })) ?? [])
  const [pick, setPick] = useState('')

  const byId = useMemo(() => new Map(articles.map((a) => [a.id, a])), [articles])
  // Si un fournisseur est choisi, on propose d'abord ses articles.
  const choices = useMemo(() => articles.filter((a) => !lines.some((l) => l.articleId === a.id)), [articles, lines])
  const total = lines.reduce((s, l) => s + num(l.quantity) * num(l.unitPrice), 0)

  const add = (articleId: number) => {
    const a = byId.get(articleId)
    if (a) setLines((ls) => [...ls, { articleId, quantity: '1', unitPrice: String(a.purchasePrice) }])
    setPick('')
  }
  const patch = (i: number, k: 'quantity' | 'unitPrice', v: string) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)))

  async function suggest() {
    if (!supplierId) return notify('Choisissez d\'abord un fournisseur.', 'error')
    try {
      const sug = await unwrap<OrderLineInput[]>(window.api.orders.suggest(supplierId))
      if (sug.length === 0) return notify('Aucun article de ce fournisseur n\'est sous son seuil.')
      setLines((ls) => [...ls, ...sug.filter((s) => !ls.some((l) => l.articleId === s.articleId))
        .map((s) => ({ articleId: s.articleId, quantity: String(s.quantity), unitPrice: String(s.unitPrice) }))])
    } catch (e: any) { notify(e.message, 'error') }
  }

  async function save(sendAfter: boolean) {
    if (!supplierId) return notify('Choisissez un fournisseur.', 'error')
    try {
      const id = await unwrap<number>(window.api.orders.save(order?.id ?? null, {
        supplierId, expectedDate: expected, note,
        lines: lines.map((l) => ({ articleId: l.articleId, quantity: num(l.quantity), unitPrice: num(l.unitPrice) }))
      }))
      if (sendAfter) await unwrap(window.api.orders.send(id))
      notify(sendAfter ? 'Bon de commande enregistré et marqué comme envoyé.' : 'Bon de commande enregistré.')
      onSaved()
    } catch (err: any) { notify(err.message, 'error') }
  }

  return (
    <Modal title={order ? `Modifier ${order.number}` : 'Nouveau bon de commande'} onClose={onClose} wide>
      <form onSubmit={(e) => { e.preventDefault(); save(false) }} className="space-y-4">
        <div className="grid grid-cols-3 gap-3">
          <Field label="Fournisseur *">
            <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value ? Number(e.target.value) : '')} autoFocus>
              <option value="">— Choisir —</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="Livraison souhaitée"><Input type="date" value={expected} onChange={(e) => setExpected(e.target.value)} /></Field>
          <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
        {suppliers.length === 0 && <p className="text-sm text-warning">Créez d'abord un fournisseur (page « Catégories & fournisseurs »).</p>}

        <div className="flex gap-2">
          <Select value={pick} onChange={(e) => e.target.value && add(Number(e.target.value))}>
            <option value="">+ Ajouter un article…</option>
            {choices.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name} (stock {formatQty(a.stock)})</option>)}
          </Select>
          <Button type="button" variant="outline" className="shrink-0" onClick={suggest} title="Articles du fournisseur sous leur seuil d'alerte">
            <Sparkles size={16} /> Suggérer
          </Button>
        </div>

        <div className="max-h-72 overflow-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted text-left text-xs uppercase text-muted-foreground">
              <tr><th className="p-2">Article</th><th className="w-28">Quantité</th><th className="w-32">Prix unit. (DT)</th><th className="w-32 text-right">Total</th><th className="w-10" /></tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const a = byId.get(l.articleId)
                return (
                  <tr key={l.articleId} className="border-t">
                    <td className="p-2"><div className="font-medium">{a?.name}</div><div className="text-xs text-muted-foreground">{a?.code} · {a?.unit}</div></td>
                    <td><Input className="h-8" inputMode="decimal" value={l.quantity} onChange={(e) => patch(i, 'quantity', e.target.value)} /></td>
                    <td><Input className="h-8" inputMode="decimal" value={l.unitPrice} onChange={(e) => patch(i, 'unitPrice', e.target.value)} /></td>
                    <td className="tnum text-right">{formatMoney(num(l.quantity) * num(l.unitPrice))}</td>
                    <td><Button type="button" variant="ghost" size="icon" onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 size={15} className="text-destructive" /></Button></td>
                  </tr>
                )
              })}
              {lines.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">Aucun article.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between">
          <div className="text-lg font-semibold">Total : <span className="tnum">{formatMoney(total)}</span></div>
          <div className="flex gap-2"><Button type="button" variant="outline" onClick={onClose}>Annuler</Button><Button type="submit" variant="outline">Enregistrer le brouillon</Button><Button type="button" onClick={() => save(true)}><Send size={16} /> Enregistrer et envoyer</Button></div>
        </div>
      </form>
    </Modal>
  )
}

/** Consultation d'un bon envoyé / reçu, avec la saisie de réception. */
function OrderView({ order, onClose, onChanged, notify }: { order: Order; onClose: () => void; onChanged: () => void; notify: Notify }) {
  const canWrite = useCanWrite()
  const receivable = order.status === 'envoyee' || order.status === 'partielle'
  // Par défaut, on propose de recevoir tout le reliquat.
  const [qty, setQty] = useState<Record<number, string>>(Object.fromEntries(order.lines.map((l) => [l.id, String(Math.max(Math.round((l.quantity - l.received) * 1000) / 1000, 0))])))
  const [note, setNote] = useState('')

  async function run(p: Promise<unknown>, ok: string) {
    try { await unwrap(p); notify(ok); onChanged() } catch (e: any) { notify(e.message, 'error') }
  }
  async function pdf() {
    try { const p = await unwrap<string | null>(window.api.orders.pdf(order.id)); if (p) notify(`PDF enregistré : ${p}`) }
    catch (e: any) { notify(e.message, 'error') }
  }
  const receive = () => run(window.api.orders.receive(order.id, Object.fromEntries(Object.entries(qty).map(([k, v]) => [k, num(v)])), note), 'Réception enregistrée : stock mis à jour.')

  return (
    <Modal title={`${order.number} — ${order.supplierName}`} onClose={onClose} wide>
      <div className="mb-3 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
        <Badge tone={TONE[order.status]}>{ORDER_STATUS_LABEL[order.status]}</Badge>
        <span>Créé le {fmtDateTime(order.createdAt)}{order.userName && ` par ${order.userName}`}</span>
        {order.expectedDate && <span>· Livraison souhaitée : {order.expectedDate.split('-').reverse().join('/')}</span>}
      </div>
      {order.note && <p className="mb-3 text-sm">{order.note}</p>}
      <div className="max-h-72 overflow-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-muted text-left text-xs uppercase text-muted-foreground">
            <tr><th className="p-2">Article</th><th className="text-right">Commandé</th><th className="text-right">Déjà reçu</th><th className="text-right">Prix unit.</th>
              {receivable && canWrite && <th className="w-32 pl-4">Reçu maintenant</th>}</tr>
          </thead>
          <tbody>
            {order.lines.map((l) => (
              <tr key={l.id} className="border-t">
                <td className="p-2"><div className="font-medium">{l.name}</div><div className="text-xs text-muted-foreground">{l.code}</div></td>
                <td className="tnum text-right">{formatQty(l.quantity)} {l.unit}</td>
                <td className={`tnum text-right ${l.received >= l.quantity ? 'text-success' : ''}`}>{formatQty(l.received)}</td>
                <td className="tnum text-right">{formatMoney(l.unitPrice)}</td>
                {receivable && canWrite && (
                  <td className="pl-4"><Input className="h-8" inputMode="decimal" value={qty[l.id]} disabled={l.received >= l.quantity}
                    onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} /></td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {receivable && canWrite && <Field label="Note de réception (n° du bon de livraison…)" className="mt-3"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
      <div className="mt-4 flex items-center justify-between">
        <div className="text-lg font-semibold">Total : <span className="tnum">{formatMoney(order.total)}</span></div>
        <div className="flex gap-2">
          {order.status !== 'annulee' && <Button variant="outline" onClick={pdf}><FileDown size={16} /> PDF</Button>}
          {canWrite && order.status === 'brouillon' && <Button onClick={() => run(window.api.orders.send(order.id), 'Bon marqué comme envoyé.')}><Send size={16} /> Marquer comme envoyé</Button>}
          {canWrite && order.status === 'envoyee' && <Button variant="outline" onClick={() => confirm(`Annuler ${order.number} ?`) && run(window.api.orders.cancel(order.id), 'Bon annulé.')}><XCircle size={16} /> Annuler le bon</Button>}
          {canWrite && receivable && <Button onClick={receive}><PackageCheck size={16} /> Enregistrer la réception</Button>}
          <Button variant="outline" onClick={onClose}>Fermer</Button>
        </div>
      </div>
    </Modal>
  )
}

export default function OrdersPage({ notify }: { notify: Notify }) {
  const canWrite = useCanWrite()
  const [orders, setOrders] = useState<OrderSummary[]>([])
  const [articles, setArticles] = useState<Article[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [status, setStatus] = useState('')
  const [editing, setEditing] = useState<Order | 'new' | null>(null)
  const [viewing, setViewing] = useState<Order | null>(null)

  const load = useCallback(async () => {
    try {
      const [o, a, s] = await Promise.all([unwrap<OrderSummary[]>(window.api.orders.list()), unwrap<Article[]>(window.api.articles.list()), unwrap<Supplier[]>(window.api.suppliers.list())])
      setOrders(o); setArticles(a); setSuppliers(s)
    } catch (e: any) { notify(e.message, 'error') }
  }, [notify])
  useEffect(() => { load() }, [load])

  async function open(o: OrderSummary) {
    try {
      const full = await unwrap<Order>(window.api.orders.get(o.id))
      if (full.status === 'brouillon' && canWrite) setEditing(full); else setViewing(full)
    } catch (e: any) { notify(e.message, 'error') }
  }
  async function exportPdf(o: OrderSummary) {
    try { const p = await unwrap<string | null>(window.api.orders.pdf(o.id)); if (p) notify(`PDF enregistré : ${p}`) }
    catch (e: any) { notify(e.message, 'error') }
  }
  async function exportExcel() {
    try { const p = await unwrap<string | null>(window.api.orders.exportExcel(status || undefined)); if (p) notify(`Excel enregistré : ${p}`) }
    catch (e: any) { notify(e.message, 'error') }
  }
  async function remove(o: OrderSummary) {
    if (!confirm(`Supprimer le brouillon ${o.number} ?`)) return
    try { await unwrap(window.api.orders.remove(o.id)); notify('Brouillon supprimé.'); load() } catch (e: any) { notify(e.message, 'error') }
  }
  const afterSave = () => { setEditing(null); load() }

  const rows = orders.filter((o) => !status || o.status === status)

  return (
    <>
      <PageHeader title="Bons de commande fournisseurs">
        <Select className="w-52" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Tous les statuts</option>
          {(Object.keys(ORDER_STATUS_LABEL) as OrderStatus[]).map((s) => <option key={s} value={s}>{ORDER_STATUS_LABEL[s]}</option>)}
        </Select>
        <Button variant="outline" onClick={exportExcel} title="Exporte les bons du statut affiché"><FileSpreadsheet size={16} /> Export Excel</Button>
        {canWrite && <Button onClick={() => setEditing('new')}><Plus size={16} /> Nouveau bon</Button>}
      </PageHeader>
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
            <tr><th className="p-3">N°</th><th>Date</th><th>Fournisseur</th><th className="text-right">Lignes</th><th className="text-right">Total</th><th className="pl-4">Statut</th><th className="w-32 pr-3 text-right">Actions</th></tr>
          </thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.id} className="cursor-pointer border-t hover:bg-muted/50" onDoubleClick={() => open(o)}>
                <td className="p-3 font-mono text-xs">{o.number}</td>
                <td className="tnum text-muted-foreground">{fmtDateTime(o.createdAt)}</td>
                <td className="font-medium">{o.supplierName}</td>
                <td className="tnum text-right">{o.lineCount}</td>
                <td className="tnum text-right">{formatMoney(o.total)}</td>
                <td className="pl-4"><Badge tone={TONE[o.status]}>{ORDER_STATUS_LABEL[o.status]}</Badge></td>
                <td className="pr-3 text-right">
                  {o.status !== 'annulee' && <Button variant="ghost" size="icon" title="Exporter en PDF" onClick={() => exportPdf(o)}><FileDown size={16} /></Button>}
                  <Button variant="ghost" size="icon" title={o.status === 'brouillon' && canWrite ? 'Modifier' : 'Ouvrir'} onClick={() => open(o)}><Eye size={16} /></Button>
                  {canWrite && o.status === 'brouillon' && <Button variant="ghost" size="icon" title="Supprimer" onClick={() => remove(o)}><Trash2 size={16} className="text-destructive" /></Button>}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={7} className="p-10 text-center text-muted-foreground">Aucun bon de commande.</td></tr>}
          </tbody>
        </table>
      </Card>
      {editing && (
        <OrderEditor order={editing === 'new' ? null : editing} articles={articles} suppliers={suppliers} notify={notify}
          onClose={() => setEditing(null)} onSaved={afterSave} />
      )}
      {viewing && <OrderView order={viewing} notify={notify} onClose={() => setViewing(null)} onChanged={() => { setViewing(null); load() }} />}
    </>
  )
}

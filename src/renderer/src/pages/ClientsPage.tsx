import { useCallback, useEffect, useMemo, useState } from 'react'
import { Eye, FileSpreadsheet, FilePlus2, FileDown, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { Badge, Button, Card, Field, Input, Modal, PageHeader } from '../components'
import { useCanWrite } from '../lib/auth'
import { fmtDateTime, formatQty, norm, unwrap } from '../lib/utils'
import { DELIVERY_STATUS_LABEL, type Article, type Client, type ClientInput, type ClientSheet } from '@shared/types'
import { DeliveryDialog } from './DeliveriesPage'
import type { Notify } from '../App'

function ClientForm({ c, onClose, onSaved, notify }: { c: Client | null; onClose: () => void; onSaved: () => void; notify: Notify }) {
  const [f, setF] = useState<ClientInput>({
    name: c?.name ?? '', phone: c?.phone ?? '', email: c?.email ?? '', address: c?.address ?? '', taxId: c?.taxId ?? '', note: c?.note ?? ''
  })
  const set = (k: keyof ClientInput) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }) })
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try { await unwrap(window.api.clients.save(c?.id ?? null, f)); notify(c ? 'Client modifié.' : 'Client ajouté.'); onSaved() }
    catch (err: any) { notify(err.message, 'error') }
  }
  return (
    <Modal title={c ? 'Modifier le client' : 'Nouveau client'} onClose={onClose}>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        <Field label="Nom / raison sociale *" className="col-span-2"><Input {...set('name')} autoFocus /></Field>
        <Field label="Téléphone"><Input {...set('phone')} /></Field>
        <Field label="Email"><Input type="email" {...set('email')} /></Field>
        <Field label="Adresse" className="col-span-2"><Input {...set('address')} /></Field>
        <Field label="Matricule fiscal"><Input {...set('taxId')} /></Field>
        <Field label="Note"><Input {...set('note')} /></Field>
        <div className="col-span-2 flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Annuler</Button><Button type="submit">Enregistrer</Button>
        </div>
      </form>
    </Modal>
  )
}

const TONE = { brouillon: 'muted', livre: 'success', annule: 'destructive' } as const

/** Fiche client : coordonnées, indicateurs et historique des bons de livraison liés à ce client. */
function ClientSheetDialog({ id, onClose, onNewDelivery, notify }: { id: number; onClose: () => void; onNewDelivery: (c: Client) => void; notify: Notify }) {
  const canWrite = useCanWrite()
  const [s, setS] = useState<ClientSheet | null>(null)
  useEffect(() => { unwrap<ClientSheet>(window.api.clients.get(id)).then(setS).catch((e) => notify(e.message, 'error')) }, [id, notify])

  async function sheetPdf() {
    try { const p = await unwrap<string | null>(window.api.clients.pdf(id)); if (p) notify(`PDF enregistré : ${p}`) }
    catch (e: any) { notify(e.message, 'error') }
  }
  async function pdf(deliveryId: number) {
    try { const p = await unwrap<string | null>(window.api.deliveries.pdf(deliveryId)); if (p) notify(`PDF enregistré : ${p}`) }
    catch (e: any) { notify(e.message, 'error') }
  }
  if (!s) return null
  const { client: c } = s
  const delivered = s.deliveries.filter((d) => d.status === 'livre')
  const last = delivered[0]?.deliveredAt ?? null

  return (
    <Modal title={c.name} onClose={onClose} wide>
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
          {c.phone && <div><span className="text-muted-foreground">Téléphone : </span>{c.phone}</div>}
          {c.email && <div><span className="text-muted-foreground">Email : </span>{c.email}</div>}
          {c.address && <div><span className="text-muted-foreground">Adresse : </span>{c.address}</div>}
          {c.taxId && <div><span className="text-muted-foreground">Matricule fiscal : </span><span className="font-mono">{c.taxId}</span></div>}
          {c.note && <div className="col-span-2"><span className="text-muted-foreground">Note : </span>{c.note}</div>}
        </div>

        <div className="grid grid-cols-3 gap-3">
          {[['Livraisons effectuées', String(delivered.length)], ['Dernière livraison', last ? fmtDateTime(last) : '—'], ['Bons en brouillon', String(s.deliveries.filter((d) => d.status === 'brouillon').length)]].map(([l, v]) => (
            <Card key={l} className="p-3"><div className="text-xs text-muted-foreground">{l}</div><div className="tnum text-lg font-semibold">{v}</div></Card>
          ))}
        </div>

        {s.topArticles.length > 0 && (
          <div>
            <h3 className="mb-2 text-sm font-semibold">Articles les plus livrés</h3>
            <div className="flex flex-wrap gap-2">
              {s.topArticles.map((a) => (
                <span key={a.code} className="rounded-full bg-muted px-3 py-1 text-xs">{a.name} · <b className="tnum">{formatQty(a.quantity)} {a.unit}</b></span>
              ))}
            </div>
          </div>
        )}

        <div>
          <h3 className="mb-2 text-sm font-semibold">Historique des livraisons</h3>
          <div className="max-h-72 overflow-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted text-left text-xs uppercase text-muted-foreground">
                <tr><th className="p-2">N°</th><th>Date</th><th>Contenu</th><th>Statut</th><th className="w-10" /></tr>
              </thead>
              <tbody>
                {s.deliveries.map((d) => (
                  <tr key={d.id} className="border-t align-top">
                    <td className="p-2 font-mono text-xs">{d.number}</td>
                    <td className="tnum whitespace-nowrap text-muted-foreground">{fmtDateTime(d.deliveredAt ?? d.createdAt)}</td>
                    <td className="text-xs">{d.lines.map((l) => `${l.name} × ${formatQty(l.quantity)} ${l.unit}`).join(' · ')}</td>
                    <td><Badge tone={TONE[d.status]}>{DELIVERY_STATUS_LABEL[d.status]}</Badge></td>
                    <td>{d.status !== 'annule' && <Button variant="ghost" size="icon" title="Exporter en PDF" onClick={() => pdf(d.id)}><FileDown size={15} /></Button>}</td>
                  </tr>
                ))}
                {s.deliveries.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">Aucune livraison pour ce client.</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Seuls les bons créés en choisissant ce client dans la liste sont rattachés à sa fiche.</p>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={sheetPdf}><FileDown size={16} /> Imprimer la fiche (PDF)</Button>
          {canWrite && <Button onClick={() => onNewDelivery(c)}><FilePlus2 size={16} /> Nouveau bon de livraison</Button>}
          <Button variant="outline" onClick={onClose}>Fermer</Button>
        </div>
      </div>
    </Modal>
  )
}

export default function ClientsPage({ notify }: { notify: Notify }) {
  const canWrite = useCanWrite()
  const [clients, setClients] = useState<Client[]>([])
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<Client | 'new' | null>(null)
  const [sheet, setSheet] = useState<number | null>(null)
  const [sheetKey, setSheetKey] = useState(0) // change après une création : la fiche se recharge
  const [newDelivery, setNewDelivery] = useState<{ client: Client; articles: Article[] } | null>(null)

  const load = useCallback(async () => {
    try { setClients(await unwrap<Client[]>(window.api.clients.list())) } catch (e: any) { notify(e.message, 'error') }
  }, [notify])
  useEffect(() => { load() }, [load])

  const rows = useMemo(() => {
    const n = norm(q)
    return clients.filter((c) => !n || norm(`${c.name} ${c.phone ?? ''} ${c.email ?? ''} ${c.address ?? ''} ${c.taxId ?? ''}`).includes(n))
  }, [clients, q])

  async function exportExcel() {
    try { const p = await unwrap<string | null>(window.api.clients.exportExcel()); if (p) notify(`Excel enregistré : ${p}`) }
    catch (e: any) { notify(e.message, 'error') }
  }

  async function startDelivery(client: Client) {
    try { setNewDelivery({ client, articles: await unwrap<Article[]>(window.api.articles.list()) }) } catch (e: any) { notify(e.message, 'error') }
  }

  async function remove(c: Client) {
    if (!confirm(`Supprimer le client « ${c.name} » ?\nLes bons de livraison déjà émis gardent son nom et son adresse.`)) return
    try { await unwrap(window.api.clients.remove(c.id)); notify('Client supprimé.'); load() } catch (e: any) { notify(e.message, 'error') }
  }

  return (
    <>
      <PageHeader title="Clients">
        <Button variant="outline" onClick={exportExcel}><FileSpreadsheet size={16} /> Export Excel</Button>
        {canWrite && <Button onClick={() => setEditing('new')}><Plus size={16} /> Nouveau client</Button>}
      </PageHeader>
      <div className="relative mb-4 w-80">
        <Search size={16} className="absolute left-3 top-3 text-muted-foreground" />
        <Input className="pl-9" placeholder="Rechercher un client…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
            <tr><th className="p-3">Nom</th><th>Contact</th><th>Adresse</th><th>Matricule fiscal</th><th className="text-right">Livraisons</th><th className="w-28 pr-3 text-right">Actions</th></tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className="border-t hover:bg-muted/50" onDoubleClick={() => setSheet(c.id)}>
                <td className="p-3"><div className="font-medium">{c.name}</div>{c.note && <div className="text-xs text-muted-foreground">{c.note}</div>}</td>
                <td><div>{c.phone}</div><div className="text-xs text-muted-foreground">{c.email}</div></td>
                <td>{c.address}</td>
                <td className="font-mono text-xs">{c.taxId}</td>
                <td className="tnum text-right">{c.deliveryCount}</td>
                <td className="pr-3 text-right">
                  <Button variant="ghost" size="icon" title="Fiche client" onClick={() => setSheet(c.id)}><Eye size={16} /></Button>
                  {canWrite && (<>
                    <Button variant="ghost" size="icon" title="Modifier" onClick={() => setEditing(c)}><Pencil size={16} /></Button>
                    <Button variant="ghost" size="icon" title="Supprimer" onClick={() => remove(c)}><Trash2 size={16} className="text-destructive" /></Button>
                  </>)}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={6} className="p-10 text-center text-muted-foreground">Aucun client.</td></tr>}
          </tbody>
        </table>
      </Card>
      {sheet !== null && <ClientSheetDialog key={sheetKey} id={sheet} notify={notify} onClose={() => setSheet(null)} onNewDelivery={startDelivery} />}
      {newDelivery && (
        <DeliveryDialog delivery={null} articles={newDelivery.articles} clients={clients} initialClient={newDelivery.client} notify={notify}
          onClose={() => setNewDelivery(null)} onChanged={() => { setNewDelivery(null); setSheetKey((k) => k + 1); load() }} />
      )}
      {editing && <ClientForm c={editing === 'new' ? null : editing} notify={notify} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
    </>
  )
}

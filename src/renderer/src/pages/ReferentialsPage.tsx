import { useCallback, useEffect, useState } from 'react'
import { FileSpreadsheet, Pencil, Plus, Trash2 } from 'lucide-react'
import { Button, Card, Field, Input, Modal, PageHeader } from '../components'
import { unwrap } from '../lib/utils'
import type { Category, Supplier, SupplierInput } from '@shared/types'
import { useCanWrite } from '../lib/auth'
import type { Notify } from '../App'

function SupplierForm({ s, onClose, onSaved, notify }: { s: Supplier | null; onClose: () => void; onSaved: () => void; notify: Notify }) {
  const [f, setF] = useState<SupplierInput>({ name: s?.name ?? '', phone: s?.phone ?? '', email: s?.email ?? '', address: s?.address ?? '' })
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try { await unwrap(window.api.suppliers.save(s?.id ?? null, f)); onSaved() } catch (err: any) { notify(err.message, 'error') }
  }
  const set = (k: keyof SupplierInput) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }) })
  return (
    <Modal title={s ? 'Modifier le fournisseur' : 'Nouveau fournisseur'} onClose={onClose}>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        <Field label="Nom *" className="col-span-2"><Input {...set('name')} autoFocus /></Field>
        <Field label="Téléphone"><Input {...set('phone')} /></Field>
        <Field label="Email"><Input type="email" {...set('email')} /></Field>
        <Field label="Adresse" className="col-span-2"><Input {...set('address')} /></Field>
        <div className="col-span-2 flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Annuler</Button><Button type="submit">Enregistrer</Button>
        </div>
      </form>
    </Modal>
  )
}

export default function ReferentialsPage({ notify }: { notify: Notify }) {
  const canWrite = useCanWrite()
  const [cats, setCats] = useState<Category[]>([])
  const [sups, setSups] = useState<Supplier[]>([])
  const [newCat, setNewCat] = useState('')
  const [supForm, setSupForm] = useState<Supplier | 'new' | null>(null)
  const [renaming, setRenaming] = useState<Category | null>(null)
  const [renameTo, setRenameTo] = useState('')

  const load = useCallback(async () => {
    try { setCats(await unwrap(window.api.categories.list())); setSups(await unwrap(window.api.suppliers.list())) }
    catch (e: any) { notify(e.message, 'error') }
  }, [notify])
  useEffect(() => { load() }, [load])

  /** Exécute un appel API ; renvoie true en cas de succès. */
  const run = async (p: Promise<unknown>, ok?: string): Promise<boolean> => {
    try { await unwrap(p); if (ok) notify(ok); load(); return true } catch (e: any) { notify(e.message, 'error'); return false }
  }

  async function exportCategories() {
    try { const p = await unwrap<string | null>(window.api.categories.exportExcel()); if (p) notify(`Excel enregistré : ${p}`) }
    catch (e: any) { notify(e.message, 'error') }
  }

  async function exportSuppliers() {
    try { const p = await unwrap<string | null>(window.api.suppliers.exportExcel()); if (p) notify(`Excel enregistré : ${p}`) }
    catch (e: any) { notify(e.message, 'error') }
  }

  return (
    <>
      <PageHeader title="Catégories & fournisseurs" />
      <div className="grid grid-cols-2 items-start gap-6">
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Catégories</h2>
            <Button size="sm" variant="outline" onClick={exportCategories}><FileSpreadsheet size={15} /> Export Excel</Button></div>
          {canWrite && <form className="mb-3 flex gap-2" onSubmit={async (e) => {
            e.preventDefault()
            if (newCat.trim() && await run(window.api.categories.create(newCat), 'Catégorie ajoutée.')) setNewCat('')
          }}>
            <Input placeholder="Nouvelle catégorie" value={newCat} onChange={(e) => setNewCat(e.target.value)} />
            <Button type="submit"><Plus size={16} /> Ajouter</Button>
          </form>}
          <ul className="divide-y text-sm">
            {cats.map((c) => (
              <li key={c.id} className="flex items-center justify-between py-2">
                <span>{c.name} <span className="text-xs text-muted-foreground">({c.articleCount})</span></span>
                {canWrite && <span>
                  <Button variant="ghost" size="icon" title="Renommer" onClick={() => { setRenaming(c); setRenameTo(c.name) }}><Pencil size={15} /></Button>
                  <Button variant="ghost" size="icon" title="Supprimer" onClick={() => confirm(`Supprimer la catégorie « ${c.name} » ? Les articles resteront sans catégorie.`) && run(window.api.categories.remove(c.id))}><Trash2 size={15} className="text-destructive" /></Button>
                </span>}
              </li>
            ))}
          </ul>
        </Card>
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Fournisseurs</h2>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={exportSuppliers}><FileSpreadsheet size={15} /> Export Excel</Button>
              {canWrite && <Button size="sm" onClick={() => setSupForm('new')}><Plus size={15} /> Ajouter</Button>}
            </div></div>
          <ul className="divide-y text-sm">
            {sups.map((s) => (
              <li key={s.id} className="flex items-center justify-between py-2">
                <div><div className="font-medium">{s.name} <span className="text-xs font-normal text-muted-foreground">({s.articleCount})</span></div>
                  <div className="text-xs text-muted-foreground">{[s.phone, s.email].filter(Boolean).join(' · ')}</div></div>
                {canWrite && <span>
                  <Button variant="ghost" size="icon" title="Modifier" onClick={() => setSupForm(s)}><Pencil size={15} /></Button>
                  <Button variant="ghost" size="icon" title="Supprimer" onClick={() => confirm(`Supprimer le fournisseur « ${s.name} » ?`) && run(window.api.suppliers.remove(s.id))}><Trash2 size={15} className="text-destructive" /></Button>
                </span>}
              </li>
            ))}
            {sups.length === 0 && <li className="py-6 text-center text-muted-foreground">Aucun fournisseur.</li>}
          </ul>
        </Card>
      </div>
      {supForm && <SupplierForm s={supForm === 'new' ? null : supForm} notify={notify} onClose={() => setSupForm(null)} onSaved={() => { setSupForm(null); load() }} />}
      {renaming && (
        <Modal title="Renommer la catégorie" onClose={() => setRenaming(null)}>
          <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await run(window.api.categories.rename(renaming.id, renameTo), 'Catégorie renommée.')) setRenaming(null) }}>
            <Input value={renameTo} onChange={(e) => setRenameTo(e.target.value)} autoFocus />
            <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setRenaming(null)}>Annuler</Button><Button type="submit">Enregistrer</Button></div>
          </form>
        </Modal>
      )}
    </>
  )
}

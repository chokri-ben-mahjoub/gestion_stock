import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeftRight, Download, FileSpreadsheet, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select } from '../components'
import { formatMoney, formatQty, norm, unwrap } from '../lib/utils'
import MovementDialog from './MovementDialog'
import { useCanWrite } from '../lib/auth'
import type { Article, ArticleInput, Category, Supplier } from '@shared/types'
import type { Notify } from '../App'

export const stockTone = (a: Article) => (a.stock <= 0 ? 'destructive' : a.stock <= a.minStock ? 'warning' : 'success') as 'destructive' | 'warning' | 'success'
export const stockLabel = (a: Article) => (a.stock <= 0 ? 'Rupture' : a.stock <= a.minStock ? 'Stock bas' : 'OK')

const EMPTY: ArticleInput = {
  code: '', name: '', categoryId: null, supplierId: null, unit: 'pièce', purchasePrice: 0, salePrice: 0, minStock: 0, location: '', initialStock: 0
}

function ArticleForm({ article, categories, suppliers, onClose, onSaved, notify }: {
  article: Article | null; categories: Category[]; suppliers: Supplier[]
  onClose: () => void; onSaved: () => void; notify: Notify
}) {
  const [f, setF] = useState<ArticleInput>(article
    ? { code: article.code, name: article.name, categoryId: article.categoryId, supplierId: article.supplierId, unit: article.unit,
        purchasePrice: article.purchasePrice, salePrice: article.salePrice, minStock: article.minStock, location: article.location ?? '', initialStock: 0 }
    : EMPTY)
  const num = (k: 'purchasePrice' | 'salePrice' | 'minStock' | 'initialStock') => ({
    inputMode: 'decimal' as const, defaultValue: f[k] ?? 0,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Number(e.target.value.replace(',', '.')) || 0 })
  })
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await unwrap(article ? window.api.articles.update(article.id, f) : window.api.articles.create(f))
      notify(article ? 'Article modifié.' : 'Article créé.')
      onSaved()
    } catch (err: any) { notify(err.message, 'error') }
  }
  return (
    <Modal title={article ? "Modifier l'article" : 'Nouvel article'} onClose={onClose}>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        <Field label="Code *"><Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} autoFocus /></Field>
        <Field label="Unité"><Input value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} list="units" />
          <datalist id="units">{['pièce', 'boîte', 'kg', 'm', 'L', 'lot'].map((u) => <option key={u} value={u} />)}</datalist></Field>
        <Field label="Désignation *" className="col-span-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Catégorie">
          <Select value={f.categoryId ?? ''} onChange={(e) => setF({ ...f, categoryId: e.target.value ? Number(e.target.value) : null })}>
            <option value="">—</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Fournisseur">
          <Select value={f.supplierId ?? ''} onChange={(e) => setF({ ...f, supplierId: e.target.value ? Number(e.target.value) : null })}>
            <option value="">—</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
        <Field label="Prix d'achat (DT)"><Input {...num('purchasePrice')} /></Field>
        <Field label="Prix de vente (DT)"><Input {...num('salePrice')} /></Field>
        <Field label="Seuil d'alerte"><Input {...num('minStock')} /></Field>
        <Field label="Emplacement"><Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="Allée B, étagère 3" /></Field>
        {!article && <Field label="Stock de départ" className="col-span-2"><Input {...num('initialStock')} /></Field>}
        <div className="col-span-2 flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Annuler</Button>
          <Button type="submit">Enregistrer</Button>
        </div>
      </form>
    </Modal>
  )
}

export default function ArticlesPage({ notify }: { notify: Notify }) {
  const canWrite = useCanWrite()
  const [articles, setArticles] = useState<Article[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [onlyLow, setOnlyLow] = useState(false)
  const [editing, setEditing] = useState<Article | 'new' | null>(null)
  const [moving, setMoving] = useState<Article | null>(null)

  const load = useCallback(async () => {
    try {
      const [a, c, s] = await Promise.all([
        unwrap<Article[]>(window.api.articles.list()), unwrap<Category[]>(window.api.categories.list()), unwrap<Supplier[]>(window.api.suppliers.list())
      ])
      setArticles(a); setCategories(c); setSuppliers(s)
    } catch (e: any) { notify(e.message, 'error') }
  }, [notify])
  useEffect(() => { load() }, [load])

  const rows = useMemo(() => {
    const n = norm(q)
    return articles.filter((a) =>
      (!n || norm(`${a.code} ${a.name} ${a.location ?? ''}`).includes(n)) &&
      (!cat || String(a.categoryId) === cat) && (!onlyLow || a.stock <= a.minStock))
  }, [articles, q, cat, onlyLow])

  async function remove(a: Article) {
    if (!confirm(`Supprimer « ${a.name} » ?\nSi l'article a un historique de mouvements, il sera archivé (l'historique est conservé).`)) return
    try {
      const r = await unwrap<string>(window.api.articles.remove(a.id))
      notify(r === 'deleted' ? 'Article supprimé.' : 'Article archivé (historique conservé).')
      load()
    } catch (e: any) { notify(e.message, 'error') }
  }

  // Si une recherche ou un filtre est actif, on n'exporte que les articles affichés.
  async function exportExcel() {
    const filtered = !!q.trim() || !!cat || onlyLow
    try {
      const p = await unwrap<string | null>(window.api.articles.exportExcel(filtered ? rows.map((a) => a.id) : undefined))
      if (p) notify(`Excel enregistré : ${p}`)
    } catch (e: any) { notify(e.message, 'error') }
  }

  async function exportCsv() {
    try { const p = await unwrap<string | null>(window.api.exportCsv('articles')); if (p) notify(`Exporté : ${p}`) }
    catch (e: any) { notify(e.message, 'error') }
  }

  return (
    <>
      <PageHeader title="Articles">
        <Button variant="outline" onClick={exportCsv}><Download size={16} /> Export CSV</Button>
        <Button variant="outline" onClick={exportExcel} title="Exporte les articles affichés (filtres actifs)"><FileSpreadsheet size={16} /> Export Excel</Button>
        {canWrite && <Button onClick={() => setEditing('new')}><Plus size={16} /> Nouvel article</Button>}
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative w-80">
          <Search size={16} className="absolute left-3 top-3 text-muted-foreground" />
          <Input className="pl-9" placeholder="Rechercher code, désignation, emplacement…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select className="w-52" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">Toutes les catégories</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} /> Stock bas / rupture</label>
        <span className="ml-auto text-sm text-muted-foreground">{rows.length} article(s)</span>
      </div>
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
            <tr><th className="p-3">Code</th><th>Désignation</th><th>Catégorie</th><th className="text-right">Prix achat</th><th className="text-right">Prix vente</th>
              <th className="text-right">Stock</th><th className="pl-4">État</th><th className="w-32 pr-3 text-right">Actions</th></tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id} className="border-t hover:bg-muted/50">
                <td className="p-3 font-mono text-xs">{a.code}</td>
                <td><div className="font-medium">{a.name}</div>{a.location && <div className="text-xs text-muted-foreground">{a.location}</div>}</td>
                <td>{a.categoryName ?? '—'}</td>
                <td className="tnum text-right">{formatMoney(a.purchasePrice)}</td>
                <td className="tnum text-right">{formatMoney(a.salePrice)}</td>
                <td className="tnum text-right font-medium">{formatQty(a.stock)} <span className="text-xs font-normal text-muted-foreground">{a.unit}</span></td>
                <td className="pl-4"><Badge tone={stockTone(a)}>{stockLabel(a)}</Badge></td>
                <td className="pr-3 text-right">
                  {canWrite && <>
                    <Button variant="ghost" size="icon" title="Mouvement de stock" onClick={() => setMoving(a)}><ArrowLeftRight size={16} /></Button>
                    <Button variant="ghost" size="icon" title="Modifier" onClick={() => setEditing(a)}><Pencil size={16} /></Button>
                    <Button variant="ghost" size="icon" title="Supprimer" onClick={() => remove(a)}><Trash2 size={16} className="text-destructive" /></Button>
                  </>}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={8} className="p-10 text-center text-muted-foreground">Aucun article.</td></tr>}
          </tbody>
        </table>
      </Card>
      {editing && (
        <ArticleForm article={editing === 'new' ? null : editing} categories={categories} suppliers={suppliers} notify={notify}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />
      )}
      {moving && <MovementDialog articles={articles} articleId={moving.id} notify={notify} onClose={() => setMoving(null)} onDone={() => { setMoving(null); load() }} />}
    </>
  )
}

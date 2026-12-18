import { useCallback, useEffect, useState } from 'react'
import { Download, FileSpreadsheet, Plus } from 'lucide-react'
import { Badge, Button, Card, PageHeader, Select } from '../components'
import { fmtDateTime, formatQty, unwrap } from '../lib/utils'
import MovementDialog from './MovementDialog'
import { useCanWrite } from '../lib/auth'
import type { Article, Movement, MovementType } from '@shared/types'
import type { Notify } from '../App'

export const TYPE_LABEL: Record<MovementType, string> = { entree: 'Entrée', sortie: 'Sortie', ajustement: 'Ajustement', inventaire: 'Inventaire' }

export default function MovementsPage({ notify }: { notify: Notify }) {
  const canWrite = useCanWrite()
  const [rows, setRows] = useState<Movement[]>([])
  const [articles, setArticles] = useState<Article[]>([])
  const [filter, setFilter] = useState<number | ''>('')
  const [open, setOpen] = useState(false)

  const load = useCallback(async () => {
    try {
      const [m, a] = await Promise.all([unwrap<Movement[]>(window.api.movements.list(filter === '' ? undefined : filter)), unwrap<Article[]>(window.api.articles.list())])
      setRows(m); setArticles(a)
    } catch (e: any) { notify(e.message, 'error') }
  }, [filter, notify])
  useEffect(() => { load() }, [load])

  async function exportExcel() {
    try { const p = await unwrap<string | null>(window.api.movements.exportExcel(filter === '' ? undefined : filter)); if (p) notify(`Excel enregistré : ${p}`) }
    catch (e: any) { notify(e.message, 'error') }
  }

  async function exportCsv() {
    try { const p = await unwrap<string | null>(window.api.exportCsv('movements')); if (p) notify(`Exporté : ${p}`) }
    catch (e: any) { notify(e.message, 'error') }
  }

  return (
    <>
      <PageHeader title="Mouvements de stock">
        <Select className="w-64" value={filter} onChange={(e) => setFilter(e.target.value ? Number(e.target.value) : '')}>
          <option value="">Tous les articles</option>{articles.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
        </Select>
        <Button variant="outline" onClick={exportCsv}><Download size={16} /> Export CSV</Button>
        <Button variant="outline" onClick={exportExcel} title="Exporte l'historique de l'article choisi (ou de tous)"><FileSpreadsheet size={16} /> Export Excel</Button>
        {canWrite && <Button onClick={() => setOpen(true)}><Plus size={16} /> Nouveau mouvement</Button>}
      </PageHeader>
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
            <tr><th className="p-3">Date</th><th>Article</th><th>Type</th><th className="text-right">Quantité</th><th className="text-right">Stock après</th><th className="pl-6">Note</th><th>Par</th></tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id} className="border-t hover:bg-muted/50">
                <td className="tnum p-3 text-muted-foreground">{fmtDateTime(m.createdAt)}</td>
                <td><span className="font-mono text-xs text-muted-foreground">{m.code}</span> {m.name}</td>
                <td><Badge tone={m.quantity > 0 ? 'success' : 'destructive'}>{TYPE_LABEL[m.type]}</Badge></td>
                <td className={`tnum text-right font-medium ${m.quantity > 0 ? 'text-success' : 'text-destructive'}`}>{m.quantity > 0 ? '+' : ''}{formatQty(m.quantity)} {m.unit}</td>
                <td className="tnum text-right">{formatQty(m.stockAfter)}</td>
                <td className="pl-6 text-muted-foreground">{m.note}</td>
                <td className="text-muted-foreground">{m.userName}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={7} className="p-10 text-center text-muted-foreground">Aucun mouvement.</td></tr>}
          </tbody>
        </table>
      </Card>
      {open && <MovementDialog articles={articles} notify={notify} onClose={() => setOpen(false)} onDone={() => { setOpen(false); load() }} />}
    </>
  )
}

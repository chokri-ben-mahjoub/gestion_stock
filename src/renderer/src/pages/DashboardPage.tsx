import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Boxes, PackageX, Wallet } from 'lucide-react'
import { Badge, Button, Card, PageHeader } from '../components'
import { fmtDateTime, formatMoney, formatQty, unwrap } from '../lib/utils'
import { useAuth } from '../lib/auth'
import { stockLabel, stockTone } from './ArticlesPage'
import { TYPE_LABEL } from './MovementsPage'
import type { Dashboard, DemoStatus } from '@shared/types'
import type { Notify, Page } from '../App'

function Kpi({ icon: Icon, label, value, tone }: { icon: typeof Boxes; label: string; value: string; tone: string }) {
  return (
    <Card className="flex items-center gap-4 p-5">
      <div className={`rounded-lg p-3 ${tone}`}><Icon size={22} /></div>
      <div><div className="text-sm text-muted-foreground">{label}</div><div className="tnum text-2xl font-semibold">{value}</div></div>
    </Card>
  )
}

export default function DashboardPage({ notify, go }: { notify: Notify; go: (p: Page) => void }) {
  const isAdmin = useAuth().user.role === 'admin'
  const [d, setD] = useState<Dashboard | null>(null)
  const load = useCallback(async () => {
    try { setD(await unwrap<Dashboard>(window.api.dashboard())) } catch (e: any) { notify(e.message, 'error') }
  }, [notify])
  useEffect(() => { load() }, [load])

  async function demo() {
    try { const s = await unwrap<DemoStatus>(window.api.demo.load()); notify(`Démo chargée : ${s.articles} articles, ${s.clients} clients, ${s.suppliers} fournisseurs.`); load() }
    catch (e: any) { notify(e.message, 'error') }
  }
  if (!d) return null

  return (
    <>
      <PageHeader title="Tableau de bord">
        {d.articles === 0 && isAdmin && <Button variant="outline" onClick={demo}>Charger des données de démo</Button>}
      </PageHeader>
      <div className="mb-6 grid grid-cols-4 gap-4">
        <Kpi icon={Boxes} label="Articles actifs" value={String(d.articles)} tone="bg-primary/15 text-primary" />
        <Kpi icon={Wallet} label="Valeur du stock (achat)" value={formatMoney(d.stockValue)} tone="bg-success/15 text-success" />
        <Kpi icon={AlertTriangle} label="Stock bas" value={String(d.lowStock)} tone="bg-warning/15 text-warning" />
        <Kpi icon={PackageX} label="En rupture" value={String(d.outOfStock)} tone="bg-destructive/15 text-destructive" />
      </div>
      <div className="grid grid-cols-2 gap-6">
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">À réapprovisionner</h2>
            <Button variant="ghost" size="sm" onClick={() => go('articles')}>Voir les articles</Button></div>
          {d.low.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Aucune alerte de stock.</p> : (
            <ul className="divide-y text-sm">
              {d.low.map((a) => (
                <li key={a.id} className="flex items-center justify-between py-2">
                  <div><div className="font-medium">{a.name}</div><div className="text-xs text-muted-foreground">{a.code} · seuil {formatQty(a.minStock)}</div></div>
                  <div className="flex items-center gap-3"><span className="tnum">{formatQty(a.stock)} {a.unit}</span><Badge tone={stockTone(a)}>{stockLabel(a)}</Badge></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Derniers mouvements</h2>
            <Button variant="ghost" size="sm" onClick={() => go('movements')}>Tout voir</Button></div>
          {d.recent.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Aucun mouvement.</p> : (
            <ul className="divide-y text-sm">
              {d.recent.map((m) => (
                <li key={m.id} className="flex items-center justify-between py-2">
                  <div><div className="font-medium">{m.name}</div><div className="text-xs text-muted-foreground">{fmtDateTime(m.createdAt)} · {TYPE_LABEL[m.type]}</div></div>
                  <span className={`tnum font-medium ${m.quantity > 0 ? 'text-success' : 'text-destructive'}`}>{m.quantity > 0 ? '+' : ''}{formatQty(m.quantity)} {m.unit}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  )
}

import { useEffect, useRef, useState } from 'react'
import { Database, ImagePlus, Trash2 } from 'lucide-react'
import { Button, Card, Field, Input, PageHeader } from '../components'
import { unwrap } from '../lib/utils'
import { EMPTY_COMPANY, type CompanySettings, type DemoClearResult, type DemoStatus } from '@shared/types'
import type { Notify } from '../App'

const MAX_BYTES = 500_000

function ImageCard({ title, hint, value, onPick, onClear }: {
  title: string; hint: string; value: string; onPick: (e: React.ChangeEvent<HTMLInputElement>) => void; onClear: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <Card className="p-6">
      <h2 className="mb-3 font-semibold">{title}</h2>
      <div className="flex items-center gap-5">
        <div className="flex h-28 w-44 items-center justify-center rounded-md border border-dashed bg-muted/40">
          {value ? <img src={value} alt={title} className="max-h-24 max-w-40 object-contain" /> : <span className="text-xs text-muted-foreground">Aucune image</span>}
        </div>
        <div className="space-y-2">
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onPick} />
          <Button type="button" variant="outline" onClick={() => input.current?.click()}><ImagePlus size={16} /> Choisir une image</Button>
          {value && <Button type="button" variant="ghost" onClick={onClear}><Trash2 size={16} className="text-destructive" /> Retirer</Button>}
          <p className="max-w-sm text-xs text-muted-foreground">{hint} PNG, JPEG ou WebP, 500 Ko maximum.</p>
        </div>
      </div>
    </Card>
  )
}

const DEMO_LABELS: [keyof DemoStatus, string][] = [
  ['articles', 'articles'], ['suppliers', 'fournisseurs'], ['clients', 'clients'], ['orders', 'bons de commande'], ['deliveries', 'bons de livraison']
]
const describe = (s: DemoStatus): string => DEMO_LABELS.filter(([k]) => s[k] > 0).map(([k, l]) => `${s[k]} ${l}`).join(', ')

/** Données de démonstration : chargement et suppression (seules les lignes marquées « démo » sont concernées). */
function DemoCard({ notify }: { notify: Notify }) {
  const [s, setS] = useState<DemoStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const refresh = () => unwrap<DemoStatus>(window.api.demo.status()).then(setS).catch((e) => notify(e.message, 'error'))
  useEffect(() => { refresh() }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  const present = s ? describe(s) : ''

  async function load() {
    setBusy(true)
    try {
      const r = await unwrap<DemoStatus>(window.api.demo.load())
      notify(`Données de démo chargées : ${describe(r)}.`)
      setS(r)
    } catch (e: any) { notify(e.message, 'error') }
    setBusy(false)
  }
  async function clear() {
    if (!confirm(`Supprimer les données de démonstration (${present}) ?\n\nLeur historique de mouvements de stock est supprimé avec elles. Vos propres données ne sont pas touchées.`)) return
    setBusy(true)
    try {
      const r = await unwrap<DemoClearResult>(window.api.demo.clear())
      const kept = describe(r.kept)
      notify(`Démo supprimée : ${describe(r.deleted) || 'rien'}.${kept ? ` Conservé (utilisé par vos documents) : ${kept}.` : ''}`)
      setS(r.kept)
    } catch (e: any) { notify(e.message, 'error') }
    setBusy(false)
  }

  return (
    <Card className="space-y-3 p-6">
      <h2 className="flex items-center gap-2 font-semibold"><Database size={18} /> Données de démonstration</h2>
      <p className="text-sm text-muted-foreground">
        Jeu d'exemple pour tester l'application : articles, fournisseurs, clients, bons de commande et bons de livraison.
        Il est repérable à tout moment et peut être supprimé sans toucher à vos propres données.
      </p>
      {s && <p className="text-sm">{present ? <>Actuellement dans la base : <b>{present}</b>.</> : 'Aucune donnée de démonstration dans la base.'}</p>}
      <div className="flex gap-2">
        <Button type="button" variant="outline" disabled={busy || !s || !!present} onClick={load}>Charger les données de démo</Button>
        <Button type="button" variant="destructive" disabled={busy || !s || !present} onClick={clear}><Trash2 size={16} /> Supprimer les données de démo</Button>
      </div>
    </Card>
  )
}

export default function SettingsPage({ notify, onSaved }: { notify: Notify; onSaved: (c: CompanySettings) => void }) {
  const [f, setF] = useState<CompanySettings>(EMPTY_COMPANY)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    unwrap<CompanySettings>(window.api.settings.get()).then((c) => { setF(c); setLoaded(true) }).catch((e) => notify(e.message, 'error'))
  }, [notify])

  const set = (k: keyof CompanySettings) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }) })

  function pick(key: 'logo' | 'stamp', e: React.ChangeEvent<HTMLInputElement>) {
    const img = e.target.files?.[0]
    e.target.value = ''
    if (!img) return
    if (!/^image\/(png|jpeg|webp)$/.test(img.type)) return notify('Choisissez une image PNG, JPEG ou WebP.', 'error')
    if (img.size > MAX_BYTES) return notify('Image trop volumineuse (500 Ko maximum).', 'error')
    const r = new FileReader()
    r.onload = () => setF((p) => ({ ...p, [key]: String(r.result) }))
    r.readAsDataURL(img)
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    try {
      await unwrap(window.api.settings.save(f))
      notify('Paramètres enregistrés.')
      onSaved(f)
    } catch (err: any) { notify(err.message, 'error') }
  }

  if (!loaded) return null
  return (
    <>
      <PageHeader title="Paramètres de la société" />
      <form onSubmit={save} className="max-w-3xl space-y-6">
        <Card className="space-y-4 p-6">
          <p className="text-sm text-muted-foreground">Ces informations apparaissent en en-tête des documents imprimés (bons de commande PDF), avec le tampon de la société.</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nom de la société" className="col-span-2"><Input {...set('name')} autoFocus /></Field>
            <Field label="Adresse" className="col-span-2"><Input {...set('address')} /></Field>
            <Field label="Téléphone"><Input {...set('phone')} /></Field>
            <Field label="Email"><Input type="email" {...set('email')} /></Field>
            <Field label="Matricule fiscal" className="col-span-2"><Input {...set('taxId')} /></Field>
          </div>
        </Card>
        <ImageCard title="Logo" hint="En-tête du document." value={f.logo} onPick={(e) => pick('logo', e)} onClear={() => setF({ ...f, logo: '' })} />
        <ImageCard title="Tampon / cachet" hint="Apposé sur le bon de commande, au-dessus de « Cachet et signature de l'acheteur ». Idéalement un PNG à fond transparent."
          value={f.stamp} onPick={(e) => pick('stamp', e)} onClear={() => setF({ ...f, stamp: '' })} />
        <Button type="submit">Enregistrer</Button>
      </form>
      <div className="mt-8 max-w-3xl"><DemoCard notify={notify} /></div>
    </>
  )
}

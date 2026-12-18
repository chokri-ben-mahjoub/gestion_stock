import { useState } from 'react'
import { Button, Field, Input, Modal, Select } from '../components'
import { formatQty, unwrap } from '../lib/utils'
import type { Article, MovementType } from '@shared/types'
import type { Notify } from '../App'

const TYPES: { id: MovementType; label: string; qtyLabel: string }[] = [
  { id: 'entree', label: 'Entrée (réception)', qtyLabel: 'Quantité reçue' },
  { id: 'sortie', label: 'Sortie (consommation, vente)', qtyLabel: 'Quantité sortie' },
  { id: 'inventaire', label: 'Inventaire (stock compté)', qtyLabel: 'Quantité comptée' },
  { id: 'ajustement', label: 'Ajustement (écart ±)', qtyLabel: 'Écart (+ ou −)' }
]

export default function MovementDialog({ articles, articleId, onClose, onDone, notify }: {
  articles: Article[]; articleId?: number; onClose: () => void; onDone: () => void; notify: Notify
}) {
  const [aid, setAid] = useState<number | ''>(articleId ?? '')
  const [type, setType] = useState<MovementType>('entree')
  const [quantity, setQuantity] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const art = articles.find((a) => a.id === aid)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!art) return notify('Choisissez un article.', 'error')
    const q = Number(quantity.replace(',', '.'))
    if (quantity.trim() === '' || Number.isNaN(q)) return notify('Quantité invalide.', 'error')
    setBusy(true)
    try {
      await unwrap(window.api.movements.add({ articleId: art.id, type, quantity: q, note }))
      notify('Mouvement enregistré.')
      onDone()
    } catch (err: any) {
      notify(err.message, 'error')
      setBusy(false)
    }
  }

  return (
    <Modal title="Nouveau mouvement de stock" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Article">
          <Select value={aid} onChange={(e) => setAid(e.target.value ? Number(e.target.value) : '')} autoFocus={!articleId}>
            <option value="">— Choisir —</option>
            {articles.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
          </Select>
        </Field>
        {art && <p className="text-sm text-muted-foreground">Stock actuel : <b className="text-foreground">{formatQty(art.stock)} {art.unit}</b></p>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type">
            <Select value={type} onChange={(e) => setType(e.target.value as MovementType)}>
              {TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </Select>
          </Field>
          <Field label={TYPES.find((t) => t.id === type)!.qtyLabel}>
            <Input inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} autoFocus={!!articleId} />
          </Field>
        </div>
        <Field label="Note (bon de livraison, motif…)"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Annuler</Button>
          <Button type="submit" disabled={busy}>Enregistrer</Button>
        </div>
      </form>
    </Modal>
  )
}

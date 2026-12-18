import { useRef, useState } from 'react'
import { Camera, Trash2 } from 'lucide-react'
import { Avatar, Button, Field, Input, Modal } from '../components'
import { unwrap } from '../lib/utils'
import { ROLE_LABEL, type User } from '@shared/types'
import type { Notify } from '../App'

const MAX_SOURCE = 8_000_000 // image d'origine : 8 Mo maximum
const SIZE = 256 // la photo est recadrée en carré et réduite à 256 × 256

/** Lit une image, la recadre au centre en carré, la réduit et renvoie une data URL JPEG légère. */
function toAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Lecture de l\'image impossible.'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('Image illisible.'))
      img.onload = () => {
        const side = Math.min(img.width, img.height)
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = SIZE
        const ctx = canvas.getContext('2d')!
        ctx.fillStyle = '#fff' // fond blanc pour les PNG transparents
        ctx.fillRect(0, 0, SIZE, SIZE)
        ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, SIZE, SIZE)
        resolve(canvas.toDataURL('image/jpeg', 0.85))
      }
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}

/** Modification de son propre profil : photo, nom, identifiant, et (facultatif) mot de passe. */
export default function ProfileDialog({ user, onClose, onSaved, notify }: {
  user: User; onClose: () => void; onSaved: (u: User) => void; notify: Notify
}) {
  const [fullName, setFullName] = useState(user.fullName)
  const [username, setUsername] = useState(user.username)
  const [avatar, setAvatar] = useState<string | null>(user.avatar)
  const [oldPw, setOldPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    if (!/^image\//.test(f.type)) return notify('Choisissez un fichier image.', 'error')
    if (f.size > MAX_SOURCE) return notify('Image trop volumineuse (8 Mo maximum).', 'error')
    try { setAvatar(await toAvatar(f)) } catch (err: any) { notify(err.message, 'error') }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const changingPw = !!(oldPw || newPw || confirmPw)
    if (changingPw && newPw !== confirmPw) return notify('Les deux nouveaux mots de passe sont différents.', 'error')
    setBusy(true)
    try {
      // Mot de passe d'abord : s'il est refusé, rien d'autre n'est modifié.
      if (changingPw) await unwrap(window.api.auth.changePassword(oldPw, newPw))
      const u = await unwrap<User>(window.api.auth.updateProfile({ fullName, username, avatar }))
      notify('Profil mis à jour.')
      onSaved(u)
    } catch (err: any) {
      notify(err.message, 'error')
      setBusy(false)
    }
  }

  return (
    <Modal title="Mon profil" onClose={onClose}>
      <form onSubmit={submit} className="space-y-5">
        <div className="flex items-center gap-5">
          <Avatar name={fullName || user.fullName} src={avatar} size={96} />
          <div className="space-y-2">
            <input ref={file} type="file" accept="image/*" className="hidden" onChange={pick} />
            <Button type="button" variant="outline" onClick={() => file.current?.click()}><Camera size={16} /> {avatar ? 'Changer la photo' : 'Ajouter une photo'}</Button>
            {avatar && <Button type="button" variant="ghost" onClick={() => setAvatar(null)}><Trash2 size={16} className="text-destructive" /> Retirer</Button>}
            <p className="text-xs text-muted-foreground">La photo est recadrée en carré automatiquement.</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Nom complet"><Input value={fullName} onChange={(e) => setFullName(e.target.value)} /></Field>
          <Field label="Identifiant"><Input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" /></Field>
        </div>
        <p className="-mt-2 text-xs text-muted-foreground">Rôle : {ROLE_LABEL[user.role]} (modifiable par un administrateur).</p>

        <fieldset className="space-y-3 rounded-md border p-4">
          <legend className="px-1 text-xs font-medium text-muted-foreground">Changer le mot de passe (facultatif)</legend>
          <Field label="Mot de passe actuel"><Input type="password" value={oldPw} onChange={(e) => setOldPw(e.target.value)} autoComplete="current-password" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nouveau mot de passe"><Input type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} autoComplete="new-password" /></Field>
            <Field label="Confirmer"><Input type="password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} autoComplete="new-password" /></Field>
          </div>
        </fieldset>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Annuler</Button>
          <Button type="submit" disabled={busy}>Enregistrer</Button>
        </div>
      </form>
    </Modal>
  )
}

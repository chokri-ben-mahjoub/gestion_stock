import { useCallback, useEffect, useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { Avatar, Badge, Button, Card, Field, Input, Modal, PageHeader, Select } from '../components'
import { useAuth } from '../lib/auth'
import { unwrap } from '../lib/utils'
import { ROLE_LABEL, type Role, type User, type UserInput } from '@shared/types'
import type { Notify } from '../App'

function UserForm({ u, onClose, onSaved, notify }: { u: User | null; onClose: () => void; onSaved: () => void; notify: Notify }) {
  const [f, setF] = useState<UserInput>({ username: u?.username ?? '', fullName: u?.fullName ?? '', role: u?.role ?? 'gestionnaire', active: u?.active ?? true, password: '' })
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try { await unwrap(window.api.users.save(u?.id ?? null, f)); notify('Utilisateur enregistré.'); onSaved() }
    catch (err: any) { notify(err.message, 'error') }
  }
  return (
    <Modal title={u ? "Modifier l'utilisateur" : 'Nouvel utilisateur'} onClose={onClose}>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        <Field label="Nom complet *"><Input value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} autoFocus /></Field>
        <Field label="Identifiant *"><Input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} autoComplete="off" /></Field>
        <Field label="Rôle">
          <Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>
            {(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </Select>
        </Field>
        <Field label={u ? 'Nouveau mot de passe (vide = inchangé)' : 'Mot de passe *'}>
          <Input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" />
        </Field>
        <label className="col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Compte actif</label>
        <p className="col-span-2 text-xs text-muted-foreground">
          Administrateur : tout, y compris les utilisateurs. Gestionnaire : articles, mouvements, catégories, fournisseurs. Lecture seule : consultation et export.
        </p>
        <div className="col-span-2 flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Annuler</Button><Button type="submit">Enregistrer</Button>
        </div>
      </form>
    </Modal>
  )
}

export default function UsersPage({ notify }: { notify: Notify }) {
  const { user: me } = useAuth()
  const [users, setUsers] = useState<User[]>([])
  const [editing, setEditing] = useState<User | 'new' | null>(null)

  const load = useCallback(async () => {
    try { setUsers(await unwrap<User[]>(window.api.users.list())) } catch (e: any) { notify(e.message, 'error') }
  }, [notify])
  useEffect(() => { load() }, [load])

  async function remove(u: User) {
    if (!confirm(`Supprimer l'utilisateur « ${u.fullName} » ?`)) return
    try { await unwrap(window.api.users.remove(u.id)); notify('Utilisateur supprimé.'); load() } catch (e: any) { notify(e.message, 'error') }
  }

  return (
    <>
      <PageHeader title="Utilisateurs"><Button onClick={() => setEditing('new')}><Plus size={16} /> Nouvel utilisateur</Button></PageHeader>
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
            <tr><th className="p-3">Nom</th><th>Identifiant</th><th>Rôle</th><th>État</th><th className="w-24 pr-3 text-right">Actions</th></tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-t hover:bg-muted/50">
                <td className="p-3 font-medium"><span className="flex items-center gap-3"><Avatar name={u.fullName} src={u.avatar} size={32} />{u.fullName}{u.id === me.id && <span className="text-xs font-normal text-muted-foreground">(vous)</span>}</span></td>
                <td className="font-mono text-xs">{u.username}</td>
                <td>{ROLE_LABEL[u.role]}</td>
                <td><Badge tone={u.active ? 'success' : 'muted'}>{u.active ? 'Actif' : 'Désactivé'}</Badge></td>
                <td className="pr-3 text-right">
                  <Button variant="ghost" size="icon" title="Modifier" onClick={() => setEditing(u)}><Pencil size={16} /></Button>
                  <Button variant="ghost" size="icon" title="Supprimer" disabled={u.id === me.id} onClick={() => remove(u)}><Trash2 size={16} className="text-destructive" /></Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {editing && <UserForm u={editing === 'new' ? null : editing} notify={notify} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
    </>
  )
}

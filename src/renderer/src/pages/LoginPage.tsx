import { useState } from 'react'
import { Boxes, LogIn } from 'lucide-react'
import { Button, Field, Input } from '../components'
import { unwrap } from '../lib/utils'
import type { User } from '@shared/types'

/** Écran de connexion ; au tout premier lancement (aucun utilisateur), il crée le compte administrateur. */
export default function LoginPage({ firstRun, onLogged }: { firstRun: boolean; onLogged: (u: User) => void }) {
  const [username, setUsername] = useState('')
  const [fullName, setFullName] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (firstRun && password !== confirm) return setError('Les deux mots de passe sont différents.')
    setBusy(true)
    try {
      const u = firstRun
        ? await unwrap<User>(window.api.auth.setup({ username, fullName, password, role: 'admin', active: true }))
        : await unwrap<User>(window.api.auth.login(username, password))
      onLogged(u)
    } catch (err: any) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="flex h-full items-center justify-center bg-sidebar p-6">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-lg bg-card p-8 shadow-soft">
        <div className="mb-2 text-center">
          <Boxes className="mx-auto mb-2 text-primary" size={40} />
          <h1 className="text-xl font-semibold">Gestion de stock</h1>
          <p className="text-sm text-muted-foreground">
            {firstRun ? 'Première utilisation : créez le compte administrateur.' : 'Connectez-vous pour continuer.'}
          </p>
        </div>
        {firstRun && <Field label="Nom complet"><Input value={fullName} onChange={(e) => setFullName(e.target.value)} autoFocus /></Field>}
        <Field label="Identifiant"><Input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus={!firstRun} autoComplete="username" /></Field>
        <Field label="Mot de passe">
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={firstRun ? 'new-password' : 'current-password'} />
        </Field>
        {firstRun && <Field label="Confirmer le mot de passe"><Input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" /></Field>}
        {error && <p className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">{error}</p>}
        <Button type="submit" className="w-full" disabled={busy}><LogIn size={16} /> {firstRun ? 'Créer le compte et entrer' : 'Se connecter'}</Button>
      </form>
    </div>
  )
}

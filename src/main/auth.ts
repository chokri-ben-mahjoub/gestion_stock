import { ipcMain } from 'electron'
import { randomBytes, scryptSync, timingSafeEqual } from 'crypto'
import { getDb } from './db'
import type { AuthStatus, ProfileInput, Result, Role, User, UserInput } from '@shared/types'

// Utilisateur connecté : la session vit dans le processus principal, l'interface ne peut pas la falsifier.
let current: User | null = null
export const currentUser = (): User | null => current

// ---- Mots de passe : scrypt + sel aléatoire, jamais stockés en clair ----
function hashPassword(pw: string): string {
  const salt = randomBytes(16).toString('hex')
  return `${salt}:${scryptSync(pw, salt, 64).toString('hex')}`
}
function checkPassword(pw: string, stored: string): boolean {
  const [salt, hash] = stored.split(':')
  const a = scryptSync(pw, salt, 64)
  const b = Buffer.from(hash, 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}

const mapUser = (r: any): User => ({ id: r.id, username: r.username, fullName: r.full_name, role: r.role, active: !!r.active, avatar: r.avatar ?? null })

// ---- Droits par rôle (vérifiés à chaque appel IPC, voir installGuard) ----
// admin : tout, y compris la gestion des utilisateurs. gestionnaire : tout sauf les utilisateurs.
// lecteur : consultation et export uniquement.
const READ_ONLY_CHANNELS = new Set([
  'articles:list', 'movements:list', 'categories:list', 'suppliers:list', 'dashboard:get', 'export:csv', 'orders:list', 'orders:get', 'orders:pdf', 'deliveries:list', 'deliveries:get', 'deliveries:pdf', 'clients:list', 'clients:get', 'clients:pdf', 'clients:export', 'deliveries:export', 'orders:export', 'articles:export', 'movements:export', 'suppliers:export', 'categories:export', 'invoices:list', 'invoices:get', 'invoices:pdf', 'settings:get'
])

function isAllowed(channel: string): boolean {
  if (channel.startsWith('auth:')) return true
  if (!current) return false
  if (current.role === 'admin') return true
  if (channel.startsWith('users:') || channel === 'settings:save' || channel.startsWith('demo:')) return false
  if (current.role === 'gestionnaire') return true
  return READ_ONLY_CHANNELS.has(channel)
}

/** Enveloppe ipcMain.handle : tout canal est refusé sans connexion ou sans le droit. À appeler avant les enregistrements. */
export function installGuard(): void {
  const original = ipcMain.handle.bind(ipcMain)
  ;(ipcMain as any).handle = (channel: string, listener: (...a: any[]) => any) =>
    original(channel, (e, ...args) => (isAllowed(channel) ? listener(e, ...args) : { ok: false, error: 'Accès refusé.' }))
}

function handle<T>(channel: string, fn: (...args: any[]) => T): void {
  ipcMain.handle(channel, (_e, ...args): Result<T> => {
    try {
      return { ok: true, data: fn(...args) }
    } catch (err: any) {
      return { ok: false, error: String(err?.message ?? err) }
    }
  })
}

const countUsers = () => (getDb().prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n
const otherActiveAdmins = (exceptId: number) =>
  (getDb().prepare(`SELECT COUNT(*) AS n FROM users WHERE role='admin' AND active=1 AND id <> ?`).get(exceptId) as { n: number }).n
const ROLES: Role[] = ['admin', 'gestionnaire', 'lecteur']

function validate(u: UserInput, creating: boolean): void {
  if (!u.username.trim() || !u.fullName.trim()) throw new Error('Identifiant et nom sont obligatoires.')
  if (!ROLES.includes(u.role)) throw new Error('Rôle invalide.')
  if ((creating || u.password) && (u.password ?? '').length < 4) throw new Error('Mot de passe : 4 caractères minimum.')
}

// Anti force brute : 5 échecs consécutifs sur un identifiant = blocage 30 s.
const failures = new Map<string, { n: number; until: number }>()

export function registerAuthHandlers(): void {
  const db = getDb()

  handle('auth:status', (): AuthStatus => ({ hasUsers: countUsers() > 0, user: current }))

  // Premier lancement : création du compte administrateur (refusée dès qu'un utilisateur existe).
  handle('auth:setup', (u: UserInput): User => {
    if (countUsers() > 0) throw new Error('Un compte existe déjà.')
    validate({ ...u, role: 'admin', active: true }, true)
    const id = Number(db.prepare('INSERT INTO users(username, full_name, password_hash, role) VALUES (?,?,?,?)')
      .run(u.username.trim(), u.fullName.trim(), hashPassword(u.password!), 'admin').lastInsertRowid)
    current = mapUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id))
    return current
  })

  handle('auth:login', (username: string, password: string): User => {
    const key = String(username).trim().toLowerCase()
    const f = failures.get(key)
    if (f && f.until > Date.now()) throw new Error(`Trop d'essais. Réessayez dans ${Math.ceil((f.until - Date.now()) / 1000)} s.`)
    const row = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username).trim()) as any
    // Même message si l'identifiant n'existe pas ou si le mot de passe est faux.
    if (!row || !row.active || !checkPassword(String(password), row.password_hash)) {
      const n = (f?.n ?? 0) + 1
      failures.set(key, { n, until: n >= 5 ? Date.now() + 30_000 : 0 })
      if (n >= 5) failures.set(key, { n: 0, until: Date.now() + 30_000 })
      throw new Error('Identifiant ou mot de passe incorrect.')
    }
    failures.delete(key)
    current = mapUser(row)
    return current
  })

  handle('auth:logout', () => { current = null })

  // Mise à jour de son propre profil : nom, identifiant, photo (image carrée réduite côté interface, revérifiée ici).
  handle('auth:updateProfile', (p: ProfileInput): User => {
    if (!current) throw new Error('Non connecté.')
    if (!p.fullName.trim() || !p.username.trim()) throw new Error('Nom et identifiant sont obligatoires.')
    if (p.avatar && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(p.avatar)) throw new Error('La photo doit être une image PNG, JPEG ou WebP.')
    if (p.avatar && p.avatar.length > 300_000) throw new Error('La photo est trop volumineuse.')
    try {
      db.prepare('UPDATE users SET full_name = ?, username = ?, avatar = ? WHERE id = ?').run(p.fullName.trim(), p.username.trim(), p.avatar || null, current.id)
    } catch (err: any) {
      throw new Error(String(err.message).includes('UNIQUE') ? 'Cet identifiant existe déjà.' : err.message)
    }
    current = mapUser(db.prepare('SELECT * FROM users WHERE id = ?').get(current.id))
    return current
  })

  handle('auth:changePassword', (oldPw: string, newPw: string) => {
    if (!current) throw new Error('Non connecté.')
    if ((newPw ?? '').length < 4) throw new Error('Mot de passe : 4 caractères minimum.')
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(current.id) as { password_hash: string }
    if (!checkPassword(String(oldPw), row.password_hash)) throw new Error('Ancien mot de passe incorrect.')
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPw), current.id)
  })

  // ----- Gestion des utilisateurs (administrateur uniquement, voir isAllowed) -----
  handle('users:list', (): User[] => (db.prepare('SELECT * FROM users ORDER BY full_name COLLATE NOCASE').all() as any[]).map(mapUser))

  handle('users:save', (id: number | null, u: UserInput) => {
    validate(u, !id)
    try {
      if (!id) {
        db.prepare('INSERT INTO users(username, full_name, password_hash, role, active) VALUES (?,?,?,?,?)')
          .run(u.username.trim(), u.fullName.trim(), hashPassword(u.password!), u.role, u.active ? 1 : 0)
        return
      }
      // On ne peut ni se rétrograder / désactiver soi-même, ni laisser l'application sans administrateur actif.
      if (id === current?.id && (u.role !== 'admin' || !u.active)) throw new Error('Vous ne pouvez pas retirer vos propres droits ni vous désactiver.')
      if ((u.role !== 'admin' || !u.active) && otherActiveAdmins(id) === 0) throw new Error('Il faut garder au moins un administrateur actif.')
      db.prepare('UPDATE users SET username=?, full_name=?, role=?, active=? WHERE id=?')
        .run(u.username.trim(), u.fullName.trim(), u.role, u.active ? 1 : 0, id)
      if (u.password) db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(u.password), id)
    } catch (err: any) {
      throw new Error(String(err.message).includes('UNIQUE') ? 'Cet identifiant existe déjà.' : err.message)
    }
  })

  handle('users:delete', (id: number) => {
    if (id === current?.id) throw new Error('Vous ne pouvez pas supprimer votre propre compte.')
    if (otherActiveAdmins(id) === 0 && (db.prepare('SELECT role FROM users WHERE id = ?').get(id) as any)?.role === 'admin')
      throw new Error('Il faut garder au moins un administrateur actif.')
    db.prepare('DELETE FROM users WHERE id = ?').run(id)
  })
}

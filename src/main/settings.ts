import { ipcMain } from 'electron'
import { getDb } from './db'
import { EMPTY_COMPANY, type CompanySettings, type Result } from '@shared/types'

/** Lit les paramètres société (clés « company.* » de la table settings). */
export function getCompany(): CompanySettings {
  const out: Record<string, string> = { ...EMPTY_COMPANY }
  for (const r of getDb().prepare(`SELECT key, value FROM settings WHERE key LIKE 'company.%'`).all() as { key: string; value: string }[]) {
    const k = r.key.slice('company.'.length)
    if (k in out) out[k] = r.value
  }
  return out as unknown as CompanySettings
}

const MAX_LOGO = 700_000 // caractères de la data URL (~500 Ko d'image)

function saveCompany(c: CompanySettings): void {
  for (const [k, label] of [['logo', 'Le logo'], ['stamp', 'Le tampon']] as const) {
    if (c[k] && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(c[k])) throw new Error(`${label} doit être une image PNG, JPEG ou WebP.`)
    if (c[k].length > MAX_LOGO) throw new Error(`${label} est trop volumineux (500 Ko maximum).`)
  }
  const put = getDb().prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
  const del = getDb().prepare('DELETE FROM settings WHERE key = ?')
  getDb().transaction(() => {
    for (const k of Object.keys(EMPTY_COMPANY) as (keyof CompanySettings)[]) {
      const v = (c[k] ?? '').trim()
      if (v) put.run(`company.${k}`, k === 'logo' || k === 'stamp' ? c[k] : v)
      else del.run(`company.${k}`)
    }
  })()
}

export function registerSettingsHandlers(): void {
  const wrap = <T,>(fn: (...a: any[]) => T) => (_e: unknown, ...a: any[]): Result<T> => {
    try { return { ok: true, data: fn(...a) } } catch (err: any) { return { ok: false, error: String(err?.message ?? err) } }
  }
  ipcMain.handle('settings:get', wrap(getCompany))
  ipcMain.handle('settings:save', wrap((c: CompanySettings) => saveCompany(c)))
}

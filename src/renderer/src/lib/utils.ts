import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import type { Result } from '@shared/types'

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs))

const money = new Intl.NumberFormat('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })
const qty = new Intl.NumberFormat('fr-TN', { maximumFractionDigits: 3 })
export const formatMoney = (n: number) => `${money.format(n)} DT`
export const formatQty = (n: number) => qty.format(n)

/** Texte sans accents ni casse, pour des recherches tolérantes. */
export const norm = (s: unknown): string => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** « 2026-10-29 14:32:10 » -> « 29/10/2026 14:32 » */
export const fmtDateTime = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} ${s.slice(11, 16)}`

/** Déballe l'enveloppe { ok, data } ; lève une Error avec le message du serveur sinon. */
export async function unwrap<T>(p: Promise<unknown>): Promise<T> {
  const r = (await p) as Result<T>
  if (!r.ok) throw new Error(r.error)
  return r.data
}

import { dialog, ipcMain } from 'electron'
import { writeFileSync } from 'fs'
import { getDb } from './db'
import { currentUser } from './auth'
import { saveWorkbook } from './excel'
import type {
  Article, ArticleInput, Category, Dashboard, Movement, MovementInput, Result, Supplier, SupplierInput
} from '@shared/types'

// Enveloppe { ok, data } : l'interface ne voit jamais une exception brute.
function handle<T>(channel: string, fn: (...args: any[]) => T): void {
  ipcMain.handle(channel, (_e, ...args): Result<T> => {
    try {
      return { ok: true, data: fn(...args) }
    } catch (err: any) {
      const msg = String(err?.message ?? err)
      return { ok: false, error: msg.includes('UNIQUE constraint failed: articles.code') ? 'Ce code article existe déjà.' : msg }
    }
  })
}

const ARTICLE_SQL = `
  SELECT a.id, a.code, a.name, a.category_id, c.name AS category_name, a.supplier_id, s.name AS supplier_name,
         a.unit, a.purchase_price, a.sale_price, a.stock, a.min_stock, a.location
  FROM articles a
  LEFT JOIN categories c ON c.id = a.category_id
  LEFT JOIN suppliers  s ON s.id = a.supplier_id`

const toArticle = (r: any): Article => ({
  id: r.id, code: r.code, name: r.name, categoryId: r.category_id, categoryName: r.category_name,
  supplierId: r.supplier_id, supplierName: r.supplier_name, unit: r.unit, purchasePrice: r.purchase_price,
  salePrice: r.sale_price, stock: r.stock, minStock: r.min_stock, location: r.location
})

const toMovement = (r: any): Movement => ({
  id: r.id, articleId: r.article_id, code: r.code, name: r.name, unit: r.unit, type: r.type,
  quantity: r.quantity, stockAfter: r.stock_after, note: r.note, userName: r.user_name, createdAt: r.created_at
})

const MOVEMENT_SQL = `
  SELECT m.id, m.article_id, a.code, a.name, a.unit, m.type, m.quantity, m.stock_after, m.note, m.user_name, m.created_at
  FROM movements m JOIN articles a ON a.id = m.article_id`

const round3 = (n: number): number => Math.round(n * 1000) / 1000

function validateArticle(a: ArticleInput): void {
  if (!a.code.trim()) throw new Error('Le code article est obligatoire.')
  if (!a.name.trim()) throw new Error('La désignation est obligatoire.')
  if (a.purchasePrice < 0 || a.salePrice < 0 || a.minStock < 0) throw new Error('Les prix et le seuil ne peuvent pas être négatifs.')
}

/** Insère un mouvement ; stock_after est calculé ici, le stock lui-même est mis à jour par le trigger. */
export function insertMovement(articleId: number, type: string, signedQty: number, note: string): void {
  const db = getDb()
  const art = db.prepare('SELECT stock FROM articles WHERE id = ? AND active = 1').get(articleId) as { stock: number } | undefined
  if (!art) throw new Error('Article introuvable.')
  const after = round3(art.stock + signedQty)
  if (after < 0) throw new Error(`Stock insuffisant (disponible : ${art.stock}).`)
  db.prepare('INSERT INTO movements(article_id, type, quantity, stock_after, note, user_name) VALUES (?,?,?,?,?,?)')
    .run(articleId, type, signedQty, after, note.trim() || null, currentUser()?.fullName ?? null)
}

function addMovement(m: MovementInput): void {
  getDb().transaction(() => {
    const art = getDb().prepare('SELECT stock FROM articles WHERE id = ? AND active = 1').get(m.articleId) as { stock: number } | undefined
    if (!art) throw new Error('Article introuvable.')
    if (m.type === 'entree' || m.type === 'sortie') {
      if (!(m.quantity > 0)) throw new Error('La quantité doit être supérieure à zéro.')
      insertMovement(m.articleId, m.type, m.type === 'sortie' ? -m.quantity : m.quantity, m.note)
    } else if (m.type === 'inventaire') {
      // quantity = quantité réellement comptée ; on enregistre l'écart.
      if (m.quantity < 0) throw new Error('La quantité comptée ne peut pas être négative.')
      const diff = round3(m.quantity - art.stock)
      if (diff === 0) throw new Error('Le stock compté est identique au stock théorique : rien à enregistrer.')
      insertMovement(m.articleId, 'inventaire', diff, m.note || 'Inventaire')
    } else {
      if (m.quantity === 0) throw new Error('L\'écart ne peut pas être nul.')
      insertMovement(m.articleId, 'ajustement', m.quantity, m.note)
    }
  })()
}

const csvCell = (v: unknown): string => `"${String(v ?? '').replace(/"/g, '""')}"`

async function exportCsv(kind: 'articles' | 'movements'): Promise<string | null> {
  const rows: unknown[][] = kind === 'articles'
    ? [['Code', 'Désignation', 'Catégorie', 'Fournisseur', 'Unité', 'Prix achat', 'Prix vente', 'Stock', 'Seuil', 'Emplacement', 'Valeur stock'],
      ...(getDb().prepare(`${ARTICLE_SQL} WHERE a.active = 1 ORDER BY a.name COLLATE NOCASE`).all() as any[]).map(toArticle).map((a) =>
        [a.code, a.name, a.categoryName, a.supplierName, a.unit, a.purchasePrice, a.salePrice, a.stock, a.minStock, a.location, round3(a.stock * a.purchasePrice)])]
    : [['Date', 'Code', 'Désignation', 'Type', 'Quantité', 'Stock après', 'Note'],
      ...(getDb().prepare(`${MOVEMENT_SQL} ORDER BY m.id DESC`).all() as any[]).map(toMovement).map((m) =>
        [m.createdAt, m.code, m.name, m.type, m.quantity, m.stockAfter, m.note])]
  const res = await dialog.showSaveDialog({
    defaultPath: `${kind}-${new Date().toISOString().slice(0, 10)}.csv`,
    filters: [{ name: 'CSV', extensions: ['csv'] }]
  })
  if (res.canceled || !res.filePath) return null
  // BOM + point-virgule : s'ouvre directement dans Excel en français.
  writeFileSync(res.filePath, '﻿' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n'), 'utf8')
  return res.filePath
}

/** Export Excel du catalogue (tous les articles actifs, ou seulement ceux dont on donne les identifiants : filtres de l'écran). */
async function exportArticlesExcel(ids?: number[]): Promise<string | null> {
  const only = ids ? new Set(ids.map(Number)) : null
  const rows = (getDb().prepare(`${ARTICLE_SQL} WHERE a.active = 1 ORDER BY a.name COLLATE NOCASE`).all() as any[]).map(toArticle)
    .filter((a) => !only || only.has(a.id))
    .map((a) => ({
      'Code': a.code, 'Désignation': a.name, 'Catégorie': a.categoryName ?? '', 'Fournisseur': a.supplierName ?? '', 'Unité': a.unit,
      'Prix d\'achat (DT)': a.purchasePrice, 'Prix de vente (DT)': a.salePrice, 'Marge unitaire (DT)': round3(a.salePrice - a.purchasePrice),
      'Stock': a.stock, 'Seuil d\'alerte': a.minStock, 'État': a.stock <= 0 ? 'Rupture' : a.stock <= a.minStock ? 'Stock bas' : 'OK',
      'Valeur du stock (achat, DT)': round3(a.stock * a.purchasePrice), 'Emplacement': a.location ?? ''
    }))
  return saveWorkbook(`articles-${new Date().toISOString().slice(0, 10)}.xlsx`, [{
    name: 'Articles', rows, widths: [14, 36, 16, 22, 8, 14, 14, 14, 10, 12, 10, 18, 20],
    headers: ['Code', 'Désignation', 'Catégorie', 'Fournisseur', 'Unité', 'Prix d\'achat (DT)', 'Prix de vente (DT)', 'Marge unitaire (DT)', 'Stock', 'Seuil d\'alerte', 'État', 'Valeur du stock (achat, DT)', 'Emplacement']
  }])
}

const TYPE_LABEL: Record<string, string> = { entree: 'Entrée', sortie: 'Sortie', ajustement: 'Ajustement', inventaire: 'Inventaire' }

/** Export Excel du journal (tout l'historique, ou celui d'un seul article) + synthèse par article. */
async function exportMovementsExcel(articleId?: number): Promise<string | null> {
  const arg = articleId ?? null
  const mvts = (getDb().prepare(`${MOVEMENT_SQL} WHERE (? IS NULL OR m.article_id = ?) ORDER BY m.id DESC`).all(arg, arg) as any[]).map(toMovement)
  const rows = mvts.map((m) => ({
    'Date': `${m.createdAt.slice(8, 10)}/${m.createdAt.slice(5, 7)}/${m.createdAt.slice(0, 4)}`, 'Heure': m.createdAt.slice(11, 16),
    'Code': m.code, 'Désignation': m.name, 'Type': TYPE_LABEL[m.type] ?? m.type, 'Quantité': m.quantity, 'Unité': m.unit,
    'Stock après': m.stockAfter, 'Note': m.note ?? '', 'Utilisateur': m.userName ?? ''
  }))
  // Synthèse : total entré / sorti par article sur la sélection (les ajustements et inventaires comptent selon leur signe).
  const agg = new Map<number, { code: string; name: string; unit: string; in: number; out: number; n: number }>()
  for (const m of mvts) {
    const a = agg.get(m.articleId) ?? { code: m.code, name: m.name, unit: m.unit, in: 0, out: 0, n: 0 }
    if (m.quantity > 0) a.in += m.quantity; else a.out += -m.quantity
    a.n++
    agg.set(m.articleId, a)
  }
  const summary = [...agg.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr')).map((a) => ({
    'Code': a.code, 'Désignation': a.name, 'Unité': a.unit, 'Total entré': round3(a.in), 'Total sorti': round3(a.out),
    'Solde de la période': round3(a.in - a.out), 'Nombre de mouvements': a.n
  }))
  return saveWorkbook(`mouvements-stock-${new Date().toISOString().slice(0, 10)}.xlsx`, [
    { name: 'Mouvements', rows, widths: [12, 8, 14, 36, 12, 10, 8, 12, 40, 20],
      headers: ['Date', 'Heure', 'Code', 'Désignation', 'Type', 'Quantité', 'Unité', 'Stock après', 'Note', 'Utilisateur'] },
    { name: 'Synthèse par article', rows: summary, widths: [14, 36, 8, 12, 12, 18, 20],
      headers: ['Code', 'Désignation', 'Unité', 'Total entré', 'Total sorti', 'Solde de la période', 'Nombre de mouvements'] }
  ])
}

/** Export Excel des catégories : indicateurs par catégorie (y compris « Sans catégorie ») et détail des articles. */
async function exportCategoriesExcel(): Promise<string | null> {
  const db = getDb()
  const NONE = 'Sans catégorie'
  const arts = (db.prepare(`${ARTICLE_SQL} WHERE a.active = 1 ORDER BY c.name COLLATE NOCASE, a.name COLLATE NOCASE`).all() as any[]).map(toArticle)
  const names = (db.prepare('SELECT name FROM categories ORDER BY name COLLATE NOCASE').all() as { name: string }[]).map((c) => c.name)
  if (arts.some((a) => !a.categoryName)) names.push(NONE)

  const summary = names.map((name) => {
    const list = arts.filter((a) => (a.categoryName ?? NONE) === name)
    return {
      'Catégorie': name, 'Articles': list.length,
      'Stock bas': list.filter((a) => a.stock > 0 && a.stock <= a.minStock).length, 'Ruptures': list.filter((a) => a.stock <= 0).length,
      'Valeur du stock (achat, DT)': round3(list.reduce((s, a) => s + a.stock * a.purchasePrice, 0)),
      'Valeur du stock (vente, DT)': round3(list.reduce((s, a) => s + a.stock * a.salePrice, 0))
    }
  })
  const detail = [...arts].sort((a, b) => (a.categoryName ?? NONE).localeCompare(b.categoryName ?? NONE, 'fr') || a.name.localeCompare(b.name, 'fr'))
    .map((a) => ({ 'Catégorie': a.categoryName ?? NONE, 'Code': a.code, 'Désignation': a.name, 'Unité': a.unit, 'Stock': a.stock, 'Seuil d\'alerte': a.minStock,
      'État': a.stock <= 0 ? 'Rupture' : a.stock <= a.minStock ? 'Stock bas' : 'OK', 'Valeur du stock (achat, DT)': round3(a.stock * a.purchasePrice) }))
  return saveWorkbook(`categories-${new Date().toISOString().slice(0, 10)}.xlsx`, [
    { name: 'Catégories', rows: summary, widths: [26, 10, 10, 10, 24, 24],
      headers: ['Catégorie', 'Articles', 'Stock bas', 'Ruptures', 'Valeur du stock (achat, DT)', 'Valeur du stock (vente, DT)'] },
    { name: 'Articles par catégorie', rows: detail, widths: [26, 14, 36, 8, 10, 12, 10, 24],
      headers: ['Catégorie', 'Code', 'Désignation', 'Unité', 'Stock', 'Seuil d\'alerte', 'État', 'Valeur du stock (achat, DT)'] }
  ])
}

/** Export Excel des fournisseurs : fiche + activité d'achat, et les articles rattachés à chacun. */
async function exportSuppliersExcel(): Promise<string | null> {
  const db = getDb()
  const suppliers = (db.prepare(`SELECT s.*,
      (SELECT COUNT(*) FROM articles a WHERE a.supplier_id = s.id AND a.active = 1) AS articles,
      (SELECT COUNT(*) FROM purchase_orders o WHERE o.supplier_id = s.id AND o.status <> 'annulee') AS orders,
      (SELECT COALESCE(SUM(i.quantity * i.unit_price), 0) FROM purchase_orders o JOIN purchase_order_items i ON i.order_id = o.id
        WHERE o.supplier_id = s.id AND o.status IN ('envoyee','partielle','recue')) AS ordered
    FROM suppliers s ORDER BY s.name COLLATE NOCASE`).all() as any[])
    .map((s) => ({ 'Nom': s.name, 'Téléphone': s.phone ?? '', 'Email': s.email ?? '', 'Adresse': s.address ?? '', 'Articles rattachés': s.articles,
      'Bons de commande': s.orders, 'Total commandé (DT)': round3(s.ordered) }))
  const articles = (db.prepare(`${ARTICLE_SQL} WHERE a.active = 1 AND a.supplier_id IS NOT NULL ORDER BY s.name COLLATE NOCASE, a.name COLLATE NOCASE`).all() as any[])
    .map(toArticle).map((a) => ({ 'Fournisseur': a.supplierName, 'Code': a.code, 'Désignation': a.name, 'Unité': a.unit, 'Prix d\'achat (DT)': a.purchasePrice,
      'Stock': a.stock, 'Seuil d\'alerte': a.minStock, 'État': a.stock <= 0 ? 'Rupture' : a.stock <= a.minStock ? 'Stock bas' : 'OK' }))
  return saveWorkbook(`fournisseurs-${new Date().toISOString().slice(0, 10)}.xlsx`, [
    { name: 'Fournisseurs', rows: suppliers, widths: [30, 16, 28, 36, 12, 12, 18],
      headers: ['Nom', 'Téléphone', 'Email', 'Adresse', 'Articles rattachés', 'Bons de commande', 'Total commandé (DT)'] },
    { name: 'Articles par fournisseur', rows: articles, widths: [28, 14, 36, 8, 14, 10, 12, 10],
      headers: ['Fournisseur', 'Code', 'Désignation', 'Unité', 'Prix d\'achat (DT)', 'Stock', 'Seuil d\'alerte', 'État'] }
  ])
}

export function registerHandlers(): void {
  const db = getDb()
  ipcMain.handle('categories:export', async (): Promise<Result<string | null>> => {
    try { return { ok: true, data: await exportCategoriesExcel() } }
    catch (err: any) { return { ok: false, error: String(err?.message ?? err) } }
  })
  ipcMain.handle('suppliers:export', async (): Promise<Result<string | null>> => {
    try { return { ok: true, data: await exportSuppliersExcel() } }
    catch (err: any) { return { ok: false, error: String(err?.message ?? err) } }
  })
  ipcMain.handle('movements:export', async (_e, articleId?: number): Promise<Result<string | null>> => {
    try { return { ok: true, data: await exportMovementsExcel(articleId ? Number(articleId) : undefined) } }
    catch (err: any) { return { ok: false, error: String(err?.message ?? err) } }
  })
  ipcMain.handle('articles:export', async (_e, ids?: number[]): Promise<Result<string | null>> => {
    try { return { ok: true, data: await exportArticlesExcel(Array.isArray(ids) ? ids : undefined) } }
    catch (err: any) { return { ok: false, error: String(err?.message ?? err) } }
  })

  // ----- Articles -----
  handle('articles:list', () => (db.prepare(`${ARTICLE_SQL} WHERE a.active = 1 ORDER BY a.name COLLATE NOCASE`).all() as any[]).map(toArticle))
  handle('articles:create', (a: ArticleInput) => {
    validateArticle(a)
    db.transaction(() => {
      const id = Number(db.prepare(`INSERT INTO articles(code,name,category_id,supplier_id,unit,purchase_price,sale_price,min_stock,location)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(a.code.trim(), a.name.trim(), a.categoryId, a.supplierId, a.unit.trim() || 'pièce',
        a.purchasePrice, a.salePrice, a.minStock, a.location.trim() || null).lastInsertRowid)
      if ((a.initialStock ?? 0) > 0) insertMovement(id, 'entree', a.initialStock!, 'Stock de départ')
    })()
  })
  handle('articles:update', (id: number, a: ArticleInput) => {
    validateArticle(a)
    db.prepare(`UPDATE articles SET code=?, name=?, category_id=?, supplier_id=?, unit=?, purchase_price=?, sale_price=?, min_stock=?,
      location=?, updated_at=datetime('now','localtime') WHERE id=?`).run(a.code.trim(), a.name.trim(), a.categoryId, a.supplierId,
      a.unit.trim() || 'pièce', a.purchasePrice, a.salePrice, a.minStock, a.location.trim() || null, id)
  })
  // Supprime l'article s'il n'a aucun historique, sinon l'archive (l'historique reste intact).
  handle('articles:delete', (id: number) => {
    const n = (db.prepare('SELECT (SELECT COUNT(*) FROM movements WHERE article_id = ?1) + (SELECT COUNT(*) FROM purchase_order_items WHERE article_id = ?1) + (SELECT COUNT(*) FROM delivery_items WHERE article_id = ?1) AS n').get(id) as { n: number }).n
    if (n === 0) db.prepare('DELETE FROM articles WHERE id = ?').run(id)
    else db.prepare(`UPDATE articles SET active = 0, code = code || '#archive' || id WHERE id = ?`).run(id)
    return n === 0 ? 'deleted' : 'archived'
  })

  // ----- Mouvements -----
  handle('movements:list', (articleId?: number) =>
    (db.prepare(`${MOVEMENT_SQL} WHERE (? IS NULL OR m.article_id = ?) ORDER BY m.id DESC LIMIT 2000`)
      .all(articleId ?? null, articleId ?? null) as any[]).map(toMovement))
  handle('movements:add', (m: MovementInput) => addMovement(m))

  // ----- Catégories -----
  handle('categories:list', (): Category[] =>
    (db.prepare(`SELECT c.id, c.name, (SELECT COUNT(*) FROM articles a WHERE a.category_id = c.id AND a.active = 1) AS n
      FROM categories c ORDER BY c.name`).all() as any[]).map((r) => ({ id: r.id, name: r.name, articleCount: r.n })))
  handle('categories:create', (name: string) => {
    if (!name.trim()) throw new Error('Le nom est obligatoire.')
    try { db.prepare('INSERT INTO categories(name) VALUES (?)').run(name.trim()) }
    catch { throw new Error('Cette catégorie existe déjà.') }
  })
  handle('categories:rename', (id: number, name: string) => {
    if (!name.trim()) throw new Error('Le nom est obligatoire.')
    try { db.prepare('UPDATE categories SET name = ? WHERE id = ?').run(name.trim(), id) }
    catch { throw new Error('Cette catégorie existe déjà.') }
  })
  handle('categories:delete', (id: number) => db.prepare('DELETE FROM categories WHERE id = ?').run(id))

  // ----- Fournisseurs -----
  handle('suppliers:list', (): Supplier[] =>
    (db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM articles a WHERE a.supplier_id = s.id AND a.active = 1) AS n
      FROM suppliers s ORDER BY s.name COLLATE NOCASE`).all() as any[])
      .map((r) => ({ id: r.id, name: r.name, phone: r.phone, email: r.email, address: r.address, articleCount: r.n })))
  handle('suppliers:save', (id: number | null, s: SupplierInput) => {
    if (!s.name.trim()) throw new Error('Le nom est obligatoire.')
    const v = [s.name.trim(), s.phone.trim() || null, s.email.trim() || null, s.address.trim() || null]
    if (id) db.prepare('UPDATE suppliers SET name=?, phone=?, email=?, address=? WHERE id=?').run(...v, id)
    else db.prepare('INSERT INTO suppliers(name, phone, email, address) VALUES (?,?,?,?)').run(...v)
  })
  handle('suppliers:delete', (id: number) => db.prepare('DELETE FROM suppliers WHERE id = ?').run(id))

  // ----- Tableau de bord -----
  handle('dashboard:get', (): Dashboard => {
    const k = db.prepare(`SELECT COUNT(*) articles, COALESCE(SUM(stock * purchase_price), 0) value,
      COALESCE(SUM(stock <= 0), 0) out, COALESCE(SUM(stock > 0 AND stock <= min_stock), 0) low
      FROM articles WHERE active = 1`).get() as any
    return {
      articles: k.articles, stockValue: round3(k.value), outOfStock: k.out, lowStock: k.low,
      low: (db.prepare(`${ARTICLE_SQL} WHERE a.active = 1 AND a.stock <= a.min_stock ORDER BY a.stock - a.min_stock LIMIT 8`).all() as any[]).map(toArticle),
      recent: (db.prepare(`${MOVEMENT_SQL} ORDER BY m.id DESC LIMIT 8`).all() as any[]).map(toMovement)
    }
  })

  ipcMain.handle('export:csv', async (_e, kind): Promise<Result<string | null>> => {
    try { return { ok: true, data: await exportCsv(kind) } }
    catch (err: any) { return { ok: false, error: String(err?.message ?? err) } }
  })
}

import { ipcMain } from 'electron'
import { getDb } from './db'
import { insertMovement } from './ipc'
import { nextNumber as nextOrderNumber } from './orders'
import { deliver, nextNumber as nextDeliveryNumber } from './deliveries'
import type { DemoClearResult, DemoStatus, Result } from '@shared/types'

// Jeu de démonstration : chaque ligne créée est marquée is_demo = 1, ce qui permet de le supprimer sans toucher aux données réelles.

const SUPPLIERS = [
  ['Outillage Maghreb', '71 234 567', 'contact@outillage-maghreb.example', 'Zone industrielle, Ben Arous'],
  ['ElecPro Distribution', '71 345 678', 'ventes@elecpro.example', 'Rue de l\'Énergie, Tunis'],
  ['Plomberie du Sud', '75 456 789', 'commandes@plomberie-sud.example', 'Route de Gabès, Sfax']
]
const CLIENTS = [
  ['Entreprise Bâtiment Plus', '98 111 222', 'contact@batiment-plus.example', 'Avenue Habib Bourguiba, Tunis', '1234567/A/M/000', 'Client chantier'],
  ['Menuiserie Ben Salah', '97 222 333', '', 'Rue des Artisans, Sousse', '', ''],
  ['Société Immo Sahel', '96 333 444', 'achats@immo-sahel.example', 'Zone touristique, Monastir', '7654321/B/M/000', ''],
  ['M. Karim Trabelsi', '95 444 555', '', 'Cité El Khadra, Tunis', '', 'Particulier']
]
// code, désignation, catégorie, unité, prix achat, prix vente, stock de départ, seuil, index fournisseur
const ARTICLES: [string, string, string, string, number, number, number, number, number][] = [
  ['MAR-001', 'Marteau 500 g', 'Outillage', 'pièce', 8.5, 14, 25, 5, 0],
  ['TOU-002', 'Tournevis plat 6 mm', 'Outillage', 'pièce', 2.2, 4.5, 4, 10, 0],
  ['VIS-010', 'Vis à bois 4×40 (boîte 200)', 'Visserie', 'boîte', 3.8, 7, 60, 15, 0],
  ['VIS-011', 'Boulon M8×50', 'Visserie', 'pièce', 0.35, 0.8, 0, 100, 0],
  ['ELE-020', 'Câble 2,5 mm² rouge', 'Électricité', 'm', 0.9, 1.6, 140, 100, 1],
  ['ELE-021', 'Prise 16 A encastrable', 'Électricité', 'pièce', 3.2, 6.5, 12, 10, 1],
  ['ELE-022', 'Disjoncteur 20 A', 'Électricité', 'pièce', 7.5, 13.9, 18, 8, 1],
  ['PLO-030', 'Tuyau PVC Ø32', 'Plomberie', 'm', 2.4, 4.2, 48, 20, 2],
  ['PLO-031', 'Robinet 1/2"', 'Plomberie', 'pièce', 6.5, 12.9, 9, 6, 2],
  ['DIV-040', 'Ruban adhésif toilé', 'Divers', 'pièce', 1.1, 2.5, 3, 8, 0]
]

function status(): DemoStatus {
  const n = (t: string): number => (getDb().prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE is_demo = 1`).get() as { n: number }).n
  return { articles: n('articles'), suppliers: n('suppliers'), clients: n('clients'), orders: n('purchase_orders'), deliveries: n('deliveries') }
}

function load(): DemoStatus {
  const db = getDb()
  const s = status()
  if (s.articles + s.suppliers + s.clients + s.orders + s.deliveries > 0) throw new Error('Les données de démonstration sont déjà chargées.')
  const taken = ARTICLES.map((a) => a[0]).filter((code) => db.prepare('SELECT 1 FROM articles WHERE code = ?').get(code))
  if (taken.length) throw new Error(`Des articles existants utilisent déjà des codes de la démo (${taken.slice(0, 3).join(', ')}…). Renommez-les ou supprimez-les d'abord.`)

  db.transaction(() => {
    const supIds = SUPPLIERS.map(([name, phone, email, address]) =>
      Number(db.prepare('INSERT INTO suppliers(name, phone, email, address, is_demo) VALUES (?,?,?,?,1)').run(name, phone, email, address).lastInsertRowid))
    const cliIds = CLIENTS.map(([name, phone, email, address, taxId, note]) =>
      Number(db.prepare('INSERT INTO clients(name, phone, email, address, tax_id, note, is_demo) VALUES (?,?,?,?,?,?,1)')
        .run(name, phone, email || null, address, taxId || null, note || null).lastInsertRowid))

    const catId = db.prepare('SELECT id FROM categories WHERE name = ?')
    const art = new Map<string, number>()
    for (const [code, name, cat, unit, pp, sp, stock, min, sup] of ARTICLES) {
      const id = Number(db.prepare('INSERT INTO articles(code, name, category_id, supplier_id, unit, purchase_price, sale_price, min_stock, is_demo) VALUES (?,?,?,?,?,?,?,?,1)')
        .run(code, name, (catId.get(cat) as { id: number } | undefined)?.id ?? null, supIds[sup], unit, pp, sp, min).lastInsertRowid)
      art.set(code, id)
      if (stock > 0) insertMovement(id, 'entree', stock, 'Stock de départ (démo)')
    }
    const price = db.prepare('SELECT purchase_price FROM articles WHERE id = ?')
    const makeOrder = (supplier: number, lines: [string, number][], note: string): number => {
      const id = Number(db.prepare('INSERT INTO purchase_orders(number, supplier_id, note, user_name, is_demo) VALUES (?,?,?,?,1)')
        .run(nextOrderNumber(), supIds[supplier], note, 'Démo').lastInsertRowid)
      for (const [code, qty] of lines) {
        const aid = art.get(code)!
        db.prepare('INSERT INTO purchase_order_items(order_id, article_id, quantity, unit_price) VALUES (?,?,?,?)')
          .run(id, aid, qty, (price.get(aid) as { purchase_price: number }).purchase_price)
      }
      return id
    }

    // Bon 1 : entièrement reçu (le stock augmente via de vraies entrées).
    const o1 = makeOrder(1, [['ELE-020', 200], ['ELE-021', 20]], 'Réassort électricité')
    const num1 = (db.prepare('SELECT number FROM purchase_orders WHERE id = ?').get(o1) as { number: string }).number
    for (const l of db.prepare('SELECT id, article_id, quantity FROM purchase_order_items WHERE order_id = ?').all(o1) as any[]) {
      insertMovement(l.article_id, 'entree', l.quantity, `Réception ${num1}`)
      db.prepare('UPDATE purchase_order_items SET received = quantity WHERE id = ?').run(l.id)
    }
    db.prepare(`UPDATE purchase_orders SET status = 'recue' WHERE id = ?`).run(o1)
    // Bon 2 : envoyé, en attente de livraison. Bon 3 : brouillon.
    db.prepare(`UPDATE purchase_orders SET status = 'envoyee' WHERE id = ?`).run(makeOrder(0, [['TOU-002', 40], ['DIV-040', 30]], 'Stock bas à compléter'))
    makeOrder(2, [['PLO-031', 12]], '')

    const makeDelivery = (client: number, lines: [string, number][], note: string): number => {
      const [name, phone, , address] = CLIENTS[client]
      const id = Number(db.prepare(`INSERT INTO deliveries(number, client_id, recipient_name, recipient_address, recipient_phone, note, user_name, is_demo) VALUES (?,?,?,?,?,?,?,1)`)
        .run(nextDeliveryNumber(), cliIds[client], name, address, phone, note || null, 'Démo').lastInsertRowid)
      for (const [code, qty] of lines) db.prepare('INSERT INTO delivery_items(delivery_id, article_id, quantity) VALUES (?,?,?)').run(id, art.get(code)!, qty)
      return id
    }
    deliver(makeDelivery(0, [['MAR-001', 3], ['VIS-010', 10]], 'Chantier Lac 2'))  // livré : sorties de stock réelles
    makeDelivery(1, [['ELE-022', 4]], '')                                         // brouillon
  })()
  return status()
}

/** Supprime le jeu de démonstration. Un élément démo encore utilisé par un document réel (non démo) est conservé. */
function clear(): DemoClearResult {
  const db = getDb()
  const before = status()
  db.transaction(() => {
    db.prepare('DELETE FROM deliveries WHERE is_demo = 1').run() // les lignes partent avec (ON DELETE CASCADE)
    db.prepare('DELETE FROM purchase_orders WHERE is_demo = 1').run()
    // Supprimer un article supprime aussi son historique de mouvements (ON DELETE CASCADE).
    db.prepare(`DELETE FROM articles WHERE is_demo = 1
      AND id NOT IN (SELECT article_id FROM purchase_order_items) AND id NOT IN (SELECT article_id FROM delivery_items)`).run()
    db.prepare('DELETE FROM clients WHERE is_demo = 1').run() // les bons réels gardent leur copie du nom (client_id → NULL)
    db.prepare(`DELETE FROM suppliers WHERE is_demo = 1 AND id NOT IN (SELECT supplier_id FROM purchase_orders)`).run()
  })()
  const kept = status()
  return {
    kept,
    deleted: {
      articles: before.articles - kept.articles, suppliers: before.suppliers - kept.suppliers, clients: before.clients - kept.clients,
      orders: before.orders - kept.orders, deliveries: before.deliveries - kept.deliveries
    }
  }
}

export function registerDemoHandlers(): void {
  const wrap = <T,>(fn: () => T) => (): Result<T> => {
    try { return { ok: true, data: fn() } } catch (err: any) { return { ok: false, error: String(err?.message ?? err) } }
  }
  ipcMain.handle('demo:status', wrap(status))
  ipcMain.handle('demo:load', wrap(load))
  ipcMain.handle('demo:clear', wrap(clear))
}

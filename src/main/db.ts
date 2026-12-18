import Database from 'better-sqlite3'
import { app } from 'electron'
import { join } from 'path'

let db: Database.Database

export const getDb = (): Database.Database => db
export const dataDir = (): string => app.getPath('userData')

// Chaque évolution du schéma = une nouvelle entrée (ne jamais modifier les anciennes).
// user_version = nombre de migrations déjà appliquées.
const MIGRATIONS: string[] = [
  `
  CREATE TABLE categories (
    id   INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE
  );

  CREATE TABLE suppliers (
    id      INTEGER PRIMARY KEY,
    name    TEXT NOT NULL,
    phone   TEXT,
    email   TEXT,
    address TEXT
  );

  -- "stock" est dérivé : seul le trigger trg_movement_apply le modifie.
  CREATE TABLE articles (
    id             INTEGER PRIMARY KEY,
    code           TEXT NOT NULL UNIQUE,
    name           TEXT NOT NULL,
    category_id    INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    supplier_id    INTEGER REFERENCES suppliers(id)  ON DELETE SET NULL,
    unit           TEXT NOT NULL DEFAULT 'pièce',
    purchase_price REAL NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
    sale_price     REAL NOT NULL DEFAULT 0 CHECK (sale_price >= 0),
    stock          REAL NOT NULL DEFAULT 0,
    min_stock      REAL NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
    location       TEXT,
    active         INTEGER NOT NULL DEFAULT 1,
    created_at     TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at     TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE INDEX idx_articles_name     ON articles(name COLLATE NOCASE);
  CREATE INDEX idx_articles_category ON articles(category_id);

  -- Journal des mouvements : quantity est signée (+ entrée, - sortie).
  CREATE TABLE movements (
    id          INTEGER PRIMARY KEY,
    article_id  INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    type        TEXT NOT NULL CHECK (type IN ('entree','sortie','ajustement','inventaire')),
    quantity    REAL NOT NULL CHECK (quantity <> 0),
    stock_after REAL NOT NULL,
    note        TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE INDEX idx_movements_article ON movements(article_id, created_at);
  CREATE INDEX idx_movements_date    ON movements(created_at);

  CREATE TRIGGER trg_movement_apply AFTER INSERT ON movements
  BEGIN
    UPDATE articles SET stock = stock + NEW.quantity, updated_at = datetime('now','localtime')
    WHERE id = NEW.article_id;
  END;

  INSERT INTO categories(name) VALUES ('Divers'), ('Outillage'), ('Électricité'), ('Plomberie'), ('Visserie');
  `,
  /* ---------- Version 2 : utilisateurs et traçabilité des mouvements ---------- */
  `
  CREATE TABLE users (
    id            INTEGER PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    full_name     TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('admin','gestionnaire','lecteur')),
    active        INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  ALTER TABLE movements ADD COLUMN user_name TEXT;
  `,
  /* ---------- Version 3 : bons de commande fournisseurs ---------- */
  `
  CREATE TABLE purchase_orders (
    id            INTEGER PRIMARY KEY,
    number        TEXT NOT NULL UNIQUE,
    supplier_id   INTEGER NOT NULL REFERENCES suppliers(id),
    status        TEXT NOT NULL DEFAULT 'brouillon' CHECK (status IN ('brouillon','envoyee','partielle','recue','annulee')),
    expected_date TEXT,
    note          TEXT,
    user_name     TEXT,
    created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE INDEX idx_po_supplier ON purchase_orders(supplier_id);

  CREATE TABLE purchase_order_items (
    id         INTEGER PRIMARY KEY,
    order_id   INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    article_id INTEGER NOT NULL REFERENCES articles(id),
    quantity   REAL NOT NULL CHECK (quantity > 0),
    received   REAL NOT NULL DEFAULT 0 CHECK (received >= 0),
    unit_price REAL NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
    UNIQUE (order_id, article_id)
  );
  `,
  /* ---------- Version 4 : paramètres (société) ---------- */
  `
  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  /* ---------- Version 5 : bons de livraison (sorties de stock vers un destinataire) ---------- */
  `
  CREATE TABLE deliveries (
    id                INTEGER PRIMARY KEY,
    number            TEXT NOT NULL UNIQUE,
    recipient_name    TEXT NOT NULL,
    recipient_address TEXT,
    recipient_phone   TEXT,
    status            TEXT NOT NULL DEFAULT 'brouillon' CHECK (status IN ('brouillon','livre','annule')),
    note              TEXT,
    user_name         TEXT,
    created_at        TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    delivered_at      TEXT
  );

  CREATE TABLE delivery_items (
    id          INTEGER PRIMARY KEY,
    delivery_id INTEGER NOT NULL REFERENCES deliveries(id) ON DELETE CASCADE,
    article_id  INTEGER NOT NULL REFERENCES articles(id),
    quantity    REAL NOT NULL CHECK (quantity > 0),
    UNIQUE (delivery_id, article_id)
  );
  `,
  /* ---------- Version 6 : clients ---------- */
  `
  CREATE TABLE clients (
    id      INTEGER PRIMARY KEY,
    name    TEXT NOT NULL,
    phone   TEXT,
    email   TEXT,
    address TEXT,
    tax_id  TEXT,
    note    TEXT
  );
  CREATE INDEX idx_clients_name ON clients(name COLLATE NOCASE);
  -- Le bon garde une copie du nom/adresse (document figé) ; client_id sert au suivi.
  ALTER TABLE deliveries ADD COLUMN client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL;
  `,
  /* ---------- Version 7 : photo de profil ---------- */
  `
  ALTER TABLE users ADD COLUMN avatar TEXT;
  `,
  /* ---------- Version 8 : marquage des données de démonstration (pour pouvoir les supprimer) ---------- */
  `
  ALTER TABLE articles        ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE suppliers       ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE clients         ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE purchase_orders ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE deliveries      ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;
  -- Les 9 articles de la première version de la démo sont rattachés au jeu de démonstration.
  UPDATE articles SET is_demo = 1 WHERE code IN ('MAR-001','TOU-002','VIS-010','VIS-011','ELE-020','ELE-021','PLO-030','PLO-031','DIV-040');
  `,
  /* ---------- Version 9 : factures clients ---------- */
  `
  -- Le numéro n'est attribué qu'à la validation (numérotation continue, sans trou) : NULL tant que c'est un brouillon.
  CREATE TABLE invoices (
    id               INTEGER PRIMARY KEY,
    number           TEXT UNIQUE,
    client_id        INTEGER REFERENCES clients(id) ON DELETE SET NULL,
    customer_name    TEXT NOT NULL,
    customer_address TEXT,
    customer_phone   TEXT,
    customer_tax_id  TEXT,
    status           TEXT NOT NULL DEFAULT 'brouillon' CHECK (status IN ('brouillon','validee','payee','annulee')),
    issue_date       TEXT NOT NULL,
    due_date         TEXT,
    note             TEXT,
    payment_method   TEXT CHECK (payment_method IN ('especes','cheque','virement','carte')),
    paid_at          TEXT,
    user_name        TEXT,
    created_at       TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    is_demo          INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_invoices_client ON invoices(client_id);

  CREATE TABLE invoice_items (
    id          INTEGER PRIMARY KEY,
    invoice_id  INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    article_id  INTEGER REFERENCES articles(id) ON DELETE SET NULL,
    description TEXT NOT NULL,
    quantity    REAL NOT NULL CHECK (quantity > 0),
    unit_price  REAL NOT NULL CHECK (unit_price >= 0),  -- prix unitaire HT
    vat_rate    REAL NOT NULL DEFAULT 19 CHECK (vat_rate >= 0)
  );
  `,
  /* ---------- Version 10 : lien facture <- bon de livraison ---------- */
  `
  ALTER TABLE invoices ADD COLUMN delivery_id INTEGER REFERENCES deliveries(id) ON DELETE SET NULL;
  CREATE INDEX idx_invoices_delivery ON invoices(delivery_id);
  `
]

/** Ouvre la base (la crée si absente) puis applique les migrations manquantes. */
export function initDatabase(): void {
  db = new Database(join(dataDir(), 'gestion-stock.db'))
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  const current = db.pragma('user_version', { simple: true }) as number
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v])
      db.pragma(`user_version = ${v + 1}`)
    })()
  }
}

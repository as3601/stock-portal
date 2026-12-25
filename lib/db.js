import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATEGORIES } from './seed.js';

const SEED_PHOTOS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'seed', 'photos');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, photo TEXT, is_other INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS types (
  id INTEGER PRIMARY KEY, category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  grp TEXT NOT NULL COLLATE NOCASE, name TEXT NOT NULL COLLATE NOCASE, examples TEXT NOT NULL DEFAULT '', photo TEXT,
  UNIQUE (category_id, grp, name));
CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '');
-- quantity and price stay NULL until somebody enters them, so a photo alone is a valid product.
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY, category_id INTEGER NOT NULL REFERENCES categories(id),
  name TEXT NOT NULL DEFAULT '', code TEXT NOT NULL DEFAULT '', size TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT 'piece',
  price_paise INTEGER CHECK (price_paise >= 0), quantity REAL CHECK (quantity >= 0), low_level REAL NOT NULL DEFAULT 5,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL, notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS product_types (
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  type_id INTEGER NOT NULL REFERENCES types(id) ON DELETE CASCADE, PRIMARY KEY (product_id, type_id));
CREATE TABLE IF NOT EXISTS product_photos (
  id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE, file TEXT NOT NULL);
-- Sales keep their own copy of the name, category and price so history survives edits and deletions.
CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY, product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL, category_name TEXT NOT NULL, unit TEXT NOT NULL, quantity REAL NOT NULL CHECK (quantity > 0),
  price_paise INTEGER NOT NULL, total_paise INTEGER NOT NULL, customer TEXT NOT NULL DEFAULT '',
  quotation_id INTEGER REFERENCES quotations(id) ON DELETE SET NULL, cancelled INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS stock_moves (
  id INTEGER PRIMARY KEY, product_id INTEGER REFERENCES products(id) ON DELETE SET NULL, product_name TEXT NOT NULL,
  change REAL NOT NULL, balance REAL NOT NULL, reason TEXT NOT NULL, supplier_name TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS quotations (
  id INTEGER PRIMARY KEY, customer TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS quotation_items (
  id INTEGER PRIMARY KEY, quotation_id INTEGER NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL, product_name TEXT NOT NULL, unit TEXT NOT NULL,
  quantity REAL NOT NULL CHECK (quantity > 0), price_paise INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS sales_date ON sales(created_at);
CREATE INDEX IF NOT EXISTS moves_date ON stock_moves(created_at);
CREATE INDEX IF NOT EXISTS photos_product ON product_photos(product_id);
`;

// Columns added after the first release. Older databases are upgraded in place when the portal starts.
// All prices are stored without GST. Sales and quotations made before GST was added keep a rate of 0.
const ADDED = [
  ['products', 'cost_paise', 'INTEGER CHECK (cost_paise >= 0)'],
  ['products', 'gst_rate', 'REAL NOT NULL DEFAULT 18'],
  ['sales', 'cost_paise', 'INTEGER'],
  ['sales', 'gst_rate', 'REAL NOT NULL DEFAULT 0'],
  ['sales', 'gst_paise', 'INTEGER NOT NULL DEFAULT 0'],
  ['quotation_items', 'gst_rate', 'REAL NOT NULL DEFAULT 0'],
];

export function openDatabase(dataDir) {
  const photoDir = path.join(dataDir, 'photos');
  fs.mkdirSync(photoDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'stock.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  for (const [table, col, def] of ADDED)
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);

  const cache = new Map();
  const prep = (sql) => cache.get(sql) ?? cache.set(sql, db.prepare(sql)).get(sql);
  const q = {
    all: (sql, ...a) => prep(sql).all(...a),
    get: (sql, ...a) => prep(sql).get(...a),
    run: (sql, ...a) => prep(sql).run(...a),
    insert: (sql, ...a) => Number(prep(sql).run(...a).lastInsertRowid),
    tx(fn) {
      db.exec('BEGIN IMMEDIATE');
      try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    close: () => db.close(),
    photoDir,
  };

  if (!q.get("SELECT 1 FROM settings WHERE key = 'seeded'")) q.tx(() => {
    for (const c of CATEGORIES) {
      if (c.photo) fs.copyFileSync(path.join(SEED_PHOTOS, c.photo), path.join(photoDir, `cover-${c.photo}`));
      const id = q.insert('INSERT INTO categories (name, photo, is_other) VALUES (?, ?, ?)',
        c.name, c.photo ? `cover-${c.photo}` : null, c.name === 'Others' ? 1 : 0);
      for (const [grp, list] of Object.entries(c.groups)) for (const t of list) {
        const [name, examples] = Array.isArray(t) ? t : [t, ''];
        q.run('INSERT INTO types (category_id, grp, name, examples) VALUES (?, ?, ?, ?)', id, grp, name, examples);
      }
    }
    q.run("INSERT INTO settings VALUES ('seeded', '1'), ('shop_name', 'Stock Portal'), ('shop_phone', ''), ('shop_address', '')");
  });
  q.run("INSERT OR IGNORE INTO settings VALUES ('shop_gstin', '')");
  return q;
}

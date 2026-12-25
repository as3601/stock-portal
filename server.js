import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, timingSafeEqual, createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openDatabase } from './lib/db.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const MAX_PHOTO = 15 * 1024 * 1024;
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = (m) => { throw new HttpError(400, m); };
const missing = (what) => { throw new HttpError(404, `${what} not found. It may have been deleted.`); };

// ---- input checks ----
const text = (v, max = 200) => (v == null ? '' : String(v).trim().slice(0, max));
const required = (v, label) => text(v) || bad(`${label} is required.`);
const blank = (v) => v === null || v === undefined || v === '';
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
function number(v, label, { min = 0, above } = {}) {
  const n = blank(v) ? NaN : Number(v);
  if (!Number.isFinite(n) || Math.abs(n) > 1e9) bad(`${label} must be a number.`);
  if (above !== undefined ? n <= above : n < min) bad(`${label} must be ${above !== undefined ? `more than ${above}` : `${min} or more`}.`);
  return n;
}
const quantity = (v, label = 'Quantity') => number(round2(number(v, label, { above: 0 })), label, { above: 0 });
const paise = (v, label = 'Price') => Math.round(number(v, label) * 100);
const gstOn = (amountPaise, rate) => Math.round((amountPaise * rate) / 100);
const gstRate = (v) => { const n = round2(number(v, 'GST rate')); return n > 100 ? bad('GST rate must be 100 or less.') : n; };
const rupees = (p) => (p === null ? null : p / 100);
const now = () => new Date().toISOString();

export function createApp({ dataDir, password = '', localOnly = true }) {
  const q = openDatabase(dataDir);

  // ---- helpers ----
  const find = (table, id, what) => q.get(`SELECT * FROM ${table} WHERE id = ?`, Number(id)) ?? missing(what);
  const nameOf = (p) => p.name || `${find('categories', p.category_id, 'Category').name} #${p.id}`;
  const photoFile = (f) => {
    if (!/^[\w-]+\.(jpg|png|webp)$/.test(String(f)) || !fs.existsSync(path.join(q.photoDir, f))) bad('Photo upload was not found. Please add it again.');
    return f;
  };
  const dropFile = (file) => {
    if (!file || q.get('SELECT 1 FROM product_photos WHERE file = ?1 UNION SELECT 1 FROM categories WHERE photo = ?1 UNION SELECT 1 FROM types WHERE photo = ?1', file)) return;
    fs.rmSync(path.join(q.photoDir, file), { force: true });
  };
  const unique = (fn, message) => {
    try { return fn(); } catch (e) { if (/UNIQUE/.test(e.message)) throw new HttpError(409, message); throw e; }
  };
  const move = (p, change, balance, reason, supplier = '', note = '') => q.run(
    'INSERT INTO stock_moves (product_id, product_name, change, balance, reason, supplier_name, note, created_at) VALUES (?,?,?,?,?,?,?,?)',
    p.id, nameOf(p), change, balance, reason, supplier, note, now());

  // A product may only carry types of its own category (a toilet never gets a basin type).
  function setTypes(productId, categoryId, ids) {
    if (!Array.isArray(ids)) bad('Types must be a list.');
    q.run('DELETE FROM product_types WHERE product_id = ?', productId);
    for (const id of new Set(ids.map(Number))) {
      if (!q.get('SELECT 1 FROM types WHERE id = ? AND category_id = ?', id, categoryId)) bad('That type belongs to a different category.');
      q.run('INSERT INTO product_types VALUES (?, ?)', productId, id);
    }
  }

  function sell({ product_id, quantity: qty, price }, customer = '', quotationId = null, rate = null) {
    const p = find('products', product_id, 'Product');
    const n = quantity(qty);
    if (p.quantity === null) bad(`Enter the stock quantity of ${nameOf(p)} before selling it.`);
    if (blank(price) && p.price_paise === null) bad(`Enter a price for ${nameOf(p)} first.`);
    const each = blank(price) ? p.price_paise : paise(price);
    const done = q.run('UPDATE products SET quantity = ROUND(quantity - ?1, 2) WHERE id = ?2 AND quantity >= ?1', n, p.id);
    if (!done.changes) throw new HttpError(409, `Only ${p.quantity} ${p.unit} of ${nameOf(p)} in stock.`);
    const left = find('products', p.id, 'Product').quantity;
    const total = Math.round(n * each), gst = gstOn(total, rate ?? p.gst_rate);
    // Cost and GST are copied onto the sale, so later price changes never alter past profit.
    const id = q.insert(`INSERT INTO sales (product_id, product_name, category_name, unit, quantity, price_paise, total_paise, customer, quotation_id, created_at, cost_paise, gst_rate, gst_paise)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, p.id, nameOf(p), find('categories', p.category_id, 'Category').name, p.unit, n, each,
      total, text(customer), quotationId, now(), p.cost_paise, rate ?? p.gst_rate, gst);
    move(p, -n, left, 'Sale');
    return { id, left, paid: rupees(total + gst) };
  }

  function saveQuotation(id, b) {
    const customer = required(b.customer, 'Customer name');
    if (!Array.isArray(b.items) || !b.items.length) bad('Add at least one item.');
    if (id) {
      if (find('quotations', id, 'Quotation').status === 'sold') bad('This quotation is already sold and cannot be changed.');
      q.run('UPDATE quotations SET customer=?, phone=?, notes=? WHERE id=?', customer, text(b.phone), text(b.notes, 1000), id);
      q.run('DELETE FROM quotation_items WHERE quotation_id = ?', id);
    } else id = q.insert('INSERT INTO quotations (customer, phone, notes, created_at) VALUES (?,?,?,?)', customer, text(b.phone), text(b.notes, 1000), now());
    for (const it of b.items) {
      const p = find('products', it.product_id, 'Product');
      q.run('INSERT INTO quotation_items (quotation_id, product_id, product_name, unit, quantity, price_paise, gst_rate) VALUES (?,?,?,?,?,?,?)',
        id, p.id, nameOf(p), p.unit, quantity(it.quantity), paise(it.price), p.gst_rate);
    }
    return { id };
  }

  const range = (u) => {
    const d = (k, dflt) => { const v = u.searchParams.get(k); if (!v) return dflt; const t = new Date(v); return isNaN(t) ? bad('Invalid date.') : t.toISOString(); };
    return [d('from', '0000'), d('to', '9999')];
  };
  const salesIn = (u) => q.all('SELECT * FROM sales WHERE created_at >= ? AND created_at < ? ORDER BY id DESC', ...range(u))
    .map(({ price_paise, total_paise, gst_paise, cost_paise, ...s }) => ({ ...s, price: rupees(price_paise), total: rupees(total_paise), gst: rupees(gst_paise),
      paid: rupees(total_paise + gst_paise), cost_price: rupees(cost_paise), profit: cost_paise === null ? null : rupees(total_paise - Math.round(s.quantity * cost_paise)) }));

  function products() {
    const group = (rows, key) => rows.reduce((m, r) => m.set(r.product_id, [...(m.get(r.product_id) ?? []), key(r)]), new Map());
    const types = group(q.all('SELECT * FROM product_types'), (r) => r.type_id);
    const photos = group(q.all('SELECT * FROM product_photos ORDER BY id'), (r) => ({ id: r.id, file: r.file }));
    const sold = new Map(q.all('SELECT product_id, ROUND(SUM(quantity), 2) n FROM sales WHERE cancelled = 0 GROUP BY product_id').map((r) => [r.product_id, r.n]));
    return q.all('SELECT * FROM products ORDER BY id DESC').map(({ price_paise, cost_paise, ...p }) => ({ ...p, label: nameOf(p), price: rupees(price_paise), cost_price: rupees(cost_paise),
      type_ids: types.get(p.id) ?? [], photos: photos.get(p.id) ?? [], sold: sold.get(p.id) ?? 0 }));
  }
  const settings = () => Object.fromEntries(q.all("SELECT key, value FROM settings WHERE key LIKE 'shop_%'").map((r) => [r.key, r.value]));

  const csv = (rows) => '\uFEFF' + rows.map((r) => r.map((v) => {
    let s = v == null ? '' : String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheets running it as a formula
    return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  }).join(',')).join('\r\n');

  // ---- routes: 'METHOD /path/:id' -> handler({ id, b: body, u: url }) ----
  const routes = {
    'GET /api/state': () => ({ settings: settings(), categories: q.all('SELECT * FROM categories ORDER BY is_other, id'),
      types: q.all('SELECT * FROM types ORDER BY id'), suppliers: q.all('SELECT * FROM suppliers ORDER BY name COLLATE NOCASE'), products: products() }),

    'PUT /api/settings': ({ b }) => q.tx(() => {
      required(b.shop_name, 'Shop name');
      for (const k of ['shop_name', 'shop_phone', 'shop_address', 'shop_gstin']) q.run('UPDATE settings SET value = ? WHERE key = ?', text(b[k], 400), k);
    }),

    'POST /api/products': ({ b }) => q.tx(() => {
      const cat = b.category_id ? find('categories', b.category_id, 'Category') : q.get('SELECT * FROM categories WHERE is_other = 1');
      const id = q.insert('INSERT INTO products (category_id, created_at) VALUES (?, ?)', cat.id, now());
      for (const f of b.photos ?? []) q.run('INSERT INTO product_photos (product_id, file) VALUES (?, ?)', id, photoFile(f));
      updateProduct(id, { ...b, category_id: cat.id });
      return { id };
    }),
    'PATCH /api/products/:id': ({ id, b }) => q.tx(() => updateProduct(id, b)),
    'DELETE /api/products/:id': ({ id }) => {
      find('products', id, 'Product');
      const files = q.all('SELECT file FROM product_photos WHERE product_id = ?', id);
      q.run('DELETE FROM products WHERE id = ?', id);
      files.forEach((f) => dropFile(f.file));
    },
    'POST /api/products/:id/photos': ({ id, b }) => {
      find('products', id, 'Product');
      q.run('INSERT INTO product_photos (product_id, file) VALUES (?, ?)', id, photoFile(b.file));
    },
    'DELETE /api/photos/:id': ({ id }) => {
      const ph = find('product_photos', id, 'Photo');
      q.run('DELETE FROM product_photos WHERE id = ?', id);
      dropFile(ph.file);
    },
    'POST /api/products/:id/stock': ({ id, b }) => q.tx(() => {
      const p = find('products', id, 'Product');
      const n = quantity(b.quantity);
      const s = b.supplier_id ? find('suppliers', b.supplier_id, 'Supplier') : null;
      const left = round2((p.quantity ?? 0) + n);
      q.run('UPDATE products SET quantity = ?, supplier_id = COALESCE(?, supplier_id) WHERE id = ?', left, s?.id ?? null, id);
      if (!blank(b.cost_price)) updateProduct(id, { cost_price: b.cost_price });
      move(p, n, left, 'Received', s?.name, text(b.note));
      return { left };
    }),
    'GET /api/moves': () => q.all('SELECT * FROM stock_moves ORDER BY id DESC LIMIT 100'),

    'GET /api/sales': ({ u }) => salesIn(u),
    'POST /api/sales': ({ b }) => q.tx(() => sell(b, b.customer)),
    'POST /api/sales/:id/undo': ({ id }) => q.tx(() => {
      const s = find('sales', id, 'Sale');
      if (s.cancelled) bad('This sale is already cancelled.');
      q.run('UPDATE sales SET cancelled = 1 WHERE id = ?', id);
      const p = s.product_id && q.get('SELECT * FROM products WHERE id = ?', s.product_id);
      if (!p) return;
      const left = round2((p.quantity ?? 0) + s.quantity);
      q.run('UPDATE products SET quantity = ? WHERE id = ?', left, p.id);
      move(p, s.quantity, left, 'Sale cancelled');
    }),

    'POST /api/categories': ({ b }) => unique(() => ({ id: q.insert('INSERT INTO categories (name, photo) VALUES (?, ?)',
      required(b.name, 'Category name'), b.photo ? photoFile(b.photo) : null) }), 'A category with this name already exists.'),
    'PATCH /api/categories/:id': ({ id, b }) => patchNamed('categories', id, b, 'Category'),
    'DELETE /api/categories/:id': ({ id }) => {
      const c = find('categories', id, 'Category');
      if (c.is_other) bad('This category holds everything uncategorised, so it cannot be deleted. You can rename it.');
      const files = [c.photo, ...q.all('SELECT photo FROM types WHERE category_id = ?', id).map((t) => t.photo)];
      q.tx(() => {
        q.run('UPDATE products SET category_id = (SELECT id FROM categories WHERE is_other = 1) WHERE category_id = ?', id);
        q.run('DELETE FROM categories WHERE id = ?', id);
      });
      files.forEach(dropFile);
    },

    'POST /api/types': ({ b }) => unique(() => ({ id: q.insert('INSERT INTO types (category_id, grp, name, examples) VALUES (?,?,?,?)',
      find('categories', b.category_id, 'Category').id, required(b.grp, 'Group'), required(b.name, 'Type name'), text(b.examples, 400)) }), 'This type already exists in that group.'),
    'PATCH /api/types/:id': ({ id, b }) => patchNamed('types', id, b, 'Type'),
    'DELETE /api/types/:id': ({ id }) => {
      const t = find('types', id, 'Type');
      q.run('DELETE FROM types WHERE id = ?', id);
      dropFile(t.photo);
    },

    'POST /api/suppliers': ({ b }) => ({ id: q.insert('INSERT INTO suppliers (name, phone, email, address, notes) VALUES (?,?,?,?,?)',
      required(b.name, 'Supplier name'), text(b.phone), text(b.email), text(b.address, 400), text(b.notes, 1000)) }),
    'PATCH /api/suppliers/:id': ({ id, b }) => {
      find('suppliers', id, 'Supplier');
      q.run('UPDATE suppliers SET name=?, phone=?, email=?, address=?, notes=? WHERE id=?',
        required(b.name, 'Supplier name'), text(b.phone), text(b.email), text(b.address, 400), text(b.notes, 1000), id);
    },
    'DELETE /api/suppliers/:id': ({ id }) => { find('suppliers', id, 'Supplier'); q.run('DELETE FROM suppliers WHERE id = ?', id); },

    'GET /api/quotations': () => {
      const items = q.all('SELECT * FROM quotation_items ORDER BY id').map(({ price_paise, ...i }) => {
        const total = Math.round(i.quantity * price_paise);
        return { ...i, price: rupees(price_paise), total: rupees(total), gst: rupees(gstOn(total, i.gst_rate)) };
      });
      return q.all('SELECT * FROM quotations ORDER BY id DESC').map((x) => {
        const mine = items.filter((i) => i.quotation_id === x.id);
        const sum = (k) => round2(mine.reduce((s, i) => s + i[k], 0));
        return { ...x, items: mine, total: sum('total'), gst: sum('gst'), paid: round2(sum('total') + sum('gst')) };
      });
    },
    'POST /api/quotations': ({ b }) => q.tx(() => saveQuotation(null, b)),
    'PATCH /api/quotations/:id': ({ id, b }) => q.tx(() => saveQuotation(id, b)),
    'DELETE /api/quotations/:id': ({ id }) => { find('quotations', id, 'Quotation'); q.run('DELETE FROM quotations WHERE id = ?', id); },
    // All or nothing: if one item is short, no stock changes.
    'POST /api/quotations/:id/sell': ({ id }) => q.tx(() => {
      const x = find('quotations', id, 'Quotation');
      if (x.status === 'sold') bad('This quotation is already sold.');
      for (const i of q.all('SELECT * FROM quotation_items WHERE quotation_id = ?', id)) {
        if (!i.product_id) bad(`${i.product_name} was deleted from stock. Edit the quotation first.`);
        sell({ product_id: i.product_id, quantity: i.quantity, price: i.price_paise / 100 }, x.customer, id, i.gst_rate);
      }
      q.run("UPDATE quotations SET status = 'sold' WHERE id = ?", id);
    }),

    'GET /api/reports': ({ u }) => {
      const r = range(u);
      // Profit = sale price - cost price, both without GST. Sales with no cost price are counted in no_cost instead.
      const sums = `COUNT(*) count, COALESCE(SUM(total_paise), 0) / 100.0 total, COALESCE(SUM(gst_paise), 0) / 100.0 gst,
        COALESCE(SUM(total_paise + gst_paise), 0) / 100.0 paid, COUNT(*) - COUNT(cost_paise) no_cost,
        SUM(CASE WHEN cost_paise IS NOT NULL THEN total_paise - ROUND(quantity * cost_paise) END) / 100.0 profit`;
      const where = 'FROM sales WHERE cancelled = 0 AND created_at >= ? AND created_at < ?';
      const by = (col) => q.all(`SELECT ${col} name, ROUND(SUM(quantity), 2) quantity, ${sums} ${where} GROUP BY ${col} ORDER BY total DESC LIMIT 20`, ...r);
      return { ...q.get(`SELECT ${sums} ${where}`, ...r), rates: q.all(`SELECT gst_rate rate, ${sums} ${where} GROUP BY gst_rate ORDER BY gst_rate`, ...r), categories: by('category_name'), products: by('product_name') };
    },
  };

  function updateProduct(id, b) {
    const p = find('products', id, 'Product');
    const set = (col, v) => q.run(`UPDATE products SET ${col} = ? WHERE id = ?`, v, id);
    if ('category_id' in b) {
      p.category_id = find('categories', b.category_id, 'Category').id;
      set('category_id', p.category_id);
      q.run('DELETE FROM product_types WHERE product_id = ? AND type_id NOT IN (SELECT id FROM types WHERE category_id = ?)', id, p.category_id);
    }
    if ('type_ids' in b) setTypes(p.id, p.category_id, b.type_ids);
    for (const k of ['name', 'code', 'size']) if (k in b) set(k, text(b[k]));
    if ('notes' in b) set('notes', text(b.notes, 1000));
    if ('unit' in b) set('unit', text(b.unit, 20) || 'piece');
    if ('price' in b) set('price_paise', blank(b.price) ? null : paise(b.price));
    if ('cost_price' in b) {
      const cost = blank(b.cost_price) ? null : paise(b.cost_price, 'Cost price');
      set('cost_paise', cost);
      // First time a cost is entered: complete earlier sales that had none, so their profit can be shown.
      if (p.cost_paise === null && cost !== null) q.run('UPDATE sales SET cost_paise = ? WHERE product_id = ? AND cost_paise IS NULL', cost, id);
    }
    if ('gst_rate' in b) set('gst_rate', gstRate(b.gst_rate));
    if ('low_level' in b) set('low_level', blank(b.low_level) ? 5 : round2(number(b.low_level, 'Low stock level')));
    if ('supplier_id' in b) set('supplier_id', b.supplier_id ? find('suppliers', b.supplier_id, 'Supplier').id : null);
    if ('quantity' in b) {
      const n = blank(b.quantity) ? null : round2(number(b.quantity, 'Quantity'));
      if (n !== p.quantity) { set('quantity', n); move(find('products', id, 'Product'), round2((n ?? 0) - (p.quantity ?? 0)), n ?? 0, 'Edited'); }
    }
  }

  function patchNamed(table, id, b, what) {
    const old = find(table, id, what);
    unique(() => q.tx(() => {
      if ('name' in b) q.run(`UPDATE ${table} SET name = ? WHERE id = ?`, required(b.name, `${what} name`), id);
      if (table === 'types' && 'examples' in b) q.run('UPDATE types SET examples = ? WHERE id = ?', text(b.examples, 400), id);
      if (table === 'types' && 'grp' in b) q.run('UPDATE types SET grp = ? WHERE id = ?', required(b.grp, 'Group'), id);
      if ('photo' in b) q.run(`UPDATE ${table} SET photo = ? WHERE id = ?`, b.photo ? photoFile(b.photo) : null, id);
    }), `${what} with this name already exists.`);
    if ('photo' in b && b.photo !== old.photo) dropFile(old.photo);
  }

  const table = Object.entries(routes).map(([k, fn]) => {
    const [method, p] = k.split(' ');
    return { method, re: new RegExp(`^${p.replace(':id', '(\\d+)')}$`), fn };
  });

  // ---- http ----
  const readBody = async (req, max) => {
    const parts = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > max) throw new HttpError(413, 'That file is too large (15 MB at most).'); parts.push(c); }
    return Buffer.concat(parts);
  };
  const imageExt = (b) => (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? 'jpg'
    : b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'png'
    : b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'webp' : null);
  const digest = (s) => createHash('sha256').update(s).digest();
  const allowed = (req) => {
    if (!password) return true;
    const given = Buffer.from((req.headers.authorization ?? '').replace(/^Basic /, ''), 'base64').toString().split(':').slice(1).join(':');
    return timingSafeEqual(digest(given), digest(password));
  };
  const sendFile = (res, base, name, cache) => {
    const f = path.resolve(base, name);
    if (!f.startsWith(path.resolve(base) + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) throw new HttpError(404, 'Not found.');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] ?? 'application/octet-stream', 'Cache-Control': cache });
    fs.createReadStream(f).pipe(res);
  };

  async function handle(req, res) {
    const u = new URL(req.url, 'http://portal');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'");
    // Without a password only this computer may connect, and other websites must not reach the portal through the browser.
    if (localOnly && !LOOPBACK.has((req.headers.host ?? '').replace(/:\d+$/, '').replace(/^\[|\]$/g, ''))) throw new HttpError(403, 'Not allowed.');
    if (!allowed(req)) { res.setHeader('WWW-Authenticate', 'Basic realm="Stock Portal", charset="UTF-8"'); throw new HttpError(401, 'Password required.'); }
    if (req.method !== 'GET' && req.headers.origin && URL.parse(req.headers.origin)?.host !== req.headers.host) throw new HttpError(403, 'Not allowed.');

    if (u.pathname === '/api/upload' && req.method === 'POST') {
      const buf = await readBody(req, MAX_PHOTO);
      const ext = imageExt(buf) ?? bad('Please choose a JPG, PNG or WebP photo.');
      const file = `${randomUUID()}.${ext}`;
      await fs.promises.writeFile(path.join(q.photoDir, file), buf);
      return json(res, { file });
    }
    if (req.method === 'GET' && u.pathname === '/api/export/stock.csv') {
      const s = routes['GET /api/state']();
      const name = (list, id) => list.find((x) => x.id === id)?.name ?? '';
      return download(res, 'stock.csv', csv([['ID', 'Item', 'Code', 'Category', 'Types', 'Size', 'Unit', 'Cost price (without GST)', 'Sale price (without GST)', 'GST %', 'Quantity', 'Sold', 'Supplier'],
        ...s.products.map((p) => [p.id, p.label, p.code, name(s.categories, p.category_id), p.type_ids.map((t) => name(s.types, t)).join('; '), p.size, p.unit, p.cost_price, p.price, p.gst_rate, p.quantity, p.sold, name(s.suppliers, p.supplier_id)])]));
    }
    if (req.method === 'GET' && u.pathname === '/api/export/sales.csv')
      return download(res, 'sales.csv', csv([['Date', 'Item', 'Category', 'Quantity', 'Unit', 'Cost price (without GST)', 'Sale price (without GST)', 'Amount without GST', 'GST %', 'GST', 'Total with GST', 'Profit', 'Customer', 'Status'],
        ...salesIn(u).map((s) => [s.created_at, s.product_name, s.category_name, s.quantity, s.unit, s.cost_price, s.price, s.total, s.gst_rate, s.gst, s.paid, s.profit, s.customer, s.cancelled ? 'Cancelled' : 'Sold'])]));
    if (u.pathname.startsWith('/api/')) {
      for (const r of table) {
        const m = r.method === req.method && r.re.exec(u.pathname);
        if (!m) continue;
        let b = {};
        if (req.method !== 'GET') {
          const raw = (await readBody(req, 1e6)).toString();
          try { b = raw ? JSON.parse(raw) : {}; } catch { bad('Invalid request.'); }
          if (b === null || typeof b !== 'object' || Array.isArray(b)) bad('Invalid request.');
        }
        return json(res, r.fn({ id: m[1] ? Number(m[1]) : undefined, b, u }) ?? { ok: true });
      }
      throw new HttpError(404, 'Not found.');
    }
    if (req.method !== 'GET') throw new HttpError(405, 'Not allowed.');
    let name;
    try { name = decodeURIComponent(u.pathname); } catch { bad('Invalid address.'); }
    if (name.startsWith('/photos/')) return sendFile(res, q.photoDir, name.slice(8), 'private, max-age=31536000, immutable');
    return sendFile(res, PUBLIC, name === '/' ? 'index.html' : name.slice(1), 'no-cache');
  }
  const json = (res, data, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
  const download = (res, name, data) => { res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"` }); res.end(data); };

  const server = http.createServer((req, res) => handle(req, res).catch((e) => {
    if (!e.status) console.error(e);
    if (res.headersSent) return res.destroy();
    json(res, { error: e.status ? e.message : 'Something went wrong. Please try again.' }, e.status ?? 500);
  }));
  server.on('close', () => q.close());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT) || 4600;
  const password = process.env.PORTAL_PASSWORD || '';
  const local = LOOPBACK.has(host);
  if (!local && !password) {
    console.error('Set PORTAL_PASSWORD before opening the portal to other devices (HOST is not this computer).');
    process.exit(1);
  }
  createApp({ dataDir: process.env.DATA_DIR || path.join(ROOT, 'data'), password, localOnly: local })
    .listen(port, host, () => console.log(`Stock portal is running: http://localhost:${port}`));
}

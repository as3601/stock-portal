import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server.js';

let server, base, dir;
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(50)]);
const call = async (method, url, body, headers = {}) => {
  const raw = Buffer.isBuffer(body);
  const r = await fetch(base + url, { method, headers, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  return { status: r.status, data: await r.json() };
};
const ok = async (...a) => { const r = await call(...a); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
const state = () => ok('GET', '/api/state');
const cat = async (n) => (await state()).categories.find((c) => c.name === n);
const product = async (id) => (await state()).products.find((p) => p.id === id);
const add = async (b) => (await ok('POST', '/api/products', b)).id;
const photo = async () => (await ok('POST', '/api/upload', JPG)).file;

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-'));
  server = createApp({ dataDir: dir });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); fs.rmSync(dir, { recursive: true, force: true }); });

test('starts with every tile type from the list', async () => {
  const s = await state(); const tiles = s.categories.find((c) => c.name === 'Tiles');
  const count = {}; for (const t of s.types.filter((t) => t.category_id === tiles.id)) count[t.grp] = (count[t.grp] ?? 0) + 1;
  assert.deepEqual(count, { 'Body & Material': 16, 'Surface Finish': 8, 'Design, Shape & Style': 10, 'Specialty & Function': 6, 'Size & Format': 4 });
});

test('a photo alone is enough to add an item', async () => {
  const id = await add({ photos: [await photo()] });
  const p = await product(id);
  assert.equal(p.price, null); assert.equal(p.quantity, null); assert.equal(p.photos.length, 1);
  assert.equal(p.category_id, (await cat('Others')).id);
  assert.equal((await call('POST', '/api/sales', { product_id: id, quantity: 1 })).status, 400);
});

test('a sale reduces the quantity, and undo puts it back once', async () => {
  const id = await add({ name: 'Rain shower', price: 199.99, quantity: 10 });
  const sale = await ok('POST', '/api/sales', { product_id: id, quantity: 3 });
  let p = await product(id); assert.equal(p.quantity, 7); assert.equal(p.sold, 3);
  assert.equal((await ok('GET', '/api/sales')).find((s) => s.id === sale.id).total, 599.97);
  await ok('POST', `/api/sales/${sale.id}/undo`);
  assert.equal((await call('POST', `/api/sales/${sale.id}/undo`)).status, 400);
  p = await product(id); assert.equal(p.quantity, 10); assert.equal(p.sold, 0);
});

test('cannot sell more than there is, even at the same moment', async () => {
  const id = await add({ name: 'Mixer', price: 100, quantity: 5 });
  const r = await Promise.all(Array.from({ length: 8 }, () => call('POST', '/api/sales', { product_id: id, quantity: 1 })));
  assert.equal(r.filter((x) => x.status === 200).length, 5);
  assert.equal((await product(id)).quantity, 0);
  for (const quantity of [0, -2, 'abc', null, 0.001]) assert.equal((await call('POST', '/api/sales', { product_id: id, quantity })).status, 400);
});

test('decimal quantities stay exact', async () => {
  const id = await add({ price: 10, quantity: 0.3 });
  for (let i = 0; i < 3; i++) await ok('POST', '/api/sales', { product_id: id, quantity: 0.1 });
  assert.equal((await product(id)).quantity, 0);
});

test('a toilet cannot take a basin type, and changing category clears old types', async () => {
  const s = await state(); const toilet = await cat('Toilets'), basin = await cat('Basins');
  const tType = s.types.find((t) => t.category_id === toilet.id).id, bType = s.types.find((t) => t.category_id === basin.id).id;
  assert.equal((await call('POST', '/api/products', { category_id: toilet.id, type_ids: [bType] })).status, 400);
  const id = await add({ category_id: toilet.id, type_ids: [tType] });
  await ok('PATCH', `/api/products/${id}`, { category_id: basin.id });
  assert.deepEqual((await product(id)).type_ids, []);
});

test('categories and types can be added, renamed, photographed and deleted', async () => {
  const { id } = await ok('POST', '/api/categories', { name: 'Bathtubz' });
  await ok('PATCH', `/api/categories/${id}`, { name: 'Bathtubs', photo: await photo() });
  assert.equal((await call('POST', '/api/categories', { name: 'bathtubs' })).status, 409);
  const t = await ok('POST', '/api/types', { category_id: id, grp: 'Type', name: 'Cornr' });
  await ok('PATCH', `/api/types/${t.id}`, { name: 'Corner', photo: await photo() });
  const p = await add({ category_id: id, type_ids: [t.id] });
  const file = (await cat('Bathtubs')).photo;
  await ok('DELETE', `/api/categories/${id}`);
  assert.equal((await product(p)).category_id, (await cat('Others')).id);
  assert.equal(fs.existsSync(path.join(dir, 'photos', file)), false);
  assert.equal((await call('DELETE', `/api/categories/${(await cat('Others')).id}`)).status, 400);
});

test('received stock is added; deleting an item keeps its sales', async () => {
  const id = await add({ name: 'Old tile', price: 50 });
  await ok('POST', `/api/products/${id}/stock`, { quantity: 20 });
  const sale = await ok('POST', '/api/sales', { product_id: id, quantity: 4 });
  assert.equal(sale.left, 16);
  await ok('DELETE', `/api/products/${id}`);
  assert.equal((await ok('GET', '/api/sales')).find((s) => s.id === sale.id).product_name, 'Old tile');
  await ok('POST', `/api/sales/${sale.id}/undo`);
});

test('selling a quotation is all or nothing', async () => {
  const a = await add({ name: 'A', price: 100, quantity: 5 }), b = await add({ name: 'B', price: 10, quantity: 1 });
  const { id } = await ok('POST', '/api/quotations', { customer: 'Test', items: [{ product_id: a, quantity: 2, price: 90 }, { product_id: b, quantity: 3, price: 10 }] });
  assert.equal((await call('POST', `/api/quotations/${id}/sell`)).status, 409);
  assert.equal((await product(a)).quantity, 5);
  await ok('PATCH', `/api/products/${b}`, { quantity: 3 });
  await ok('POST', `/api/quotations/${id}/sell`);
  assert.equal((await product(a)).quantity, 3); assert.equal((await product(b)).quantity, 0);
  assert.equal((await call('POST', `/api/quotations/${id}/sell`)).status, 400);
});

test('refuses bad uploads, other sites and paths outside the photo folder', async () => {
  assert.equal((await call('POST', '/api/upload', Buffer.from('<script>'))).status, 400);
  assert.equal((await call('POST', '/api/categories', { name: 'X' }, { origin: 'http://evil.example' })).status, 403);
  assert.equal((await call('GET', '/photos/..%2Fstock.db')).status, 404);
  assert.equal((await call('POST', '/api/products', { photos: ['../stock.db'] })).status, 400);
});

test('stock export opens safely in a spreadsheet', async () => {
  await add({ name: '=1+1', price: 1 });
  assert.match(await (await fetch(base + '/api/export/stock.csv')).text(), /,'=1\+1,/);
});

test('password is enforced when set', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-'));
  const s = createApp({ dataDir: d, password: 'test-only', localOnly: false });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}/api/state`;
  const auth = (p) => ({ headers: { authorization: 'Basic ' + Buffer.from(`staff:${p}`).toString('base64') } });
  const codes = [(await fetch(url)).status, (await fetch(url, auth('nope'))).status, (await fetch(url, auth('test-only'))).status];
  s.closeAllConnections(); await new Promise((r) => s.close(r)); fs.rmSync(d, { recursive: true, force: true });
  assert.deepEqual(codes, [401, 401, 200]);
});

test('profit is sale price minus cost price, and GST stays out of it', async () => {
  const id = await add({ name: 'GVT 2x4', cost_price: 60, price: 85.5, gst_rate: 18, quantity: 50 });
  const r = await ok('POST', '/api/sales', { product_id: id, quantity: 10 });
  assert.equal(r.paid, 1008.9);
  const s = (await ok('GET', '/api/sales')).find((x) => x.id === r.id);
  assert.deepEqual([s.total, s.gst, s.paid, s.profit], [855, 153.9, 1008.9, 255]);
  const low = await ok('POST', '/api/sales', { product_id: id, quantity: 1, price: 50 });
  await ok('PATCH', `/api/products/${id}`, { cost_price: 70, gst_rate: 5 });
  const all = await ok('GET', '/api/sales');
  assert.equal(all.find((x) => x.id === low.id).profit, -10);
  assert.equal(all.find((x) => x.id === r.id).profit, 255, 'past profit must not change');
  for (const gst_rate of [-1, 101, '', 'x']) assert.equal((await call('PATCH', `/api/products/${id}`, { gst_rate })).status, 400);
  assert.equal((await call('PATCH', `/api/products/${id}`, { cost_price: -1 })).status, 400);
});

test('a missing cost is reported, then filled into earlier sales once entered', async () => {
  const id = await add({ name: 'No cost yet', price: 100, quantity: 5 });
  const mine = async () => (await ok('GET', '/api/reports')).products.find((x) => x.name === 'No cost yet');
  await ok('POST', '/api/sales', { product_id: id, quantity: 2 });
  assert.deepEqual([(await mine()).profit, (await mine()).no_cost], [null, 1]);
  await ok('POST', `/api/products/${id}/stock`, { quantity: 1, cost_price: 80 });
  assert.deepEqual([(await mine()).profit, (await mine()).no_cost], [40, 0]);
});

test('report totals match the sales list', async () => {
  const live = (await ok('GET', '/api/sales')).filter((s) => !s.cancelled), r = await ok('GET', '/api/reports');
  const sum = (list, k) => Math.round(list.reduce((n, x) => n + (x[k] ?? 0), 0) * 100) / 100;
  for (const k of ['total', 'gst', 'paid', 'profit']) {
    assert.equal(Math.round(r[k] * 100) / 100, sum(live, k), k);
    assert.equal(sum(r.rates, k), sum(live, k), `${k} by rate`);
  }
});

test('a quotation keeps its quoted GST rate when sold', async () => {
  const id = await add({ name: 'Q', cost_price: 60, price: 100, gst_rate: 18, quantity: 5 });
  const { id: qid } = await ok('POST', '/api/quotations', { customer: 'C', items: [{ product_id: id, quantity: 2, price: 90 }] });
  const x = (await ok('GET', '/api/quotations')).find((y) => y.id === qid);
  assert.deepEqual([x.total, x.gst, x.paid], [180, 32.4, 212.4]);
  await ok('PATCH', `/api/products/${id}`, { gst_rate: 5 });
  await ok('POST', `/api/quotations/${qid}/sell`);
  const s = (await ok('GET', '/api/sales')).find((y) => y.quotation_id === qid);
  assert.deepEqual([s.paid, s.profit], [212.4, 60]);
});

test('a database from before cost and GST is upgraded without changing old sales', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-'));
  const boot = async () => { const s = createApp({ dataDir: d }); await new Promise((r) => s.listen(0, '127.0.0.1', r)); return s; };
  const stop = async (s) => { s.closeAllConnections(); await new Promise((r) => s.close(r)); };
  await stop(await boot());
  const db = new DatabaseSync(path.join(d, 'stock.db'));
  for (const [t, c] of [['products', 'cost_paise'], ['products', 'gst_rate'], ['sales', 'cost_paise'], ['sales', 'gst_rate'], ['sales', 'gst_paise'], ['quotation_items', 'gst_rate']]) db.exec(`ALTER TABLE ${t} DROP COLUMN ${c}`);
  db.exec("INSERT INTO products (category_id, name, price_paise, quantity, created_at) VALUES (1, 'Old', 5000, 7, '2026-01-01')");
  db.exec("INSERT INTO sales (product_id, product_name, category_name, unit, quantity, price_paise, total_paise, created_at) VALUES (1, 'Old', 'Tiles', 'piece', 2, 5000, 10000, '2026-01-01')");
  db.close();
  const s = await boot(), url = `http://127.0.0.1:${s.address().port}/api/`;
  const p = (await (await fetch(url + 'state')).json()).products[0], sale = (await (await fetch(url + 'sales')).json())[0];
  await stop(s); fs.rmSync(d, { recursive: true, force: true });
  assert.deepEqual([p.price, p.quantity, p.cost_price, p.gst_rate], [50, 7, null, 18]);
  assert.deepEqual([sale.total, sale.gst, sale.paid, sale.profit], [100, 0, 100, null]);
});

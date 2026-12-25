const $ = (s, el = document) => el.querySelector(s);
const main = $('#main'), dialog = $('#dialog'), toastBox = $('#toast');
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (n) => (n == null ? '–' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n));
const num = (n) => (n == null ? '–' : new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(n));
const when = (d) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const dayInput = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plural = (n, w) => `${num(n)} ${w}${n === 1 ? '' : 's'}`;

let S; // everything the portal knows, refreshed after each change
const ui = { search: '', cat: '', type: '', status: '', limit: 100, compare: new Set(), from: dayInput(new Date(Date.now() - 29 * 864e5)), to: dayInput(new Date()), addCat: '', addType: '' };

async function api(method, url, body) {
  let r;
  try {
    r = await fetch(url, { method, headers: body && !(body instanceof Blob) ? { 'Content-Type': 'application/json' } : {}, body: body instanceof Blob ? body : body && JSON.stringify(body) });
  } catch { throw new Error('Cannot reach the portal. Check that it is still running on the shop computer.'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
}
let toastTimer;
function toast(msg, { bad, undo } = {}) {
  toastBox.className = `show${bad ? ' bad' : ''}`;
  toastBox.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">Undo</button>' : ''}`;
  if (undo) $('button', toastBox).onclick = () => run(undo);
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastBox.className = ''; }, undo || bad ? 8000 : 3500);
}
const run = async (fn) => { try { await fn(); } catch (e) { toast(e.message, { bad: true }); } };

// Shrink photos before upload so phone pictures save and load quickly.
async function upload(file) {
  let blob = file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86));
  } catch { throw new Error(`${file.name} could not be opened as a photo. Please use a JPG or PNG.`); }
  return (await api('POST', '/api/upload', blob)).file;
}

// ---- lookups ----
const cat = (id) => S.categories.find((c) => c.id === Number(id));
const type = (id) => S.types.find((t) => t.id === Number(id));
const prod = (id) => S.products.find((p) => p.id === Number(id));
const typesOf = (catId) => S.types.filter((t) => t.category_id === Number(catId));
const groups = (catId) => [...typesOf(catId).reduce((m, t) => m.set(t.grp, [...(m.get(t.grp) ?? []), t]), new Map())];
const status = (p) => (p.quantity == null ? 'unset' : p.quantity <= 0 ? 'out' : p.quantity <= p.low_level ? 'low' : 'ok');
const STATUS = { out: '✕ Out of stock', low: '▲ Low stock', ok: '✓ In stock', unset: 'Not entered' };
const badge = (p) => `<span class="badge ${status(p)}">${STATUS[status(p)]}</span>`;
const thumb = (p) => (p?.photos[0] ? `<img class="thumb" loading="lazy" src="/photos/${esc(p.photos[0].file)}" alt="">` : '<span class="thumb"></span>');
const pic = (file, alt) => (file ? `<img class="pic" loading="lazy" src="/photos/${esc(file)}" alt="${esc(alt)}">` : '<span class="pic">No photo yet</span>');
const itemCell = (p) => `<div class="item">${thumb(p)}<div><button type="button" data-act="edit" data-id="${p.id}">${esc(p.label)}</button>
  <small>${esc([p.code, cat(p.category_id).name, p.size].filter(Boolean).join(' · '))}</small></div></div>`;
const options = (list, sel, first) => (first != null ? `<option value="">${esc(first)}</option>` : '') + list.map((o) => `<option value="${o.id}" ${o.id === Number(sel) ? 'selected' : ''}>${esc(o.name)}</option>`).join('');
const typeOptions = (catId, sel, first) => `<option value="">${esc(first)}</option>` + groups(catId).map(([g, ts]) => `<optgroup label="${esc(g)}">${options(ts, sel)}</optgroup>`).join('');
const productList = () => `<datalist id="plist">${S.products.map((p) => `<option value="${esc(pick(p))}">`).join('')}</datalist>`;
const pick = (p) => `${p.name || cat(p.category_id).name}${p.code ? ` (${p.code})` : ''} #${p.id}`;
const picked = (v) => prod(/#(\d+)\s*$/.exec(v)?.[1]);
const head = (title, sub, actions = '') => `<div class="head"><div><h1>${esc(title)}</h1>${sub ? `<p class="muted">${esc(sub)}</p>` : ''}</div><div class="row noprint">${actions}</div></div>`;
const table = (cols, rows, cls = '') => `<div class="table"><table class="${cls}"><thead><tr>${cols.map((c) => (c.startsWith('>') ? `<th class="num">${c.slice(1)}</th>` : `<th>${c}</th>`)).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
const empty = (title, msg, action = '') => `<div class="card empty"><h2>${esc(title)}</h2><p>${esc(msg)}</p>${action}</div>`;
const addPhotosBtn = '<a class="btn gold" href="#/photos">Add photos</a>';

// Every stored price is without GST. withGst() is the only place it is added for display.
const withGst = (price, rate) => r2(price + r2((price * rate) / 100));
const profitText = (n) => (n == null ? '<span class="muted">No cost price</span>' : n < 0 ? `<b class="loss">Loss ${money(-n)}</b>` : `<b class="gain">${money(n)}</b>`);
const kpi = (label, value) => `<div><span>${label}</span><b>${value}</b></div>`;
const NO_GST = '<small>without GST</small>';
const todo = (p) => p.price == null || p.cost_price == null || p.quantity == null;
const noCost = (r) => (r.no_cost ? `<p class="section">${plural(r.no_cost, 'sale')} left out of profit because the item has no cost price. <a href="#/stock" data-act="show" data-status="todo">Add cost prices</a></p>` : '');
const GST_RATES = [0, 5, 18, 40];

// ---- pages ----
const NAV = [['', 'Dashboard'], ['stock', 'Stock & sale'], ['photos', 'Add photos'], ['receive', 'Stock entry'], ['categories', 'Categories & types'], ['sales', 'Sales history'], ['suppliers', 'Suppliers'], ['quotations', 'Quotations'], ['reports', 'Reports'], ['settings', 'Shop details']];
const day = (s, add = 0) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d + add).toISOString(); };
const period = () => `from=${encodeURIComponent(day(ui.from))}&to=${encodeURIComponent(day(ui.to, 1))}`;
const dateBar = () => `<label>From<input type="date" data-date="from" value="${ui.from}"></label><label>To<input type="date" data-date="to" value="${ui.to}"></label>`;

const pages = {
  async ''() {
    const today = dayInput(new Date());
    const [r, sales] = await Promise.all([api('GET', `/api/reports?from=${day(today)}&to=${day(today, 1)}`), api('GET', '/api/sales')]);
    const alerts = S.products.filter((p) => ['out', 'low'].includes(status(p))).sort((a, b) => a.quantity - b.quantity);
    const waiting = S.products.filter(todo).length;
    return head('Dashboard', new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), `${addPhotosBtn}<a class="btn primary" href="#/stock">Search stock</a>`)
      + `<div class="kpis">${kpi(`Sales today ${NO_GST}`, money(r.total))}${kpi('Profit today', money(r.profit ?? (r.count ? null : 0)))}${kpi('GST collected today', money(r.gst))}${kpi('Low or out of stock', num(alerts.length))}</div>${noCost(r)}
      ${waiting ? `<p class="section">${plural(waiting, 'item')} still need a cost price, sale price or quantity. <a href="#/stock" data-act="show" data-status="todo">Fill them in</a></p>` : ''}
      <div class="two section"><section><h2>Stock alerts</h2><br>${alerts.length ? table(['Item', '>Left', 'Status'], alerts.slice(0, 8).map((p) => `<tr><td>${itemCell(p)}</td><td class="num">${num(p.quantity)}</td><td>${badge(p)}</td></tr>`)) : '<div class="card muted">Nothing is low or out of stock.</div>'}</section>
      <section><h2>Recent sales</h2><br>${sales.filter((s) => !s.cancelled).length ? table(['Item', '>Qty', '>Total with GST', '>Profit'], sales.filter((s) => !s.cancelled).slice(0, 8).map((s) => `<tr><td>${esc(s.product_name)}<br><small class="muted">${when(s.created_at)}</small></td><td class="num">${num(s.quantity)}</td><td class="num">${money(s.paid)}</td><td class="num">${profitText(s.profit)}</td></tr>`)) : '<div class="card muted">Sales will show here once you sell an item.</div>'}</section></div>
      <section class="section"><div class="row"><h2>Browse by category</h2><a href="#/categories">Edit categories</a></div>${catTiles(false)}</section>`;
  },

  stock() {
    return head('Stock & sale', 'Type a quantity under Sell and the stock goes down by itself.', `${addPhotosBtn}<button type="button" class="primary" data-act="new">Add item</button>`)
      + `<div class="filters"><input type="search" id="search" data-f="search" value="${esc(ui.search)}" placeholder="Search name, code, size, type or supplier" aria-label="Search stock">
        <select data-f="cat" aria-label="Category">${options(S.categories, ui.cat, 'All categories')}</select>
        <select data-f="type" aria-label="Type" ${ui.cat ? '' : 'disabled'}>${ui.cat ? typeOptions(ui.cat, ui.type, 'All types') : '<option>Pick a category for types</option>'}</select>
        <select data-f="status" aria-label="Stock status">${[['', 'Any status'], ['out', 'Out of stock'], ['low', 'Low stock'], ['ok', 'In stock'], ['todo', 'Details missing']].map(([v, l]) => `<option value="${v}" ${v === ui.status ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div id="results">${results()}</div>`;
  },

  photos() {
    const id = ui.addCat || S.categories.find((c) => c.is_other).id;
    return head('Add photos', 'Only photos are needed. Name, price, quantity and code can wait.')
      + `<div class="card"><div class="grid"><label>Category<select data-add="addCat">${options(S.categories, id)}</select></label>
        <label>Type <small>(optional)</small><select data-add="addType">${typeOptions(id, ui.addType, 'No type')}</select></label></div><br>
        <label class="drop" data-drop><input type="file" accept="image/*" multiple data-up="products"><h2>Choose photos</h2><span class="muted" style="font-weight:400">or drop them here. Each photo becomes its own item.</span></label></div>
      <section class="section"><div class="row"><h2>Latest items</h2><a href="#/stock">See all stock</a></div>${S.products.length ? `<div class="tiles">${S.products.slice(0, 12).map((p) => `<div class="tile">${pic(p.photos[0]?.file, p.label)}<div class="body"><h3>${esc(p.label)}</h3><small class="muted">${esc(cat(p.category_id).name)}</small></div><div class="acts"><button type="button" class="link" data-act="edit" data-id="${p.id}">Edit details</button></div></div>`).join('')}</div>` : '<p class="muted">Your photos will appear here.</p>'}</section>`;
  },

  async receive() {
    const moves = await api('GET', '/api/moves');
    return head('Stock entry', 'Record goods that arrive. The quantity is added to what you have.')
      + `<form class="card" data-form="receive"><div class="grid"><label class="wide">Item<input name="product" list="plist" required autocomplete="off" placeholder="Start typing a name or code"></label>
        <label>Quantity received<input name="quantity" type="number" min="0.01" step="0.01" required></label><label>Supplier <small>(optional)</small><select name="supplier_id">${options(S.suppliers, '', 'Not specified')}</select></label>
        <label>New cost price per unit, ₹ <small>(without GST, only if it changed)</small><input name="cost_price" type="number" min="0" step="0.01"></label>
        <label>Note <small>(optional, such as a bill number)</small><input name="note"></label></div><div class="err"></div><div class="foot"><button class="primary">Add to stock</button></div>${productList()}</form>
      <section class="section"><h2>Recent stock changes</h2><br>${moves.length ? table(['When', 'Item', 'Reason', '>Change', '>Left', 'Supplier / note'], moves.map((m) => `<tr><td>${when(m.created_at)}</td><td>${esc(m.product_name)}</td><td>${esc(m.reason)}</td><td class="num">${m.change > 0 ? '+' : ''}${num(m.change)}</td><td class="num">${num(m.balance)}</td><td>${esc([m.supplier_name, m.note].filter(Boolean).join(' · '))}</td></tr>`)) : '<p class="muted">No stock changes yet.</p>'}</section>`;
  },

  categories(id) {
    if (!id) return head('Categories & types', 'Open a category to edit its types and their photos.', '<button type="button" class="primary" data-act="newcat">Add category</button>') + catTiles(true);
    const c = cat(id);
    if (!c) return empty('Category not found', 'It may have been deleted.', '<a class="btn" href="#/categories">All categories</a>');
    return `<p class="noprint"><a href="#/categories">All categories</a></p>` + head(c.name, `${plural(typesOf(c.id).length, 'type')}. Add a photo, fix a spelling or remove any of them.`, `<button type="button" data-act="rename" data-kind="categories" data-id="${c.id}">Rename category</button><button type="button" class="primary" data-act="newtype" data-id="${c.id}">Add type</button>`)
      + (groups(c.id).map(([g, ts]) => `<section class="section"><div class="row"><h2>${esc(g)}</h2><button type="button" class="link" data-act="newtype" data-id="${c.id}" data-grp="${esc(g)}">Add to this group</button></div><div class="tiles">${ts.map((t) => tile('types', t, `<a href="#/stock" data-act="show" data-cat="${c.id}" data-type="${t.id}">${pic(t.photo, t.name)}</a>`, `<h3>${esc(t.name)}</h3>${t.examples ? `<small class="muted">${esc(t.examples)}</small><br>` : ''}<small class="muted">${plural(S.products.filter((p) => p.type_ids.includes(t.id)).length, 'item')}</small>`)).join('')}</div></section>`).join('')
        || empty('No types yet', 'Add types to sort the items in this category.'));
  },

  async sales() {
    const rows = await api('GET', `/api/sales?${period()}`), live = rows.filter((s) => !s.cancelled);
    return head('Sales history', `${plural(live.length, 'sale')}, ${money(live.reduce((s, x) => s + x.total, 0))} without GST in this period`, `${dateBar()}<a class="btn" href="/api/export/sales.csv?${period()}">Download for Excel</a>`)
      + (rows.length ? table(['When', 'Item', '>Quantity', `>Sale price<br>${NO_GST}`, `>Amount<br>${NO_GST}`, '>GST', '>Total<br><small>with GST</small>', '>Profit', ''], rows.map((s) => `<tr class="${s.cancelled ? 'cancelled' : ''}"><td>${when(s.created_at)}</td><td class="strike">${esc(s.product_name)}<br><small class="muted">${esc([s.category_name, s.customer].filter(Boolean).join(' · '))}</small></td><td class="num">${num(s.quantity)} ${esc(s.unit)}</td><td class="num">${money(s.price)}</td><td class="num strike">${money(s.total)}</td><td class="num strike">${money(s.gst)}<br><small class="muted">${num(s.gst_rate)}%</small></td><td class="num strike">${money(s.paid)}</td><td class="num strike">${profitText(s.profit)}</td><td>${s.cancelled ? 'Cancelled' : `<button type="button" class="link danger" data-act="undo" data-id="${s.id}">Cancel sale</button>`}</td></tr>`))
        : empty('No sales in this period', 'Sell an item from the stock list and it will show here.', '<a class="btn primary" href="#/stock">Go to stock</a>'));
  },

  suppliers() {
    return head('Suppliers', '', '<button type="button" class="primary" data-act="supplier">Add supplier</button>')
      + (S.suppliers.length ? table(['Name', 'Phone', 'Email', 'Address', '>Items', ''], S.suppliers.map((s) => `<tr><td><b>${esc(s.name)}</b><br><small class="muted">${esc(s.notes)}</small></td><td>${esc(s.phone)}</td><td>${esc(s.email)}</td><td>${esc(s.address)}</td><td class="num">${S.products.filter((p) => p.supplier_id === s.id).length}</td><td><button type="button" class="link" data-act="supplier" data-id="${s.id}">Edit</button></td></tr>`))
        : empty('No suppliers yet', 'Add the companies you buy from, then pick them when stock arrives.'));
  },

  async quotations(id) {
    const list = await api('GET', '/api/quotations');
    if (id) {
      const x = list.find((l) => l.id === Number(id));
      if (!x) return empty('Quotation not found', 'It may have been deleted.', '<a class="btn" href="#/quotations">All quotations</a>');
      const sold = x.status === 'sold';
      return `<p class="noprint"><a href="#/quotations">All quotations</a></p>` + head(`Quotation ${x.id}`, sold ? 'Sold' : 'Open', `${sold ? '' : `<button type="button" class="danger" data-act="delquote" data-id="${x.id}">Delete</button><button type="button" data-act="quote" data-id="${x.id}">Edit</button>`}<button type="button" data-act="print">Print</button>${sold ? '' : `<button type="button" class="primary" data-act="sellquote" data-id="${x.id}">Mark as sold</button>`}`)
        + `<div class="card"><div class="two"><div><h2>${esc(S.settings.shop_name)}</h2><p>${esc(S.settings.shop_address)}</p><p>${esc(S.settings.shop_phone)}</p>${S.settings.shop_gstin ? `<p>GSTIN: ${esc(S.settings.shop_gstin)}</p>` : ''}</div><div><small class="muted">For</small><h3>${esc(x.customer)}</h3><p>${esc(x.phone)}</p><p class="muted">${new Date(x.created_at).toLocaleDateString('en-IN', { dateStyle: 'long' })}</p></div></div><br>
        ${table(['Item', '>Quantity', `>Price<br>${NO_GST}`, `>Amount<br>${NO_GST}`, '>GST', '>Total<br><small>with GST</small>'], [...x.items.map((i) => `<tr><td><div class="item">${thumb(prod(i.product_id))}${esc(i.product_name)}</div></td><td class="num">${num(i.quantity)} ${esc(i.unit)}</td><td class="num">${money(i.price)}</td><td class="num">${money(i.total)}</td><td class="num">${money(i.gst)}<br><small class="muted">${num(i.gst_rate)}%</small></td><td class="num">${money(r2(i.total + i.gst))}</td></tr>`), `<tr><td colspan="3"><b>Total</b></td><td class="num">${money(x.total)}</td><td class="num">${money(x.gst)}</td><td class="num"><b>${money(x.paid)}</b></td></tr>`])}${x.notes ? `<br><p>${esc(x.notes)}</p>` : ''}</div>`;
    }
    return head('Quotations', 'A quotation does not change stock until you mark it as sold.', '<button type="button" class="primary" data-act="quote">New quotation</button>')
      + (list.length ? table(['No.', 'Customer', 'Date', '>Items', '>Total with GST', 'Status', ''], list.map((x) => `<tr><td>${x.id}</td><td><b>${esc(x.customer)}</b><br><small class="muted">${esc(x.phone)}</small></td><td>${when(x.created_at)}</td><td class="num">${x.items.length}</td><td class="num">${money(x.paid)}</td><td><span class="badge ${x.status === 'sold' ? 'ok' : 'unset'}">${x.status === 'sold' ? '✓ Sold' : 'Open'}</span></td><td><a href="#/quotations/${x.id}">Open</a></td></tr>`))
        : empty('No quotations yet', 'Make one to give a customer prices in writing.'));
  },

  async reports() {
    const r = await api('GET', `/api/reports?${period()}`);
    const list = (rows) => table(['Name', '>Quantity', `>Sales<br>${NO_GST}`, '>Profit'], rows.map((x) => `<tr><td>${esc(x.name)}</td><td class="num">${num(x.quantity)}</td><td class="num">${money(x.total)}</td><td class="num">${profitText(x.profit)}</td></tr>`));
    const value = (k, c) => S.products.filter((p) => !c || p.category_id === c.id).reduce((s, p) => s + (p[k] ?? 0) * (p.quantity ?? 0), 0);
    const count = (st) => S.products.filter((p) => status(p) === st).length;
    return head('Reports', 'Profit = sale price minus cost price, both without GST.', `${dateBar()}<a class="btn" href="/api/export/stock.csv">Download stock for Excel</a>`)
      + `<div class="kpis">${kpi(`Sales ${NO_GST}`, money(r.total))}${kpi('GST collected', money(r.gst))}${kpi('Total with GST', money(r.paid))}${kpi('Profit', money(r.profit ?? (r.count ? null : 0)))}</div>${noCost(r)}
      ${r.count ? `<div class="two section"><section><h2>Sales by category</h2><br>${list(r.categories)}</section><section><h2>Best-selling items</h2><br>${list(r.products)}</section></div>
        <section class="section"><h2>GST collected by rate</h2><br>${table(['GST rate', '>Number of sales', `>Sales<br>${NO_GST}`, '>GST collected', '>Total with GST'], r.rates.map((x) => `<tr><td>${num(x.rate)}%</td><td class="num">${num(x.count)}</td><td class="num">${money(x.total)}</td><td class="num">${money(x.gst)}</td><td class="num">${money(x.paid)}</td></tr>`))}</section>` : `<div class="section">${empty('No sales in this period', 'Choose other dates to see sales.')}</div>`}
      <section class="section"><div class="row"><h2>Stock held now</h2><span class="muted">${count('low')} low, ${count('out')} out of stock</span></div>${table(['Category', '>Items', `>Value at cost price<br>${NO_GST}`, `>Value at sale price<br>${NO_GST}`], S.categories.map((c) => `<tr><td>${esc(c.name)}</td><td class="num">${S.products.filter((p) => p.category_id === c.id).length}</td><td class="num">${money(value('cost_price', c))}</td><td class="num">${money(value('price', c))}</td></tr>`).concat(`<tr><td><b>Total</b></td><td class="num"><b>${S.products.length}</b></td><td class="num"><b>${money(value('cost_price'))}</b></td><td class="num"><b>${money(value('price'))}</b></td></tr>`))}</section>`;
  },

  settings() {
    const s = S.settings;
    return head('Shop details', 'Shown in the sidebar and on printed quotations.')
      + `<form class="card" data-form="settings"><div class="grid"><label>Shop name<input name="shop_name" required value="${esc(s.shop_name)}"></label><label>Phone<input name="shop_phone" value="${esc(s.shop_phone)}"></label><label>GSTIN <small>(optional, printed on quotations)</small><input name="shop_gstin" maxlength="15" value="${esc(s.shop_gstin)}"></label><label>Address<input name="shop_address" value="${esc(s.shop_address)}"></label></div><div class="err"></div><div class="foot"><button class="primary">Save details</button></div></form>`;
  },
};

const tile = (kind, x, link, body) => `<div class="tile">${link}<div class="body">${body}</div><div class="acts"><label class="btn link">${x.photo ? 'Change photo' : 'Add photo'}<input type="file" accept="image/*" data-up="${kind}" data-id="${x.id}" aria-label="Photo for ${esc(x.name)}"></label>
  <button type="button" class="link" data-act="rename" data-kind="${kind}" data-id="${x.id}" aria-label="Edit ${esc(x.name)}">Edit</button>${x.is_other ? '' : `<button type="button" class="link danger" data-act="del" data-kind="${kind}" data-id="${x.id}" aria-label="Delete ${esc(x.name)}">Delete</button>`}</div></div>`;
function catTiles(edit) {
  return `<div class="tiles">${S.categories.map((c) => {
    const body = `<h3>${esc(c.name)}</h3><small class="muted">${plural(S.products.filter((p) => p.category_id === c.id).length, 'item')}, ${plural(typesOf(c.id).length, 'type')}</small>`;
    return edit ? tile('categories', c, `<a href="#/categories/${c.id}">${pic(c.photo, c.name)}</a>`, `<a href="#/categories/${c.id}">${body}</a>`)
      : `<div class="tile"><a href="#/stock" data-act="show" data-cat="${c.id}">${pic(c.photo, c.name)}<div class="body">${body}</div></a></div>`;
  }).join('')}</div>`;
}

function filtered() {
  const words = ui.search.toLowerCase().split(/\s+/).filter(Boolean);
  return S.products.filter((p) => {
    if (ui.cat && p.category_id !== Number(ui.cat)) return false;
    if (ui.type && !p.type_ids.includes(Number(ui.type))) return false;
    if (ui.status === 'todo' ? !todo(p) : ui.status && status(p) !== ui.status) return false;
    if (!words.length) return true;
    const hay = [p.label, p.code, p.size, p.notes, cat(p.category_id).name, S.suppliers.find((s) => s.id === p.supplier_id)?.name, ...p.type_ids.flatMap((t) => [type(t).name, type(t).examples])].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
function results() {
  if (!S.products.length) return empty('No items yet', 'Start with photos. You can fill in the details whenever you have them.', addPhotosBtn);
  const list = filtered(), n = ui.compare.size;
  return `<div class="row" style="justify-content:space-between;margin-bottom:8px;min-height:40px"><span class="muted">${plural(list.length, 'item')}</span>${n ? `<span class="row">${n} ticked <button type="button" data-act="compare" ${n < 2 ? 'disabled' : ''}>Compare</button><button type="button" class="link" data-act="clearcompare">Clear</button></span>` : '<small class="muted tick">Tick items to compare them</small>'}</div>`
    + (list.length ? table(['', 'Item', `>Cost price ₹<br>${NO_GST}`, `>Sale price ₹<br>${NO_GST}`, '>Customer pays<br><small>with GST</small>', '>Profit<br><small>per unit</small>', '>Quantity', 'Sell', '>Sold<br><small>so far</small>'], list.slice(0, ui.limit).map((p) => `<tr><td><input type="checkbox" data-cmp="${p.id}" ${ui.compare.has(p.id) ? 'checked' : ''} aria-label="Compare ${esc(p.label)}"></td><td>${itemCell(p)}</td>
      <td class="num" data-l="Cost price ₹ (without GST)"><input class="num" type="number" min="0" step="0.01" inputmode="decimal" data-k="cost_price-${p.id}" data-inline="cost_price" data-id="${p.id}" value="${p.cost_price ?? ''}" placeholder="Add" aria-label="Cost price of ${esc(p.label)}, without GST"></td>
      <td class="num" data-l="Sale price ₹ (without GST)"><input class="num" type="number" min="0" step="0.01" inputmode="decimal" data-k="price-${p.id}" data-inline="price" data-id="${p.id}" value="${p.price ?? ''}" placeholder="Add" aria-label="Sale price of ${esc(p.label)}, without GST"></td>
      <td class="num" data-l="Customer pays (with GST)">${p.price == null ? '–' : money(withGst(p.price, p.gst_rate))}<br><small class="muted">${num(p.gst_rate)}% GST</small></td><td class="num" data-l="Profit per unit">${p.price == null || p.cost_price == null ? '–' : profitText(r2(p.price - p.cost_price))}</td>
      <td class="num" data-l="Quantity (${esc(p.unit)})"><input class="num" type="number" min="0" step="0.01" inputmode="decimal" data-k="quantity-${p.id}" data-inline="quantity" data-id="${p.id}" value="${p.quantity ?? ''}" placeholder="Add" aria-label="Quantity of ${esc(p.label)}"><br>${badge(p)}</td><td class="sellcol"><form class="sell" data-form="sell" data-id="${p.id}"><input name="quantity" type="number" min="0.01" step="0.01" inputmode="decimal" data-k="sell-${p.id}" placeholder="Qty" aria-label="Quantity of ${esc(p.label)} to sell" ${p.quantity > 0 ? '' : 'disabled'}><button class="primary" ${p.quantity > 0 ? '' : 'disabled'}>Sell</button></form>${p.quantity > 0 && p.price != null ? `<button type="button" class="link small" data-act="sellat" data-id="${p.id}">Sell at another price</button>` : ''}</td><td class="num" data-l="Sold so far">${num(p.sold)}</td></tr>`), 'stock')
      + (list.length > ui.limit ? '<br><button type="button" data-act="more">Show more items</button>' : '')
      : empty('No items match', 'Try fewer words or clear the filters.', '<button type="button" data-act="show">Clear filters</button>'));
}

let drawing = 0;
async function draw({ top } = {}) {
  const turn = ++drawing, [page = '', id] = location.hash.replace(/^#\//, '').split('/');
  const html = await (pages[page] ?? pages[''])(id);
  if (turn !== drawing) return;
  // Keep what staff are typing when the screen refreshes underneath them.
  const at = document.activeElement?.dataset?.k, typed = top ? [] : [...main.querySelectorAll('input[data-k]')].filter((i) => i.value !== i.defaultValue).map((i) => [i.dataset.k, i.value]);
  main.innerHTML = html;
  for (const [k, v] of typed) { const i = $(`[data-k="${k}"]`, main); if (i) i.value = v; }
  if (at) $(`[data-k="${at}"]`, main)?.focus();
  const name = S.settings.shop_name; $('#shop').textContent = name;
  document.title = `${NAV.find(([k]) => k === page)?.[1] ?? 'Dashboard'} | ${name}`;
  $('#nav').innerHTML = NAV.map(([k, l]) => `<a href="#/${k}" ${k === page ? 'aria-current="page"' : ''}>${l}</a>`).join('');
  if (top) { scrollTo(0, 0); $('[aria-current]', $('#nav'))?.scrollIntoView({ block: 'nearest', inline: 'center' }); }
}
async function refresh() { S = await api('GET', '/api/state'); for (const id of ui.compare) if (!prod(id)) ui.compare.delete(id); await draw(); }
const drawResults = () => { $('#results').innerHTML = results(); };

// ---- dialogs ----
function open(html) { dialog.innerHTML = html; if (!dialog.open) dialog.showModal(); }
const foot = (label, extra = '') => `<div class="err"></div><div class="foot">${extra}<button type="button" data-act="close">Cancel</button><button class="primary">${label}</button></div>`;
function confirmBox(title, msg, label, fn) {
  open(`<form data-form="confirm"><h2>${esc(title)}</h2><p>${esc(msg)}</p><div class="err"></div><div class="foot"><button type="button" data-act="close">Keep it</button><button class="danger" style="margin:0">${esc(label)}</button></div></form>`);
  forms.confirm = async () => { await fn(); dialog.close(); await refresh(); };
}
const typeChecks = (catId, sel) => groups(catId).map(([g, ts]) => `<fieldset><legend>${esc(g)}</legend><div class="checks">${ts.map((t) => `<label><input type="checkbox" name="type_ids" value="${t.id}" ${sel.includes(t.id) ? 'checked' : ''}>${esc(t.name)}</label>`).join('')}</div></fieldset>`).join('') || '<p class="muted">This category has no types.</p>';
const sizeList = (catId) => typesOf(catId).filter((t) => /size/i.test(t.grp)).flatMap((t) => t.examples.split(',')).map((s) => s.trim()).filter(Boolean).map((s) => `<option value="${esc(s)}">`).join('');
function editItem(id) {
  const p = id ? prod(id) : { category_id: Number(ui.cat) || S.categories[0].id, type_ids: ui.type ? [Number(ui.type)] : [], photos: [], unit: 'piece', low_level: 5, gst_rate: 18 };
  const v = (k) => esc(p[k]);
  open(`<form data-form="item" data-calc="unit" data-id="${id ?? ''}"><h2>${id ? esc(p.label) : 'Add item'}</h2>
    ${id ? `<div class="shots">${p.photos.map((f) => `<div><img src="/photos/${esc(f.file)}" alt=""><button type="button" class="link danger" data-act="delphoto" data-id="${f.id}" data-item="${id}">Remove</button></div>`).join('')}<label class="btn">Add photo<input type="file" accept="image/*" multiple data-up="more" data-id="${id}"></label></div><br>` : ''}
    <div class="grid"><label>Name <small>(optional)</small><input name="name" value="${v('name')}"></label><label>Code <small>(optional)</small><input name="code" value="${v('code')}"></label>
    <label>Category<select name="category_id">${options(S.categories, p.category_id)}</select></label><label>Size <small>(optional)</small><input name="size" list="sizes" value="${v('size')}"><datalist id="sizes">${sizeList(p.category_id)}</datalist></label>
    <fieldset class="wide prices"><legend>Price per unit <small>(optional)</small></legend><div class="grid"><label>Cost price, ₹ <small>(what you pay, without GST)</small><input name="cost_price" type="number" min="0" step="0.01" value="${v('cost_price')}"></label>
    <label>GST rate<select name="gst_rate">${[...new Set([...GST_RATES, p.gst_rate])].sort((a, b) => a - b).map((g) => `<option value="${g}" ${g === p.gst_rate ? 'selected' : ''}>${g}%</option>`).join('')}</select></label>
    <label>Sale price, ₹ <small>(without GST)</small><input name="price" type="number" min="0" step="0.01" value="${v('price')}"></label>
    <label>Customer pays, ₹ <small>(with GST)</small><input data-gross type="number" min="0" step="0.01"></label></div><p class="sum" data-sum aria-live="polite"></p></fieldset>
    <label>Quantity <small>(optional)</small><input name="quantity" type="number" min="0" step="0.01" value="${v('quantity')}"></label>
    <label>Sold by<select name="unit">${[...new Set(['piece', 'box', 'sq ft', 'sq m', 'set', 'bag', p.unit])].map((u) => `<option ${u === p.unit ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select></label><label>Warn when stock reaches<input name="low_level" type="number" min="0" step="0.01" value="${v('low_level')}"></label>
    <label>Supplier <small>(optional)</small><select name="supplier_id">${options(S.suppliers, p.supplier_id, 'Not specified')}</select></label><label>Notes <small>(optional)</small><input name="notes" value="${v('notes')}"></label>
    <div class="wide" id="types">${typeChecks(p.category_id, p.type_ids)}</div></div>${foot('Save item', id ? `<button type="button" class="danger" data-act="delitem" data-id="${id}">Delete item</button>` : '')}</form>`);
  calc($('form', dialog));
}
function sellBox(p, qty) {
  open(`<form data-form="sellprice" data-calc="sale" data-id="${p.id}"><h2>Sell ${esc(p.label)}</h2><div class="grid"><label>Quantity (${num(p.quantity)} in stock)<input name="quantity" type="number" min="0.01" step="0.01" required value="${esc(qty)}"></label><label>Sale price per unit, ₹ <small>(without GST)</small><input name="price" type="number" min="0" step="0.01" required autofocus value="${p.price ?? ''}"></label><label>GST rate<input value="${num(p.gst_rate)}%" disabled></label><label>Customer pays per unit, ₹ <small>(with GST)</small><input data-gross type="number" min="0" step="0.01"></label></div><p class="sum" data-sum aria-live="polite"></p>${foot('Sell')}</form>`);
  calc($('form', dialog));
}
// Links the "without GST" and "with GST" boxes (type in either one) and spells out the result underneath.
function calc(form, from) {
  const p = prod(form.dataset.id), el = form.elements, sale = form.dataset.calc === 'sale', gross = $('[data-gross]', form), val = (i) => (i.value === '' ? null : Number(i.value));
  const rate = sale ? p.gst_rate : Number(el.gst_rate.value);
  if (from === gross) el.price.value = gross.value === '' ? '' : r2(gross.value / (1 + rate / 100));
  const price = val(el.price), cost = sale ? p.cost_price : val(el.cost_price), n = sale ? val(el.quantity) ?? 0 : 1;
  if (from !== gross) gross.value = price == null ? '' : withGst(price, rate);
  const amount = r2((price ?? 0) * n);
  $('[data-sum]', form).innerHTML = price == null ? 'Type either sale price box. The other one fills in by itself.'
    : `${money(amount)} + ${money(r2((amount * rate) / 100))} GST = <b>customer pays ${money(withGst(amount, rate))}</b><br>${cost == null ? 'Add a cost price to see the profit.' : `${amount < r2(cost * n) ? 'Below cost price:' : 'Your profit:'} ${profitText(r2(amount - r2(cost * n)))} <span class="muted">(GST is not counted as profit)</span>`}`;
}
const quoteLine = (i) => { const p = i && prod(i.product_id); return `<div class="grid" data-line style="grid-template-columns:minmax(0,3fr) 1fr 1.2fr auto;gap:8px;margin-bottom:8px"><input name="product" list="plist" required autocomplete="off" placeholder="Item name or code" aria-label="Item" value="${p ? esc(pick(p)) : ''}"><input name="quantity" type="number" min="0.01" step="0.01" required placeholder="Qty" aria-label="Quantity" value="${i?.quantity ?? ''}"><input name="price" type="number" min="0" step="0.01" required placeholder="Price ₹" aria-label="Price per unit without GST" value="${i?.price ?? ''}"><button type="button" class="link danger" data-act="delline" aria-label="Remove line">✕</button></div>`; };
const nameBox = (title, form, x, extra = '') => open(`<form data-form="${form}" ${x.attrs ?? ''}><h2>${esc(title)}</h2><div class="grid"><label class="wide">Name<input name="name" required autofocus value="${esc(x.name)}"></label>${extra}</div>${foot('Save')}</form>`);

// ---- actions ----
const acts = {
  close: () => dialog.close(),
  new: () => editItem(), edit: (d) => editItem(Number(d.id)),
  more: () => { ui.limit += 100; drawResults(); },
  show: (d) => { Object.assign(ui, { search: '', cat: d.cat ?? '', type: d.type ?? '', status: d.status ?? '', limit: 100 }); if (location.hash === '#/stock') return draw(); },
  clearcompare: () => { ui.compare.clear(); drawResults(); },
  compare() {
    const ps = [...ui.compare].map(prod), row = (l, f) => `<tr><th>${l}</th>${ps.map((p) => `<td>${f(p)}</td>`).join('')}</tr>`;
    open(`<div class="in"><h2>Compare items</h2><div class="table"><table><tbody>${row('Photo', (p) => (p.photos[0] ? `<img class="pic" style="min-width:140px" src="/photos/${esc(p.photos[0].file)}" alt="">` : 'No photo'))}${row('Item', (p) => `<b>${esc(p.label)}</b>`)}${row('Code', (p) => esc(p.code || '–'))}${row('Category', (p) => esc(cat(p.category_id).name))}${row('Types', (p) => esc(p.type_ids.map((t) => type(t).name).join(', ') || '–'))}${row('Size', (p) => esc(p.size || '–'))}${row('Cost price, without GST', (p) => money(p.cost_price))}${row('Sale price, without GST', (p) => money(p.price))}${row('Customer pays, with GST', (p) => `${p.price == null ? '–' : money(withGst(p.price, p.gst_rate))} (${num(p.gst_rate)}%)`)}${row('Profit per unit', (p) => (p.price == null || p.cost_price == null ? '–' : profitText(r2(p.price - p.cost_price))))}${row('Quantity', (p) => `${num(p.quantity)} ${esc(p.unit)}`)}${row('Status', badge)}${row('Sold so far', (p) => num(p.sold))}</tbody></table></div><div class="foot"><button type="button" class="primary" data-act="close">Done</button></div></div>`);
  },
  delitem: (d) => { const p = prod(d.id); confirmBox(`Delete ${p.label}?`, 'The item and its photos will be removed for good. Past sales stay in your history.', 'Delete item', () => api('DELETE', `/api/products/${p.id}`)); },
  async delphoto(d) { await api('DELETE', `/api/photos/${d.id}`); await refresh(); editPhotos(d.item); },
  newcat: () => nameBox('Add category', 'newcat', {}),
  newtype: (d) => nameBox('Add type', 'newtype', { attrs: `data-id="${d.id}"` }, `<label>Group<input name="grp" required list="grps" value="${esc(d.grp ?? groups(d.id)[0]?.[0] ?? 'Type')}"><datalist id="grps">${groups(d.id).map(([g]) => `<option value="${esc(g)}">`).join('')}</datalist></label><label>Examples <small>(optional)</small><input name="examples"></label>`),
  rename(d) {
    const x = d.kind === 'types' ? type(d.id) : cat(d.id);
    nameBox(`Edit ${x.name}`, 'rename', { name: x.name, attrs: `data-id="${x.id}" data-kind="${d.kind}"` }, d.kind === 'types' ? `<label>Group<input name="grp" required value="${esc(x.grp)}"></label><label>Examples <small>(optional)</small><input name="examples" value="${esc(x.examples)}"></label>` : '');
  },
  del(d) {
    const isType = d.kind === 'types', x = isType ? type(d.id) : cat(d.id), other = S.categories.find((c) => c.is_other).name;
    confirmBox(`Delete ${x.name}?`, isType ? 'Items of this type stay in stock but lose this label.' : `Its types and category photos will be removed. Items in it stay in stock and move to ${other}.`, 'Delete', () => api('DELETE', `/api/${d.kind}/${x.id}`));
  },
  undo: (d) => confirmBox('Cancel this sale?', 'The quantity goes back into stock.', 'Cancel sale', () => api('POST', `/api/sales/${d.id}/undo`)),
  supplier(d) {
    const s = S.suppliers.find((x) => x.id === Number(d.id)) ?? {};
    open(`<form data-form="supplier" data-id="${s.id ?? ''}"><h2>${s.id ? 'Edit supplier' : 'Add supplier'}</h2><div class="grid"><label>Name<input name="name" required value="${esc(s.name)}"></label><label>Phone<input name="phone" type="tel" value="${esc(s.phone)}"></label><label>Email<input name="email" type="email" value="${esc(s.email)}"></label><label>Address<input name="address" value="${esc(s.address)}"></label><label class="wide">Notes<input name="notes" value="${esc(s.notes)}"></label></div>${foot('Save supplier', s.id ? `<button type="button" class="danger" data-act="delsupplier" data-id="${s.id}">Delete</button>` : '')}</form>`);
  },
  delsupplier: (d) => confirmBox('Delete this supplier?', 'Items from this supplier stay in stock.', 'Delete', () => api('DELETE', `/api/suppliers/${d.id}`)),
  async quote(d) {
    if (!S.products.length) throw new Error('Add an item to stock before making a quotation.');
    const x = d.id ? (await api('GET', '/api/quotations')).find((q) => q.id === Number(d.id)) : { items: [null] };
    open(`<form data-form="quote" data-id="${x.id ?? ''}"><h2>${x.id ? 'Edit quotation' : 'New quotation'}</h2><div class="grid"><label>Customer<input name="customer" required value="${esc(x.customer)}"></label><label>Phone <small>(optional)</small><input name="phone" value="${esc(x.phone)}"></label></div><br><h3>Items</h3><p class="muted">Enter prices without GST. GST is added on the quotation at each item's own rate.</p><br><div id="lines">${x.items.map(quoteLine).join('')}</div><button type="button" data-act="addline">Add another item</button><br><br><label>Notes <small>(optional)</small><input name="notes" value="${esc(x.notes)}"></label>${foot('Save quotation')}${productList()}</form>`);
  },
  addline: () => { $('#lines').insertAdjacentHTML('beforeend', quoteLine()); $('#lines').lastElementChild.firstElementChild.focus(); },
  delline: (d, el) => { if ($('#lines').children.length > 1) el.closest('[data-line]').remove(); },
  delquote: (d) => confirmBox('Delete this quotation?', 'This cannot be undone.', 'Delete', async () => { await api('DELETE', `/api/quotations/${d.id}`); location.hash = '#/quotations'; }),
  sellat: (d) => sellBox(prod(d.id), $(`[data-k="sell-${d.id}"]`, main).value),
  sellquote: (d) => { open(`<form data-form="sellquote" data-id="${d.id}"><h2>Mark as sold?</h2><p>Every item on this quotation will be taken out of stock at the quoted price.</p>${foot('Mark as sold')}</form>`); },
  print: () => window.print(),
};

const forms = {
  async sell(f, form) {
    const p = prod(form.dataset.id);
    if (!f.quantity) throw new Error('Type how many you sold first.');
    if (p.price == null) return sellBox(p, f.quantity);
    await sellNow(p, { quantity: f.quantity }, () => form.reset());
  },
  async sellprice(f, form) { await sellNow(prod(form.dataset.id), f, () => { dialog.close(); const i = $(`[data-k="sell-${form.dataset.id}"]`, main); if (i) i.value = ''; }); },
  async item(f, form) {
    const id = form.dataset.id;
    f.type_ids = new FormData(form).getAll('type_ids').map(Number);
    // Leave quantity alone unless it was edited here, so a sale made meanwhile is not overwritten.
    if (id && form.elements.quantity.value === form.elements.quantity.defaultValue) delete f.quantity;
    await api(id ? 'PATCH' : 'POST', `/api/products${id ? `/${id}` : ''}`, f);
    dialog.close(); await refresh(); toast('Item saved');
  },
  async receive(f, form) {
    const p = picked(f.product) ?? bad('Pick an item from the list.');
    const r = await api('POST', `/api/products/${p.id}/stock`, f);
    form.reset(); await refresh(); toast(`${p.label}: ${num(r.left)} in stock now`);
  },
  async newcat(f) { const r = await api('POST', '/api/categories', f); dialog.close(); await refresh(); location.hash = `#/categories/${r.id}`; },
  async newtype(f, form) { await api('POST', '/api/types', { ...f, category_id: Number(form.dataset.id) }); dialog.close(); await refresh(); toast('Type added'); },
  async rename(f, form) { await api('PATCH', `/api/${form.dataset.kind}/${form.dataset.id}`, f); dialog.close(); await refresh(); toast('Saved'); },
  async supplier(f, form) { const id = form.dataset.id; await api(id ? 'PATCH' : 'POST', `/api/suppliers${id ? `/${id}` : ''}`, f); dialog.close(); await refresh(); toast('Supplier saved'); },
  async quote(f, form) {
    const items = [...form.querySelectorAll('[data-line]')].map((l) => { const v = (n) => $(`[name=${n}]`, l).value; return { product_id: (picked(v('product')) ?? bad(`Pick "${v('product')}" from the list.`)).id, quantity: v('quantity'), price: v('price') }; });
    const id = form.dataset.id, r = await api(id ? 'PATCH' : 'POST', `/api/quotations${id ? `/${id}` : ''}`, { customer: f.customer, phone: f.phone, notes: f.notes, items });
    dialog.close(); if (location.hash === `#/quotations/${r.id}`) await draw(); else location.hash = `#/quotations/${r.id}`;
  },
  async sellquote(f, form) { await api('POST', `/api/quotations/${form.dataset.id}/sell`); dialog.close(); await refresh(); toast('Sold. Stock has been updated.'); },
  async settings(f) { await api('PUT', '/api/settings', f); await refresh(); toast('Shop details saved'); },
};
const bad = (m) => { throw new Error(m); };
async function sellNow(p, body, done) {
  const r = await api('POST', '/api/sales', { product_id: p.id, ...body });
  done(); await refresh();
  toast(`Sold ${num(Number(body.quantity))} ${p.unit === "piece" ? "" : `${p.unit} `}of ${p.label}. Customer pays ${money(r.paid)} with GST. ${num(r.left)} left.`, { undo: async () => { await api('POST', `/api/sales/${r.id}/undo`); await refresh(); toast('Sale cancelled and stock put back'); } });
}

// Redraw only the photo strip so unsaved text in the item form is kept.
function editPhotos(id) {
  const old = $('.shots', dialog), box = document.createElement('div'); if (!old) return;
  box.innerHTML = prod(id).photos.map((f) => `<div><img src="/photos/${esc(f.file)}" alt=""><button type="button" class="link danger" data-act="delphoto" data-id="${f.id}" data-item="${id}">Remove</button></div>`).join('');
  old.replaceChildren(...box.children, $('label', old));
}
async function takePhotos(kind, id, files) {
  files = [...files].filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|hei[cf])$/i.test(f.name));
  if (!files.length) return;
  const failed = []; let done = 0;
  for (const f of files) {
    toast(`Adding photo ${done + failed.length + 1} of ${files.length}…`);
    try {
      const file = await upload(f);
      if (kind === 'products') await api('POST', '/api/products', { category_id: Number(ui.addCat) || undefined, type_ids: ui.addType ? [Number(ui.addType)] : [], photos: [file] });
      else if (kind === 'more') await api('POST', `/api/products/${id}/photos`, { file });
      else await api('PATCH', `/api/${kind}/${id}`, { photo: file });
      done++;
    } catch (e) { failed.push(e.message); }
  }
  await refresh(); if (kind === 'more') editPhotos(id);
  if (failed.length) toast(`${done} added, ${failed.length} not added. ${failed[0]}`, { bad: true }); else toast(`${plural(done, 'photo')} added`);
}

// ---- events ----
document.addEventListener('click', (e) => { const el = e.target.closest('[data-act]'); if (el) run(() => acts[el.dataset.act](el.dataset, el)); });
document.addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-form]'); if (!form) return;
  e.preventDefault();
  const btn = $('button:not([type=button])', form), err = $('.err', form);
  if (btn.disabled) return; btn.disabled = true; if (err) err.textContent = '';
  try { await forms[form.dataset.form](Object.fromEntries(new FormData(form)), form); } catch (x) { if (err) err.textContent = x.message; else toast(x.message, { bad: true }); } finally { btn.disabled = false; }
});
document.addEventListener('input', (e) => { if (e.target.dataset.f === 'search') { ui.search = e.target.value; ui.limit = 100; drawResults(); } const c = e.target.closest('[data-calc]'); if (c) calc(c, e.target); });
document.addEventListener('change', (e) => run(async () => {
  const el = e.target, d = el.dataset;
  if (d.up) { const files = [...el.files]; el.value = ''; return takePhotos(d.up, d.id, files); }
  if (d.f && d.f !== 'search') { ui[d.f] = el.value; if (d.f === 'cat') ui.type = ''; ui.limit = 100; return draw(); }
  if (d.add) { ui[d.add] = el.value; if (d.add === 'addCat') ui.addType = ''; return draw(); }
  if (d.date) { if (el.value) { ui[d.date] = el.value; return draw(); } return; }
  if (d.cmp) { ui.compare[el.checked ? 'add' : 'delete'](Number(d.cmp)); return drawResults(); }
  if (d.inline) {
    try { await api('PATCH', `/api/products/${d.id}`, { [d.inline]: el.value }); el.defaultValue = el.value; } catch (x) { el.value = el.defaultValue; throw x; }
    await refresh(); return toast(`${{ price: 'Sale price', cost_price: 'Cost price', quantity: 'Quantity' }[d.inline]} saved`);
  }
  // Only the chosen category's types are ever offered.
  if (el.name === 'category_id') { $('#types').innerHTML = typeChecks(el.value, []); $('#sizes').innerHTML = sizeList(el.value); }
  if (el.name === 'product' && el.closest('[data-line]')) { const p = picked(el.value), price = $('[name=price]', el.closest('[data-line]')); if (p?.price != null && !price.value) price.value = p.price; }
}));
for (const ev of ['dragover', 'dragleave', 'drop']) document.addEventListener(ev, (e) => {
  const z = e.target.closest?.('[data-drop]'); if (ev !== 'dragleave') e.preventDefault();
  if (!z) return; z.classList.toggle('over', ev === 'dragover');
  if (ev === 'drop') run(() => takePhotos('products', null, e.dataTransfer.files));
});
addEventListener('hashchange', () => run(() => draw({ top: true })));
run(async () => { try { S = await api('GET', '/api/state'); await draw({ top: true }); } catch (e) { main.innerHTML = empty('The portal could not load', e.message); } });

'use strict';
/* BD Films Admin. Services are async so localStorage can be swapped for
   Firestore (read/write) and Firebase Storage (uploadImage) without UI changes. */

const TZ = 'Asia/Dhaka';
const todayDhaka = (offsetDays = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(Date.now() + offsetDays * 864e5);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const storageService = {
  read(key, fallback) {
    try { return JSON.parse(localStorage.getItem('bdf_' + key)) ?? fallback; }
    catch { return fallback; }
  },
  write(key, value) {
    try { localStorage.setItem('bdf_' + key, JSON.stringify(value)); }
    catch { throw new Error('Browser storage is full or blocked. Delete some items and try again.'); }
  },
  /* DEMO ONLY: keeps a small compressed copy (max 640px JPEG) as a data URL.
     Replace with a Firebase Storage upload that returns the download URL. */
  uploadImage(file) {
    return new Promise((resolve, reject) => {
      const img = new Image(), src = URL.createObjectURL(file);
      img.onload = () => {
        const scale = Math.min(1, 640 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = img.width * scale; c.height = img.height * scale;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(src);
        resolve(c.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = () => { URL.revokeObjectURL(src); reject(new Error('That file is not a readable image.')); };
      img.src = src;
    });
  }
};

function collectionService(key) {
  const all = () => storageService.read(key, []);
  return {
    all,
    get: id => all().find(x => x.id === id),
    async save(data) {
      const list = all(), now = new Date().toISOString();
      const i = list.findIndex(x => x.id === data.id);
      const item = { ...list[i], ...data, id: data.id || uid(), updatedAt: now };
      item.createdAt ||= now;
      i < 0 ? list.unshift(item) : list[i] = item;
      storageService.write(key, list);
      return item;
    },
    async remove(id) { storageService.write(key, all().filter(x => x.id !== id)); }
  };
}
const bannerService = {
  ...collectionService('banners'),
  status(b) {
    if (!b.active) return 'inactive';
    if (b.type === 'popup' && todayDhaka() < b.startDate) return 'scheduled';
    if (b.type === 'popup' && todayDhaka() > b.expiryDate) return 'expired';
    return 'live';
  }
};
const updateService = {
  ...collectionService('updates'),
  async setPublished(id, published) {
    storageService.write('updates', this.all().map(u =>
      ({ ...u, published: u.id === id ? published : published ? false : u.published })));
  }
};

const demoImage = text => 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#3a0c12"/><text x="320" y="195" fill="#fff" font-family="sans-serif" font-size="42" text-anchor="middle">${text}</text></svg>`);

async function seedDemo() {
  if (storageService.read('seeded', false)) return;
  await bannerService.save({ type: 'facebook', title: 'Follow BD Films on Facebook', url: 'https://facebook.com/', imageUrl: demoImage('Follow us'), active: true });
  await bannerService.save({ type: 'popup', title: 'Weekend movie night', description: 'New titles are ready to stream.', imageUrl: demoImage('Movie night'), buttonText: 'Watch now', url: 'https://example.com/', startDate: todayDhaka(), expiryDate: todayDhaka(14), dailyLimit: 2, active: true });
  await bannerService.save({ type: 'popup', title: 'Holiday collection', description: 'Coming soon.', imageUrl: demoImage('Holiday'), buttonText: '', url: '', startDate: todayDhaka(3), expiryDate: todayDhaka(10), dailyLimit: 1, active: true });
  await updateService.save({ versionName: '1.0.0', versionCode: 1, apkUrl: 'https://example.com/bdfilms-demo.apk', apkFileName: '', title: 'First release (demo)', whatsNew: 'Initial version of BD Films.', forceUpdate: false, minVersionCode: 1, published: true });
  storageService.write('seeded', true);
}

/* ---------- UI helpers ---------- */
const $ = (s, root = document) => root.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const icons = () => window.lucide?.createIcons();
const limitText = n => n ? `${n} time${n > 1 ? 's' : ''} per day` : 'Unlimited';
const validUrl = v => { try { return ['http:', 'https:'].includes(new URL(v).protocol); } catch { return false; } };
const btn = (action, label, id = '', cls = '') => `<button type="button" class="btn ${cls}" data-action="${action}" data-id="${id}">${label}</button>`;
const field = (label, name, value = '', attrs = '', cls = '') => `<label class="${cls}">${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
const area = (label, name, value = '') => `<label class="full">${label}<textarea name="${name}" rows="4" maxlength="1000">${esc(value)}</textarea></label>`;
const check = (label, name, on) => `<label class="check full"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}>${label}</label>`;

function toast(message) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = message;
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 3500);
}
function ask(text) {
  const d = $('#confirm');
  $('#confirmText').textContent = text;
  d.returnValue = 'no'; d.showModal();
  return new Promise(res => d.addEventListener('close', () => res(d.returnValue === 'yes'), { once: true }));
}

/* ---------- views ---------- */
const titles = { dashboard: 'Dashboard', facebook: 'Facebook banners', popup: 'Popup banners', update: 'App update', history: 'Update history', settings: 'Settings' };
let route = 'dashboard', query = '', filter = 'all', editingUpdate = null;

function bannerRows(type) {
  const rows = bannerService.all().filter(b => b.type === type
    && (filter === 'all' || bannerService.status(b) === filter)
    && `${b.title} ${b.description || ''} ${b.url || ''}`.toLowerCase().includes(query));
  return rows.map(b => {
    const s = bannerService.status(b);
    const meta = type === 'popup' ? `${b.startDate} to ${b.expiryDate}, ${limitText(b.dailyLimit)}` : b.url;
    return `<article class="item"><img src="${esc(b.imageUrl)}" alt=""><div class="info">
      <h3>${esc(b.title)}</h3><span class="tag ${s}">${s}</span><span class="muted">${esc(meta)}</span>
      <div class="actions">${btn('preview', 'Preview', b.id)}${btn('edit', 'Edit', b.id)}${btn('toggle', b.active ? 'Deactivate' : 'Activate', b.id)}${btn('delete', 'Delete', b.id, 'danger')}</div></div></article>`;
  }).join('') || '<div class="empty">No banners match. Add one or clear the search and filter.</div>';
}

function historyRows() {
  const rows = updateService.all().filter(u =>
    (filter === 'all' || (filter === 'published') === u.published)
    && `${u.versionName} ${u.versionCode} ${u.title} ${u.whatsNew}`.toLowerCase().includes(query));
  return rows.map(u => `<article class="item"><div class="info">
    <h3>${esc(u.versionName)} (code ${u.versionCode}): ${esc(u.title)}</h3>
    <span class="tag ${u.published ? 'live' : ''}">${u.published ? 'published' : 'draft'}</span>${u.forceUpdate ? '<span class="tag scheduled">force update</span>' : ''}
    <span class="muted">Minimum code ${u.minVersionCode}, saved ${new Date(u.updatedAt).toLocaleString('en-GB', { timeZone: TZ })}</span>
    <div class="actions">${btn('previewUpdate', 'Preview', u.id)}${btn('editUpdate', 'Edit', u.id)}${btn('publish', u.published ? 'Unpublish' : 'Publish', u.id)}${btn('deleteUpdate', 'Delete', u.id, 'danger')}</div></div></article>`).join('')
    || '<div class="empty">No updates match.</div>';
}

const toolbar = (options, extra = '') => `<div class="toolbar"><input id="search" type="search" placeholder="Search" aria-label="Search">
  <select id="filter" aria-label="Filter by status">${options.map(o => `<option value="${o}">${o === 'all' ? 'All statuses' : o}</option>`).join('')}</select>${extra}</div>`;

const views = {
  dashboard() {
    const banners = bannerService.all(), live = t => banners.filter(b => b.type === t && bannerService.status(b) === 'live').length;
    const current = updateService.all().find(u => u.published);
    const stat = (n, label) => `<div class="stat"><b>${esc(n)}</b>${label}</div>`;
    return `<div class="stats">${stat(live('popup'), 'Live popup banners')}${stat(live('facebook'), 'Active Facebook banners')}${stat(banners.length, 'Total banners')}${stat(current?.versionName ?? 'None', 'Published app version')}</div>
      <div class="actions">${btn('addPopup', 'Add popup banner', '', 'primary')}${btn('addFacebook', 'Add Facebook banner')}<a class="btn" href="#update">Create app update</a></div>
      <p class="muted" style="margin-top:20px">Today in Dhaka: ${todayDhaka()}</p>`;
  },
  facebook: () => toolbar(['all', 'live', 'inactive'], btn('addFacebook', 'Add banner', '', 'primary')) + '<div id="list"></div>',
  popup: () => toolbar(['all', 'live', 'scheduled', 'expired', 'inactive'], btn('addPopup', 'Add banner', '', 'primary')) + '<div id="list"></div>',
  history: () => toolbar(['all', 'published', 'draft']) + '<div id="list"></div>',
  update() {
    const u = updateService.get(editingUpdate) || {};
    return `<form id="updateForm" class="panel fields" novalidate>
      ${field('Version name', 'versionName', u.versionName, 'placeholder="1.1.0"')}
      ${field('Version code', 'versionCode', u.versionCode, 'type="number" min="1"')}
      <label class="full">APK file<input type="file" name="apk" accept=".apk"><small id="apkInfo">${u.apkFileName ? 'Selected earlier: ' + esc(u.apkFileName) + '. ' : ''}The file is not uploaded. Only its name and size are recorded, so host it yourself and enter the URL below.</small></label>
      ${field('APK download URL', 'apkUrl', u.apkUrl, 'type="url" placeholder="https://"', 'full')}
      ${field('Update title', 'title', u.title, 'maxlength="80"', 'full')}
      ${area('What’s new', 'whatsNew', u.whatsNew)}
      ${field('Minimum supported version code', 'minVersionCode', u.minVersionCode ?? 1, 'type="number" min="1"')}
      ${check('Force update', 'forceUpdate', u.forceUpdate)}
      <p class="error full" role="alert"></p>
      <div class="actions full"><button class="btn" name="intent" value="draft">Save as draft</button><button class="btn primary" name="intent" value="publish">Publish</button>${btn('previewForm', 'Preview')}${btn('newUpdate', 'Clear form')}</div></form>`;
  },
  settings() {
    const p = storageService.read('prefs', {});
    return `<form id="settingsForm" class="panel fields">${field('Admin name', 'adminName', p.adminName, 'maxlength="40"')}
      ${field('Daily reset timezone', 'tz', TZ, 'disabled')}${check('Compact layout', 'compact', p.compact)}
      <div class="actions full"><button class="btn primary">Save settings</button></div></form>
      <div class="panel" style="margin-top:16px"><h3>Data</h3><p class="muted">Export a JSON copy of your configuration, or restore the demo data.</p>
      <div class="actions" style="margin-top:10px">${btn('export', 'Export JSON')}${btn('reset', 'Reset demo data', '', 'danger')}</div></div>`;
  }
};

const renderList = () => {
  const list = $('#list');
  if (list) list.innerHTML = route === 'history' ? historyRows() : bannerRows(route);
};
function render() {
  const p = storageService.read('prefs', {});
  document.body.classList.toggle('compact', !!p.compact);
  $('#adminName').textContent = p.adminName || '';
  $('#heading').textContent = titles[route];
  $('#view').innerHTML = views[route]();
  if ($('#search')) { $('#search').value = query; $('#filter').value = filter; }
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.hash === '#' + route));
  renderList(); icons();
}
function setMenu(open) {
  document.body.classList.toggle('nav', open);
  $('#menuBtn').setAttribute('aria-expanded', open);
}
function navigate() {
  const next = location.hash.slice(1);
  route = titles[next] ? next : 'dashboard';
  if (route !== 'update') editingUpdate = null;
  query = ''; filter = 'all'; setMenu(false); render();
}

/* ---------- banner form and previews ---------- */
function openBanner(type, b = {}) {
  const popup = type === 'popup', m = $('#modal');
  let image = b.imageUrl || '', loading = false;
  m.innerHTML = `<h2>${b.id ? 'Edit' : 'Add'} ${popup ? 'popup' : 'Facebook'} banner</h2><form class="fields" novalidate>
    ${field('Title', 'title', b.title, 'maxlength="80"', 'full')}
    ${popup ? area('Description', 'description', b.description) : ''}
    <label class="full">Image<input type="file" name="image" accept="image/*"><small>Demo mode keeps a compressed preview copy in this browser.</small></label>
    <img class="full" id="thumb" alt="Selected image" src="${esc(image)}" ${image ? '' : 'hidden'} style="max-height:180px">
    ${field(popup ? 'Destination URL (optional)' : 'Facebook URL', 'url', b.url, 'type="url" placeholder="https://"', 'full')}
    ${popup ? field('Button text (optional)', 'buttonText', b.buttonText, 'maxlength="30"') +
      `<label>Daily display limit<select name="dailyLimit">${[1, 2, 3, 4, 5, 0].map(n => `<option value="${n}" ${n === (b.dailyLimit ?? 1) ? 'selected' : ''}>${limitText(n)}</option>`).join('')}</select></label>` +
      field('Start date', 'startDate', b.startDate || todayDhaka(), 'type="date"') +
      field('Expiry date', 'expiryDate', b.expiryDate || todayDhaka(7), 'type="date"') : ''}
    ${check('Active', 'active', b.active ?? true)}
    <p class="error full" role="alert"></p>
    <div class="actions full"><button class="btn primary">Save banner</button>${btn('close', 'Cancel')}</div></form>`;
  const form = $('form', m);
  form.image.onchange = async () => {
    const file = form.image.files[0];
    if (!file) return;
    loading = true;
    try { image = await storageService.uploadImage(file); $('#thumb').src = image; $('#thumb').hidden = false; $('.error', m).textContent = ''; }
    catch (e) { $('.error', m).textContent = e.message; }
    loading = false;
  };
  form.onsubmit = async e => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(form));
    delete d.image;
    for (const k of Object.keys(d)) d[k] = d[k].trim();
    const host = validUrl(d.url) ? new URL(d.url).hostname : '';
    const error =
      !d.title ? 'Enter a title.' :
      loading ? 'The image is still processing. Try again in a moment.' :
      !image ? 'Choose an image.' :
      !popup && !/(^|\.)(facebook\.com|fb\.com|fb\.watch)$/.test(host) ? 'Enter a valid Facebook link starting with https://' :
      d.url && !host ? 'Destination URL must start with http:// or https://' :
      popup && d.buttonText && !d.url ? 'Add a destination URL for the button.' :
      popup && (!d.startDate || !d.expiryDate) ? 'Choose both dates.' :
      popup && d.expiryDate < d.startDate ? 'Expiry date cannot be before the start date.' : '';
    if (error) { $('.error', m).textContent = error; return; }
    if (popup) d.dailyLimit = Number(d.dailyLimit);
    try {
      await bannerService.save({ ...d, id: b.id, type, imageUrl: image, active: form.active.checked });
      m.close(); render(); toast('Banner saved');
    } catch (err) { $('.error', m).textContent = err.message; }
  };
  m.showModal();
}

function showPreview(html) {
  const m = $('#modal');
  m.innerHTML = `<div class="phone"><div class="card">${html}</div></div><div class="actions">${btn('close', 'Close preview')}</div>`;
  m.showModal();
}
const bannerPreview = b => `<img src="${esc(b.imageUrl)}" alt=""><h3>${esc(b.title)}</h3><p>${esc(b.description)}</p>` +
  (validUrl(b.url) ? `<a href="${esc(b.url)}" target="_blank" rel="noopener">${esc(b.buttonText || 'Open link')}</a>` : '');
const updatePreview = u => `<h3>${esc(u.title || 'Update title')}</h3><p>Version ${esc(u.versionName)}</p><p>${esc(u.whatsNew)}</p>` +
  `<p class="muted">${u.forceUpdate ? 'This update is required.' : 'You can update later.'}</p>` +
  (validUrl(u.apkUrl) ? `<a href="${esc(u.apkUrl)}" target="_blank" rel="noopener">Update now</a>` : '');

function formData(form) {
  const d = Object.fromEntries(new FormData(form));
  delete d.apk; delete d.intent;
  for (const k of Object.keys(d)) d[k] = d[k].trim();
  d.versionCode = Number(d.versionCode);
  d.minVersionCode = Number(d.minVersionCode);
  d.forceUpdate = form.forceUpdate.checked;
  const file = form.apk.files[0];
  if (file) { d.apkFileName = file.name; d.apkSize = file.size; }
  return d;
}

async function confirmPublish(u) {
  const live = updateService.all().find(x => x.published && x.id !== u.id);
  const warning = live && u.versionCode < live.versionCode ? ' Its version code is LOWER than the published one.' : '';
  return ask(`Publish version ${u.versionName}? It replaces any published version in this demo.${warning}`);
}

async function submitUpdate(form, publish) {
  const d = formData(form);
  const error =
    !d.versionName || !d.title || !d.whatsNew ? 'Enter the version name, title and what’s new.' :
    !Number.isInteger(d.versionCode) || d.versionCode < 1 ? 'Version code must be a whole number, 1 or higher.' :
    updateService.all().some(u => u.id !== editingUpdate && u.versionCode === d.versionCode) ? 'That version code already exists.' :
    !Number.isInteger(d.minVersionCode) || d.minVersionCode < 1 || d.minVersionCode > d.versionCode ? 'Minimum version code must be between 1 and the version code.' :
    (publish || d.apkUrl) && !validUrl(d.apkUrl) ? 'Enter a valid APK download URL.' :
    d.apkFileName && !/\.apk$/i.test(d.apkFileName) ? 'Choose a file ending in .apk.' : '';
  if (error) { $('.error', form).textContent = error; return; }
  if (publish && !await confirmPublish({ ...d, id: editingUpdate })) return;
  const saved = await updateService.save({ ...d, id: editingUpdate, published: false });
  if (publish) await updateService.setPublished(saved.id, true);
  editingUpdate = null;
  location.hash = 'history';
  toast(publish ? 'Update published (local demo)' : 'Draft saved');
}

/* ---------- actions ---------- */
const actions = {
  addPopup: () => openBanner('popup'),
  addFacebook: () => openBanner('facebook'),
  close: () => $('#modal').close(),
  edit: id => { const b = bannerService.get(id); openBanner(b.type, b); },
  preview: id => showPreview(bannerPreview(bannerService.get(id))),
  async toggle(id) {
    const b = bannerService.get(id);
    await bannerService.save({ id, active: !b.active }); renderList(); toast(b.active ? 'Banner deactivated' : 'Banner activated');
  },
  async delete(id) {
    if (!await ask('Delete this banner? This cannot be undone.')) return;
    await bannerService.remove(id); renderList(); toast('Banner deleted');
  },
  previewUpdate: id => showPreview(updatePreview(updateService.get(id))),
  previewForm: () => showPreview(updatePreview(formData($('#updateForm')))),
  newUpdate: () => { editingUpdate = null; render(); },
  editUpdate: id => { editingUpdate = id; location.hash = 'update'; },
  async publish(id) {
    const u = updateService.get(id);
    if (!u.published && !validUrl(u.apkUrl)) return toast('Add an APK download URL before publishing');
    if (u.published ? !await ask('Unpublish this version?') : !await confirmPublish(u)) return;
    await updateService.setPublished(id, !u.published); renderList(); toast(u.published ? 'Update unpublished' : 'Update published (local demo)');
  },
  async deleteUpdate(id) {
    if (!await ask('Delete this update record? This cannot be undone.')) return;
    await updateService.remove(id);
    if (editingUpdate === id) editingUpdate = null;
    renderList(); toast('Update deleted');
  },
  export() {
    const data = { banners: bannerService.all(), updates: updateService.all(), prefs: storageService.read('prefs', {}), timezone: TZ };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    a.download = `bdfilms-config-${todayDhaka()}.json`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Configuration exported');
  },
  async reset() {
    if (!await ask('Replace all banners, updates and settings with demo data?')) return;
    ['banners', 'updates', 'prefs', 'seeded'].forEach(k => localStorage.removeItem('bdf_' + k));
    editingUpdate = null;
    await seedDemo(); render(); toast('Demo data restored');
  }
};

const fail = e => toast(e.message || 'Something went wrong');
document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (el) Promise.resolve(actions[el.dataset.action](el.dataset.id)).catch(fail);
});
document.addEventListener('input', e => {
  if (e.target.id === 'search') { query = e.target.value.trim().toLowerCase(); renderList(); }
  if (e.target.id === 'filter') { filter = e.target.value; renderList(); }
});
document.addEventListener('submit', e => {
  if (e.target.id === 'updateForm') {
    e.preventDefault();
    submitUpdate(e.target, e.submitter?.value === 'publish').catch(fail);
  }
  if (e.target.id === 'settingsForm') {
    e.preventDefault();
    try {
      storageService.write('prefs', { adminName: e.target.adminName.value.trim(), compact: e.target.compact.checked });
      render(); toast('Settings saved');
    } catch (err) { fail(err); }
  }
});
$('#menuBtn').onclick = () => setMenu(!document.body.classList.contains('nav'));
$('#backdrop').onclick = () => setMenu(false);
document.addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });
window.addEventListener('hashchange', navigate);
seedDemo().catch(fail).finally(navigate);

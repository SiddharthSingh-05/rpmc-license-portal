// app.js - everything the browser does.
//  1. Login (company or RPMC admin)
//  2. Dashboard pages: Overview, Licenses, Movement history, Contacts
//  3. Support chat: floating chat bubble + Support page
//  4. RPMC admin: all companies + every company's queries
// Node version: talks to server.js through /api/... .
// One-file demo version: window.EMBEDDED_API answers the same calls inside the browser.
{
  const $ = (id) => document.getElementById(id);

  // ================= Helpers =================
  // Make text safe before putting it in HTML (data is never run as code)
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtDate = (d) => {                       // '2026-04-02' -> '02 Apr 2026'
    if (!d) return '';
    const [y, m, day] = String(d).slice(0, 10).split('-');
    return `${day} ${MONTHS[Number(m) - 1]} ${y}`;
  };
  const fmtTime = (d) => {                       // '2026-12-08 10:15:00' -> '08 Dec, 10:15'
    if (!d) return '';
    const s = String(d).replace('T', ' ');
    return `${s.slice(8, 10)} ${MONTHS[Number(s.slice(5, 7)) - 1]}, ${s.slice(11, 16)}`;
  };
  const num = (n) => (Number.isInteger(n) ? String(n) : Number(n).toFixed(1));
  const dash = '<span class="dash">-</span>';
  const show = (v) => (v == null || v === '' ? dash : esc(v));
  const badge = (s) => `<span class="badge ${s === 'Active' ? 'ok' : 'off'}">${esc(s || '-')}</span>`;
  const tkBadge = (s) => `<span class="badge q-${esc(String(s).toLowerCase())}">${esc(s)}</span>`;
  const qCount = (list) => ({ total: list.length, open: list.filter((t) => t.Status === 'Open').length, closed: list.filter((t) => t.Status === 'Closed').length, hold: list.filter((t) => t.Status === 'Hold').length });
  const qid = (t) => t.Query_ID || '#' + t.Ticket_ID;
  const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
  };

  const icon = (name) => `<svg class="ic"><use href="#i-${name}"/></svg>`;

  // Small pop-up notice at the bottom of the screen
  function toast(text) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = '<svg><use href="#i-check"/></svg>' + esc(text);
    $('toasts').appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }

  // Show / hide password
  document.querySelectorAll('[data-eye]').forEach((b) => b.addEventListener('click', () => {
    const inp = $(b.dataset.eye), show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    if (show) inp.dataset.shown = '1'; else delete inp.dataset.shown;
    b.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  }));

  // Back to top button
  window.addEventListener('scroll', () => $('toTop').classList.toggle('show', window.scrollY > 500), { passive: true });
  $('toTop').addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

  // Cards fade in when they come into view
  const seen = 'IntersectionObserver' in window ? new IntersectionObserver((list) => list.forEach((en) => {
    if (en.isIntersecting) { en.target.classList.add('in'); seen.unobserve(en.target); }
  }), { threshold: 0.15 }) : null;
  document.querySelectorAll('.reveal').forEach((el) => (seen ? seen.observe(el) : el.classList.add('in')));

  // Logo: if images/rpmc-logo.png is missing, show the text logo
  document.querySelectorAll('.rpmc-logo').forEach((img) => {
    const fail = () => img.parentElement.classList.add('no-logo');
    if (img.complete && img.naturalWidth === 0) fail();
    img.addEventListener('error', fail);
  });
  // Test login hints (only in the one-file demo)
  if (window.DEMO_NOTES) document.querySelectorAll('[data-demo]').forEach((el) => { el.textContent = window.DEMO_NOTES[el.dataset.demo] || ''; });

  // ================= Login: menu "Login" opens Admin / Client, each in a popup =================
  const loginPop = $('loginPop'), loginToggle = $('loginToggle');
  function closeLoginPop() { loginPop.classList.add('hidden'); loginToggle.setAttribute('aria-expanded', 'false'); }
  function openLoginPop() {
    const r = loginToggle.getBoundingClientRect();
    loginPop.style.top = (r.bottom + 6) + 'px';
    loginPop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 200)) + 'px';
    popOpenedAt = Date.now();
    loginPop.classList.remove('hidden'); loginToggle.setAttribute('aria-expanded', 'true');
    loginPop.querySelector('button').focus();
  }
  loginToggle.addEventListener('click', (e) => { e.stopPropagation(); loginPop.classList.contains('hidden') ? openLoginPop() : closeLoginPop(); });
  document.addEventListener('click', (e) => { if (!e.target.closest('.login-menu')) closeLoginPop(); });
  let popOpenedAt = 0;
  window.addEventListener('scroll', () => { if (Date.now() - popOpenedAt > 400) closeLoginPop(); }, { passive: true });
  window.addEventListener('resize', closeLoginPop);
  function openLogin(who) {
    if (user) return;
    closeLoginPop();
    ['admin', 'client'].forEach((w) => { $(w === 'admin' ? 'adminForm' : 'clientForm').classList.remove('hidden'); $(w === 'admin' ? 'adminForgot' : 'clientForgot').classList.add('hidden'); });
    $('adminPart').classList.toggle('hidden', who !== 'admin');
    $('clientPart').classList.toggle('hidden', who !== 'client');
    $('loginModal').classList.remove('hidden'); $('loginModal').setAttribute('aria-hidden', 'false');
    document.body.classList.add('no-scroll');
    $(who === 'admin' ? 'aUser' : 'cUser').focus();
  }
  function closeLogin() {
    $('loginModal').classList.add('hidden'); $('loginModal').setAttribute('aria-hidden', 'true');
    document.body.classList.remove('no-scroll');
    if (/^#(admin|client)-login$/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search + '#home');
  }
  loginPop.addEventListener('click', (e) => { const b = e.target.closest('[data-login]'); if (b) openLogin(b.dataset.login); });
  $('loginModal').addEventListener('click', (e) => { if (e.target.closest('[data-login-close]')) { closeLogin(); loginToggle.focus(); } });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!loginPop.classList.contains('hidden')) { closeLoginPop(); loginToggle.focus(); }
    else if (!$('loginModal').classList.contains('hidden')) { closeLogin(); loginToggle.focus(); }
  });
  // Old links such as #admin-login / #client-login still open the right popup
  function openPublic() {
    if (user) return;
    const h = location.hash.slice(1);
    if (h === 'client-login' || h === 'admin-login') openLogin(h === 'admin-login' ? 'admin' : 'client');
  }
  window.addEventListener('hashchange', openPublic);


  // ================= Talking to the server =================
  let token = null, user = null;
  async function api(method, url, body) {
    if (window.EMBEDDED_API) return window.EMBEDDED_API(method, url, body, token);
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && token) { logout(); throw new Error('Your session ended. Please sign in again.'); }
    if (!res.ok) throw new Error(data.error || 'Something went wrong.');
    return data;
  }

  // ================= Columns (every column from the Excel) =================
  const LIC_COLS = [
    ['Oracle_UID', 'Oracle UID', (r) => `<span class="uid">${esc(r.Oracle_UID)}</span>`],
    ['License_No', 'License number'], ['Current_Status', 'Status', (r) => badge(r.Current_Status)],
    ['Current_Holder_Name', 'Current user', (r) => `<b>${show(r.Current_Holder_Name)}</b>`],
    ['Holder_Email', 'User email'], ['Holder_Phone', 'User phone'],
    ['Product', 'Product'], ['Product_Column', 'Product (as in sheet)'], ['Usage_Product', 'Usage product (from description)'], ['Product_Version', 'Product version'], ['Server_ID', 'Server ID (SID)'],
    ['DB_Type', 'Database type'], ['DB_Version', 'Database version'], ['WLS_Version', 'WebLogic Server (WLS) version'],
    ['User_Type', 'User type', (r) => (r.User_Type ? esc(r.User_Type) : '<span class="badge warn">missing</span>')],
    ['Counted_As', 'Counted as', (r) => num(r.Counted_As), 'num'],
    ['Location_Site', 'Location / site'],
    ['First_Installed', 'First installed', (r) => show(fmtDate(r.First_Installed))],
    ['Last_Updated', 'Last updated', (r) => show(fmtDate(r.Last_Updated))],
  ];
  const HIST_COLS = [
    ['Request_ID', "Request ID"],
    ['Oracle_UID', 'Oracle UID', (r) => `<span class="uid">${esc(r.Oracle_UID)}</span>`], ['Server_ID', 'Server ID (SID)'],
    ['Description', 'Description'], ['Region', 'Region'], ['FY', 'Financial year'], ['Month', 'Month'], ['Activity_Type', 'License type'],
    ['From_User', 'Old user'], ['To_User_Name', 'New user', (r) => `<b>${show(r.To_User_Name)}</b>`],
    ['Status', 'License status', (r) => badge(r.Status)],
    ['Contact_Person', 'Contact person'], ['Contact_No', 'Contact number'], ['Contact_Email', 'Email ID'],
    ['Product', 'Product'], ['Product_Version', 'Product version'], ['DB_Type', 'Database type'], ['DB_Version', 'Database version'], ['WLS_Version', 'WebLogic Server (WLS) version'],
    ['User_Type', 'User type'], ['Counted_As', 'Counted as', (r) => num(r.Counted_As), 'num'], ['License_Count', 'License count', null, 'num'],
    ['Date_Opened', 'Date opened', (r) => show(fmtDate(r.Date_Opened))], ['Date_Closed', 'Date closed', (r) => show(fmtDate(r.Date_Closed))],
    ['License_User_Name', 'License user name'], ['User_Contact_No', 'User contact number'], ['User_Email', 'User email ID'],
    ['Work_Status', 'Work status'], ['Notes', 'Notes', null, 'notes'],
  ];

  function drawTable(table, cols, rows, emptyText) {
    const head = '<thead><tr>' + cols.map((c) => `<th>${esc(c[1])}</th>`).join('') + '</tr></thead>';
    const body = rows.length
      ? rows.map((r, i) => `<tr tabindex="0" data-i="${i}" class="${(r.Status || r.Current_Status) === 'Inactive' ? 'old' : ''}">` +
          cols.map((c) => `<td class="${c[3] || ''}">${c[2] ? c[2](r) : show(r[c[0]])}</td>`).join('') + '</tr>').join('')
      : `<tr><td class="empty" colspan="${cols.length}">${esc(emptyText)}</td></tr>`;
    table.innerHTML = head + '<tbody>' + body + '</tbody>';
  }
  const matches = (row, q) => !q || Object.values(row).join(' ').toLowerCase().includes(q);
  function bars(el, pairs) {
    const max = Math.max(1, ...pairs.map((p) => p[1]));
    el.innerHTML = pairs.length
      ? pairs.map(([n, v]) => `<div class="bar-row"><span class="name" title="${esc(n)}">${esc(n)}</span>
          <div class="bar-track"><div class="bar-fill" style="width:${(v / max) * 100}%"></div></div><span class="num">${num(v)}</span></div>`).join('')
      : '<p class="muted small">No data yet.</p>';
  }
  const groupCount = (rows, key) => {
    const m = new Map();
    rows.forEach((r) => m.set(r[key] || 'Not given', (m.get(r[key] || 'Not given') || 0) + 1));
    return [...m.entries()];
  };
  // Totals use the User Type rule: 01:01 = 1, 01:02 = 0.5
  function totals(d) {
    const L = d.licenses;
    return {
      total: L.reduce((s, l) => s + (l.Counted_As || 0), 0),
      active: L.filter((l) => l.Current_Status === 'Active').reduce((s, l) => s + (l.Counted_As || 0), 0),
      uids: L.length,
      missing: L.filter((l) => !l.User_Type).length,
      oldMoves: d.history.filter((h) => h.Status === 'Inactive').length,
      contacts: d.contacts.length,
    };
  }

  // ================= Drawer =================
  const fieldsHTML = (row, cols) => '<dl class="fields">' + cols.map((c) => `<dt>${esc(c[1])}</dt><dd>${c[2] ? c[2](row) : show(row[c[0]])}</dd>`).join('') + '</dl>';
  function openDrawer(title, html) {
    $('drawerTitle').textContent = title;
    $('drawerBody').innerHTML = html;
    $('drawer').classList.remove('hidden');
    $('drawer').querySelector('[data-close].btn').focus();
  }
  const closeDrawer = () => $('drawer').classList.add('hidden');
  $('drawer').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeDrawer(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeDrawer(); } });

  // ================= Company dashboard =================
  let data = null, companies = [], allData = {}, licRows = [], histRows = [];

  function renderCompany() {
    const L = data.licenses, H = data.history;
    const t = totals(data);
    $('kpis').innerHTML = [
      ['main', num(t.total), 'Total licenses', '', 'key'],
      ['ok', num(t.active), 'Active licenses', 'In use today', 'check'],
      ['', t.uids, 'Oracle UIDs', 'License IDs on record', 'grid'],
      [t.missing ? 'warn' : '', t.missing, 'User type missing', t.missing ? 'Not counted yet' : 'All set', 'clock'],
      ['', t.oldMoves, 'Old assignments', 'Licenses moved to a new user', 'swap'],
      ['', t.contacts, 'Contact persons', 'IT support and P6 users', 'people'],
    ].map(([c, v, l, s, i]) => `<div class="kpi ${c}">${icon(i)}<div class="v">${v}</div><div class="l">${l}</div><div class="s">${s}</div></div>`).join('');
    drawTicketSummary();
    $('alertBox').innerHTML = t.missing
      ? `<div class="alert"><b>${t.missing} license${t.missing > 1 ? 's have' : ' has'} no user type</b>, so ${t.missing > 1 ? 'they are' : 'it is'} not counted in the total: ${L.filter((l) => !l.User_Type).map((l) => esc(l.Oracle_UID)).join(', ')}</div>` : '';
    drawProductCard($('licByProduct'), L, 'Product_Column', ['PPM', 'EPPM', 'EPPM+PPM'], true);
    drawProductCard($('useByProduct'), L, 'Usage_Product', ['PPM', 'EPPM', 'EPPM+PPM'], false);
    bars($('byFY'), groupCount(H, 'FY').sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
    bars($('byType'), groupCount(H, 'Activity_Type').sort((a, b) => b[1] - a[1]));
    $('recentMoves').innerHTML = H.filter((h) => h.To_User_Name).slice(0, 6).map((h) => `<li><span class="muted">${esc(fmtDate(h.Date_Opened) || h.FY || '')}</span>
      <span><span class="uid">${esc(h.Oracle_UID)}</span> &nbsp;${h.From_User ? esc(h.From_User) : '<span class="muted">New</span>'}<span class="arrow">&rarr;</span><b>${esc(h.To_User_Name)}</b></span>${badge(h.Status)}</li>`).join('') || '<li class="muted">No moves yet.</li>';
    $('licProduct').innerHTML = '<option value="">All products</option>' + [...new Set(L.map((l) => l.Product).filter(Boolean))].map((p) => `<option>${esc(p)}</option>`).join('');
    $('histFY').innerHTML = '<option value="">All years</option>' + [...new Set(H.map((h) => h.FY).filter(Boolean))].sort().map((p) => `<option>${esc(p)}</option>`).join('');
    drawLicenses(); drawHistory(); drawContacts();
  }
  // Product cards: one row per product, counting Oracle UIDs (licenses) of this company
  const PROD_LABEL = { PPM: 'PPM', EPPM: 'EPPM', 'EPPM+PPM': 'PPM + EPPM' };
  function drawProductCard(el, L, field, keys, showAll) {
    const n = (k) => L.filter((l) => String(l[field] || '').toUpperCase().replace(/\s/g, '') === k).length;
    const rows = keys.map((k) => [k, n(k)]).filter(([k, v]) => showAll || v || k !== 'EPPM+PPM');
    const max = Math.max(1, ...rows.map((r) => r[1]));
    el.innerHTML = '<div class="prod-rows">' + rows.map(([k, v]) => `<div class="prod-row p-${k.replace('+', '-').toLowerCase()}">
        <span class="prod-name">${PROD_LABEL[k]}</span><div class="bar-track"><div class="bar-fill" style="width:${(v / max) * 100}%"></div></div><span class="prod-num">${v || '–'}</span></div>`).join('') + '</div>' +
      `<p class="muted small prod-foot">${L.length} license${L.length === 1 ? '' : 's'} (Oracle UIDs)</p>`;
  }
  function drawTicketSummary() {
    if (!$('tkSummary')) return;
    const mine = data ? tickets.filter((t) => t.Company_ID === data.company.Company_ID) : [];
    const n = (s) => mine.filter((t) => t.Status === s).length;
    const rows = [['Open', n('Open'), 'warn'], ['Closed', n('Closed'), 'ok'], ['Hold', n('Hold'), 'mid']];
    const max = Math.max(1, ...rows.map((r) => r[1]));
    $('tkSummary').innerHTML = rows.map(([l, v, c]) => `<div class="bar-row"><span class="name">${l}</span><div class="bar-track"><div class="bar-fill ${c}" style="width:${(v / max) * 100}%"></div></div><span class="num">${v}</span></div>`).join('') +
      `<p class="muted small" style="margin:6px 0 0">${mine.length} quer${mine.length === 1 ? 'y' : 'ies'} in total. <a href="#support">Open support</a></p>`;
  }

  // Download the table you see as a CSV file (opens in Excel)
  function downloadCSV(name, cols, rows, prefix) {
    const cell = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const csv = [cols.map((c) => cell(c[1])).join(',')].concat(rows.map((r) => cols.map((c) => cell(r[c[0]])).join(','))).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `${(prefix || (data && data.company.Company_Name) || 'company').replace(/\W+/g, '-')}-${name}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    toast('Downloaded ' + a.download);
  }
  const CON_COLS = [['Contact_ID', 'Contact ID'], ['Contact_Name', 'Name'], ['Role', 'Role'], ['Email', 'Email'], ['Phone', 'Phone'], ['Oracle_UID_Held', 'Oracle UID held now']];
  let conRows = [];
  document.querySelectorAll('[data-export]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.export;
    if (k === 'lic') downloadCSV('licenses', LIC_COLS, licRows);
    if (k === 'hist') downloadCSV('history', HIST_COLS, histRows);
    if (k === 'con') downloadCSV('contacts', CON_COLS, conRows);
    if (k === 'rem') downloadCSV('queries-and-remarks', remCols(), remRows, user.role === 'admin' ? 'RPMC-all-companies' : null);
  }));
  document.querySelectorAll('[data-print]').forEach((b) => b.addEventListener('click', () => window.print()));

  function drawLicenses() {
    const q = $('licSearch').value.trim().toLowerCase(), s = $('licStatus').value, p = $('licProduct').value;
    licRows = data.licenses.filter((l) => (!s || l.Current_Status === s) && (!p || l.Product === p) && matches(l, q));
    drawTable($('licTable'), LIC_COLS, licRows, 'No license matches your search.');
    $('licCount').textContent = `${licRows.length} of ${data.licenses.length} licenses`;
  }
  function drawHistory() {
    const q = $('histSearch').value.trim().toLowerCase(), s = $('histStatus').value, fy = $('histFY').value;
    histRows = data.history.filter((h) => (!s || h.Status === s) && (!fy || h.FY === fy) && matches(h, q));
    drawTable($('histTable'), HIST_COLS, histRows, 'No history matches your search.');
    $('histCount').textContent = `${histRows.length} of ${data.history.length} jobs`;
  }
  function drawContacts() {
    const q = $('conSearch').value.trim().toLowerCase(), r = $('conRole').value;
    const rows = conRows = data.contacts.filter((c) => (!r || String(c.Role).includes(r)) && matches(c, q));
    $('people').innerHTML = rows.map((c) => `<article class="person">
        <div class="person-top"><div class="avatar">${esc(initials(c.Contact_Name))}</div>
          <div><h3>${esc(c.Contact_Name)}</h3><span class="badge role">${esc(c.Role)}</span></div></div>
        <div class="row"><span>Email</span><span>${show(c.Email)}</span></div>
        <div class="row"><span>Phone</span><span>${show(c.Phone)}</span></div>
        <div class="row"><span>UID now</span><span>${c.Oracle_UID_Held ? `<span class="uid">${esc(c.Oracle_UID_Held)}</span>` : '<span class="muted">None now</span>'}</span></div>
        <div class="row"><span>Contact ID</span><span>${esc(c.Contact_ID)}</span></div></article>`).join('') || '<p class="muted">No contact matches your search.</p>';
    $('conCount').textContent = `${rows.length} of ${data.contacts.length} people`;
  }
  function onRow(table, getRows, handler) {
    const go = (e) => { const tr = e.target.closest('tr[data-i]'); if (tr) handler(getRows()[Number(tr.dataset.i)]); };
    table.addEventListener('click', go);
    table.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(e); });
  }
  onRow($('licTable'), () => licRows, (l) => {
    const past = data.history.filter((h) => h.Oracle_UID === l.Oracle_UID);
    openDrawer('License ' + l.Oracle_UID, adminBar(`<button class="btn small primary" data-new-for-uid="${esc(l.Oracle_UID)}" data-mode="shifting">Shift to another user</button><button class="btn small outline" data-new-for-uid="${esc(l.Oracle_UID)}" data-mode="existing">Existing entry for this UID</button>`) + fieldsHTML(l, LIC_COLS) + '<h3>History of this license</h3><ol class="timeline">' +
      (past.map((h) => `<li class="${h.Status === 'Active' ? 'on' : ''}"><b>${esc(fmtDate(h.Date_Opened) || h.FY || '')}</b> · ${esc(h.Activity_Type || '')}<br>
        ${h.From_User ? esc(h.From_User) : '<span class="muted">New</span>'} <span class="arrow">&rarr;</span> <b>${show(h.To_User_Name)}</b> ${badge(h.Status)}
        ${h.Notes ? `<div class="muted small">${esc(h.Notes)}</div>` : ''}</li>`).join('') || '<li>No history.</li>') + '</ol>');
  });
  const adminBar = (html) => (user && user.role === 'admin' ? `<div class="drawer-actions">${html}</div>` : '');
  onRow($('histTable'), () => histRows, (h) => openDrawer('Job ' + (h.Request_ID || h.Activity_ID),
    adminBar(`<button class="btn small primary" data-edit-entry="${h.Activity_ID}">Edit this entry</button><button class="btn small outline" data-new-for-uid="${esc(h.Oracle_UID || '')}" data-mode="existing">Existing entry for this UID</button><button class="btn small outline" data-new-for-uid="${esc(h.Oracle_UID || '')}" data-mode="shifting">Shift to another user</button>`) + fieldsHTML(h, HIST_COLS)));
  ['licSearch', 'licStatus', 'licProduct'].forEach((id) => $(id).addEventListener('input', drawLicenses));
  ['histSearch', 'histStatus', 'histFY'].forEach((id) => $(id).addEventListener('input', drawHistory));
  ['conSearch', 'conRole'].forEach((id) => $(id).addEventListener('input', drawContacts));

  async function loadCompany(id, fresh) {
    if (fresh) delete allData[id];
    data = allData[id] || await api('GET', '/api/data' + (user.role === 'admin' ? '?company=' + encodeURIComponent(id) : ''));
    allData[data.company.Company_ID] = data;
    renderCompany();
  }

  // ================= Admin: companies =================
  function renderCompanies() {
    const all = companies.map((c) => allData[c.Company_ID]).filter(Boolean);
    const sum = (f) => all.reduce((s, d) => s + f(totals(d)), 0);
    const Q = qCount(tickets);
    $('adminKpis').innerHTML = [
      ['main', companies.length, 'Client companies', 'With portal access', 'people'],
      ['', num(sum((t) => t.total)), 'Total licenses', 'All companies, by user type', 'key'],
      ['ok', num(sum((t) => t.active)), 'Active licenses', 'In use today', 'check'],
      [Q.open ? 'warn' : '', Q.total, 'Total queries received', `Open ${Q.open} · Closed ${Q.closed} · Hold ${Q.hold}`, 'chat'],
    ].map(([c, v, l, s, i]) => `<div class="kpi ${c}">${icon(i)}<div class="v">${v}</div><div class="l">${l}</div><div class="s">${s}</div></div>`).join('');
    const qsOf = (d) => qCount(tickets.filter((x) => x.Company_ID === d.company.Company_ID));
    const qOf = (d) => qsOf(d).open;
    const term = $('coSearch').value.trim().toLowerCase(), f = $('coFilter').value, srt = $('coSort').value;
    const hay = (d) => [d.company.Company_Name, d.company.Company_ID,
      ...(d.licenses || []).map((l) => l.Oracle_UID + ' ' + (l.Current_Holder_Name || '')),
      ...(d.contacts || []).map((c) => Object.values(c).join(' '))].join(' ').toLowerCase();
    let shown = all.filter((d) => {
      const t = totals(d);
      if (term && !hay(d).includes(term)) return false;
      if (f === 'active' && !t.active) return false;
      if (f === 'none' && t.active) return false;
      if (f === 'open' && !qOf(d)) return false;
      if (f === 'hold' && !qsOf(d).hold) return false;
      if (f === 'queries' && !qsOf(d).total) return false;
      if (f === 'missing' && !t.missing) return false;
      return true;
    });
    const by = { name: (a, b) => a.company.Company_Name.localeCompare(b.company.Company_Name),
      'name-desc': (a, b) => b.company.Company_Name.localeCompare(a.company.Company_Name),
      total: (a, b) => totals(b).total - totals(a).total, active: (a, b) => totals(b).active - totals(a).active,
      queries: (a, b) => qOf(b) - qOf(a), total_q: (a, b) => qsOf(b).total - qsOf(a).total };
    shown = shown.sort(by[srt] || by.name);
    if (!shown.length) { $('companyCards').innerHTML = '<div class="empty-note">No company matches your search or filter.</div>'; return; }
    $('companyCards').innerHTML = shown.map((d) => {
      const t = totals(d), qs = qsOf(d);
      const site = (companies.find((c) => c.Company_ID === d.company.Company_ID) || {}).Website;
      const safeSite = site && /^https?:\/\//i.test(site) ? site : null;
      return `<article class="cc"><h3>${safeSite ? `<a class="cc-site" href="${esc(safeSite)}" target="_blank" rel="noopener noreferrer" title="Open ${esc(d.company.Company_Name)} official website">${esc(d.company.Company_Name)}<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M14 3h7v7h-2V6.4l-9.3 9.3-1.4-1.4L17.6 5H14V3zM5 5h6v2H5v12h12v-6h2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/></svg></a>` : esc(d.company.Company_Name)}</h3>
        ${safeSite ? `<div class="cc-url">${esc(safeSite.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, ''))}</div>` : ''}
        <div class="cc-stats"><div><b>${num(t.total)}</b><span>Licenses</span></div><div><b style="color:var(--ok)">${num(t.active)}</b><span>Active</span></div><div><b>${t.uids}</b><span>Oracle UIDs</span></div></div>
        <div class="cc-q"><div class="cc-q-title">Queries received</div>
          <div class="cc-q-row"><a href="#support" data-q="${esc(d.company.Company_ID)}|" class="qt"><b>${qs.total}</b><span>Total</span></a><a href="#support" data-q="${esc(d.company.Company_ID)}|Open" class="qo"><b>${qs.open}</b><span>Open</span></a><a href="#support" data-q="${esc(d.company.Company_ID)}|Closed" class="qc"><b>${qs.closed}</b><span>Closed</span></a><a href="#support" data-q="${esc(d.company.Company_ID)}|Hold" class="qh"><b>${qs.hold}</b><span>Hold</span></a></div></div>
        <div class="muted small">${t.contacts} contacts${t.missing ? ` · <b style="color:var(--warn)">${t.missing} missing user type</b>` : ''}</div>
        <div class="cc-actions"><button class="btn outline small" data-open="${esc(d.company.Company_ID)}">Open dashboard</button><button class="btn outline small" type="button" data-reset-pw="${esc(d.company.Company_ID)}">Reset password</button></div></article>`;
    }).join('');
  }
  ['coSearch', 'coFilter', 'coSort'].forEach((id) => $(id).addEventListener('input', renderCompanies));
  $('companyCards').addEventListener('click', async (e) => {
    const qa = e.target.closest('[data-q]');
    if (qa) { e.preventDefault(); const [c, st] = qa.dataset.q.split('|'); showQueries(c, st); return; }
    const b = e.target.closest('[data-open]');
    if (!b) return;
    $('companyPick').value = b.dataset.open;
    await loadCompany(b.dataset.open);
    location.hash = 'overview';
  });
  $('companyPick').addEventListener('change', async () => { await loadCompany($('companyPick').value); openPage(); });

  // ================= Support tickets (page + chat) =================
  let tickets = [], openTicket = null, openMsgs = [];
  const myName = () => store.get('p6_name') || '';

  async function refreshTickets() {
    if (!user) return;
    tickets = await api('GET', '/api/tickets');
    const waiting = tickets.filter((t) => t.Status === 'Open').length;
    $('fabBadge').textContent = waiting;
    $('fabBadge').classList.toggle('hidden', !waiting);
    const pill = document.querySelector('#menuApp a[href="#support"] .pill');
    if (pill) { pill.textContent = waiting; pill.classList.toggle('hidden', !waiting); }
    drawTicketList();
    drawTicketSummary();
    if (user.role === 'admin' && currentPage() === 'companies') renderCompanies();
  }
  function showQueries(companyId, status) {
    $('tkCompany').value = companyId || ''; $('tkStatus').value = status || ''; $('tkSearch').value = '';
    if (location.hash !== '#support') location.hash = 'support';
    drawTicketList();
  }
  let remRows = [];
  const remCols = () => [
    ['Ticket_ID', 'Sr No', null, 'num'], ['Query_ID', 'Query ID', (r) => `<b>${esc(qid(r))}</b>`],
    ...(user.role === 'admin' ? [['Company_Name', 'Company']] : []),
    ['Client_Org', 'Client org'], ['Raised_By', 'Raised by'], ['Subject', 'Description (SOW)'], ['Assigned_To', 'Assigned to'], ['Priority', 'Priority'],
    ['Query_Month', 'Month'], ['Date_Opened', 'Date opened', (r) => esc(fmtDate(r.Date_Opened) || '')], ['Date_Closed', 'Date closed', (r) => esc(fmtDate(r.Date_Closed) || '')],
    ['Issue_Owner', 'Issue owner'], ['Status', 'Status', (r) => tkBadge(r.Status)], ['Duration_Days', 'Duration (days)', null, 'num'], ['Days_To_Close', 'Days to close', null, 'num'],
    ['Remarks', 'Remarks', (r) => r.Remarks ? `<span class="rem-text">${esc(r.Remarks)}</span>` : '<span class="muted">No remark yet</span>'],
  ];
  function drawQueryStats() {
    const scope = user.role === 'admin' && $('tkCompany').value ? tickets.filter((t) => t.Company_ID === $('tkCompany').value) : tickets;
    const Q = qCount(scope), cur = $('tkStatus').value;
    const who = user.role === 'admin' ? ($('tkCompany').value ? (companies.find((c) => c.Company_ID === $('tkCompany').value) || {}).Company_Name : 'all companies') : 'by your team';
    $('qKpis').innerHTML = [
      ['', 'main', Q.total, user.role === 'admin' ? 'Total queries received' : 'Total queries raised', user.role === 'admin' ? 'From ' + who : 'Raised ' + who, 'chat'],
      ['Open', 'warn', Q.open, 'Open', 'RPMC is working on these', 'clock'],
      ['Closed', 'ok', Q.closed, 'Closed', 'Solved by RPMC', 'check'],
      ['Hold', 'hold', Q.hold, 'Hold', 'Waiting for something', 'shield'],
    ].map(([st, c, v, l, sub, i]) => `<button type="button" class="kpi ${c} q-kpi ${cur === st ? 'sel' : ''}" data-qs="${st}">${icon(i)}<div class="v">${v}</div><div class="l">${l}</div><div class="s">${esc(sub)}</div></button>`).join('');
    $('qByCoCard').classList.toggle('hidden', user.role !== 'admin');
    if (user.role === 'admin') {
      const rows = companies.map((c) => ({ c, q: qCount(tickets.filter((t) => t.Company_ID === c.Company_ID)) })).sort((a, b) => b.q.total - a.q.total || a.c.Company_Name.localeCompare(b.c.Company_Name));
      const sel = $('tkCompany').value;
      $('qByCo').innerHTML = '<thead><tr><th>Company</th><th class="num">Total received</th><th class="num">Open</th><th class="num">Closed</th><th class="num">Hold</th></tr></thead><tbody>' +
        rows.map(({ c, q }) => `<tr tabindex="0" data-co="${esc(c.Company_ID)}" class="${sel === c.Company_ID ? 'sel' : ''}"><td><b>${esc(c.Company_Name)}</b></td><td class="num"><b>${q.total}</b></td><td class="num q-open">${q.open}</td><td class="num q-closed">${q.closed}</td><td class="num q-hold">${q.hold}</td></tr>`).join('') +
        `</tbody><tfoot><tr data-co=""><td>All companies</td><td class="num">${tickets.length}</td><td class="num">${qCount(tickets).open}</td><td class="num">${qCount(tickets).closed}</td><td class="num">${qCount(tickets).hold}</td></tr></tfoot>`;
    }
  }
  function drawTicketList() {
    const s = $('tkStatus').value, c = $('tkCompany').value, q = $('tkSearch').value.trim().toLowerCase();
    const rows = remRows = tickets.filter((t) => (!s || t.Status === s) && (!c || t.Company_ID === c) && matches(t, q));
    drawQueryStats();
    $('tkCount').textContent = `${rows.length} of ${tickets.length} quer${tickets.length === 1 ? 'y' : 'ies'}`;
    $('tkList').innerHTML = rows.map((t) => `<button class="tk ${openTicket && openTicket.Ticket_ID === t.Ticket_ID ? 'sel' : ''}" data-t="${t.Ticket_ID}">
      <span class="tk-top"><span>${esc(qid(t))}${user.role === 'admin' ? ' · ' + esc(t.Company_Name) : ''} · ${esc(fmtDate(t.Date_Opened) || fmtTime(t.Updated_At))}</span>${tkBadge(t.Status)}</span>
      <b>${esc(t.Subject)}</b><p>${esc(t.Raised_By || '')}${t.Remarks ? ' · ' + esc(t.Remarks) : ''}</p></button>`).join('') ||
      `<div class="panel muted">${tickets.length ? 'No query matches your search or filter.' : user.role === 'admin' ? 'No queries yet.' : 'No queries yet. Click "New query" or the chat button to ask RPMC anything.'}</div>`;
    if (!openTicket) $('tkView').innerHTML = '<div class="empty-view">Choose a query on the left to see its details, remarks and chat.</div>';
    drawTable($('remTable'), remCols(), rows, 'No query matches your search or filter.');
    $('rmSub').textContent = user.role === 'admin' ? 'Every company\'s queries with RPMC\'s remark on how each one was handled' : 'Your company\'s queries with RPMC\'s remark on how each one was handled';
  }
  $('qKpis').addEventListener('click', (e) => { const b = e.target.closest('[data-qs]'); if (b) { $('tkStatus').value = b.dataset.qs; drawTicketList(); } });
  $('qByCo').addEventListener('click', (e) => { const r = e.target.closest('[data-co]'); if (r) { $('tkCompany').value = r.dataset.co; drawTicketList(); } });
  $('tkSearch').addEventListener('input', drawTicketList);
  onRow($('remTable'), () => remRows, (t) => { showTicket(t.Ticket_ID, 'page'); $('tkView').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  $('tkList').addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (b) showTicket(Number(b.dataset.t), 'page'); });
  $('tkStatus').addEventListener('input', drawTicketList);
  $('tkCompany').addEventListener('input', drawTicketList);
  $('newQueryBtn').addEventListener('click', () => { openChat(); startNewQuery(); });

  const msgHTML = (m) => {
    const mine = (user.role === 'admin') === (m.Sender_Type === 'rpmc');
    return `<div class="msg ${mine ? 'me' : 'them'}"><span class="m-who">${esc(m.Sender_Type === 'rpmc' ? (m.Sender_Name || 'RPMC Support') + ' · RPMC' : m.Sender_Name || 'Company')}</span>${esc(m.Message)}<span class="m-time">${esc(fmtTime(m.Sent_At))}</span></div>`;
  };

  // where = 'page' (Support page) or 'chat' (chat window)
  async function showTicket(id, where) {
    const r = await api('GET', '/api/tickets/' + id);
    openTicket = r.ticket; openMsgs = r.messages;
    if (where === 'page' || currentPage() === 'support') drawTicketView();
    if (where === 'chat' || chatMode === 'ticket') { chatMode = 'ticket'; drawChatTicket(); }
    drawTicketList();
  }
  function drawTicketView() {
    const t = openTicket;
    if (!t) return;
    const admin = user.role === 'admin';
    const statusCtl = admin
      ? `<label class="st-ctl">Status <select id="tvStatus" aria-label="Change status">${['Open', 'Closed', 'Hold'].map((s) => `<option ${s === t.Status ? 'selected' : ''}>${s}</option>`).join('')}</select></label>`
      : (t.Status !== 'Closed' ? '<button class="btn green small" id="tvResolve">Mark as closed</button>' : '');
    const f = (l, v) => `<div><span>${l}</span><b>${v == null || v === '' ? '<span class="muted">-</span>' : esc(v)}</b></div>`;
    $('tkView').innerHTML = `<div class="tv-head"><div><h3>${esc(qid(t))} · ${esc(t.Subject)}</h3>
      <div class="tv-meta">${admin ? `<b>${esc(t.Company_Name)}</b> · ` : ''}raised by ${esc(t.Raised_By || '')}${t.Category ? ' · ' + esc(t.Category) : ''}${t.Oracle_UID ? ' · UID ' + esc(t.Oracle_UID) : ''}</div></div>
      <div style="display:flex;gap:8px;align-items:center">${tkBadge(t.Status)}${statusCtl}</div></div>
      <div class="tv-facts">${f('Query ID', qid(t))}${f('Client org', t.Client_Org || t.Company_Name)}${f('Raised by', t.Raised_By)}${f('Assigned to', t.Assigned_To)}${f('Issue owner', t.Issue_Owner)}${f('Priority', t.Priority)}
        ${f('Month', t.Query_Month)}${f('Date opened', fmtDate(t.Date_Opened))}${f('Date closed', fmtDate(t.Date_Closed))}${f('Duration (days)', t.Duration_Days)}${f('Days to close', t.Days_To_Close)}${f('Status', t.Status)}</div>
      <div class="tv-remark"><div class="tv-remark-h">${icon('doc')}<b>Remarks</b>${admin ? '<span class="muted small">Only RPMC can edit. The client sees this text.</span>' : ''}</div>
        ${admin ? `<textarea id="tvRemark" rows="3" placeholder="Write how this query was handled...">${esc(t.Remarks || '')}</textarea><div><button class="btn small primary" id="tvRemarkSave" type="button">Save remark</button></div>`
          : `<p>${t.Remarks ? esc(t.Remarks) : '<span class="muted">RPMC has not added a remark yet.</span>'}</p>`}</div>
      <div class="tv-msgs" id="tvMsgs">${openMsgs.map(msgHTML).join('')}</div>
      <form class="tv-reply" id="tvForm"><textarea id="tvText" placeholder="${admin ? 'Reply to ' + esc(t.Company_Name) + '...' : 'Write a message to RPMC...'}" aria-label="Message"></textarea><button class="btn primary">Send</button></form>`;
    const box = $('tvMsgs'); box.scrollTop = box.scrollHeight;
    $('tvForm').addEventListener('submit', async (e) => { e.preventDefault(); await sendMsg($('tvText').value, 'page'); });
    $('tvText').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('tvForm').requestSubmit(); } });
    if ($('tvStatus')) $('tvStatus').addEventListener('change', () => setStatus($('tvStatus').value));
    if ($('tvResolve')) $('tvResolve').addEventListener('click', () => setStatus('Closed'));
    if ($('tvRemarkSave')) $('tvRemarkSave').addEventListener('click', async () => {
      await api('PATCH', '/api/tickets/' + t.Ticket_ID, { remarks: $('tvRemark').value });
      toast('Remark saved'); await refreshTickets(); await showTicket(t.Ticket_ID, 'page');
    });
  }
  async function sendMsg(text, where) {
    text = String(text || '').trim();
    if (!text || !openTicket) return;
    await api('POST', `/api/tickets/${openTicket.Ticket_ID}/messages`, { message: text, senderName: myName() });
    toast('Message sent');
    await refreshTickets();
    await showTicket(openTicket.Ticket_ID, where);
  }
  async function setStatus(status) {
    await api('PATCH', '/api/tickets/' + openTicket.Ticket_ID, { status });
    toast('Query marked ' + status);
    await refreshTickets();
    await showTicket(openTicket.Ticket_ID, 'page');
  }

  // ================= Chat window (with a simple helper bot) =================
  let chatMode = 'home', flow = null;
  const chatBody = $('chatBody'), chips = $('chatChips');
  function openChat() { $('chat').classList.remove('hidden'); if (chatMode === 'home') drawChatHome(); }
  function closeChat() { $('chat').classList.add('hidden'); }
  $('chatFab').addEventListener('click', () => ($('chat').classList.contains('hidden') ? openChat() : closeChat()));
  $('chatClose').addEventListener('click', closeChat);
  $('chatBack').addEventListener('click', () => { chatMode = 'home'; flow = null; drawChatHome(); });

  const bot = (text) => `<div class="msg bot"><span class="m-who">RPMC Assistant</span>${esc(text)}</div>`;
  const youSaid = (text) => `<div class="msg me">${esc(text)}</div>`;
  function setChips(list) { chips.innerHTML = list.map((c, i) => `<button class="chip" data-chip="${i}">${esc(c)}</button>`).join(''); chips._list = list; }
  function scrollChat() { chatBody.scrollTop = chatBody.scrollHeight; }
  function inputOn(on, placeholder) { $('chatForm').classList.toggle('hidden', !on); if (placeholder) $('chatText').placeholder = placeholder; }

  function drawChatHome() {
    chatMode = 'home'; flow = null;
    $('chatBack').classList.add('hidden');
    $('chatTitle').textContent = 'RPMC Support';
    $('chatSub').textContent = 'We reply Mon – Sat, 9 am – 6 pm';
    const list = tickets.slice(0, 8).map((t) => `<button class="chat-list-item" data-t="${t.Ticket_ID}">
      <span class="tk-top"><span>${esc(qid(t))}${user.role === 'admin' ? ' · ' + esc(t.Company_Name) : ''}</span>${tkBadge(t.Status)}</span><b>${esc(t.Subject)}</b></button>`).join('');
    if (user.role === 'admin') {
      chatBody.innerHTML = bot(`Hello ${user.name}. Here are the latest client queries. Open one to reply.`) + (list || bot('No queries yet.'));
      setChips(['Open Support inbox']);
    } else {
      chatBody.innerHTML = bot(`Hi ${data ? data.company.Company_Name : ''} team! I am the RPMC assistant. Raise a new query and our team will reply right here.`) +
        (list ? '<div class="muted small">Your queries</div>' + list : '');
      setChips(['Raise a new query', 'Open Support page']);
    }
    inputOn(false);
    scrollChat();
  }
  chatBody.addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (b) { chatMode = 'ticket'; showTicket(Number(b.dataset.t), 'chat'); } });

  function drawChatTicket() {
    const t = openTicket;
    $('chatBack').classList.remove('hidden');
    $('chatTitle').textContent = `${qid(t)} · ${t.Subject}`;
    $('chatSub').textContent = (user.role === 'admin' ? t.Company_Name + ' · ' : '') + 'Status: ' + t.Status;
    chatBody.innerHTML = openMsgs.map(msgHTML).join('');
    setChips(user.role === 'admin' ? ['Open', 'Closed', 'Hold'].filter((x) => x !== t.Status).map((x) => 'Mark as ' + x.toLowerCase()) : (t.Status !== 'Closed' ? ['Mark as closed'] : []));
    inputOn(true, user.role === 'admin' ? 'Reply to ' + t.Company_Name + '...' : 'Write a message to RPMC...');
    scrollChat();
  }

  // New query, step by step
  const CATS = ['License not working', 'Re-installation', 'Shift license to new user', 'New license', 'Training', 'Other'];
  function startNewQuery() {
    chatMode = 'new';
    flow = { step: 'category' };
    $('chatBack').classList.remove('hidden');
    $('chatTitle').textContent = 'New query';
    $('chatSub').textContent = 'A few quick questions';
    chatBody.innerHTML = bot('What do you need help with?');
    setChips(CATS); inputOn(false); scrollChat();
  }
  // Shows "..." for a moment, then the assistant's message
  function botSay(text, after) {
    chatBody.insertAdjacentHTML('beforeend', '<div class="typing" aria-label="typing"><i></i><i></i><i></i></div>');
    setChips([]); scrollChat();
    setTimeout(() => {
      const t = chatBody.querySelector('.typing'); if (t) t.remove();
      chatBody.insertAdjacentHTML('beforeend', bot(text));
      if (after) after();
      scrollChat();
    }, 550);
  }
  function flowAnswer(answer) {
    chatBody.insertAdjacentHTML('beforeend', youSaid(answer));
    if (flow.step === 'category') {
      flow.category = answer; flow.step = 'uid'; inputOn(false);
      botSay('Which license is it about? Pick a UID or type it.', () => { setChips(['Not about one license', ...data.licenses.map((l) => l.Oracle_UID)]); inputOn(true, 'Type an Oracle UID...'); });
    } else if (flow.step === 'uid') {
      flow.uid = answer === 'Not about one license' ? '' : answer; flow.step = 'name'; inputOn(false);
      const it = data.contacts.filter((c) => String(c.Role).includes('IT Support')).map((c) => c.Contact_Name);
      botSay('What is your name?', () => { setChips([...new Set([myName(), ...it].filter(Boolean))].slice(0, 6)); inputOn(true, 'Type your name...'); });
    } else if (flow.step === 'name') {
      flow.name = answer; store.set('p6_name', answer); flow.step = 'priority'; inputOn(false);
      botSay(`Thanks ${answer}. How urgent is it?`, () => setChips(['Normal', 'High', 'Urgent']));
    } else if (flow.step === 'priority') {
      flow.priority = answer; flow.step = 'message';
      botSay('Please describe the problem in a few lines. Then press Send.', () => { inputOn(true, 'Describe the problem...'); $('chatText').focus(); });
    } else if (flow.step === 'message') {
      flow.step = 'sending'; setChips([]); inputOn(false);
      api('POST', '/api/tickets', { category: flow.category, oracleUid: flow.uid, raisedBy: flow.name, priority: flow.priority,
        subject: flow.category + (flow.uid ? ' – ' + flow.uid : ''), message: answer })
        .then(async (r) => {
          flow.ticket = r.Ticket_ID; flow.step = 'done';
          toast(`Query #${r.Ticket_ID} sent to RPMC`);
          await refreshTickets();
          botSay(`Thank you! Your query #${r.Ticket_ID} is sent to RPMC. Our team will reply in this chat. You can also see it on the Support page.`, () => setChips(['Open my query', 'Back to start']));
        })
        .catch((err) => { chatBody.insertAdjacentHTML('beforeend', bot('Sorry, it was not sent: ' + err.message)); flow.step = 'message'; inputOn(true); });
    }
    scrollChat();
  }
  chips.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-chip]');
    if (!b) return;
    const v = chips._list[Number(b.dataset.chip)];
    if (v === 'Raise a new query') return startNewQuery();
    if (v === 'Open Support page' || v === 'Open Support inbox') { closeChat(); location.hash = 'support'; return; }
    if (v === 'Back to start') return drawChatHome();
    if (v === 'Open my query') { chatMode = 'ticket'; return showTicket(flow.ticket, 'chat'); }
    if (/^Mark as (open|closed|hold)$/.test(v)) { const st = v.slice(8); await api('PATCH', '/api/tickets/' + openTicket.Ticket_ID, { status: st[0].toUpperCase() + st.slice(1) }); await refreshTickets(); return showTicket(openTicket.Ticket_ID, 'chat'); }
    if (chatMode === 'new' && flow) flowAnswer(v);
  });
  $('chatForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $('chatText').value.trim();
    if (!text) return;
    $('chatText').value = '';
    if (chatMode === 'new' && flow) return flowAnswer(text);
    if (chatMode === 'ticket') { await sendMsg(text, 'chat'); }
  });
  $('chatText').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('chatForm').requestSubmit(); } });

  // Check for new messages every 10 seconds
  setInterval(async () => {
    if (!user || document.hidden) return;
    try {
      const before = openMsgs.length;
      await refreshTickets();
      if (openTicket) {
        const r = await api('GET', '/api/tickets/' + openTicket.Ticket_ID);
        if (r.messages.length !== before) {
          const last = r.messages[r.messages.length - 1];
          if (last && (last.Sender_Type === 'rpmc') !== (user.role === 'admin')) toast('New message on query #' + r.ticket.Ticket_ID);
          openMsgs = r.messages; openTicket = r.ticket;
          if (currentPage() === 'support') drawTicketView();
          if (chatMode === 'ticket' && !$('chat').classList.contains('hidden')) drawChatTicket();
        }
      }
    } catch (e) { /* try again next time */ }
  }, 10000);

  // ================= Pages + menu =================
  const PAGES = {
    companies: ['RPMC admin', 'All client companies', 'Licenses and open queries for every client'],
    overview: ['', 'Overview', 'Your Oracle Primavera P6 licenses at a glance'],
    licenses: ['', 'Licenses', 'Every Oracle UID, who uses it and where'],
    history: ['', 'Movement history', 'Every job: installation, re-installation, shifting'],
    contacts: ['', 'Contact persons', 'IT support and P6 users'],
    support: ['Support', 'Support chat', 'Raise a query, and RPMC replies in the same chat'],
  };
  const pagesFor = () => (user.role === 'admin' ? ['companies', 'support', 'overview', 'licenses', 'history', 'contacts'] : ['overview', 'licenses', 'history', 'contacts', 'support']);
  const currentPage = () => { const h = location.hash.slice(1); return user && pagesFor().includes(h) ? h : user ? pagesFor()[0] : ''; };
  function buildMenu() {
    const names = { companies: 'Companies', support: user.role === 'admin' ? 'Support inbox' : 'Support', overview: 'Overview', licenses: 'Licenses', history: 'History', contacts: 'Contacts' };
    $('menuApp').innerHTML = pagesFor().map((p) => `<a href="#${p}" data-page="${p}">${names[p]}${p === 'support' ? '<span class="pill hidden"></span>' : ''}</a>`).join('');
  }
  function openPage() {
    if (!user) return;
    const name = currentPage();
    Object.keys(PAGES).forEach((p) => $('page-' + p).classList.toggle('hidden', p !== name));
    document.querySelectorAll('#menuApp a').forEach((a) => a.classList.toggle('active', a.dataset.page === name));
    const company = data ? data.company.Company_Name : '';
    $('pageKicker').textContent = PAGES[name][0] || (user.role === 'admin' ? 'Viewing ' + company : company);
    const showCo = company && ['overview', 'licenses', 'history', 'contacts'].includes(name);
    if (showCo) {
      $('pageKicker').textContent = user.role === 'admin' ? 'Viewing company' : 'Welcome';
      $('pageTitle').innerHTML = `<span class="co-name">${esc(company)}</span> ${esc(PAGES[name][1])}`;
    } else $('pageTitle').textContent = PAGES[name][1];
    $('pageSub').textContent = PAGES[name][2];
    $('viewingBox').classList.toggle('hidden', !(user.role === 'admin' && ['overview', 'licenses', 'history', 'contacts'].includes(name)));
    if (name === 'companies') renderCompanies();
    if (name === 'support') { drawTicketList(); if (openTicket) drawTicketView(); }
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', () => { if (user) openPage(); });

  // ================= Login / logout =================

  // ================= Add / edit license entries (RPMC admin) =================
  // One entry = one row of the Excel license sheet. The field list comes from portal-core.js.
  const CORE = window.PortalCore;
  const REQUIRED = ['Company_ID', 'Oracle_UID', 'Description'];
  const GROUPS_ = [
    ['Request', ['Request_ID', 'License_No', 'Company_ID', 'Region', 'Description', 'Activity_Type', 'FY', 'Month', 'Date_Opened', 'Date_Closed', 'Work_Status']],
    ['License', ['Oracle_UID', 'Server_ID', 'Status', 'Product', 'Product_Version', 'DB_Type', 'DB_Version', 'WLS_Version', 'User_Type', 'License_Count']],
    ['Requested by (contact person)', ['Contact_Person', 'Contact_No', 'Contact_Email']],
    ['License user', ['From_User', 'To_User_Name', 'License_User_Name', 'User_Contact_No', 'User_Email']],
    ['Notes', ['Notes']],
  ];
  const GROUP_NAMES = {
    shifting: { 'License user': 'Shift from / to', Request: 'Request', License: 'License' },
    existing: { License: 'License details' },
  };
  const groupsFor = (mode) => GROUPS_.map(([g, fs]) => [((GROUP_NAMES[mode] || {})[g]) || g, mode === 'existing' || mode === 'shifting' ? (g === 'Request' ? ['Request_ID', 'Company_ID', 'Oracle_UID', ...fs.filter((f) => !['Request_ID', 'License_No', 'Company_ID'].includes(f))] : fs.filter((f) => f !== 'Oracle_UID')) : fs]);
  const LABEL = Object.fromEntries(CORE.ENTRY_FIELDS.map(([f, l]) => [f, l]));
  LABEL.License_No = 'License Number';
  const autoIds = () => entryMode === 'new' || entryMode === 'existing' || entryMode === 'shifting';
  const DESCS = ['PPM Installation', 'EPPM Installation', 'EPPM + PPM Installation', 'PPM ReInstallation', 'EPPM ReInstallation', 'EPPM + PPM ReInstallation', 'PPM Shifting', 'EPPM Shifting'];
  let entryEditing = null; // Activity_ID when editing
  let entryMode = 'new';    // new / existing / shifting
  const MODES = {
    new: ['New license', 'A brand-new license with a new UID. Fill the same columns as your Excel sheet. Fields with * are required.', 'New'],
    existing: ['Existing license', 'Re-install or update a UID this company already has. Pick the UID and its details fill in.', 'Re-Installation'],
    shifting: ['Shift a license', 'Move a UID to another user. Pick the UID, then type the New User.', 'Shifting'],
  };
  // Which columns each form shows. The other columns are filled in automatically from the license.
  const SHOW = {
    new: ['Request_ID', 'License_No', 'Company_ID', 'Region', 'Description', 'FY', 'Date_Opened', 'Date_Closed', 'Work_Status',
      'Oracle_UID', 'Server_ID', 'Product', 'Product_Version', 'DB_Type', 'DB_Version', 'WLS_Version', 'User_Type', 'License_Count',
      'Contact_Person', 'Contact_No', 'Contact_Email', 'License_User_Name', 'User_Contact_No', 'User_Email', 'Notes'],
    existing: ['Company_ID', 'Oracle_UID', 'Region', 'Description', 'FY', 'Date_Opened', 'Date_Closed', 'Work_Status',
      'Server_ID', 'Product', 'Product_Version', 'DB_Type', 'DB_Version', 'WLS_Version', 'User_Type',
      'Contact_Person', 'Contact_No', 'Contact_Email', 'Notes'],
    shifting: ['Company_ID', 'Oracle_UID', 'Region', 'Description', 'FY', 'Date_Opened', 'Date_Closed', 'Work_Status',
      'From_User', 'To_User_Name', 'License_User_Name', 'User_Contact_No', 'User_Email',
      'Contact_Person', 'Contact_No', 'Contact_Email', 'Notes'],
  };
  const PROD_WORD = { PPM: 'PPM', EPPM: 'EPPM', 'EPPM+PPM': 'EPPM + PPM' };
  let storage = null;

  function fieldHTML(f) {
    const id = 'ef_' + f, req = REQUIRED.includes(f) ? ' <i class="req">*</i>' : '';
    let lab = `<label for="${id}">${esc(LABEL[f])}${req}</label>`;
    const sel = (list, blank) => `<select id="${id}" name="${f}">${blank ? `<option value="">${blank}</option>` : ''}${list.map((v) => `<option>${esc(v)}</option>`).join('')}</select>`;
    let input;
    if (f === 'License_No') { if (entryMode !== 'new') return ''; input = `<input id="${id}" readonly class="auto" />`; }
    else if (f === 'Request_ID' && autoIds()) input = `<input id="${id}" name="${f}" readonly class="auto" />`;
    else if (f === 'FY' && autoIds()) input = `<input id="ef_FY_Date" name="FY_Date" type="date" /><input id="${id}" type="hidden" />`;
    else if (f === 'Oracle_UID' && entryMode !== 'new' && !entryEditing) input = `<select id="${id}" name="${f}"></select>`;
    else if (f === 'Company_ID') { lab = `<label for="ef_Company_Name">${esc(LABEL[f])}${req}</label>`; input = `<input id="ef_Company_Name" type="search" list="dl_companies" placeholder="Type to search a company" autocomplete="off" /><input id="${id}" name="${f}" type="hidden" /><datalist id="dl_companies">${companies.map((c) => `<option value="${esc(c.Company_Name)}"></option>`).join('')}</datalist>`; }
    else if (f === 'Status') input = sel(CORE.CHOICES.Status);
    else if (CORE.CHOICES[f]) input = sel(CORE.CHOICES[f], '-');
    else if (f === 'Date_Opened' || f === 'Date_Closed') input = `<input id="${id}" name="${f}" type="date" />`;
    else if (f === 'License_Count') input = `<input id="${id}" name="${f}" type="number" min="0" step="0.5" />`;
    else if (f === 'Notes') input = `<textarea id="${id}" name="${f}" rows="3"></textarea>`;
    else {
      const list = { Description: 'dl_desc', Oracle_UID: 'dl_uid', Contact_Person: 'dl_people', From_User: 'dl_people', To_User_Name: 'dl_people', License_User_Name: 'dl_people' }[f];
      const type = /Email/.test(f) ? 'email' : /Contact_No/.test(f) ? 'tel' : 'text';
      const ph = f === 'Region' ? ' placeholder="Type the city, e.g. Mumbai"' : '';
      input = `<input id="${id}" name="${f}" type="${type}" ${list ? `list="${list}"` : ''}${ph} autocomplete="off" />`;
    }
    if (f === 'To_User_Name' && entryMode === 'shifting' && !entryEditing) lab = `<label for="${id}">${esc(LABEL[f])} <i class="req">*</i></label>`;
    if (f === 'FY' && autoIds()) lab = `<label for="ef_FY_Date">Financial Year (pick a date)</label>`;
    const hint = { Oracle_UID: '<small class="hint" id="uidHint"></small>' }[f] || '';
    return `<div class="ef ${f === 'Notes' || f === 'Description' ? 'wide' : ''}">${lab}${input}${hint}</div>`;
  }
  function fillLists(companyId) {
    const d = allData[companyId] || { licenses: [], contacts: [], history: [] };
    const opts = (arr) => [...new Set(arr.filter(Boolean))].map((v) => `<option value="${esc(v)}"></option>`).join('');
    $('entryLists').innerHTML = `<datalist id="dl_desc">${opts(DESCS.concat(d.history.map((h) => h.Description)))}</datalist>
      <datalist id="dl_uid">${opts(d.licenses.map((l) => l.Oracle_UID))}</datalist>
      <datalist id="dl_people">${opts(d.contacts.map((c) => c.Contact_Name))}</datalist>`;
  }
  const ef = (f) => $('ef_' + f);
  function fillUidSelect(keep) {
    const el = ef('Oracle_UID');
    if (!el || el.tagName !== 'SELECT') return;
    const cid = ef('Company_ID').value, d = allData[cid] || { licenses: [] };
    const lics = d.licenses.slice().sort((a, b) => String(a.Oracle_UID).localeCompare(String(b.Oracle_UID)));
    const first = !cid ? 'Pick a company first' : lics.length ? `Choose a UID (${lics.length} for this company)...` : 'This company has no UIDs yet';
    el.innerHTML = `<option value="">${first}</option>` + lics.map((l) => `<option value="${esc(l.Oracle_UID)}">${esc(l.Oracle_UID)} · ${esc(l.Current_Holder_Name || 'no user')} (${esc(l.Current_Status)})</option>`).join('');
    if (keep && lics.some((l) => l.Oracle_UID === keep)) el.value = keep;
  }
  function clearUidFields() { ['Server_ID', 'Product', 'Product_Version', 'DB_Type', 'DB_Version', 'WLS_Version', 'User_Type', 'From_User', 'Description'].forEach((f) => { if (ef(f)) ef(f).value = ''; }); }
  function uidHint() {
    const d = allData[ef('Company_ID').value], uid = ef('Oracle_UID').value.trim().toUpperCase();
    const lic = d && uid ? d.licenses.find((l) => String(l.Oracle_UID).toUpperCase() === uid) : null;
    if ($('licInfo')) $('licInfo').innerHTML = lic && (entryMode === 'existing' || entryMode === 'shifting') ? `<div class="lic-info">
        <div><span>UID</span><b>${esc(lic.Oracle_UID)}</b></div><div><span>Current user</span><b>${esc(lic.Current_Holder_Name || '-')}</b></div>
        <div><span>Status</span><b>${esc(lic.Current_Status)}</b></div><div><span>Product</span><b>${esc(lic.Product_Column || lic.Product || '-')} ${esc(lic.Product_Version || '')}</b></div>
        <div><span>SID</span><b>${esc(lic.Server_ID || '-')}</b></div><div><span>User type</span><b>${esc(lic.User_Type || '-')}</b></div></div>` : '';
    $('uidHint').innerHTML = !uid ? '' : lic ? `Existing license · now with <b>${esc(lic.Current_Holder_Name || 'nobody')}</b> (${esc(lic.Current_Status)})` : 'New UID · a new license will be created';
    return lic;
  }
  // Picking an existing UID fills the license columns that are still empty
  function onUidPicked() {
    const lic = uidHint();
    if (!lic || entryEditing || entryMode === 'new') return; // New = a new UID, nothing to copy
    const set = (f, v) => { if (v != null && v !== '' && !ef(f).value) ef(f).value = v; };
    set('Server_ID', lic.Server_ID); set('Product', lic.Product_Column || lic.Product); set('Product_Version', lic.Product_Version);
    set('DB_Type', lic.DB_Type); set('DB_Version', lic.DB_Version); set('WLS_Version', lic.WLS_Version); set('User_Type', lic.User_Type);
    set('From_User', lic.Current_Holder_Name);
    if (entryMode !== 'new') ef('Status').value = 'Active';
    const pw = PROD_WORD[lic.Product_Column || lic.Usage_Product || lic.Product] || 'PPM';
    if (entryMode === 'existing') { set('Description', pw + ' ReInstallation'); set('To_User_Name', lic.Current_Holder_Name); set('User_Email', lic.Holder_Email); set('User_Contact_No', lic.Holder_Phone); }
    if (entryMode === 'shifting') set('Description', pw + ' Shifting');
  }
  // Picking a known person fills their phone and email
  function onPersonPicked(nameField, phoneField, emailField) {
    const d = allData[ef('Company_ID').value];
    const c = d && d.contacts.find((x) => x.Contact_Name.toLowerCase() === ef(nameField).value.trim().toLowerCase());
    if (!c) return;
    if (!ef(phoneField).value && c.Phone) ef(phoneField).value = c.Phone;
    if (!ef(emailField).value && c.Email) ef(emailField).value = c.Email;
  }
  // Request ID and License No are made from the FY date (the server makes the final number when saving)
  function refreshAutoIds() {
    if (!autoIds() || !ef('FY_Date')) return;
    const d = ef('FY_Date').value, all = Object.values(allData);
    if (entryMode === 'new') ef('Request_ID').value = CORE.nextRequestId(all.flatMap((x) => x.history), d) || '';
    if (ef('License_No')) ef('License_No').value = CORE.nextLicenseNo(all.flatMap((x) => x.licenses), d) || '';
  }

  function openEntryForm(row, preset, mode) {
    entryEditing = row ? row.Activity_ID : null;
    entryMode = row ? 'edit' : MODES[mode] ? mode : 'new';
    closeDrawer(); closeAddMenus();
    $('entryTitle').textContent = row ? `Edit entry · ${row.Request_ID || 'Request ID not set'}` : MODES[entryMode][0];
    $('entrySub').textContent = row ? 'Change any column and save. The license and the client dashboard update right away.' : MODES[entryMode][1];
    $('entryModal').dataset.mode = entryMode;
    $('entryFields').innerHTML = '<div id="entryLists"></div><div id="licInfo"></div>' + groupsFor(entryMode).map(([g, fs]) => `<fieldset><legend>${esc(g)}</legend><div class="ef-grid">${fs.map(fieldHTML).join('')}</div></fieldset>`).join('');
    $('entryError').textContent = '';
    $('entryDeleteBox').innerHTML = row ? '<button type="button" class="btn danger-outline" id="entryDelete">Delete entry</button>' : '';
    const v = row ? { ...row } : { Company_ID: data && (preset || currentPage() !== 'companies') ? data.company.Company_ID : '', Status: 'Active', License_Count: 1,
      Activity_Type: MODES[entryMode][2], Date_Opened: CORE.today(), Work_Status: 'Pending', ...(preset || {}) };
    fillLists(v.Company_ID);
    fillUidSelect();
    CORE.ENTRY_FIELDS.forEach(([f]) => { if (ef(f) && v[f] != null) ef(f).value = f === 'DB_Type' ? CORE.normDb(v[f]) : f === 'Work_Status' ? CORE.normWork(v[f]) : v[f]; });
    const co = companies.find((c) => c.Company_ID === ef('Company_ID').value);
    $('ef_Company_Name').value = co ? co.Company_Name : '';
    if (ef('Oracle_UID').tagName === 'SELECT') fillUidSelect(v.Oracle_UID);
    // Typing a company name picks that company (works for any number of companies)
    const pickCompany = (loose) => {
      const t = $('ef_Company_Name').value.trim().toLowerCase();
      let hit = companies.find((c) => c.Company_Name.toLowerCase() === t);
      if (!hit && loose && t) { const part = companies.filter((c) => c.Company_Name.toLowerCase().includes(t)); if (part.length === 1) hit = part[0]; }
      if (hit && loose) $('ef_Company_Name').value = hit.Company_Name;
      const id = hit ? hit.Company_ID : '';
      if (id !== ef('Company_ID').value) { ef('Company_ID').value = id; ef('Company_ID').dispatchEvent(new Event('change')); }
    };
    $('ef_Company_Name').addEventListener('input', () => pickCompany(false));
    $('ef_Company_Name').addEventListener('change', () => pickCompany(true));
    if (ef('FY_Date')) { ef('FY_Date').value = CORE.today(); ef('FY_Date').addEventListener('change', refreshAutoIds); refreshAutoIds(); }
    // Show only the columns this kind of entry needs
    const show = SHOW[entryMode];
    if (show) {
      CORE.ENTRY_FIELDS.forEach(([f]) => { const box = ef(f) && ef(f).closest('.ef'); if (box) box.classList.toggle('hidden', !show.includes(f)); });
      document.querySelectorAll('#entryFields fieldset').forEach((fs) => fs.classList.toggle('hidden', !fs.querySelector('.ef:not(.hidden)')));
      if (entryMode === 'shifting') ef('From_User').readOnly = true;
    }
    $('entryCloseOlder').closest('.check').classList.toggle('hidden', entryMode === 'existing' || entryMode === 'shifting');
    $('licInfo').innerHTML = '';
    $('entryCloseOlder').checked = true;
    if (preset && preset.Oracle_UID) onUidPicked(); else uidHint();
    ef('Company_ID').addEventListener('change', async () => {
      const cid = ef('Company_ID').value;
      if (cid && !allData[cid]) { try { allData[cid] = await api('GET', '/api/data?company=' + encodeURIComponent(cid)); } catch (e) { /* shown on save */ } }
      fillLists(ef('Company_ID').value); if (ef('Oracle_UID').tagName === 'SELECT') { clearUidFields(); fillUidSelect(); } uidHint(); });
    ef('Oracle_UID').addEventListener('change', () => { if (ef('Oracle_UID').tagName === 'SELECT') clearUidFields(); onUidPicked(); });
    ef('Oracle_UID').addEventListener('input', uidHint);
    ef('Contact_Person').addEventListener('change', () => onPersonPicked('Contact_Person', 'Contact_No', 'Contact_Email'));
    ef('To_User_Name').addEventListener('change', () => onPersonPicked('To_User_Name', 'User_Contact_No', 'User_Email'));
    ef('License_User_Name').addEventListener('change', () => { if (entryMode === 'new') onPersonPicked('License_User_Name', 'User_Contact_No', 'User_Email'); });
    if ($('entryDelete')) $('entryDelete').addEventListener('click', askDelete);
    $('entryModal').classList.remove('hidden');
    document.body.classList.add('no-scroll');
    (row ? ef('Description') : !ef('Company_ID').value ? $('ef_Company_Name') : entryMode === 'new' ? ef('Region') : ef('Oracle_UID')).focus();
  }
  function closeEntryForm() { $('entryModal').classList.add('hidden'); document.body.classList.remove('no-scroll'); entryEditing = null; }
  $('entryModal').addEventListener('click', (e) => { if (e.target.closest('[data-entry-close]')) closeEntryForm(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('entryModal').classList.contains('hidden')) closeEntryForm(); });

  function askDelete() {
    $('entryDeleteBox').innerHTML = '<span class="confirm-del">Delete for good? <button type="button" class="btn small danger" id="entryDeleteYes">Yes, delete</button> <button type="button" class="btn small outline" id="entryDeleteNo">No</button></span>';
    $('entryDeleteNo').addEventListener('click', () => { $('entryDeleteBox').innerHTML = '<button type="button" class="btn danger-outline" id="entryDelete">Delete entry</button>'; $('entryDelete').addEventListener('click', askDelete); });
    $('entryDeleteYes').addEventListener('click', async () => {
      try {
        const id = entryEditing, r = await api('DELETE', '/api/entries/' + id);
        closeEntryForm();
        await afterEntryChange(r.Company_ID);
        toast('Entry deleted');
      } catch (err) { $('entryError').textContent = err.message; }
    });
  }

  $('entryForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const entry = {};
    CORE.ENTRY_FIELDS.forEach(([f]) => { if (ef(f)) entry[f] = ef(f).value.trim(); });
    if (ef('FY_Date')) { entry.FY_Date = ef('FY_Date').value; delete entry.FY; delete entry.Month; }
    if (entryMode === 'existing' || entryMode === 'shifting') delete entry.Request_ID;
    const missing = REQUIRED.filter((f) => !entry[f]);
    if (entryMode === 'shifting' && !entry.To_User_Name) missing.push('To_User_Name');
    if (missing.length) { $('entryError').textContent = 'Please fill: ' + missing.map((f) => LABEL[f]).join(', ') + '.'; (missing[0] === 'Company_ID' ? $('ef_Company_Name') : ef(missing[0])).focus(); return; }
    const known = (allData[entry.Company_ID] || { licenses: [] }).licenses.some((l) => String(l.Oracle_UID).toUpperCase() === entry.Oracle_UID.toUpperCase());
    if (entryMode === 'new' && known) { $('entryError').textContent = `UID ${entry.Oracle_UID.toUpperCase()} already exists for this company. Use Existing or Shifting instead.`; ef('Oracle_UID').focus(); return; }
    if ((entryMode === 'existing' || entryMode === 'shifting') && !known) { $('entryError').textContent = 'Choose a UID this company already has.'; ef('Oracle_UID').focus(); return; }
    if (entryMode === 'shifting' && entry.From_User && entry.From_User.toLowerCase() === entry.To_User_Name.toLowerCase()) { $('entryError').textContent = 'The New User is the same as the Old user. Type the person who gets the license now.'; ef('To_User_Name').focus(); return; }
    const btn = $('entrySave'); btn.disabled = true; btn.textContent = 'Saving...';
    try {
      const body = { entry, closeOlder: entryMode === 'existing' || entryMode === 'shifting' ? true : $('entryCloseOlder').checked, mode: entryEditing ? 'edit' : entryMode };
      const r = entryEditing ? await api('PUT', '/api/entries/' + entryEditing, body) : await api('POST', '/api/entries', body);
      const was = entryEditing;
      closeEntryForm();
      await afterEntryChange(r.Company_ID);
      const uidTxt = entry.Oracle_UID.toUpperCase();
      toast(was ? 'Entry saved' : entryMode === 'new' ? `New license ${r.License_No} added (Request ${r.Request_ID}) for UID ${uidTxt}` : `${entryMode === 'shifting' ? 'Shifting' : 'Existing'} entry saved for UID ${uidTxt}`);
    } catch (err) {
      $('entryError').textContent = err.message;
    } finally { btn.disabled = false; btn.textContent = 'Save entry'; }
  });
  // Reload that company so every page (and the company cards) show the change
  async function afterEntryChange(companyId) {
    if (companyId) {
      allData[companyId] = await api('GET', '/api/data?company=' + encodeURIComponent(companyId));
      if ($('companyPick').value !== companyId && currentPage() !== 'companies') $('companyPick').value = companyId;
      if ($('companyPick').value === companyId) { data = allData[companyId]; renderCompany(); }
    }
    openPage();
  }
  document.addEventListener('click', (e) => {
    const tog = e.target.closest('[data-add-toggle]');
    if (tog) {
      const pop = tog.nextElementSibling, open = pop.classList.contains('hidden');
      closeAddMenus();
      if (open) { pop.classList.remove('hidden'); tog.setAttribute('aria-expanded', 'true'); pop.querySelector('button').focus(); }
      return;
    }
    if (!e.target.closest('.add-pop')) closeAddMenus();
    const add = e.target.closest('[data-add-entry]');
    if (add) { openEntryForm(null, null, add.dataset.addEntry); return; }
    const forUid = e.target.closest('[data-new-for-uid]');
    if (forUid) { openEntryForm(null, { Oracle_UID: forUid.dataset.newForUid }, forUid.dataset.mode || 'existing'); return; }
    const edit = e.target.closest('[data-edit-entry]');
    if (edit) { const row = data.history.find((h) => String(h.Activity_ID) === edit.dataset.editEntry); if (row) openEntryForm(row); }
  });
  function closeAddMenus() {
    document.querySelectorAll('.add-pop').forEach((p) => p.classList.add('hidden'));
    document.querySelectorAll('[data-add-toggle]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAddMenus(); });
  async function showStorage() {
    $('storeNote').classList.add('hidden');
    if (user.role !== 'admin') return;
    try { storage = await api('GET', '/api/storage'); } catch (e) { return; }
    let msg = '', cls = 'info';
    if (storage.kind !== 'memory' && storage.kind !== 'browser' && !storage.ok) { cls = 'bad'; msg = '<b>The database is connected but cannot be reached.</b> New entries cannot be saved right now. Check the Upstash database in Vercel → Storage. Details: ' + esc(storage.error || ''); }
    $('storeNote').className = 'store-note ' + cls;
    $('storeNote').innerHTML = msg;
    $('storeNote').classList.toggle('hidden', !msg);
  }

  async function start(session) {
    token = session.token; user = session.user;
    try { sessionStorage.setItem('p6_session', JSON.stringify(session)); } catch (e) { /* ignore */ }
    closeLogin(); closeLoginPop();
    $('publicView').classList.add('hidden'); $('menuPublic').classList.add('hidden');
    $('appView').classList.remove('hidden'); $('menuApp').classList.remove('hidden');
    $('whoBox').classList.remove('hidden'); $('chatFab').classList.remove('hidden');
    $('whoName').textContent = user.role === 'admin' ? 'RPMC Admin' : user.name;
    $('newQueryBtn').classList.toggle('hidden', user.role === 'admin');
    $('tkCompany').classList.toggle('hidden', user.role !== 'admin');
    document.querySelectorAll('.admin-only').forEach((el) => el.classList.toggle('hidden', user.role !== 'admin'));
    buildMenu();
    if (user.role === 'admin') {
      companies = await api('GET', '/api/companies');
      $('companyPick').innerHTML = companies.map((c) => `<option value="${esc(c.Company_ID)}">${esc(c.Company_Name)}</option>`).join('');
      $('tkCompany').innerHTML = '<option value="">All companies</option>' + companies.map((c) => `<option value="${esc(c.Company_ID)}">${esc(c.Company_Name)}</option>`).join('');
      for (const c of companies) allData[c.Company_ID] = await api('GET', '/api/data?company=' + encodeURIComponent(c.Company_ID));
      await loadCompany(companies[0].Company_ID);
    } else {
      await loadCompany(user.companyId);
    }
    await refreshTickets();
    await showStorage();
    document.title = (user.role === 'admin' ? 'RPMC Admin' : user.name) + ' | RPMC P6 License Portal';
    toast('Welcome, ' + (user.role === 'admin' ? user.name : user.name + ' team'));
    openPage();
  }
  function logout() {
    token = null; user = null; data = null; allData = {}; tickets = []; openTicket = null; openMsgs = []; chatMode = 'home';
    try { sessionStorage.removeItem('p6_session'); } catch (e) { /* ignore */ }
    ['appView', 'menuApp', 'whoBox', 'chatFab', 'chat'].forEach((id) => $(id).classList.add('hidden'));
    $('publicView').classList.remove('hidden'); $('menuPublic').classList.remove('hidden');
    $('clientForm').reset(); $('adminForm').reset();
    ['tkSearch', 'coSearch'].forEach((id) => { $(id).value = ''; }); ['tkStatus', 'tkCompany', 'coFilter'].forEach((id) => { $(id).value = ''; }); $('coSort').value = 'name';
    document.title = 'RPMC Infosolutions | P6 License Portal';
    history.replaceState(null, '', location.pathname + location.search);
    openPublic();
    window.scrollTo(0, 0);
  }
  $('logoutBtn').addEventListener('click', logout);
  // ================= Passwords =================
  const pwRule = (p) => (p.length < 8 ? 'The new password must have at least 8 characters.' : !/[A-Za-z]/.test(p) || !/[0-9]/.test(p) ? 'The new password must have letters and numbers.' : '');
  // Forgot password: swap the sign-in form for the forgot form inside the same popup
  function showForgot(who, on) {
    const form = $(who === 'admin' ? 'adminForm' : 'clientForm'), fg = $(who === 'admin' ? 'adminForgot' : 'clientForgot');
    form.classList.toggle('hidden', on); fg.classList.toggle('hidden', !on);
    fg.querySelectorAll('.form-error, .form-ok').forEach((x) => { x.textContent = ''; });
    if (on) {
      if (who === 'admin') { fg.querySelector('.fg-step1').classList.remove('hidden'); fg.querySelector('.fg-step2').classList.add('hidden'); $('afUser').value = $('aUser').value.trim(); $('afUser').focus(); }
      else { $('cfUser').value = $('cUser').value.trim(); $('cfUser').focus(); fg.querySelector('button[type=submit]').disabled = false; }
    } else form.querySelector('input').focus();
  }
  document.addEventListener('click', (e) => {
    const f = e.target.closest('[data-forgot]'); if (f) showForgot(f.dataset.forgot, true);
    const b = e.target.closest('[data-forgot-back]'); if (b) showForgot(b.dataset.forgotBack, false);
  });
  $('adminForgot').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fg = $('adminForgot'), err = fg.querySelector('.form-error'), ok = fg.querySelector('.form-ok');
    const step2 = !fg.querySelector('.fg-step2').classList.contains('hidden');
    err.textContent = ''; ok.textContent = '';
    const btn = fg.querySelector(step2 ? '[data-step=reset]' : '[data-step=send]'), label = btn.textContent;
    try {
      btn.disabled = true; btn.textContent = 'Please wait...';
      if (!step2) {
        if (!$('afUser').value.trim()) throw new Error('Please enter the admin username.');
        const r = await api('POST', '/api/forgot', { role: 'admin', username: $('afUser').value.trim() });
        ok.textContent = r.message + (r.demoCode ? ` (Demo: your code is ${r.demoCode})` : '');
        fg.querySelector('.fg-step1').classList.add('hidden'); fg.querySelector('.fg-step2').classList.remove('hidden'); $('afCode').focus();
      } else {
        const p1 = $('afPass').value, bad = !/^\d{6}$/.test($('afCode').value.trim()) ? 'Please type the 6-digit code.' : pwRule(p1) || (p1 !== $('afPass2').value ? 'The two new passwords are not the same.' : '');
        if (bad) throw new Error(bad);
        await api('POST', '/api/reset', { username: $('afUser').value.trim(), code: $('afCode').value.trim(), password: p1 });
        ['afCode', 'afPass', 'afPass2'].forEach((id) => { $(id).value = ''; });
        showForgot('admin', false);
        $('aUser').value = $('afUser').value.trim(); $('aPass').focus();
        $('adminForm').querySelector('.form-error').textContent = '';
        toast('Password changed. Please sign in with the new password.');
      }
    } catch (ex) { err.textContent = ex.message; } finally { btn.disabled = false; btn.textContent = label; }
  });
  $('clientForgot').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fg = $('clientForgot'), err = fg.querySelector('.form-error'), ok = fg.querySelector('.form-ok'), btn = fg.querySelector('button[type=submit]');
    err.textContent = ''; ok.textContent = '';
    const body = { role: 'client', username: $('cfUser').value.trim(), name: $('cfName').value.trim(), contact: $('cfContact').value.trim() };
    if (!body.username || !body.name || !body.contact) { err.textContent = 'Please fill all three boxes.'; return; }
    btn.disabled = true;
    try { const r = await api('POST', '/api/forgot', body); ok.textContent = r.message; }
    catch (ex) { err.textContent = ex.message; btn.disabled = false; }
  });

  // Change password (signed in) and Reset password for a company (RPMC admin)
  let pwFor = null; // null = my own password, or a Company_ID
  function openPw(companyId) {
    pwFor = companyId || null;
    const co = pwFor && companies.find((c) => c.Company_ID === pwFor);
    $('pwTitle').textContent = co ? `Reset password · ${co.Company_Name}` : 'Change password';
    $('pwSub').textContent = co ? 'Set a new password for this company, then share it with them. Use at least 8 characters with letters and numbers.' : 'Use at least 8 characters with letters and numbers.';
    $('pwCurrentBox').classList.toggle('hidden', Boolean(co));
    $('pwForm').reset(); $('pwForm').querySelector('.form-error').textContent = '';
    $('pwModal').classList.remove('hidden'); document.body.classList.add('no-scroll');
    (co ? $('pwNew') : $('pwCurrent')).focus();
  }
  function closePw() { $('pwModal').classList.add('hidden'); document.body.classList.remove('no-scroll'); }
  $('pwBtn').addEventListener('click', () => openPw(null));
  $('pwModal').addEventListener('click', (e) => { if (e.target.closest('[data-pw-close]')) closePw(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('pwModal').classList.contains('hidden')) closePw(); });
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-reset-pw]'); if (b) openPw(b.dataset.resetPw); });
  $('pwForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('pwForm').querySelector('.form-error'), p1 = $('pwNew').value;
    const bad = (!pwFor && !$('pwCurrent').value ? 'Please type your current password.' : '') || pwRule(p1) || (p1 !== $('pwNew2').value ? 'The two new passwords are not the same.' : '');
    if (bad) { err.textContent = bad; return; }
    $('pwSave').disabled = true;
    try {
      if (pwFor) await api('PUT', '/api/companies/' + encodeURIComponent(pwFor) + '/password', { password: p1 });
      else await api('POST', '/api/password', { current: $('pwCurrent').value, next: p1 });
      const co = pwFor && companies.find((c) => c.Company_ID === pwFor);
      closePw();
      toast(co ? `New password set for ${co.Company_Name}. Share it with them.` : 'Your password has been changed.');
    } catch (ex) { err.textContent = ex.message; } finally { $('pwSave').disabled = false; }
  });

  // Two separate sign in forms. role = 'client' or 'admin'. Each one only accepts its own type of account.
  document.querySelectorAll('#clientForm, #adminForm').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = form.querySelector('.form-error'), btn = form.querySelector('button[type=submit]');
      const [u, p] = form.querySelectorAll('input');
      err.textContent = '';
      btn.disabled = true; btn.innerHTML = '<span class="spin"></span>Checking...';
      try {
        const session = await api('POST', '/api/login', { role: form.dataset.role, username: u.value.trim(), password: p.value });
        history.replaceState(null, '', location.pathname + location.search);
        await start(session);
      } catch (ex) {
        err.textContent = ex.message === 'Failed to fetch' ? 'Could not reach the server. Please try again.' : ex.message;
      } finally {
        btn.disabled = false; btn.textContent = 'Sign in';
      }
    });
  });

  openPublic();

  // Stay signed in after a page refresh (until the tab is closed)
  try {
    const saved = sessionStorage.getItem('p6_session');
    if (saved) start(JSON.parse(saved)).catch(() => logout());
  } catch (e) { /* ignore */ }
}

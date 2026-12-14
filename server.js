// server.js - the main backend file.
//   On your computer:  npm start   (then open http://localhost:3000)
//   On Vercel:         Vercel imports this file and runs the exported "app".
const express = require('express');
const crypto = require('crypto');
const path = require('path');
require('dotenv').config();
const db = require('./db');
const mailer = require('./mailer');

const app = express();
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ------------------------------------------------------------
// LOGIN TOKEN
// After login we give the browser a signed "token". The browser sends it
// back with every request, so we know who it is (company or RPMC admin).
// Nobody can change it, because it is signed with SECRET from .env.
// ------------------------------------------------------------
const SECRET = process.env.SECRET || 'change-this-to-a-long-random-text';
const HOURS = 12;
const sign = (data) => crypto.createHmac('sha256', SECRET).update(data).digest('base64url');

function makeToken(user) {
  const body = Buffer.from(JSON.stringify({ ...user, exp: Date.now() + HOURS * 3600e3 })).toString('base64url');
  return body + '.' + sign(body);
}
function readToken(token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const good = sign(body);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  const user = JSON.parse(Buffer.from(body, 'base64url').toString());
  return user.exp > Date.now() ? user : null;
}
// Middleware: only lets the request through if the token is valid
function needLogin(req, res, next) {
  const user = readToken((req.headers.authorization || '').replace('Bearer ', ''));
  if (!user) return res.status(401).json({ error: 'Please sign in again.' });
  req.user = user;
  next();
}
const isAdmin = (req) => req.user.role === 'admin';
// Admin can look at any company (?company=C001). A company only sees itself.
const companyFor = (req) => (isAdmin(req) ? String(req.query.company || '') : req.user.companyId);
const clean = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
// Wraps every route so database errors give a clear message instead of crashing
const safe = (fn) => (req, res) => fn(req, res).catch((err) => {
  console.error('Error:', err.message);
  const known = /^(Could not save|The database cannot)/.test(err.message);
  res.status(500).json({ error: known ? err.message : 'Server error. Please check the database connection.' });
});

// ------------------------------------------------------------
// POST /api/login   { role, username, password }
// role = 'admin'  -> RPMC Admin Login page: only RPMC staff accounts (Admin_Users)
// role = 'client' -> Client Login page: only company accounts (Company_Master)
// ------------------------------------------------------------
app.post('/api/login', safe(async (req, res) => {
  const role = req.body.role === 'admin' ? 'admin' : 'client';
  const username = clean(req.body.username, 50).toLowerCase();
  const password = clean(req.body.password, 100);
  if (!username || !password) return res.status(400).json({ error: 'Please enter username and password.' });

  if (role === 'admin') {
    const admin = await db.findAdmin(username, password);
    if (!admin) return res.status(401).json({ error: 'Invalid RPMC admin username or password.' });
    const user = { role: 'admin', name: admin.Full_Name, adminId: admin.Admin_ID };
    return res.json({ token: makeToken(user), user });
  }
  const company = await db.findCompany(username, password);
  if (!company) return res.status(401).json({ error: 'Invalid company username or password.' });
  const user = { role: 'company', companyId: company.Company_ID, name: company.Company_Name };
  res.json({ token: makeToken(user), user });
}));

// ------------------------------------------------------------
// PASSWORDS
// ------------------------------------------------------------
// Simple limit: a few tries per person per hour (stops someone guessing or spamming)
const hits = new Map();
function tooMany(key, max) {
  const now = Date.now(), list = (hits.get(key) || []).filter((t) => t > now - 3600e3);
  list.push(now); hits.set(key, list);
  return list.length > max;
}
const ip = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
function passwordProblem(p) {
  if (p.length < 8) return 'The new password must have at least 8 characters.';
  if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) return 'The new password must have letters and numbers.';
  return null;
}

// POST /api/password  { current, next }  - signed-in user changes their own password
app.post('/api/password', needLogin, safe(async (req, res) => {
  const current = clean(req.body.current, 100), next = clean(req.body.next, 100);
  const bad = passwordProblem(next) || (next === current ? 'The new password must be different from the current one.' : null);
  if (bad) return res.status(400).json({ error: bad });
  if (tooMany('pw:' + (req.user.adminId || req.user.companyId), 10)) return res.status(429).json({ error: 'Too many tries. Please wait an hour.' });
  const kind = isAdmin(req) ? 'admin' : 'company';
  const id = isAdmin(req) ? req.user.adminId : req.user.companyId;
  if (!id) return res.status(401).json({ error: 'Please sign in again.' });
  const err = await db.changePassword(kind, id, current, next);
  if (err) return res.status(400).json({ error: err });
  res.json({ ok: true });
}));

// POST /api/forgot  { role, username, name, contact }
//   admin  -> a 6-digit code is emailed to sales@rpmc.co.in (valid 10 minutes)
//   client -> a reset request is emailed to sales@rpmc.co.in and added to the support inbox
app.post('/api/forgot', safe(async (req, res) => {
  const role = req.body.role === 'admin' ? 'admin' : 'client';
  const username = clean(req.body.username, 50).toLowerCase();
  if (!username) return res.status(400).json({ error: 'Please enter the username.' });
  if (tooMany('forgot:' + ip(req), 8) || tooMany('forgot:' + username, 4)) return res.status(429).json({ error: 'Too many requests. Please try again in an hour.' });
  if (role === 'admin') {
    if (!mailer.ready()) return res.status(503).json({ error: 'Password emails are not set up yet. Please ask the website owner to add the email key (see README).' });
    const r = await db.startAdminReset(username);
    if (r.tooMany) return res.status(429).json({ error: 'Too many codes were sent. Please try again in an hour.' });
    if (r.ok) {
      try { await mailer.sendMail('RPMC portal: admin password reset code', `A password reset was asked for the RPMC admin login "${username}".\n\nCode: ${r.code}\n\nThe code works for 10 minutes. If nobody at RPMC asked for this, you can ignore this email.`); }
      catch (e) { return res.status(502).json({ error: 'The email could not be sent. Please try again later.' }); }
    }
    return res.json({ ok: true, message: `If the username is correct, a 6-digit code has been sent to ${mailer.MAIL_TO}.` });
  }
  const name = clean(req.body.name, 100), contact = clean(req.body.contact, 150);
  if (!name || !contact) return res.status(400).json({ error: 'Please enter your name and a phone number or email.' });
  const co = await db.companyByUsername(username);
  if (co) {
    const text = `Password reset request\nCompany: ${co.Company_Name} (username "${username}")\nName: ${name}\nPhone / email: ${contact}\n\nRPMC: open Companies, find this company and click "Reset password", then share the new password with the person.`;
    await db.createTicket({ Company_ID: co.Company_ID, Raised_By: name, Subject: 'Password reset request', Category: 'Password reset', Priority: 'High' }, text);
    if (mailer.ready()) { try { await mailer.sendMail(`RPMC portal: password reset request from ${co.Company_Name}`, text); } catch (e) { /* the request is still in the support inbox */ } }
  }
  res.json({ ok: true, message: 'Thank you. Your request has been sent to RPMC. They will contact you with a new password.' });
}));

// POST /api/reset  { username, code, password }  - admin sets a new password with the emailed code
app.post('/api/reset', safe(async (req, res) => {
  const username = clean(req.body.username, 50).toLowerCase(), code = clean(req.body.code, 10), next = clean(req.body.password, 100);
  if (tooMany('reset:' + ip(req), 15)) return res.status(429).json({ error: 'Too many tries. Please wait an hour.' });
  const bad = passwordProblem(next);
  if (bad) return res.status(400).json({ error: bad });
  const err = await db.finishAdminReset(username, code, next);
  if (err) return res.status(400).json({ error: err });
  res.json({ ok: true });
}));

// PUT /api/companies/:id/password  { password }  - RPMC admin sets a new password for a company
app.put('/api/companies/:id/password', needLogin, safe(async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Only RPMC can do this.' });
  const next = clean(req.body.password, 100), bad = passwordProblem(next);
  if (bad) return res.status(400).json({ error: bad });
  const id = clean(req.params.id, 10);
  if (!(await db.getCompanies()).some((c) => c.Company_ID === id)) return res.status(404).json({ error: 'Company not found.' });
  await db.setCompanyPassword(id, next);
  res.json({ ok: true });
}));

// GET /api/companies  (admin only) - list of all client companies
app.get('/api/companies', needLogin, safe(async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Only RPMC can see this.' });
  res.json(await db.getCompanies());
}));

// GET /api/data  - licenses, contacts and history of ONE company
app.get('/api/data', needLogin, safe(async (req, res) => {
  const data = await db.getCompanyData(companyFor(req));
  if (!data) return res.status(404).json({ error: 'Company not found.' });
  res.json(data);
}));

// GET /api/storage (admin) - where changes are saved, so the page can warn if they are not kept
app.get('/api/storage', needLogin, safe(async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Only RPMC can see this.' });
  res.json(await db.storageStatus());
}));

// ------------------------------------------------------------
// LICENSE ENTRIES (RPMC admin only) - one entry = one row of the Excel license sheet
//   POST   /api/entries        add a new entry
//   PUT    /api/entries/:id    change an entry (id = Sr No)
//   DELETE /api/entries/:id    delete an entry
// The client sees the change the next time their page loads.
// ------------------------------------------------------------
const onlyAdmin = (req, res, next) => (isAdmin(req) ? next() : res.status(403).json({ error: 'Only RPMC can change licenses.' }));
const entryBody = (req) => (req.body && typeof req.body.entry === 'object' && req.body.entry) || {};
// mode: 'new' (new UID), 'existing' (UID the company has), 'shifting' (move a UID to another user), 'edit'
const entryOptions = (req) => ({
  closeOlder: req.body && req.body.closeOlder !== false,
  mode: ['new', 'existing', 'shifting', 'edit'].includes(req.body && req.body.mode) ? req.body.mode : 'edit',
});

app.post('/api/entries', needLogin, onlyAdmin, safe(async (req, res) => {
  const out = await db.saveEntry(entryBody(req), null, entryOptions(req));
  if (out.errors) return res.status(400).json({ error: out.errors.join(' ') });
  res.json({ ok: true, Activity_ID: out.entry.Activity_ID, Request_ID: out.entry.Request_ID, License_No: out.license.License_No, Company_ID: out.entry.Company_ID });
}));

app.put('/api/entries/:id', needLogin, onlyAdmin, safe(async (req, res) => {
  const out = await db.saveEntry(entryBody(req), Number(req.params.id), entryOptions(req));
  if (out.errors) return res.status(400).json({ error: out.errors.join(' ') });
  res.json({ ok: true, Activity_ID: out.entry.Activity_ID, Request_ID: out.entry.Request_ID, License_No: out.license.License_No, Company_ID: out.entry.Company_ID });
}));

app.delete('/api/entries/:id', needLogin, onlyAdmin, safe(async (req, res) => {
  const out = await db.deleteEntry(Number(req.params.id));
  if (out.errors) return res.status(404).json({ error: out.errors.join(' ') });
  res.json({ ok: true, Company_ID: out.companyId });
}));

// ------------------------------------------------------------
// SUPPORT CHAT
// ------------------------------------------------------------
// GET /api/tickets - company: its own tickets. Admin: every company's tickets.
app.get('/api/tickets', needLogin, safe(async (req, res) => {
  res.json(await db.listTickets(isAdmin(req) ? null : req.user.companyId));
}));

// POST /api/tickets - a company raises a new query
app.post('/api/tickets', needLogin, safe(async (req, res) => {
  if (isAdmin(req)) return res.status(403).json({ error: 'Only a company can raise a query.' });
  const t = {
    Company_ID: req.user.companyId,
    Raised_By: clean(req.body.raisedBy, 150) || 'Company user',
    Subject: clean(req.body.subject, 200),
    Category: clean(req.body.category, 50) || 'Other',
    Priority: ['Normal', 'High', 'Urgent'].includes(req.body.priority) ? req.body.priority : 'Normal',
    Oracle_UID: clean(req.body.oracleUid, 30) || null,
  };
  const message = clean(req.body.message, 4000);
  if (!t.Subject || !message) return res.status(400).json({ error: 'Please write a subject and a message.' });
  const id = await db.createTicket(t, message);
  res.json({ Ticket_ID: id });
}));

// Checks the ticket exists and this user may see it
async function ticketFor(req, res) {
  const t = await db.getTicket(Number(req.params.id));
  if (!t || (!isAdmin(req) && t.Company_ID !== req.user.companyId)) {
    res.status(404).json({ error: 'Ticket not found.' });
    return null;
  }
  return t;
}

// GET /api/tickets/:id - one ticket with all its messages
app.get('/api/tickets/:id', needLogin, safe(async (req, res) => {
  const t = await ticketFor(req, res);
  if (t) res.json({ ticket: t, messages: await db.getMessages(t.Ticket_ID) });
}));

// POST /api/tickets/:id/messages - send a message (company or RPMC)
app.post('/api/tickets/:id/messages', needLogin, safe(async (req, res) => {
  const t = await ticketFor(req, res);
  if (!t) return;
  const text = clean(req.body.message, 4000);
  if (!text) return res.status(400).json({ error: 'Please write a message.' });
  const name = isAdmin(req) ? req.user.name : clean(req.body.senderName, 150) || t.Raised_By;
  await db.addMessage(t.Ticket_ID, isAdmin(req) ? 'rpmc' : 'company', name, text);
  res.json({ ok: true });
}));

// PATCH /api/tickets/:id - RPMC can set Open / Closed / Hold and edit remarks. A company can only mark its query Closed.
app.patch('/api/tickets/:id', needLogin, safe(async (req, res) => {
  const t = await ticketFor(req, res);
  if (!t) return;
  const changes = {};
  if (req.body.status !== undefined) {
    const allowed = isAdmin(req) ? ['Open', 'Closed', 'Hold'] : ['Closed'];
    if (!allowed.includes(req.body.status)) return res.status(400).json({ error: 'Status not allowed.' });
    changes.status = req.body.status;
  }
  if (req.body.remarks !== undefined) {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Only RPMC can edit remarks.' });
    changes.remarks = clean(req.body.remarks, 4000) || null;
  }
  if (!Object.keys(changes).length) return res.status(400).json({ error: 'Nothing to change.' });
  await db.updateTicket(t.Ticket_ID, changes);
  res.json({ ok: true });
}));

module.exports = app;

if (require.main === module) {
  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, () => {
    console.log(`RPMC P6 License Portal running at http://localhost:${PORT}`);
    console.log({ mysql: 'Data source: MySQL', upstash: 'Data source: Upstash Redis', redis: 'Data source: Redis (REDIS_URL)', file: 'Data source: data/portal-data.json (built from the Excel the first time)', memory: 'Data source: memory only - changes are NOT kept' }[db.storageKind]);
  });
}

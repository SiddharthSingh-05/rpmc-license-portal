// db.js - all the code that READS and SAVES data lives here.
//
// If DB_HOST is set in .env   -> uses your MySQL database (database.sql).
// If DB_HOST is NOT set       -> uses store.js: Upstash Redis on Vercel (free),
//                                or data/portal-data.json on your computer.
// The rules for adding / changing a license entry are in public/portal-core.js.
const mysql = require('mysql2/promise');
require('dotenv').config();
const store = require('./store');
const core = require('./public/portal-core');

const useMySQL = Boolean(process.env.DB_HOST);
const storageKind = useMySQL ? 'mysql' : store.kind;

const pool = useMySQL
  ? mysql.createPool({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT) || 3306,
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME || 'p6_license_portal',
      dateStrings: true, // dates come back as text like '2026-04-02'
      waitForConnections: true,
      connectionLimit: 10,
      ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
    })
  : null;

const countedAs = core.countedAs;
const COUNT_SQL = "CASE User_Type WHEN '01:01' THEN 1 WHEN '01:02' THEN 0.5 ELSE 0 END";
// Current local date-time as 'YYYY-MM-DD HH:MM:SS'
const now = () => {
  const d = new Date(), z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
};
const today = () => now().slice(0, 10);
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
const companyNameIn = (ds, id) => (ds.companies.find((c) => c.Company_ID === id) || {}).Company_Name;

// ============================================================
// LOGIN
// ============================================================
// Passwords are stored hashed ("s1$salt$hash", scrypt). Old plain-text passwords
// still work and are turned into a hash the first time that user signs in.
const crypto = require('crypto');
function hashPassword(plain) {
  const salt = crypto.randomBytes(16);
  return 's1$' + salt.toString('base64') + '$' + crypto.scryptSync(String(plain), salt, 32).toString('base64');
}
function checkPassword(stored, plain) {
  stored = String(stored || ''); plain = String(plain || '');
  if (!stored || !plain) return false;
  if (stored.startsWith('s1$')) {
    const [, salt, hash] = stored.split('$');
    const want = Buffer.from(hash, 'base64'), got = crypto.scryptSync(plain, Buffer.from(salt, 'base64'), 32);
    return want.length === got.length && crypto.timingSafeEqual(want, got);
  }
  const a = Buffer.from(stored), b = Buffer.from(plain);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
// Emergency admin password from Vercel settings (only if you set ADMIN_RESET_PASSWORD, 12+ characters)
const emergencyAdmin = (plain) => { const e = process.env.ADMIN_RESET_PASSWORD || ''; return e.length >= 12 && plain === e; };

async function accountRow(kind, username) {
  const table = kind === 'admin' ? 'Admin_Users' : 'Company_Master';
  if (useMySQL) {
    const cols = kind === 'admin' ? 'Admin_ID AS id, Full_Name AS name' : 'Company_ID AS id, Company_Name AS name';
    const [rows] = await pool.query(`SELECT ${cols}, Username, Password FROM ${table} WHERE Username = ?`, [username]);
    return rows[0] || null;
  }
  const s = await store.load();
  const r = (kind === 'admin' ? s.admins : s.companies).find((x) => String(x.Username).toLowerCase() === username);
  return r ? { id: kind === 'admin' ? r.Admin_ID : r.Company_ID, name: kind === 'admin' ? r.Full_Name : r.Company_Name, Username: r.Username, Password: r.Password } : null;
}
async function savePasswordHash(kind, id, hash) {
  if (useMySQL) {
    await pool.query(kind === 'admin' ? 'UPDATE Admin_Users SET Password = ? WHERE Admin_ID = ?' : 'UPDATE Company_Master SET Password = ? WHERE Company_ID = ?', [hash, id]);
    return;
  }
  await store.change((s) => {
    const r = (kind === 'admin' ? s.admins : s.companies).find((x) => (kind === 'admin' ? x.Admin_ID : x.Company_ID) === id);
    if (r) r.Password = hash;
  });
}
async function login(kind, username, password) {
  const r = await accountRow(kind, username);
  if (!r) return null;
  const ok = checkPassword(r.Password, password);
  if (!ok && !(kind === 'admin' && emergencyAdmin(password))) return null;
  if (ok && !String(r.Password).startsWith('s1$')) { try { await savePasswordHash(kind, r.id, hashPassword(password)); } catch (e) { /* keep working */ } }
  return { id: r.id, name: r.name, username: r.Username };
}
async function findAdmin(username, password) {
  const r = await login('admin', username, password);
  return r ? { Admin_ID: r.id, Full_Name: r.name } : null;
}
async function findCompany(username, password) {
  const r = await login('company', username, password);
  return r ? { Company_ID: r.id, Company_Name: r.name } : null;
}
// Signed-in user changes their own password
async function changePassword(kind, id, current, next) {
  let r;
  if (useMySQL) {
    const [rows] = await pool.query(kind === 'admin' ? 'SELECT Password FROM Admin_Users WHERE Admin_ID = ?' : 'SELECT Password FROM Company_Master WHERE Company_ID = ?', [id]);
    r = rows[0];
  } else {
    const s = await store.load();
    r = (kind === 'admin' ? s.admins : s.companies).find((x) => (kind === 'admin' ? x.Admin_ID : x.Company_ID) === id);
  }
  if (!r) return 'Account not found.';
  if (!checkPassword(r.Password, current) && !(kind === 'admin' && emergencyAdmin(current))) return 'Your current password is not correct.';
  await savePasswordHash(kind, id, hashPassword(next));
  return null;
}
// RPMC admin sets a new password for a company
async function setCompanyPassword(companyId, next) { await savePasswordHash('company', companyId, hashPassword(next)); }

// One-time codes for "Forgot password" (admin). Only a hash of the code is kept.
async function resetTable() {
  await pool.query(`CREATE TABLE IF NOT EXISTS Password_Resets (Username VARCHAR(50) PRIMARY KEY, Code_Hash VARCHAR(100), Expires BIGINT, Tries INT, Sent_Times VARCHAR(200))`);
}
async function getReset(username) {
  if (useMySQL) { await resetTable(); const [rows] = await pool.query('SELECT * FROM Password_Resets WHERE Username = ?', [username]); const r = rows[0]; return r ? { codeHash: r.Code_Hash, expires: Number(r.Expires), tries: r.Tries, sent: JSON.parse(r.Sent_Times || '[]') } : null; }
  return ((await store.load()).resets || {})[username] || null;
}
async function putReset(username, v) {
  if (useMySQL) {
    await resetTable();
    if (!v) { await pool.query('DELETE FROM Password_Resets WHERE Username = ?', [username]); return; }
    await pool.query('REPLACE INTO Password_Resets (Username, Code_Hash, Expires, Tries, Sent_Times) VALUES (?, ?, ?, ?, ?)', [username, v.codeHash, v.expires, v.tries, JSON.stringify(v.sent)]);
    return;
  }
  await store.change((s) => { s.resets = s.resets || {}; if (v) s.resets[username] = v; else delete s.resets[username]; });
}
async function startAdminReset(username) {
  const r = await accountRow('admin', username);
  if (!r) return { ok: false };
  const old = (await getReset(username)) || { sent: [] };
  const hourAgo = Date.now() - 3600e3, sent = (old.sent || []).filter((t) => t > hourAgo);
  if (sent.length >= 3) return { ok: false, tooMany: true };
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await putReset(username, { codeHash: hashPassword(code), expires: Date.now() + 10 * 60e3, tries: 0, sent: sent.concat(Date.now()) });
  return { ok: true, code, name: r.name };
}
async function finishAdminReset(username, code, next) {
  const v = await getReset(username);
  if (!v || !v.codeHash || v.expires < Date.now()) return 'The code has expired. Please ask for a new code.';
  if (v.tries >= 5) return 'Too many wrong codes. Please ask for a new code.';
  if (!checkPassword(v.codeHash, code)) { await putReset(username, { ...v, tries: v.tries + 1 }); return 'The code is not correct.'; }
  const r = await accountRow('admin', username);
  if (!r) return 'The code is not correct.';
  await savePasswordHash('admin', r.id, hashPassword(next));
  await putReset(username, { sent: v.sent, codeHash: null, expires: 0, tries: 0 });
  return null;
}
async function companyByUsername(username) { const r = await accountRow('company', username); return r ? { Company_ID: r.id, Company_Name: r.name } : null; }

// ============================================================
// LICENSE DATA
// ============================================================
async function getCompanies() {
  if (useMySQL) {
    const [rows] = await pool.query('SELECT Company_ID, Company_Name, Website FROM Company_Master ORDER BY Company_ID');
    return rows;
  }
  return (await store.load()).companies.map(({ Company_ID, Company_Name, Website }) => ({ Company_ID, Company_Name, Website: Website || null }));
}

// Licenses, contacts and history of ONE company
async function getCompanyData(companyId) {
  if (!useMySQL) return core.companyData(await store.load(), companyId);
  const [[company]] = await pool.query('SELECT Company_ID, Company_Name, Website FROM Company_Master WHERE Company_ID = ?', [companyId]);
  if (!company) return null;
  const [licenses] = await pool.query(
    `SELECT l.*, ${COUNT_SQL.replace(/User_Type/g, 'l.User_Type')} AS Counted_As,
            c.Contact_Name AS Current_Holder_Name, c.Email AS Holder_Email, c.Phone AS Holder_Phone
       FROM License_Master l LEFT JOIN Company_Contacts c ON c.Contact_ID = l.Current_Holder_ID
      WHERE l.Company_ID = ? ORDER BY l.Oracle_UID`, [companyId]);
  const [contacts] = await pool.query('SELECT * FROM Company_Contacts WHERE Company_ID = ? ORDER BY Contact_ID', [companyId]);
  const [history] = await pool.query(
    `SELECT a.*, l.Oracle_UID, t.Contact_Name AS To_User_Name, ${COUNT_SQL.replace(/User_Type/g, 'a.User_Type')} AS Counted_As
       FROM License_Activity a JOIN License_Master l ON l.License_No = a.License_No
       LEFT JOIN Company_Contacts t ON t.Contact_ID = a.To_User_ID
      WHERE a.Company_ID = ? ORDER BY a.Activity_ID DESC`, [companyId]);
  const num = (r) => ({ ...r, Counted_As: Number(r.Counted_As), ...(r.License_Count != null ? { License_Count: Number(r.License_Count) } : {}) });
  return { company, licenses: licenses.map(num), contacts, history: history.map(num) };
}

// ---------- Add / change / delete one license entry (one row of the Excel sheet) ----------
// MySQL: read the tables, apply the same rules, then write back only the rows that changed.
async function mysqlApply(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const q = async (sql) => (await conn.query(sql))[0];
    const ds = {
      companies: await q('SELECT Company_ID, Company_Name, Website FROM Company_Master'),
      contacts: await q('SELECT * FROM Company_Contacts FOR UPDATE'),
      licenses: await q('SELECT * FROM License_Master FOR UPDATE'),
      activity: (await q('SELECT * FROM License_Activity FOR UPDATE')).map((a) => ({ ...a, License_Count: a.License_Count == null ? null : Number(a.License_Count) })),
    };
    const out = fn(ds);
    if (out.errors) { await conn.rollback(); return out; }
    const t = out.touched;
    const upsert = async (table, row) => {
      const cols = Object.keys(row);
      await conn.query(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (?) ON DUPLICATE KEY UPDATE ${cols.map((c) => `${c} = VALUES(${c})`).join(', ')}`, [cols.map((c) => row[c])]);
    };
    for (const id of t.contacts) await upsert('Company_Contacts', ds.contacts.find((c) => c.Contact_ID === id));
    for (const no of t.licenses) { const l = ds.licenses.find((x) => x.License_No === no); if (l) await upsert('License_Master', l); }
    for (const id of t.activity) { const a = ds.activity.find((x) => x.Activity_ID === id); if (a) await upsert('License_Activity', a); }
    for (const id of t.deletedActivity) await conn.query('DELETE FROM License_Activity WHERE Activity_ID = ?', [id]);
    for (const no of t.deletedLicenses) await conn.query('DELETE FROM License_Master WHERE License_No = ?', [no]);
    await conn.commit();
    return out;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}
const apply = (fn) => (useMySQL ? mysqlApply(fn) : store.change(fn));

async function saveEntry(entry, activityId, options) {
  return apply((ds) => core.saveEntry(ds, entry, activityId, options));
}
async function deleteEntry(activityId) {
  return apply((ds) => core.deleteEntry(ds, activityId));
}

// ============================================================
// SUPPORT CHAT
// ============================================================
// List tickets. companyId = null means ALL companies (admin).
async function listTickets(companyId) {
  if (useMySQL) {
    const [rows] = await pool.query(
      `SELECT t.*, c.Company_Name,
              (SELECT Message FROM Support_Messages m WHERE m.Ticket_ID = t.Ticket_ID ORDER BY Message_ID DESC LIMIT 1) AS Last_Message,
              (SELECT COUNT(*) FROM Support_Messages m WHERE m.Ticket_ID = t.Ticket_ID) AS Message_Count
         FROM Support_Tickets t JOIN Company_Master c ON c.Company_ID = t.Company_ID
        WHERE (? IS NULL OR t.Company_ID = ?)
        ORDER BY t.Updated_At DESC, t.Ticket_ID DESC`, [companyId, companyId]);
    return rows;
  }
  const s = await store.load();
  return s.tickets.filter((t) => !companyId || t.Company_ID === companyId)
    .map((t) => {
      const msgs = s.messages.filter((m) => m.Ticket_ID === t.Ticket_ID);
      return { ...t, Company_Name: companyNameIn(s, t.Company_ID), Last_Message: (msgs[msgs.length - 1] || {}).Message || null, Message_Count: msgs.length };
    })
    .sort((a, b) => String(b.Updated_At).localeCompare(String(a.Updated_At)) || b.Ticket_ID - a.Ticket_ID);
}

async function getTicket(id) {
  if (useMySQL) {
    const [rows] = await pool.query(
      'SELECT t.*, c.Company_Name FROM Support_Tickets t JOIN Company_Master c ON c.Company_ID = t.Company_ID WHERE t.Ticket_ID = ?', [id]);
    return rows[0] || null;
  }
  const s = await store.load();
  const t = s.tickets.find((x) => x.Ticket_ID === id);
  return t ? { ...t, Company_Name: companyNameIn(s, t.Company_ID) } : null;
}

async function getMessages(ticketId) {
  if (useMySQL) {
    const [rows] = await pool.query('SELECT * FROM Support_Messages WHERE Ticket_ID = ? ORDER BY Message_ID', [ticketId]);
    return rows;
  }
  return (await store.load()).messages.filter((m) => m.Ticket_ID === ticketId);
}

// A company message on a Closed query opens it again. RPMC replies do not change the status.
function pushMessage(s, ticketId, senderType, senderName, text) {
  s.messages.push({ Message_ID: Math.max(0, ...s.messages.map((m) => m.Message_ID)) + 1, Ticket_ID: ticketId,
    Sender_Type: senderType, Sender_Name: senderName, Message: text, Sent_At: now() });
  const t = s.tickets.find((x) => x.Ticket_ID === ticketId);
  if (t) {
    if (senderType === 'company' && t.Status === 'Closed') { t.Status = 'Open'; t.Date_Closed = null; t.Days_To_Close = null; }
    t.Updated_At = now();
  }
}

// Create a ticket + its first message
async function createTicket(t, firstMessage) {
  if (useMySQL) {
    const [[co]] = await pool.query('SELECT Company_Name FROM Company_Master WHERE Company_ID = ?', [t.Company_ID]);
    const [r] = await pool.query(
      `INSERT INTO Support_Tickets (Company_ID, Client_Org, Raised_By, Subject, Category, Priority, Oracle_UID, Query_Month, Date_Opened, Status)
       VALUES (?, ?, ?, ?, ?, ?, ?, DATE_FORMAT(CURDATE(), '%b %Y'), CURDATE(), 'Open')`,
      [t.Company_ID, co ? co.Company_Name : null, t.Raised_By, t.Subject, t.Category, t.Priority, t.Oracle_UID || null]);
    await pool.query("UPDATE Support_Tickets SET Query_ID = CONCAT('WEB', LPAD(Ticket_ID, 4, '0')) WHERE Ticket_ID = ?", [r.insertId]);
    await addMessage(r.insertId, 'company', t.Raised_By, firstMessage);
    return r.insertId;
  }
  return store.change((s) => {
    const id = Math.max(0, ...s.tickets.map((x) => x.Ticket_ID)) + 1;
    const d = new Date();
    s.tickets.push({ Ticket_ID: id, Query_ID: 'WEB' + String(id).padStart(4, '0'), Company_ID: t.Company_ID, Client_Org: companyNameIn(s, t.Company_ID) || null,
      Raised_By: t.Raised_By, Subject: t.Subject, Category: t.Category, Priority: t.Priority, Oracle_UID: t.Oracle_UID || null,
      Assigned_To: null, Issue_Owner: null, Query_Month: d.toLocaleString('en-GB', { month: 'short' }) + ' ' + d.getFullYear(),
      Date_Opened: today(), Date_Closed: null, Duration_Days: null, Days_To_Close: null, Status: 'Open', Remarks: null, Created_At: now(), Updated_At: now() });
    pushMessage(s, id, 'company', t.Raised_By, firstMessage);
    return id;
  });
}

async function addMessage(ticketId, senderType, senderName, text) {
  if (useMySQL) {
    await pool.query('INSERT INTO Support_Messages (Ticket_ID, Sender_Type, Sender_Name, Message) VALUES (?, ?, ?, ?)',
      [ticketId, senderType, senderName, text]);
    await pool.query(senderType === 'company'
      ? "UPDATE Support_Tickets SET Status = IF(Status = 'Closed', 'Open', Status), Date_Closed = IF(Status = 'Open', NULL, Date_Closed), Updated_At = NOW() WHERE Ticket_ID = ?"
      : 'UPDATE Support_Tickets SET Updated_At = NOW() WHERE Ticket_ID = ?', [ticketId]);
    return;
  }
  await store.change((s) => { pushMessage(s, ticketId, senderType, senderName, text); });
}

// Change status (Open / Closed / Hold) and, for RPMC, the remarks
async function updateTicket(ticketId, changes) {
  const { status, remarks } = changes;
  if (useMySQL) {
    if (status) {
      await pool.query(
        `UPDATE Support_Tickets SET Status = ?, Date_Closed = IF(? = 'Closed', COALESCE(Date_Closed, CURDATE()), NULL),
                Days_To_Close = IF(? = 'Closed', DATEDIFF(COALESCE(Date_Closed, CURDATE()), Date_Opened), NULL), Updated_At = NOW() WHERE Ticket_ID = ?`,
        [status, status, status, ticketId]);
    }
    if (remarks !== undefined) await pool.query('UPDATE Support_Tickets SET Remarks = ?, Updated_At = NOW() WHERE Ticket_ID = ?', [remarks, ticketId]);
    return;
  }
  await store.change((s) => {
    const t = s.tickets.find((x) => x.Ticket_ID === ticketId);
    if (!t) return;
    if (status) {
      t.Status = status;
      if (status === 'Closed') { t.Date_Closed = t.Date_Closed || today(); t.Days_To_Close = t.Date_Opened ? daysBetween(t.Date_Opened, t.Date_Closed) : null; }
      else { t.Date_Closed = null; t.Days_To_Close = null; }
    }
    if (remarks !== undefined) t.Remarks = remarks;
    t.Updated_At = now();
  });
}

async function storageStatus() {
  if (useMySQL) return { kind: 'mysql', permanent: true, ok: true, error: null, settings: ['DB_HOST'] };
  return store.status();
}

module.exports = {
  changePassword, setCompanyPassword, startAdminReset, finishAdminReset, companyByUsername, hashPassword, checkPassword,
  useMySQL, storageKind, storageStatus, countedAs, findAdmin, findCompany, getCompanies, getCompanyData, saveEntry, deleteEntry,
  listTickets, getTicket, getMessages, createTicket, addMessage, updateTicket,
};

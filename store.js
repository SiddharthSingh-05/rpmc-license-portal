// store.js - keeps ALL portal data (companies, licenses, history, contacts, chats)
// when you do not use MySQL. It picks the place to save automatically:
//
//   1. Upstash Redis (free) through its REST address - when Vercel has added
//      KV_REST_API_URL + KV_REST_API_TOKEN or UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
//      (also with a prefix, for example STORAGE_KV_REST_API_URL).
//   2. Any Redis database through REDIS_URL / KV_URL (redis:// or rediss://).
//   3. A file on your computer: data/portal-data.json (when you run "npm start").
//   4. Memory only - on Vercel with no database connected. Changes are LOST after a while.
//
// The first time, the data is copied from sampleData.js (made from the Excel file).
const fs = require('fs');
const path = require('path');
const sample = require('./sampleData');

const KEY = process.env.STORE_KEY || 'rpmc-portal-data-v1';
const FILE = process.env.STORE_FILE || path.join(__dirname, 'data', 'portal-data.json');
const ON_VERCEL = Boolean(process.env.VERCEL);
const env = process.env;

// Find the database settings Vercel added, whatever prefix they got
function findRest() {
  const urlKey = Object.keys(env).find((k) => /(^|_)(KV_REST_API_URL|UPSTASH_REDIS_REST_URL)$/.test(k) && /^https?:\/\//.test(env[k] || ''));
  if (!urlKey) return null;
  const tokenKey = urlKey.replace(/URL$/, 'TOKEN');
  return env[tokenKey] ? { url: env[urlKey].replace(/\/$/, ''), token: env[tokenKey], names: [urlKey, tokenKey] } : null;
}
function findRedisUrl() {
  const k = Object.keys(env).find((x) => /(^|_)(REDIS_URL|KV_URL)$/.test(x) && /^rediss?:\/\//.test(env[x] || ''));
  return k ? { url: env[k], names: [k] } : null;
}
const REST = findRest();
const TCP = REST ? null : findRedisUrl();
const kind = REST ? 'upstash' : TCP ? 'redis' : ON_VERCEL ? 'memory' : 'file';
const settingNames = (REST || TCP || { names: [] }).names;

const fresh = () => JSON.parse(JSON.stringify(sample));
let memory = null;
let lastError = null;

// ---- Upstash REST ----
async function rest(command) {
  const r = await fetch(REST.url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + REST.token, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || body.error) throw new Error('Upstash: ' + (body.error || 'HTTP ' + r.status));
  return body.result;
}
// ---- Redis over redis:// ----
let tcpClient = null;
async function tcp() {
  if (tcpClient && tcpClient.isOpen) return tcpClient;
  const { createClient } = require('redis');
  tcpClient = createClient({ url: TCP.url, socket: { connectTimeout: 8000, reconnectStrategy: (n) => (n > 3 ? false : 500) } });
  tcpClient.on('error', (e) => { lastError = e.message; });
  await tcpClient.connect();
  return tcpClient;
}
async function dbGet() { return REST ? rest(['GET', KEY]) : (await tcp()).get(KEY); }
async function dbSet(text) { return REST ? rest(['SET', KEY, text]) : (await tcp()).set(KEY, text); }

// Read the whole dataset
async function load() {
  if (kind === 'upstash' || kind === 'redis') {
    try {
      const text = await dbGet();
      lastError = null;
      if (text) return (memory = JSON.parse(text));
      const ds = fresh();
      await dbSet(JSON.stringify(ds));
      return (memory = ds);
    } catch (e) {
      // The database could not be reached: keep the website working with the last data we had
      lastError = e.message;
      console.error('Database read failed:', e.message);
      return memory || fresh();
    }
  }
  if (kind === 'file') {
    try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { /* first run */ }
    const ds = fresh();
    await save(ds);
    return ds;
  }
  if (!memory) memory = fresh();
  return memory;
}

// Save the whole dataset
async function save(ds) {
  if (kind === 'upstash' || kind === 'redis') {
    try { await dbSet(JSON.stringify(ds)); lastError = null; memory = ds; return; }
    catch (e) { lastError = e.message; throw new Error('Could not save to the database: ' + e.message); }
  }
  if (kind === 'file') {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(ds));
    return;
  }
  memory = ds;
}

// Changes are done one after another, so two saves at the same time do not overwrite each other
let queue = Promise.resolve();
function change(fn) {
  const run = queue.then(async () => {
    const ds = await load();
    if (lastError) throw new Error('The database cannot be reached right now, so nothing was saved. Please try again.');
    const out = await fn(ds);
    if (!(out && out.errors)) await save(ds); // nothing is saved when the form has a mistake
    return out;
  });
  queue = run.catch(() => {});
  return run;
}

// For the admin page: is saving switched on and working?
async function status() {
  if (kind === 'upstash' || kind === 'redis') await load();
  return { kind, permanent: kind !== 'memory', ok: !lastError, error: lastError, settings: settingNames };
}

module.exports = { kind, load, save, change, status };

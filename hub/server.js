#!/usr/bin/env node
/*
 * AB Jarvis local Wi-Fi hub (Phase 2).
 * Zero dependencies: Node.js built-ins only. No npm install, no purchases.
 *
 * Serves the Jarvis app from the parent folder and a small local state API.
 * Data stays on this computer, in hub/data/. Pairing uses a 6-digit PIN
 * shown in this terminal; each paired device gets its own random token
 * (only its SHA-256 hash is stored) and can be revoked at any time.
 *
 * Security rules:
 * - Run only on a trusted home Wi-Fi. NEVER port-forward or expose this
 *   server to the internet.
 * - Default is plain HTTP on the local network (PIN + token still required
 *   for the API). Use --https for encrypted local traffic with a
 *   self-signed certificate (browsers will show a warning you must accept).
 */
'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFileSync, spawnSync } = require('child_process');

const APP_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const DEVICES_FILE = path.join(DATA_DIR, 'devices.json');
const CERT_FILE = path.join(DATA_DIR, 'hub-cert.pem');
const KEY_FILE = path.join(DATA_DIR, 'hub-key.pem');

const args = process.argv.slice(2);
const useHttps = args.includes('--https');
const portArg = args.find((a) => a.startsWith('--port='));
const PORT = Number(process.env.PORT || (portArg ? portArg.split('=')[1] : 8787));
const HOST = process.env.HOST || '0.0.0.0';
const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB JSON limit
const PAIR_MAX_FAILURES = 5;
const PAIR_WINDOW_MS = 10 * 60 * 1000;

// A fresh PIN every start: pairing is only possible while AB can see this
// terminal. Already-paired devices keep working with their tokens.
const PIN = String(crypto.randomInt(0, 1000000)).padStart(6, '0');

// Only these app files are served. Everything else (hub/, supabase/, data)
// is never reachable over HTTP.
const STATIC_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
  '/service-worker.js': ['service-worker.js', 'text/javascript; charset=utf-8'],
  '/README.md': ['README.md', 'text/markdown; charset=utf-8'],
  '/ROADMAP.md': ['ROADMAP.md', 'text/markdown; charset=utf-8'],
  '/SYNC-SETUP.md': ['SYNC-SETUP.md', 'text/markdown; charset=utf-8'],
  '/LICENSE': ['LICENSE', 'text/plain; charset=utf-8'],
};

fs.mkdirSync(DATA_DIR, { recursive: true });

function atomicWriteJson(file, value) {
  const tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function loadDevices() {
  const list = readJson(DEVICES_FILE, []);
  return Array.isArray(list) ? list : [];
}

function saveDevices(list) {
  atomicWriteJson(DEVICES_FILE, list);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function findDeviceByToken(token) {
  if (!token) return null;
  const hash = hashToken(token);
  return loadDevices().find((d) => safeEqual(d.tokenHash, hash)) || null;
}

const pairFailures = new Map(); // ip -> [timestamps]

function pairRateLimited(ip) {
  const now = Date.now();
  const recent = (pairFailures.get(ip) || []).filter((t) => now - t < PAIR_WINDOW_MS);
  pairFailures.set(ip, recent);
  return recent.length >= PAIR_MAX_FAILURES;
}

function recordPairFailure(ip) {
  const list = pairFailures.get(ip) || [];
  list.push(Date.now());
  pairFailures.set(ip, list);
}

function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
      "img-src 'self' data:; connect-src 'self' http: https:; " +
      "manifest-src 'self'; base-uri 'none'; form-action 'none'"
  );
  res.setHeader('Cache-Control', 'no-store');
}

function corsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Jarvis-Pin');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Access-Control-Max-Age', '600');
}

function sendJson(res, status, value) {
  securityHeaders(res);
  corsHeaders(res);
  const body = JSON.stringify(value);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJsonBody(req) {
  const text = await readBody(req);
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error('Invalid JSON'), { status: 400 });
  }
}

function bearerToken(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

// Admin access: the current terminal PIN, or any paired device token.
function isAdmin(req, body) {
  if (body && body.pin && safeEqual(body.pin, PIN)) return true;
  if (req.headers['x-jarvis-pin'] && safeEqual(req.headers['x-jarvis-pin'], PIN)) return true;
  return Boolean(findDeviceByToken(bearerToken(req)));
}

async function handleApi(req, res, url) {
  const ip = req.socket.remoteAddress || 'unknown';

  if (req.method === 'OPTIONS') {
    securityHeaders(res);
    corsHeaders(res);
    res.writeHead(204);
    return res.end();
  }

  if (url.pathname === '/api/pair' && req.method === 'POST') {
    if (pairRateLimited(ip)) {
      return sendJson(res, 429, { error: 'Too many pairing attempts. Wait 10 minutes and try again.' });
    }
    const body = await readJsonBody(req);
    if (!body.pin || !safeEqual(body.pin, PIN)) {
      recordPairFailure(ip);
      return sendJson(res, 401, { error: 'Wrong PIN.' });
    }
    const deviceName = String(body.deviceName || 'Unnamed device').slice(0, 80);
    const token = crypto.randomBytes(32).toString('hex');
    const device = {
      id: crypto.randomBytes(8).toString('hex'),
      name: deviceName,
      tokenHash: hashToken(token),
      createdAt: new Date().toISOString(),
      lastSeenAt: new Date().toISOString(),
    };
    const devices = loadDevices();
    devices.push(device);
    saveDevices(devices);
    return sendJson(res, 200, { token, deviceId: device.id, deviceName });
  }

  if (url.pathname === '/api/state' && (req.method === 'GET' || req.method === 'PUT')) {
    const device = findDeviceByToken(bearerToken(req));
    if (!device) return sendJson(res, 401, { error: 'Pair this device first.' });
    if (req.method === 'GET') {
      const state = readJson(STATE_FILE, null);
      return sendJson(res, 200, state || { data: null, updatedAt: null });
    }
    const body = await readJsonBody(req);
    if (!body || typeof body.data !== 'object' || body.data === null || Array.isArray(body.data)) {
      return sendJson(res, 400, { error: 'Expected JSON like {"data": {...}}.' });
    }
    const record = { data: body.data, updatedAt: new Date().toISOString(), updatedBy: device.id };
    atomicWriteJson(STATE_FILE, record);
    const devices = loadDevices();
    const mine = devices.find((d) => d.id === device.id);
    if (mine) {
      mine.lastSeenAt = record.updatedAt;
      saveDevices(devices);
    }
    return sendJson(res, 200, { ok: true, updatedAt: record.updatedAt });
  }

  if (url.pathname === '/api/devices' && req.method === 'GET') {
    if (!isAdmin(req, null)) return sendJson(res, 401, { error: 'Admin PIN or paired device token required.' });
    const devices = loadDevices().map(({ id, name, createdAt, lastSeenAt }) => ({ id, name, createdAt, lastSeenAt }));
    return sendJson(res, 200, { devices });
  }

  if (url.pathname === '/api/devices/revoke' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!isAdmin(req, body)) return sendJson(res, 401, { error: 'Admin PIN or paired device token required.' });
    const devices = loadDevices();
    const next = devices.filter((d) => d.id !== body.deviceId);
    if (next.length === devices.length) return sendJson(res, 404, { error: 'Device not found.' });
    saveDevices(next);
    return sendJson(res, 200, { ok: true, revoked: body.deviceId });
  }

  if (url.pathname === '/api/health' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, app: 'ab-jarvis-hub' });
  }

  return sendJson(res, 404, { error: 'Not found.' });
}

function serveStatic(req, res, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return sendJson(res, 400, { error: 'Bad path.' });
  }
  const entry = STATIC_FILES[pathname];
  if (!entry) return sendJson(res, 404, { error: 'Not found.' });
  const filePath = path.join(APP_DIR, entry[0]);
  // Belt and braces: the resolved path must stay inside the app folder.
  if (!filePath.startsWith(APP_DIR + path.sep)) return sendJson(res, 403, { error: 'Forbidden.' });
  fs.readFile(filePath, (err, content) => {
    if (err) return sendJson(res, 404, { error: 'Not found.' });
    securityHeaders(res);
    res.writeHead(200, { 'Content-Type': entry[1] });
    res.end(req.method === 'HEAD' ? undefined : content);
  });
}

const handler = (req, res) => {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    return sendJson(res, 400, { error: 'Bad request.' });
  }
  const work = url.pathname.startsWith('/api/')
    ? handleApi(req, res, url)
    : Promise.resolve(serveStatic(req, res, url));
  Promise.resolve(work).catch((err) => {
    if (!res.headersSent) sendJson(res, err.status || 500, { error: err.message || 'Server error.' });
  });
};

function ensureSelfSignedCert() {
  if (fs.existsSync(CERT_FILE) && fs.existsSync(KEY_FILE)) return true;
  const result = spawnSync(
    'openssl',
    ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '825',
     '-keyout', KEY_FILE, '-out', CERT_FILE, '-subj', '/CN=ab-jarvis-hub'],
    { stdio: 'ignore' }
  );
  if (result.status !== 0) return false;
  try { fs.chmodSync(KEY_FILE, 0o600); } catch { /* best effort */ }
  return true;
}

function lanUrls(scheme) {
  const urls = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const iface of list || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        urls.push(`${scheme}://${iface.address}:${PORT}/`);
      }
    }
  }
  return urls;
}

function printQr(url) {
  // Optional and offline only: use a locally installed qrencode if present.
  // Never call an external QR service with the home address.
  try {
    const qr = execFileSync('qrencode', ['-t', 'ANSIUTF8', url], { encoding: 'utf8' });
    console.log(qr);
    console.log('Scan the QR code with the phone camera, or type the address above.');
  } catch {
    console.log('(Optional: install the free "qrencode" tool to show a QR code here.');
    console.log('Typing the address on the phone works just as well.)');
  }
}

function start() {
  let server;
  let scheme = 'http';
  if (useHttps) {
    if (!ensureSelfSignedCert()) {
      console.error('Could not create a self-signed certificate (is openssl installed?).');
      console.error('Start without --https for plain HTTP on trusted home Wi-Fi instead.');
      process.exit(1);
    }
    scheme = 'https';
    server = https.createServer(
      { cert: fs.readFileSync(CERT_FILE), key: fs.readFileSync(KEY_FILE) },
      handler
    );
  } else {
    server = http.createServer(handler);
  }

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use. Try: PORT=8788 node hub/server.js`);
    } else {
      console.error('Server error:', err.message);
    }
    process.exit(1);
  });

  server.listen(PORT, HOST, () => {
    const urls = lanUrls(scheme);
    console.log('');
    console.log('AB Jarvis local hub is running.');
    console.log('Data stays on this computer, in hub/data/. Nothing leaves home.');
    console.log('');
    console.log('Open Jarvis on this computer:');
    console.log(`  ${scheme}://localhost:${PORT}/`);
    if (urls.length) {
      console.log('Open Jarvis on phone / other laptop (same home Wi-Fi):');
      urls.forEach((u) => console.log('  ' + u));
      printQr(urls[0]);
    } else {
      console.log('No LAN address found. Connect this computer to home Wi-Fi and restart.');
    }
    console.log('');
    console.log(`Pairing PIN for new devices: ${PIN}`);
    console.log('(A new PIN is generated every start. Paired devices stay paired.)');
    console.log('');
    if (scheme === 'https') {
      console.log('HTTPS uses a self-signed certificate, so browsers will warn');
      console.log('"not private" the first time. On your own home network, choose');
      console.log('Advanced, then Proceed. Traffic is encrypted after that.');
    } else {
      console.log('Plain HTTP on your home Wi-Fi. The API still needs the PIN/token.');
      console.log('For encrypted local traffic, restart with: node hub/server.js --https');
    }
    console.log('');
    console.log('NEVER port-forward this server or expose it to the internet.');
    console.log('Stop the hub with Ctrl+C.');
    console.log('');
  });
}

if (require.main === module) start();

module.exports = { handler };

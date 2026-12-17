#!/usr/bin/env node
/*
 * AB Jarvis hub: one fixed main PC is the brain (Phase 2 + anywhere mesh).
 * Zero dependencies: Node.js built-ins only. No npm install, no purchases.
 *
 * The main PC AB carries runs this server. Every other device pairs with
 * the PIN shown in this terminal and connects to the main PC: on the same
 * Wi-Fi by local address, or from anywhere through AB's private Tailscale
 * network (see ANYWHERE-MESH.md). Data stays on the main PC, in hub/data/.
 *
 * What the hub does:
 * - Serves the Jarvis app and the local state API (sync through main PC).
 * - Presence: paired devices heartbeat; online means seen in the last 90s.
 * - Command queue: commands for a sleeping/offline device wait here and
 *   are delivered when that device wakes and polls. Expire after 7 days.
 * - Agent commands on the main PC: ONLY allowlisted safe actions
 *   (open_url https-only, open_routine defined locally by AB, notify,
 *   system_status). Never arbitrary shell from the network.
 *
 * Security rules:
 * - NEVER port-forward or expose this server to the public internet.
 *   Anywhere access goes through Tailscale's private network only.
 * - Pairing needs the 6-digit PIN from this terminal (fresh every start,
 *   rate-limited). Each device gets its own token; only its SHA-256 hash
 *   is stored, and any device can be revoked at any time.
 * - Default is plain HTTP (fine inside home Wi-Fi / Tailscale, which is
 *   already encrypted). Use --https for encrypted local traffic with a
 *   self-signed certificate (browsers will show a warning you must accept).
 */
'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFileSync, spawn, spawnSync } = require('child_process');

const APP_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const DEVICES_FILE = path.join(DATA_DIR, 'devices.json');
const COMMANDS_FILE = path.join(DATA_DIR, 'commands.json');
const AGENT_LOG_FILE = path.join(DATA_DIR, 'agent-log.json');
const CERT_FILE = path.join(DATA_DIR, 'hub-cert.pem');
const KEY_FILE = path.join(DATA_DIR, 'hub-key.pem');
// Routines are defined locally by AB on the main PC, never sent over the
// network. routines.local.json (gitignored) wins over the example file.
const ROUTINES_LOCAL_FILE = path.join(__dirname, 'routines.local.json');
const ROUTINES_FILE = path.join(__dirname, 'routines.json');

const args = process.argv.slice(2);
const useHttps = args.includes('--https');
const portArg = args.find((a) => a.startsWith('--port='));
const PORT = Number(process.env.PORT || (portArg ? portArg.split('=')[1] : 8787));
const HOST = process.env.HOST || '0.0.0.0';
const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB JSON limit
const PAIR_MAX_FAILURES = 5;
const PAIR_WINDOW_MS = 10 * 60 * 1000;
const ONLINE_WINDOW_MS = 90 * 1000; // heartbeat every 45s => online if <90s
const COMMAND_TTL_MS = 7 * 24 * 60 * 60 * 1000; // queued commands live 7 days
const MAX_COMMANDS_KEPT = 500;
const MAX_AGENT_LOG_KEPT = 500;
const MAX_PAYLOAD_BYTES = 16 * 1024;
const MAIN_PC_ID = 'main-pc';
const AGENT_DRY_RUN = process.env.JARVIS_AGENT_DRY_RUN === '1';
const STARTED_AT = Date.now();

// The only command types the hub will ever accept. Anything else is
// rejected, including anything that smells like a shell command.
const COMMAND_TYPES = ['open_url', 'open_routine', 'notify', 'system_status'];

// A fresh PIN every start: pairing is only possible while AB can see this
// terminal. Already-paired devices keep working with their tokens.
const PIN = String(crypto.randomInt(0, 1000000)).padStart(6, '0');

// Only these app files are served. Everything else (hub/, supabase/, data,
// routines) is never reachable over HTTP.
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

function isOnline(device, now) {
  const seen = Date.parse(device.lastSeenAt || '');
  return Number.isFinite(seen) && now - seen < ONLINE_WINDOW_MS;
}

// What other paired devices may see. Never includes token hashes.
function publicDevice(device, now) {
  return {
    id: device.id,
    name: device.name,
    platform: device.platform || '',
    createdAt: device.createdAt,
    lastSeenAt: device.lastSeenAt,
    online: isOnline(device, now),
    isMainPc: false,
  };
}

function mainPcPresence(now) {
  return {
    id: MAIN_PC_ID,
    name: 'Main PC (this computer)',
    platform: process.platform,
    createdAt: null,
    lastSeenAt: new Date(now).toISOString(),
    online: true,
    isMainPc: true,
  };
}

// Record that a device is awake right now (heartbeat, sync, poll, send).
function touchDevice(deviceId, fields) {
  const devices = loadDevices();
  const mine = devices.find((d) => d.id === deviceId);
  if (!mine) return null;
  mine.lastSeenAt = new Date().toISOString();
  if (fields) {
    if (fields.name) mine.name = String(fields.name).slice(0, 80);
    if (fields.platform) mine.platform = String(fields.platform).slice(0, 120);
  }
  saveDevices(devices);
  return mine;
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

// ---------- Command queue ----------

function loadCommands() {
  const list = readJson(COMMANDS_FILE, []);
  return Array.isArray(list) ? list : [];
}

// Drop expired commands and cap the history so the file stays small.
function pruneCommands(list, now) {
  const kept = list.filter((c) => {
    const expires = Date.parse(c.expiresAt || '');
    return !Number.isFinite(expires) || expires > now;
  });
  return kept.slice(-MAX_COMMANDS_KEPT);
}

function saveCommands(list) {
  atomicWriteJson(COMMANDS_FILE, pruneCommands(list, Date.now()));
}

function publicCommand(command) {
  return {
    id: command.id,
    targetDeviceId: command.targetDeviceId,
    fromDeviceId: command.fromDeviceId,
    fromDeviceName: command.fromDeviceName,
    type: command.type,
    payload: command.payload,
    status: command.status,
    createdAt: command.createdAt,
    updatedAt: command.updatedAt,
    expiresAt: command.expiresAt,
    result: command.result || null,
  };
}

// Validate a command before it enters the queue. Returns an error string,
// or '' when the command is acceptable. This is the security gate: only
// allowlisted types, https URLs only, routines must already exist locally.
function validateCommand(type, payload) {
  if (!COMMAND_TYPES.includes(type)) {
    return 'Unknown command type. Allowed: ' + COMMAND_TYPES.join(', ') + '.';
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return 'Command payload must be a JSON object.';
  }
  if (JSON.stringify(payload).length > MAX_PAYLOAD_BYTES) {
    return 'Command payload is too large.';
  }
  if (type === 'open_url') {
    let url;
    try {
      url = new URL(String(payload.url || ''));
    } catch {
      return 'open_url needs a valid url.';
    }
    if (url.protocol !== 'https:') return 'open_url only opens https URLs.';
    if (url.username || url.password) return 'open_url URLs must not contain credentials.';
  }
  if (type === 'notify') {
    const message = String(payload.message || '').trim();
    if (!message) return 'notify needs a message.';
    if (message.length > 500) return 'notify message is too long (500 characters max).';
  }
  if (type === 'open_routine') {
    const name = String(payload.name || '').trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9 _-]{0,59}$/.test(name)) {
      return 'open_routine needs a routine name (letters, numbers, spaces, - or _).';
    }
  }
  return '';
}

// ---------- Agent execution on the main PC ----------

function loadRoutines() {
  const raw = fs.existsSync(ROUTINES_LOCAL_FILE)
    ? readJson(ROUTINES_LOCAL_FILE, null)
    : readJson(ROUTINES_FILE, null);
  const routines = raw && typeof raw === 'object' ? raw.routines : null;
  return routines && typeof routines === 'object' && !Array.isArray(routines)
    ? routines
    : {};
}

function logAgent(entry) {
  const list = readJson(AGENT_LOG_FILE, []);
  const kept = (Array.isArray(list) ? list : []).slice(-(MAX_AGENT_LOG_KEPT - 1));
  kept.push(Object.assign({ at: new Date().toISOString() }, entry));
  atomicWriteJson(AGENT_LOG_FILE, kept);
}

// Launch a program without a shell. Resolves once spawned (or on spawn
// error). Detached so the hub never waits on a GUI app.
function launch(command, argv) {
  if (AGENT_DRY_RUN) {
    return Promise.resolve({ dryRun: true, wouldRun: [command].concat(argv) });
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = (value) => { if (!settled) { settled = true; resolve(value); } };
    try {
      const child = spawn(command, argv, { detached: true, stdio: 'ignore', shell: false });
      child.on('error', (err) => done({ error: err.message }));
      child.on('spawn', () => { child.unref(); done({ launched: true }); });
      setTimeout(() => { try { child.unref(); } catch { /* already gone */ } done({ launched: true }); }, 1500);
    } catch (err) {
      done({ error: err.message });
    }
  });
}

function openUrlOnMainPc(url) {
  if (process.platform === 'darwin') return launch('open', [url]);
  if (process.platform === 'win32') {
    // rundll32 opens the default browser without a shell in between.
    return launch('rundll32', ['url.dll,FileProtocolHandler', url]);
  }
  return launch('xdg-open', [url]);
}

async function runRoutineStep(step) {
  if (!step || typeof step !== 'object') return { error: 'Bad routine step.' };
  if (step.action === 'open_url') {
    const problem = validateCommand('open_url', { url: step.url });
    if (problem) return { error: problem };
    const opened = await openUrlOnMainPc(String(step.url));
    return Object.assign({ step: 'open_url', url: String(step.url) }, opened);
  }
  if (step.action === 'notify') {
    const message = String(step.message || '').slice(0, 500);
    console.log('[Jarvis routine] ' + message);
    return { step: 'notify', message, dryRun: AGENT_DRY_RUN || undefined };
  }
  if (typeof step.command === 'string' && step.command.trim()) {
    // A program AB wrote into his own local routines file. Executed with
    // an argument array and no shell, so nothing can chain extra commands.
    const argv = Array.isArray(step.args)
      ? step.args.slice(0, 20).map((a) => String(a).slice(0, 500))
      : [];
    const launched = await launch(step.command.trim(), argv);
    return Object.assign({ step: 'command', command: step.command.trim(), args: argv }, launched);
  }
  return { error: 'Routine step needs action open_url/notify or a local command.' };
}

// Execute one allowlisted action on the main PC. Returns {status, result}.
async function executeOnMainPc(command) {
  const { type, payload } = command;
  try {
    if (type === 'system_status') {
      return {
        status: 'done',
        result: {
          platform: process.platform,
          arch: process.arch,
          osRelease: os.release(),
          hostname: os.hostname(),
          uptimeSeconds: Math.round(os.uptime()),
          hubUptimeSeconds: Math.round((Date.now() - STARTED_AT) / 1000),
          totalMemoryMb: Math.round(os.totalmem() / 1048576),
          freeMemoryMb: Math.round(os.freemem() / 1048576),
          nodeVersion: process.version,
          dryRun: AGENT_DRY_RUN || undefined,
        },
      };
    }
    if (type === 'notify') {
      const message = String(payload.message || '').slice(0, 500);
      console.log('[Jarvis notify from ' + command.fromDeviceName + '] ' + message);
      return { status: 'done', result: { notified: true, message, dryRun: AGENT_DRY_RUN || undefined } };
    }
    if (type === 'open_url') {
      const opened = await openUrlOnMainPc(String(payload.url));
      if (opened.error) return { status: 'failed', result: opened };
      return { status: 'done', result: Object.assign({ url: String(payload.url) }, opened) };
    }
    if (type === 'open_routine') {
      const name = String(payload.name || '').trim();
      const routines = loadRoutines();
      const routine = routines[name];
      if (!routine) {
        return {
          status: 'failed',
          result: { error: 'No routine named "' + name + '" on the main PC. ' +
            'Add it to hub/routines.local.json there first.' },
        };
      }
      const steps = Array.isArray(routine.steps) ? routine.steps.slice(0, 10) : [];
      if (!steps.length) return { status: 'failed', result: { error: 'Routine "' + name + '" has no steps.' } };
      const results = [];
      for (const step of steps) results.push(await runRoutineStep(step));
      const failed = results.some((r) => r.error);
      return { status: failed ? 'failed' : 'done', result: { routine: name, steps: results } };
    }
    return { status: 'failed', result: { error: 'Unknown command type.' } };
  } catch (err) {
    return { status: 'failed', result: { error: err.message || 'Execution failed.' } };
  }
}

// ---------- API ----------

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
      platform: String(body.platform || '').slice(0, 120),
      tokenHash: hashToken(token),
      createdAt: new Date().toISOString(),
      lastSeenAt: new Date().toISOString(),
    };
    const devices = loadDevices();
    devices.push(device);
    saveDevices(devices);
    return sendJson(res, 200, { token, deviceId: device.id, deviceName });
  }

  if (url.pathname === '/api/heartbeat' && req.method === 'POST') {
    const device = findDeviceByToken(bearerToken(req));
    if (!device) return sendJson(res, 401, { error: 'Pair this device first.' });
    const body = await readJsonBody(req);
    const mine = touchDevice(device.id, {
      name: body.deviceName,
      platform: body.platform,
    });
    return sendJson(res, 200, {
      ok: true,
      device: publicDevice(mine || device, Date.now()),
      mainPc: mainPcPresence(Date.now()),
    });
  }

  if (url.pathname === '/api/state' && (req.method === 'GET' || req.method === 'PUT')) {
    const device = findDeviceByToken(bearerToken(req));
    if (!device) return sendJson(res, 401, { error: 'Pair this device first.' });
    if (req.method === 'GET') {
      touchDevice(device.id);
      const state = readJson(STATE_FILE, null);
      return sendJson(res, 200, state || { data: null, updatedAt: null });
    }
    const body = await readJsonBody(req);
    if (!body || typeof body.data !== 'object' || body.data === null || Array.isArray(body.data)) {
      return sendJson(res, 400, { error: 'Expected JSON like {"data": {...}}.' });
    }
    const record = { data: body.data, updatedAt: new Date().toISOString(), updatedBy: device.id };
    atomicWriteJson(STATE_FILE, record);
    touchDevice(device.id);
    return sendJson(res, 200, { ok: true, updatedAt: record.updatedAt });
  }

  if (url.pathname === '/api/devices' && req.method === 'GET') {
    if (!isAdmin(req, null)) return sendJson(res, 401, { error: 'Admin PIN or paired device token required.' });
    const now = Date.now();
    const devices = loadDevices().map((d) => publicDevice(d, now));
    return sendJson(res, 200, { devices, mainPc: mainPcPresence(now) });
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

  // Queue a command for the main PC or another paired device. Commands
  // for the main PC run immediately; commands for a device wait in the
  // queue until that device wakes and polls (up to 7 days).
  if (url.pathname === '/api/commands' && req.method === 'POST') {
    const sender = findDeviceByToken(bearerToken(req));
    if (!sender) return sendJson(res, 401, { error: 'Pair this device first.' });
    const body = await readJsonBody(req);
    const targetDeviceId = String(body.targetDeviceId || '');
    const type = String(body.type || '');
    const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};
    const problem = validateCommand(type, payload);
    if (problem) return sendJson(res, 400, { error: problem });
    if (targetDeviceId !== MAIN_PC_ID &&
        !loadDevices().some((d) => d.id === targetDeviceId)) {
      return sendJson(res, 404, { error: 'Target device not found. Pair it with the hub first.' });
    }
    if (type === 'open_routine' && targetDeviceId === MAIN_PC_ID &&
        !loadRoutines()[String(payload.name || '').trim()]) {
      return sendJson(res, 404, {
        error: 'No routine named "' + String(payload.name || '').trim() +
          '" on the main PC. Add it to hub/routines.local.json there first.',
      });
    }
    touchDevice(sender.id);
    const now = new Date();
    const command = {
      id: crypto.randomBytes(8).toString('hex'),
      targetDeviceId,
      fromDeviceId: sender.id,
      fromDeviceName: sender.name,
      type,
      payload,
      status: 'queued',
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + COMMAND_TTL_MS).toISOString(),
      result: null,
    };
    if (targetDeviceId === MAIN_PC_ID) {
      const outcome = await executeOnMainPc(command);
      command.status = outcome.status;
      command.result = outcome.result;
      command.updatedAt = new Date().toISOString();
      logAgent({
        commandId: command.id,
        fromDeviceName: sender.name,
        type,
        status: outcome.status,
        detail: outcome.result,
      });
    }
    const commands = loadCommands();
    commands.push(command);
    saveCommands(commands);
    return sendJson(res, 201, { command: publicCommand(command) });
  }

  // A device polling for its waiting commands (on wake, then regularly).
  // Queued and delivered-but-unacked commands are returned, so nothing is
  // lost if the device slept mid-delivery; the ack settles each one.
  if (url.pathname === '/api/commands/pending' && req.method === 'GET') {
    const device = findDeviceByToken(bearerToken(req));
    if (!device) return sendJson(res, 401, { error: 'Pair this device first.' });
    touchDevice(device.id);
    const now = Date.now();
    const commands = pruneCommands(loadCommands(), now);
    const pending = commands.filter((c) =>
      c.targetDeviceId === device.id &&
      (c.status === 'queued' || c.status === 'delivered'));
    pending.forEach((c) => {
      c.status = 'delivered';
      c.updatedAt = new Date(now).toISOString();
    });
    saveCommands(commands);
    return sendJson(res, 200, { commands: pending.map(publicCommand) });
  }

  // Recent command history this device sent or received (for the UI list).
  if (url.pathname === '/api/commands' && req.method === 'GET') {
    const device = findDeviceByToken(bearerToken(req));
    if (!device) return sendJson(res, 401, { error: 'Pair this device first.' });
    touchDevice(device.id);
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 30));
    const mine = pruneCommands(loadCommands(), Date.now())
      .filter((c) => c.fromDeviceId === device.id || c.targetDeviceId === device.id)
      .slice(-limit)
      .reverse();
    return sendJson(res, 200, { commands: mine.map(publicCommand) });
  }

  const ackMatch = url.pathname.match(/^\/api\/commands\/([A-Za-z0-9]+)\/ack$/);
  if (ackMatch && req.method === 'POST') {
    const device = findDeviceByToken(bearerToken(req));
    if (!device) return sendJson(res, 401, { error: 'Pair this device first.' });
    const body = await readJsonBody(req);
    const status = String(body.status || '');
    if (status !== 'done' && status !== 'failed') {
      return sendJson(res, 400, { error: 'Ack status must be "done" or "failed".' });
    }
    const commands = loadCommands();
    const command = commands.find((c) => c.id === ackMatch[1]);
    if (!command) return sendJson(res, 404, { error: 'Command not found.' });
    if (command.targetDeviceId !== device.id) {
      return sendJson(res, 403, { error: 'Only the target device can ack this command.' });
    }
    touchDevice(device.id);
    command.status = status;
    command.result = body.result === undefined ? null : body.result;
    if (JSON.stringify(command.result || '').length > MAX_PAYLOAD_BYTES) {
      command.result = { note: 'Result too large to store.' };
    }
    command.updatedAt = new Date().toISOString();
    saveCommands(commands);
    return sendJson(res, 200, { command: publicCommand(command) });
  }

  if (url.pathname === '/api/health' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, app: 'ab-jarvis-hub', mainPc: true, agent: true });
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
    console.log('AB Jarvis hub is running on this main PC (the brain).');
    console.log('Data stays on this computer, in hub/data/.');
    if (AGENT_DRY_RUN) console.log('Agent DRY RUN is on: actions are recorded, not launched.');
    console.log('');
    console.log('Open Jarvis on this computer:');
    console.log(`  ${scheme}://localhost:${PORT}/`);
    if (urls.length) {
      console.log('Open Jarvis on phone / other laptop (same Wi-Fi):');
      urls.forEach((u) => console.log('  ' + u));
      printQr(urls[0]);
    } else {
      console.log('No LAN address found. Connect this computer to Wi-Fi and restart.');
    }
    console.log('From anywhere: with Tailscale on every device, use');
    console.log(`  ${scheme}://${os.hostname().toLowerCase()}:${PORT}/`);
    console.log('  (your Tailscale MagicDNS name for this PC; see hub/ANYWHERE-MESH.md)');
    console.log('');
    console.log(`Pairing PIN for new devices: ${PIN}`);
    console.log('(A new PIN is generated every start. Paired devices stay paired.)');
    console.log('');
    if (scheme === 'https') {
      console.log('HTTPS uses a self-signed certificate, so browsers will warn');
      console.log('"not private" the first time. On your own network, choose');
      console.log('Advanced, then Proceed. Traffic is encrypted after that.');
    } else {
      console.log('Plain HTTP. Inside home Wi-Fi or Tailscale (already encrypted)');
      console.log('the PIN/token still guard the API. For encrypted local traffic');
      console.log('restart with: node hub/server.js --https');
    }
    console.log('');
    console.log('NEVER port-forward this server or expose it to the internet.');
    console.log('Keep this main PC awake and plugged in while you want Jarvis');
    console.log('reachable. Sleeping devices get queued commands when they wake.');
    console.log('Stop the hub with Ctrl+C.');
    console.log('');
  });
}

if (require.main === module) start();

module.exports = { handler };

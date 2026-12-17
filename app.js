// AB Jarvis - local-first browser assistant.
// Everything is stored in this browser's localStorage first.
// Phase 1b adds optional Supabase sync (see SYNC-SETUP.md): only after AB
// creates his own free project, pastes its URL + anon key, and signs in
// does anything upload, and only to that project. No sync configured =
// fully local, exactly like Phase 1. Export/Import JSON also still works.
// Phase 2 adds the optional main-PC hub (hub/server.js): pairing with the
// PIN in the hub window syncs state with AB's main PC, at home over Wi-Fi
// or from anywhere over his private Tailscale network. The Agent section
// adds device presence, a command queue for sleeping devices, and safe
// allowlisted actions on the main PC.

"use strict";

const MORNING_LINES = [
  "I am the best",
  "I can do it",
  "God is always with me",
  "I am a winner",
  "Today is my day"
];

const PERMISSION_KEYS = ["tasks", "reminders", "notes", "money", "health", "voice"];
const STORAGE_KEY = "abjarvis-v1";
// Sync settings/session live under separate keys so they can never leak
// into the Jarvis state, a JSON export, or the synced row.
const SYNC_CONFIG_KEY = "abjarvis-sync-config";
const SYNC_SESSION_KEY = "abjarvis-sync-session";
const SYNC_META_KEY = "abjarvis-sync-meta";
// Local hub pairing lives under its own keys too, same rule as sync:
// never inside state, never in exports, never uploaded anywhere.
const HUB_CONFIG_KEY = "abjarvis-hub-config";
const HUB_TOKEN_KEY = "abjarvis-hub-token";
const HUB_META_KEY = "abjarvis-hub-meta";

function emptyState() {
  return {
    version: 1,
    mode: "home",
    speech: true,
    tasks: [],
    reminders: [],
    notes: [],
    money: [],
    health: [],
    devices: []
  };
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (saved && typeof saved === "object") {
      return Object.assign(emptyState(), saved);
    }
  } catch (error) {
    // Corrupt storage: start clean rather than crash.
  }
  const state = emptyState();
  // Migrate tasks from the first version, which stored a plain array.
  try {
    const oldTasks = JSON.parse(localStorage.getItem("abjarvis") || "[]");
    if (Array.isArray(oldTasks)) {
      state.tasks = oldTasks
        .filter((text) => typeof text === "string" && text.trim())
        .map((text) => ({ id: makeId(), text: text, done: false }));
    }
  } catch (error) {
    // Ignore: no old tasks to migrate.
  }
  return state;
}

let state = loadState();

function saveState(options) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  // Local edits mark the data dirty and schedule an auto-sync (if signed in).
  // Applying freshly pulled remote data passes { fromSync: true } so it does
  // not immediately push itself back.
  const source = options && options.fromHub ? "hub"
    : options && options.fromSync ? "sync" : null;
  if (source !== "sync") {
    markLocalChanged();
    scheduleAutoSync();
  }
  if (source !== "hub") {
    markHubLocalChanged();
    scheduleHubSync();
  }
}

// Strip anything sync-related from a state object before exporting,
// importing, or uploading it. Defense in depth: sync config/session are
// stored under separate keys and should never be inside state at all.
function cleanState(source) {
  const copy = Object.assign(emptyState(), source || {});
  delete copy.sync;
  delete copy.syncConfig;
  delete copy.syncSession;
  delete copy.config;
  delete copy.session;
  delete copy.access_token;
  delete copy.refresh_token;
  delete copy.anonKey;
  delete copy.hub;
  delete copy.hubConfig;
  delete copy.hubToken;
  delete copy.hubMeta;
  delete copy.token;
  delete copy.deviceId;
  return copy;
}

function makeId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function el(id) {
  return document.getElementById(id);
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function speak(text) {
  if (!state.speech || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
}

function say(text) {
  el("out").textContent = text;
  speak(text);
}

// ---------- Morning brief ----------

function briefText() {
  const openTasks = state.tasks.filter((task) => !task.done);
  const today = new Date().toISOString().slice(0, 10);
  const dueToday = state.reminders.filter(
    (reminder) => reminder.when && reminder.when.slice(0, 10) === today
  );
  const parts = [];
  parts.push("Good day, AB. " + MORNING_LINES.join(". ") + ".");
  if (openTasks.length) {
    parts.push(
      "You have " + openTasks.length + " open task" + (openTasks.length === 1 ? "" : "s") +
      ". One clear next step: " + openTasks[0].text + "."
    );
  } else {
    parts.push("No open tasks. Add one clear next step.");
  }
  if (dueToday.length) {
    parts.push("Reminders due today: " + dueToday.map((r) => r.text).join("; ") + ".");
  }
  if (state.health.length) {
    parts.push("Health reminders: " + state.health.map((h) => h.text).join("; ") + ".");
  }
  parts.push("Calendar and email are not connected yet, so this brief uses only what you saved in Jarvis.");
  return parts.join(" ");
}

function renderBrief() {
  const now = new Date();
  el("greeting").textContent =
    "Good day, AB. " + now.toLocaleDateString(undefined, {
      weekday: "long", year: "numeric", month: "long", day: "numeric"
    }) + ".";
  el("lines").innerHTML = MORNING_LINES.map((line) => "<li>" + escapeHtml(line) + "</li>").join("");
  el("brief").textContent = briefText();
}

// ---------- Modes ----------

const MODE_TEXT = {
  home: "Home mode. Morning lines, tasks, notes, money, health. One clear next step at a time.",
  commute:
    "Commute mode. Keep your eyes on the road: use voice commands and spoken briefs only. " +
    "Say 'morning brief', 'add task ...', or 'add idea ...'. If you are driving, do not type.",
  office:
    "Office mode. Tasks, reminders, and notes up front. " +
    "Keep confidential work details out of Jarvis until you approve what may sync."
};

function setMode(mode, persist) {
  if (!MODE_TEXT[mode]) return;
  state.mode = mode;
  // render() passes persist=false so merely drawing the page never counts
  // as a local change or triggers a sync.
  if (persist !== false) saveState();
  el("modePanel").textContent = MODE_TEXT[mode];
}

// ---------- Lists ----------

function renderList(listId, items, labelFor) {
  const list = el(listId);
  if (!items.length) {
    list.innerHTML = "<li><span class='muted'>Nothing yet.</span></li>";
    return;
  }
  list.innerHTML = items.map((item) =>
    "<li><span" + (item.done ? " class='done'" : "") + ">" + escapeHtml(labelFor(item)) + "</span>" +
    "<span>" +
    (listId === "taskList"
      ? "<button type='button' class='small secondary' data-toggle='" + item.id + "'>" +
        (item.done ? "Reopen" : "Done") + "</button> "
      : "") +
    "<button type='button' class='small secondary' data-delete='" + listId + ":" + item.id + "'>Delete</button>" +
    "</span></li>"
  ).join("");
}

function moneyTotals() {
  let income = 0;
  let expense = 0;
  state.money.forEach((entry) => {
    if (entry.type === "income") income += entry.amount;
    else expense += entry.amount;
  });
  return { income: income, expense: expense, balance: income - expense };
}

function renderDevices() {
  const wrap = el("deviceList");
  if (!state.devices.length) {
    wrap.innerHTML = "<p class='muted'>No devices listed yet. Add your Windows PC, Mac, and phone to record the permissions you intend for each.</p>";
    return;
  }
  wrap.innerHTML = state.devices.map((device) =>
    "<div class='device'><h3>" + escapeHtml(device.name) +
    " <span class='muted'>(" + escapeHtml(device.type) + ")</span></h3>" +
    "<div class='perms'>" +
    PERMISSION_KEYS.map((key) =>
      "<label class='check'><input type='checkbox' data-perm='" + device.id + ":" + key + "'" +
      (device.permissions[key] ? " checked" : "") + "> " + key + "</label>"
    ).join("") +
    "</div>" +
    "<button type='button' class='small secondary' data-delete-device='" + device.id + "'>Remove device</button></div>"
  ).join("");
}

function render() {
  renderBrief();
  setMode(state.mode || "home", false);
  el("speechToggle").checked = Boolean(state.speech);
  renderList("taskList", state.tasks, (task) => task.text);
  renderList("reminderList", state.reminders, (r) => r.text + (r.when ? " — " + r.when.replace("T", " ") : ""));
  renderList("noteList", state.notes, (note) => note.text);
  renderList("healthList", state.health, (h) => h.text + (h.when ? " — " + h.when : ""));
  renderList("moneyList", state.money, (entry) =>
    (entry.type === "income" ? "+$" : "-$") + entry.amount.toFixed(2) + " " + entry.label);
  const totals = moneyTotals();
  el("moneyTotal").textContent =
    "Income $" + totals.income.toFixed(2) +
    " · Expenses $" + totals.expense.toFixed(2) +
    " · Balance $" + totals.balance.toFixed(2);
  renderDevices();
}

// ---------- Adding items ----------

function addItem(collection, item) {
  state[collection].push(item);
  saveState();
  render();
}

function addTask(text) {
  if (!text) return false;
  addItem("tasks", { id: makeId(), text: text, done: false });
  return true;
}

function addReminder(text, when) {
  if (!text) return false;
  addItem("reminders", { id: makeId(), text: text, when: when || "" });
  return true;
}

function addNote(text) {
  if (!text) return false;
  addItem("notes", { id: makeId(), text: text });
  return true;
}

// ---------- Commands (typed or spoken) ----------

function runCommand(raw) {
  const text = (raw || "").trim();
  const lower = text.toLowerCase();
  if (!text) {
    say("Type or say a command first, AB.");
    return;
  }
  if (lower.startsWith("add task ")) {
    addTask(text.slice(9).trim());
    say("Task added. One clear next step saved.");
  } else if (lower.startsWith("add reminder ")) {
    addReminder(text.slice(13).trim(), "");
    say("Reminder added.");
  } else if (lower.startsWith("add idea ") || lower.startsWith("add note ")) {
    addNote(text.slice(9).trim());
    say("Saved to notes and content ideas.");
  } else if (lower.includes("morning lines")) {
    say(MORNING_LINES.join(". ") + ".");
  } else if (lower.includes("morning brief") || lower.includes("brief")) {
    say(briefText());
  } else if (lower.includes("commute")) {
    setMode("commute");
    say(MODE_TEXT.commute);
  } else if (lower.includes("office")) {
    setMode("office");
    say(MODE_TEXT.office);
  } else if (lower.includes("home mode")) {
    setMode("home");
    say(MODE_TEXT.home);
  } else {
    say("I heard: " + text + ". Try 'add task ...', 'add reminder ...', 'add idea ...', 'morning lines', 'commute mode', or 'office mode'.");
  }
}

// ---------- Voice input ----------

// Voice input. Default: fill the Command box and run it locally. The
// Agent section passes its own handler so spoken agent commands go to
// the main PC instead.
function startVoice(onHeard) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    el("voiceStatus").textContent =
      "Voice commands are not supported in this browser. Type commands instead; speech output still works where available.";
    return;
  }
  const recognition = new Recognition();
  recognition.lang = "en-US";
  recognition.interimResults = false;
  el("voiceStatus").textContent = "Listening… speak now.";
  recognition.onresult = (event) => {
    const heard = event.results[0][0].transcript;
    el("voiceStatus").textContent = "Heard: " + heard;
    if (onHeard) {
      onHeard(heard);
    } else {
      el("cmd").value = heard;
      runCommand(heard);
    }
  };
  recognition.onerror = (event) => {
    el("voiceStatus").textContent =
      "Voice input stopped (" + event.error + "). Check microphone permission, or type the command.";
  };
  recognition.onend = () => {
    if (el("voiceStatus").textContent.startsWith("Listening")) {
      el("voiceStatus").textContent = "";
    }
  };
  recognition.start();
}

// ---------- Export / import (manual sync) ----------

function exportJson() {
  // cleanState guarantees no sync settings or tokens ride along in exports.
  const blob = new Blob([JSON.stringify(cleanState(state), null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "ab-jarvis-export.json";
  link.click();
  URL.revokeObjectURL(link.href);
  el("syncStatus").textContent =
    "Exported. Move this file to your other device (Windows, Mac, or phone) and import it there. " +
    "Treat the file as private: it contains your Jarvis data (sync settings and tokens are excluded).";
}

function importJson(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.tasks)) {
        throw new Error("not an AB Jarvis export");
      }
      state = cleanState(parsed);
      saveState();
      render();
      el("syncStatus").textContent = "Imported. This device now shows the exported Jarvis data.";
      say("Import complete, AB.");
    } catch (error) {
      el("syncStatus").textContent =
        "Import failed: that file is not a valid AB Jarvis export. Nothing was changed.";
    }
  };
  reader.readAsText(file);
}

// ---------- Supabase sync (Phase 1b, optional) ----------
//
// Plain fetch() against Supabase's REST APIs; no external libraries.
// - Auth:  POST {url}/auth/v1/otp     (email a 6-digit code)
//          POST {url}/auth/v1/verify  (exchange the code for a session)
//          POST {url}/auth/v1/token?grant_type=refresh_token
// - Data:  GET/POST {url}/rest/v1/jarvis_state  (PostgREST, RLS-protected)
// Config, session tokens, and sync bookkeeping live only in this browser's
// localStorage under their own keys. They are never exported or uploaded.
//
// Conflict rule (kept simple on purpose): last write wins. Sync pulls first;
// if the cloud copy changed since this device last synced AND this device
// also has unsynced edits, whichever side changed most recently wins and
// the status line says a conflict happened and which copy was kept.

let autoSyncTimer = null;
let syncInFlight = false;

function loadJsonKey(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    return value && typeof value === "object" ? value : null;
  } catch (error) {
    return null;
  }
}

// AB's own Supabase project, pre-filled so each device only needs email
// sign-in. The publishable key is browser-safe: Row Level Security still
// guards the data, and only AB's signed-in account can read/write his row.
const DEFAULT_SYNC_CONFIG = {
  url: "https://dftkrqaydzqicqfzwegm.supabase.co",
  anonKey: "sb_publishable_aRQsvbX1DE7pGi7YU0I6WA_1DVhWnkt",
  email: ""
};

function loadSyncConfig() {
  return Object.assign({}, DEFAULT_SYNC_CONFIG, loadJsonKey(SYNC_CONFIG_KEY) || {});
}
function loadSyncSession() { return loadJsonKey(SYNC_SESSION_KEY); }

function loadSyncMeta() {
  return loadJsonKey(SYNC_META_KEY) ||
    { lastRemoteUpdatedAt: "", localChangedAt: "", dirty: false };
}

function saveSyncMeta(meta) {
  localStorage.setItem(SYNC_META_KEY, JSON.stringify(meta));
}

function markLocalChanged() {
  const meta = loadSyncMeta();
  meta.dirty = true;
  meta.localChangedAt = new Date().toISOString();
  saveSyncMeta(meta);
}

function cloudStatus(text) {
  const node = el("cloudStatus");
  if (node) node.textContent = text;
}

function syncConfigured(config) {
  return Boolean(config && config.url && config.anonKey);
}

function isSignedIn() {
  const session = loadSyncSession();
  return Boolean(session && session.access_token && session.user_id);
}

// Refuse the all-powerful key. Anon/publishable keys are fine in a browser
// because Row Level Security still guards the data; service_role/secret
// keys bypass RLS and must never be pasted into Jarvis.
function looksLikeSecretKey(key) {
  if (key.startsWith("sb_secret_")) return true;
  const parts = key.split(".");
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(
        atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"))
      );
      if (payload && payload.role === "service_role") return true;
    } catch (error) {
      // Not a readable JWT; let Supabase itself judge it.
    }
  }
  return false;
}

function readSyncForm() {
  return {
    url: el("syncUrl").value.trim().replace(/\/+$/, ""),
    anonKey: el("syncAnonKey").value.trim(),
    email: el("syncEmail").value.trim()
  };
}

function validateSyncConfig(config, needEmail) {
  if (!config.url || !config.anonKey) {
    return "Paste your Supabase Project URL and anon / publishable key first (see SYNC-SETUP.md).";
  }
  if (!/^https:\/\/[^\s/]+/.test(config.url)) {
    return "The Project URL should look like https://your-project.supabase.co";
  }
  if (looksLikeSecretKey(config.anonKey)) {
    return "That looks like the service_role / secret key. Never paste that into Jarvis. Use the anon / publishable key instead.";
  }
  if (needEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.email)) {
    return "Enter the email address you want the sign-in code sent to.";
  }
  return "";
}

function saveSyncSettings() {
  const config = readSyncForm();
  const problem = validateSyncConfig(config, false);
  if (problem) { cloudStatus(problem); return null; }
  localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(config));
  cloudStatus(isSignedIn()
    ? "Sync settings saved on this device. You are signed in; tap Sync now any time."
    : "Sync settings saved on this device. Next: Send sign-in code.");
  return config;
}

function fillSyncForm() {
  const config = loadSyncConfig();
  if (config) {
    el("syncUrl").value = config.url || "";
    el("syncAnonKey").value = config.anonKey || "";
    el("syncEmail").value = config.email || "";
  }
  if (isSignedIn()) {
    const session = loadSyncSession();
    cloudStatus("Signed in to sync" + (session.email ? " as " + session.email : "") +
      ". Changes auto-sync; Sync now forces it.");
  } else if (syncConfigured(config)) {
    cloudStatus("Sync settings saved. Send a sign-in code to connect this device.");
  }
}

async function supabaseFetch(config, path, options) {
  const opts = options || {};
  const headers = Object.assign(
    { apikey: config.anonKey, "Content-Type": "application/json" },
    opts.headers || {}
  );
  let response;
  try {
    response = await fetch(config.url + path, {
      method: opts.method || "GET",
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
  } catch (error) {
    throw new Error("Could not reach Supabase. Check the Project URL and your connection. " +
      "If the free project paused from inactivity, resume it in the Supabase dashboard, then try again.");
  }
  let data = null;
  const text = await response.text();
  if (text) {
    try { data = JSON.parse(text); } catch (error) { data = null; }
  }
  if (!response.ok) {
    const detail = (data && (data.msg || data.message || data.error_description || data.error)) || "";
    const err = new Error("Supabase said no (" + response.status + ")" + (detail ? ": " + detail : "."));
    err.status = response.status;
    throw err;
  }
  return data;
}

function storeSession(data, email) {
  if (!data || !data.access_token || !data.user || !data.user.id) {
    throw new Error("Sign-in response was incomplete. Try sending a fresh code.");
  }
  const session = {
    access_token: data.access_token,
    refresh_token: data.refresh_token || "",
    expires_at: Date.now() + (data.expires_in || 3600) * 1000,
    user_id: data.user.id,
    email: data.user.email || email || ""
  };
  localStorage.setItem(SYNC_SESSION_KEY, JSON.stringify(session));
  return session;
}

async function sendSignInCode() {
  const config = saveSyncSettings() || readSyncForm();
  const problem = validateSyncConfig(config, true);
  if (problem) { cloudStatus(problem); return; }
  localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(config));
  cloudStatus("Sending sign-in code to " + config.email + "…");
  try {
    await supabaseFetch(config, "/auth/v1/otp", {
      method: "POST",
      body: { email: config.email, create_user: true }
    });
    cloudStatus("Code sent to " + config.email + ". Type the 6-digit code and tap Verify code. " +
      "(Check spam if it does not arrive; free email sending is rate-limited.)");
  } catch (error) {
    cloudStatus(error.message);
  }
}

async function verifySignInCode() {
  const config = loadSyncConfig() || readSyncForm();
  const problem = validateSyncConfig(config, true);
  if (problem) { cloudStatus(problem); return; }
  const code = el("syncCode").value.trim();
  if (!/^\d{6}$/.test(code)) {
    cloudStatus("Type the 6-digit code from your email first.");
    return;
  }
  cloudStatus("Verifying code…");
  try {
    const data = await supabaseFetch(config, "/auth/v1/verify", {
      method: "POST",
      body: { type: "email", email: config.email, token: code }
    });
    const session = storeSession(data, config.email);
    el("syncCode").value = "";
    cloudStatus("Signed in as " + session.email + ". Syncing…");
    await syncNow();
  } catch (error) {
    cloudStatus(error.message + " Codes expire quickly; send a fresh one if needed.");
  }
}

async function refreshSession(config, session) {
  if (!session.refresh_token) throw new Error("Session expired. Send a fresh sign-in code.");
  const data = await supabaseFetch(config, "/auth/v1/token?grant_type=refresh_token", {
    method: "POST",
    body: { refresh_token: session.refresh_token }
  });
  return storeSession(data, session.email);
}

// Return a session whose access token is still valid, refreshing if needed.
async function validSession(config) {
  let session = loadSyncSession();
  if (!session || !session.access_token) {
    throw new Error("Not signed in on this device. Send a sign-in code first.");
  }
  if (session.expires_at && session.expires_at - Date.now() < 60000) {
    session = await refreshSession(config, session);
  }
  return session;
}

function authHeaders(session) {
  return { Authorization: "Bearer " + session.access_token };
}

async function pullRemote(config, session) {
  const rows = await supabaseFetch(
    config,
    "/rest/v1/jarvis_state?select=data,updated_at&user_id=eq." +
      encodeURIComponent(session.user_id),
    { headers: authHeaders(session) }
  );
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

async function pushLocal(config, session) {
  const rows = await supabaseFetch(config, "/rest/v1/jarvis_state", {
    method: "POST",
    headers: Object.assign(authHeaders(session), {
      Prefer: "resolution=merge-duplicates,return=representation"
    }),
    body: {
      user_id: session.user_id,
      data: cleanState(state),
      updated_at: new Date().toISOString()
    }
  });
  const row = Array.isArray(rows) && rows.length ? rows[0] : null;
  const meta = loadSyncMeta();
  meta.dirty = false;
  meta.lastRemoteUpdatedAt = row && row.updated_at ? row.updated_at : new Date().toISOString();
  saveSyncMeta(meta);
  return meta.lastRemoteUpdatedAt;
}

function applyRemote(remote) {
  state = cleanState(remote.data);
  saveState({ fromSync: true });
  render();
  const meta = loadSyncMeta();
  meta.dirty = false;
  meta.lastRemoteUpdatedAt = remote.updated_at || "";
  saveSyncMeta(meta);
}

// Pull first, then decide. Last write wins; conflicts are reported, never
// silently merged.
async function syncNow() {
  const config = loadSyncConfig();
  if (!syncConfigured(config)) {
    cloudStatus("Sync is not configured on this device yet. See SYNC-SETUP.md; Jarvis keeps working local-only.");
    return;
  }
  if (syncInFlight) return;
  syncInFlight = true;
  cloudStatus("Syncing…");
  try {
    let session = await validSession(config);
    let remote;
    try {
      remote = await pullRemote(config, session);
    } catch (error) {
      if (error.status !== 401) throw error;
      session = await refreshSession(config, session);
      remote = await pullRemote(config, session);
    }

    const meta = loadSyncMeta();
    if (!remote) {
      await pushLocal(config, session);
      cloudStatus("First sync done: this device's Jarvis data is now in your Supabase project. " +
        "Sign in the same way on Windows, Mac, and phone.");
      return;
    }

    const remoteChanged = remote.updated_at !== meta.lastRemoteUpdatedAt;
    if (!remoteChanged) {
      if (meta.dirty) {
        await pushLocal(config, session);
        cloudStatus("Synced: your latest changes are uploaded.");
      } else {
        cloudStatus("Already in sync. Nothing to upload or download.");
      }
      return;
    }

    if (!meta.dirty) {
      applyRemote(remote);
      cloudStatus("Synced: downloaded the newest Jarvis data from your other device.");
      return;
    }

    // Both sides changed since this device last synced: newest change wins.
    const localTime = Date.parse(meta.localChangedAt || "") || 0;
    const remoteTime = Date.parse(remote.updated_at || "") || 0;
    if (localTime >= remoteTime) {
      await pushLocal(config, session);
      cloudStatus("Conflict: this device and the cloud both changed. This device changed most " +
        "recently, so its copy was kept and uploaded (last write wins).");
    } else {
      applyRemote(remote);
      cloudStatus("Conflict: this device and the cloud both changed. The cloud copy changed most " +
        "recently, so it was kept and downloaded here (last write wins).");
    }
  } catch (error) {
    cloudStatus("Sync failed: " + error.message + " Your local data is safe in this browser.");
  } finally {
    syncInFlight = false;
  }
}

function scheduleAutoSync() {
  if (!syncConfigured(loadSyncConfig()) || !isSignedIn()) return;
  clearTimeout(autoSyncTimer);
  autoSyncTimer = setTimeout(() => { syncNow(); }, 2500);
}

async function signOutSync() {
  const config = loadSyncConfig();
  const session = loadSyncSession();
  if (config && session && session.access_token) {
    try {
      await supabaseFetch(config, "/auth/v1/logout", {
        method: "POST",
        headers: authHeaders(session)
      });
    } catch (error) {
      // Signing out locally matters most; a failed server call is fine.
    }
  }
  localStorage.removeItem(SYNC_SESSION_KEY);
  cloudStatus("Signed out on this device. Local Jarvis data stays here; sync settings are kept for next time.");
}


// ---------- Local hub sync (Phase 2, optional) ----------
//
// Talks to hub/server.js on AB's home computer over home Wi-Fi:
//   POST {hub}/api/pair            {pin, deviceName} -> {token, deviceId}
//   GET  {hub}/api/state           Bearer token -> {data, updatedAt}
//   PUT  {hub}/api/state           Bearer token, {data} -> {updatedAt}
//   POST {hub}/api/devices/revoke  Bearer token, {deviceId}
// Address, token, and bookkeeping live only in this browser under their
// own localStorage keys. Same conflict rule as Supabase: last write wins,
// reported on the status line, never silently merged. If the hub is
// unreachable, edits stay local and dirty, and retry on the next change
// or a manual Sync with hub now.

let hubSyncTimer = null;
let hubSyncInFlight = false;

function loadHubConfig() { return loadJsonKey(HUB_CONFIG_KEY) || {}; }
function loadHubToken() {
  const saved = loadJsonKey(HUB_TOKEN_KEY);
  return saved && saved.token ? saved.token : "";
}
function loadHubMeta() {
  return loadJsonKey(HUB_META_KEY) ||
    { lastRemoteUpdatedAt: "", localChangedAt: "", dirty: false };
}
function saveHubMeta(meta) {
  localStorage.setItem(HUB_META_KEY, JSON.stringify(meta));
}
function markHubLocalChanged() {
  const meta = loadHubMeta();
  meta.dirty = true;
  meta.localChangedAt = new Date().toISOString();
  saveHubMeta(meta);
}
function hubStatus(text) {
  const node = el("hubStatus");
  if (node) node.textContent = text;
}
function hubConnected() {
  const config = loadHubConfig();
  return Boolean(config.address && loadHubToken());
}

// Accept "192.168.1.20:8787" or a full URL; keep only the origin.
function normalizeHubAddress(raw) {
  let value = (raw || "").trim();
  if (!value) return "";
  if (!/^https?:\/\//i.test(value)) value = "http://" + value;
  try {
    return new URL(value).origin;
  } catch (error) {
    return "";
  }
}

// An https page (GitHub Pages) cannot call an http LAN hub: browsers block
// it as mixed content. The fix is opening Jarvis from the hub address.
function hubMixedContentBlocked(address) {
  return window.location.protocol === "https:" && address.startsWith("http:");
}
function hubMixedContentMessage(address) {
  return "This page is https, so the browser blocks calls to the http hub at " + address +
    ". Open Jarvis from the hub address itself instead (type " + address +
    " in the browser on the same home Wi-Fi), then pair there. Nothing was changed.";
}

function guessDeviceName() {
  const ua = navigator.userAgent || "";
  if (/iPhone/i.test(ua)) return "AB iPhone";
  if (/iPad/i.test(ua)) return "AB iPad";
  if (/Android/i.test(ua)) return "AB Android phone";
  if (/Macintosh|Mac OS/i.test(ua)) return "AB Mac";
  if (/Windows/i.test(ua)) return "AB Windows PC";
  return "AB device";
}

function fillHubForm() {
  const config = loadHubConfig();
  // Served by the hub itself (localhost or a LAN address): same origin.
  // On GitHub Pages there is no hub to guess, so leave it for AB to type.
  const servedByHub = !/\.github\.io$/i.test(window.location.hostname);
  el("hubAddress").value = config.address ||
    (servedByHub ? window.location.origin : "");
  el("hubDeviceName").value = config.deviceName || guessDeviceName();
  if (hubConnected()) {
    hubStatus("Connected to hub at " + config.address +
      (config.deviceName ? " as " + config.deviceName : "") +
      ". Changes sync automatically while the hub is reachable.");
  } else if (window.location.protocol === "https:") {
    hubStatus("Not connected to a local hub. Tip: to use the home hub, open Jarvis " +
      "from the hub address on your home Wi-Fi (browsers block https pages from " +
      "calling an http hub). Supabase sync above still works from here.");
  }
}

async function hubFetch(address, path, options) {
  const opts = options || {};
  const headers = { "Content-Type": "application/json" };
  const token = loadHubToken();
  if (opts.auth && token) headers.Authorization = "Bearer " + token;
  let response;
  try {
    response = await fetch(address + path, {
      method: opts.method || "GET",
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
  } catch (error) {
    const err = new Error("Could not reach the hub at " + address +
      ". Check the hub window is open on the home computer, this device is on " +
      "the same home Wi-Fi, and the address matches the one the hub printed.");
    err.unreachable = true;
    throw err;
  }
  let data = null;
  const text = await response.text();
  if (text) {
    try { data = JSON.parse(text); } catch (error) { data = null; }
  }
  if (!response.ok) {
    const err = new Error((data && data.error) || ("Hub said no (" + response.status + ")."));
    err.status = response.status;
    throw err;
  }
  return data;
}

async function pairWithHub() {
  const address = normalizeHubAddress(el("hubAddress").value);
  const pin = el("hubPin").value.trim();
  const deviceName = el("hubDeviceName").value.trim() || guessDeviceName();
  if (!address) {
    hubStatus("Type the hub address from the hub window first, like http://192.168.1.20:8787");
    return;
  }
  if (hubMixedContentBlocked(address)) {
    hubStatus(hubMixedContentMessage(address));
    return;
  }
  if (!/^\d{6}$/.test(pin)) {
    hubStatus("Type the 6-digit PIN shown in the hub window on the home computer.");
    return;
  }
  hubStatus("Pairing with hub at " + address + "…");
  try {
    const data = await hubFetch(address, "/api/pair", {
      method: "POST",
      body: { pin: pin, deviceName: deviceName }
    });
    if (!data || !data.token) throw new Error("Pairing response was incomplete. Try again.");
    localStorage.setItem(HUB_CONFIG_KEY, JSON.stringify({
      address: address, deviceName: deviceName, deviceId: data.deviceId || ""
    }));
    localStorage.setItem(HUB_TOKEN_KEY, JSON.stringify({ token: data.token }));
    el("hubPin").value = "";
    el("hubAddress").value = address;
    hubStatus("Paired with the hub as " + deviceName + ". Syncing…");
    await hubSyncNow();
    startAgentLoops();
    agentStatus("Connected to the main PC. Send a command, or tap Main PC status.");
  } catch (error) {
    hubStatus("Pairing failed: " + error.message +
      (error.status === 401 ? " The PIN changes every hub start; use the one in the hub window now." : ""));
  }
}

async function pushToHub(address) {
  const data = await hubFetch(address, "/api/state", {
    method: "PUT",
    auth: true,
    body: { data: cleanState(state) }
  });
  const meta = loadHubMeta();
  meta.dirty = false;
  meta.lastRemoteUpdatedAt = (data && data.updatedAt) || new Date().toISOString();
  saveHubMeta(meta);
  return meta.lastRemoteUpdatedAt;
}

function applyHubRemote(remote) {
  state = cleanState(remote.data);
  saveState({ fromHub: true });
  render();
  const meta = loadHubMeta();
  meta.dirty = false;
  meta.lastRemoteUpdatedAt = remote.updatedAt || "";
  saveHubMeta(meta);
}

// Pull first, then decide. Last write wins; conflicts are reported.
async function hubSyncNow() {
  const config = loadHubConfig();
  if (!hubConnected()) {
    hubStatus("Not paired with a hub yet. Start the hub at home, type its address " +
      "and PIN above, then tap Connect / pair with hub.");
    return;
  }
  const address = config.address;
  if (hubMixedContentBlocked(address)) {
    hubStatus(hubMixedContentMessage(address));
    return;
  }
  if (hubSyncInFlight) return;
  hubSyncInFlight = true;
  hubStatus("Syncing with hub…");
  try {
    const remote = await hubFetch(address, "/api/state", { auth: true });
    const meta = loadHubMeta();
    if (!remote || !remote.data) {
      await pushToHub(address);
      hubStatus("First hub sync done: this device's Jarvis data is now saved on the " +
        "home hub. Pair your other devices the same way.");
      return;
    }
    const remoteChanged = remote.updatedAt !== meta.lastRemoteUpdatedAt;
    if (!remoteChanged) {
      if (meta.dirty) {
        await pushToHub(address);
        hubStatus("Hub synced: your latest changes are saved on the home hub.");
      } else {
        hubStatus("Already in sync with the hub. Nothing to upload or download.");
      }
      return;
    }
    if (!meta.dirty) {
      applyHubRemote(remote);
      hubStatus("Hub synced: downloaded the newest Jarvis data from the home hub.");
      return;
    }
    const localTime = Date.parse(meta.localChangedAt || "") || 0;
    const remoteTime = Date.parse(remote.updatedAt || "") || 0;
    if (localTime >= remoteTime) {
      await pushToHub(address);
      hubStatus("Conflict: this device and the hub both changed. This device changed " +
        "most recently, so its copy was kept and saved to the hub (last write wins).");
    } else {
      applyHubRemote(remote);
      hubStatus("Conflict: this device and the hub both changed. The hub copy changed " +
        "most recently, so it was kept and downloaded here (last write wins).");
    }
  } catch (error) {
    if (error.status === 401) {
      hubStatus("The hub no longer recognizes this device (it may have been revoked). " +
        "Pair again with the PIN in the hub window. Your local data is safe here.");
    } else {
      hubStatus("Hub sync failed: " + error.message +
        " Edits stay safe in this browser and will retry on the next change, " +
        "or tap Sync with hub now when you are home.");
    }
  } finally {
    hubSyncInFlight = false;
  }
}

function scheduleHubSync() {
  if (!hubConnected()) return;
  clearTimeout(hubSyncTimer);
  hubSyncTimer = setTimeout(() => { hubSyncNow(); }, 2500);
}

async function disconnectHub() {
  const config = loadHubConfig();
  if (!hubConnected()) {
    hubStatus("This device is not paired with a hub.");
    return;
  }
  let revoked = false;
  try {
    if (config.deviceId) {
      await hubFetch(config.address, "/api/devices/revoke", {
        method: "POST",
        auth: true,
        body: { deviceId: config.deviceId }
      });
      revoked = true;
    }
  } catch (error) {
    // Hub unreachable: still clear locally, and say so honestly below.
  }
  stopAgentLoops();
  localStorage.removeItem(HUB_TOKEN_KEY);
  localStorage.removeItem(HUB_META_KEY);
  localStorage.setItem(HUB_CONFIG_KEY, JSON.stringify({
    address: config.address || "", deviceName: config.deviceName || ""
  }));
  hubStatus(revoked
    ? "Disconnected. This device was removed from the hub and its token cleared here. " +
      "Local Jarvis data stays in this browser."
    : "Disconnected on this device and its token cleared here. The hub could not be " +
      "reached, so this device may still be listed there; revoke it from the hub " +
      "when home if you want it gone. Local Jarvis data stays in this browser.");
}

// ---------- Agent: presence, command queue, main-PC actions ----------
//
// Uses the paired hub connection above:
//   POST {hub}/api/heartbeat        every 45s while paired (presence)
//   GET  {hub}/api/devices          presence list + target picker
//   POST {hub}/api/commands         queue a command (main PC runs it now,
//                                   a sleeping device gets it on wake)
//   GET  {hub}/api/commands         recent history for this device
//   GET  {hub}/api/commands/pending commands waiting for THIS device,
//                                   polled every 30s while paired
//   POST {hub}/api/commands/:id/ack report done/failed back to the hub
// Incoming open_url commands are NEVER auto-opened: AB taps to open.
// The hub only accepts allowlisted actions, so nothing here can turn
// into an arbitrary command on the main PC.

let agentHeartbeatTimer = null;
let agentPollTimer = null;
const agentHandledIds = new Set();
const agentIncomingUrls = {};

function agentStatus(text) {
  const node = el("agentStatus");
  if (node) node.textContent = text;
}

function agentReady() {
  if (!hubConnected()) {
    agentStatus("Pair this device with the main PC hub first (section 11 above). " +
      "At home use the Wi-Fi address; from anywhere use the main PC's private " +
      "Tailscale address. Then agent commands work from here.");
    return false;
  }
  const address = loadHubConfig().address;
  if (hubMixedContentBlocked(address)) {
    agentStatus(hubMixedContentMessage(address));
    return false;
  }
  return true;
}

// Turn typed/spoken words into one allowlisted command. Honest parsing:
// known shapes only, everything else gets guidance instead of a guess.
function parseAgentCommand(raw) {
  const text = (raw || "").trim();
  const lower = text.toLowerCase();
  if (!text) return null;
  if (lower === "status" || lower === "system status" || lower === "main pc status") {
    return { type: "system_status", payload: {}, label: "system status" };
  }
  if (lower === "open portfolio" || lower === "portfolio") {
    return { type: "open_url", payload: { url: "https://abrarai-dev.github.io/" }, label: "open portfolio" };
  }
  if (lower === "open jarvis" || lower === "jarvis") {
    return { type: "open_url", payload: { url: "https://abrarai-dev.github.io/ab-jarvis/" }, label: "open Jarvis" };
  }
  if (lower.startsWith("open https://")) {
    return { type: "open_url", payload: { url: text.slice(5).trim() }, label: "open " + text.slice(5).trim() };
  }
  if (lower.startsWith("routine ")) {
    const name = text.slice(8).trim();
    return { type: "open_routine", payload: { name: name }, label: "routine " + name };
  }
  if (lower.startsWith("notify ")) {
    const message = text.slice(7).trim();
    return { type: "notify", payload: { message: message }, label: "notify: " + message };
  }
  return null;
}

function agentCommandLabel(command) {
  const payload = command.payload || {};
  if (command.type === "open_url") return "open " + (payload.url || "");
  if (command.type === "open_routine") return "routine " + (payload.name || "");
  if (command.type === "notify") return "notify: " + (payload.message || "");
  if (command.type === "system_status") return "system status";
  return command.type;
}

function agentResultText(command) {
  const result = command.result;
  if (!result || typeof result !== "object") return "";
  if (result.error) return " — " + result.error;
  if (command.type === "system_status" && result.platform) {
    return " — " + result.platform + ", up " + Math.round((result.uptimeSeconds || 0) / 3600) +
      "h, free memory " + result.freeMemoryMb + " MB of " + result.totalMemoryMb + " MB";
  }
  if (result.dryRun) return " — recorded (dry run)";
  if (result.wouldRun) return " — would open (dry run)";
  return "";
}

async function sendAgentCommand(rawText) {
  const parsed = parseAgentCommand(rawText);
  if (!parsed) {
    agentStatus("I can send these safely: 'system status', 'open portfolio', " +
      "'open jarvis', 'open https://…', 'routine <name>', 'notify <message>'. " +
      "Anything else stays a local Jarvis command in section 01.");
    return;
  }
  if (!agentReady()) return;
  const target = el("agentTarget").value || "main-pc";
  const address = loadHubConfig().address;
  agentStatus("Sending '" + parsed.label + "'…");
  try {
    const data = await hubFetch(address, "/api/commands", {
      method: "POST",
      auth: true,
      body: { targetDeviceId: target, type: parsed.type, payload: parsed.payload }
    });
    const command = data && data.command;
    if (command && target === "main-pc") {
      agentStatus("Main PC: " + parsed.label + " — " + command.status + agentResultText(command) + ".");
      speak("Done, AB. " + parsed.label + " " + command.status + ".");
    } else if (command) {
      agentStatus("Queued for that device. If it is asleep, the command waits on " +
        "the main PC and arrives when it wakes (kept up to 7 days).");
    }
    refreshAgent();
  } catch (error) {
    agentStatus("Could not send: " + error.message);
  }
}

function renderAgentPresence(devices, mainPc) {
  const now = Date.now();
  const rows = [];
  const all = [mainPc].concat(devices || []);
  all.forEach((device) => {
    if (!device) return;
    const seen = device.lastSeenAt
      ? new Date(device.lastSeenAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
      : "never";
    rows.push("<li><span>" + (device.online ? "🟢" : "⚪") + " " +
      escapeHtml(device.name) +
      (device.platform ? " <span class='muted'>(" + escapeHtml(device.platform) + ")</span>" : "") +
      "</span><span class='muted'>" +
      (device.online ? "online now" : "last seen " + seen) + "</span></li>");
  });
  el("agentPresence").innerHTML = rows.length
    ? rows.join("")
    : "<li><span class='muted'>No paired devices yet.</span></li>";

  // Rebuild the target picker, keeping AB's current choice.
  const select = el("agentTarget");
  const current = select.value || "main-pc";
  const myId = loadHubConfig().deviceId || "";
  let options = "<option value='main-pc'>Main PC (the brain)</option>";
  (devices || []).forEach((device) => {
    options += "<option value='" + escapeHtml(device.id) + "'>" +
      escapeHtml(device.name) + (device.id === myId ? " (this device)" : "") +
      (device.online ? " · online" : " · asleep/offline, will queue") + "</option>";
  });
  select.innerHTML = options;
  select.value = Array.from(select.options).some((o) => o.value === current)
    ? current : "main-pc";
  void now;
}

function renderAgentHistory(commands) {
  const list = el("agentHistory");
  if (!commands || !commands.length) {
    list.innerHTML = "<li><span class='muted'>No commands yet.</span></li>";
    return;
  }
  list.innerHTML = commands.map((command) =>
    "<li><span>" + escapeHtml(agentCommandLabel(command)) +
    " <span class='muted'>→ " +
    escapeHtml(command.targetDeviceId === "main-pc" ? "main PC" : "device") +
    "</span></span><span class='muted'>" + escapeHtml(command.status) +
    escapeHtml(agentResultText(command)) + "</span></li>"
  ).join("");
}

async function refreshAgent() {
  if (!hubConnected()) return;
  const address = loadHubConfig().address;
  if (hubMixedContentBlocked(address)) return;
  try {
    const devicesData = await hubFetch(address, "/api/devices", { auth: true });
    renderAgentPresence(devicesData.devices, devicesData.mainPc);
    const historyData = await hubFetch(address, "/api/commands?limit=20", { auth: true });
    renderAgentHistory(historyData.commands);
  } catch (error) {
    agentStatus("Agent refresh failed: " + error.message);
  }
}

async function ackAgentCommand(commandId, status, result) {
  try {
    await hubFetch(loadHubConfig().address, "/api/commands/" + commandId + "/ack", {
      method: "POST",
      auth: true,
      body: { status: status, result: result }
    });
  } catch (error) {
    // Ack failed (hub went away): the command stays delivered and will be
    // offered again next poll; handled-ids stop it repeating this session.
  }
  refreshAgent();
}

// Commands sent TO this device. notify shows here; open_url waits for
// AB's tap, never auto-opens; anything else is honestly refused.
async function pollAgentCommands() {
  if (!hubConnected()) return;
  const address = loadHubConfig().address;
  if (hubMixedContentBlocked(address)) return;
  let data;
  try {
    data = await hubFetch(address, "/api/commands/pending", { auth: true });
  } catch (error) {
    return; // Hub unreachable: try again next poll, quietly.
  }
  (data.commands || []).forEach((command) => {
    if (agentHandledIds.has(command.id)) return;
    agentHandledIds.add(command.id);
    if (command.type === "notify") {
      const message = (command.payload && command.payload.message) || "";
      agentStatus("Note from " + (command.fromDeviceName || "another device") + ": " + message);
      speak(message);
      ackAgentCommand(command.id, "done", { shown: true });
    } else if (command.type === "open_url") {
      const url = (command.payload && command.payload.url) || "";
      agentIncomingUrls[command.id] = url;
      el("agentIncoming").innerHTML =
        "<div class='output'>A device asked this one to open:<br><strong>" +
        escapeHtml(url) + "</strong><br>" +
        "<button type='button' data-agent-open='" + escapeHtml(command.id) + "'>Open it</button> " +
        "<button type='button' class='secondary' data-agent-dismiss='" +
        escapeHtml(command.id) + "'>Dismiss</button></div>";
      agentStatus("Incoming link waiting for your tap below. Nothing opens by itself.");
    } else {
      ackAgentCommand(command.id, "failed", {
        error: "This browser device can only receive notify and open_url. " +
          "Routines and status run on the main PC."
      });
    }
  });
}

async function sendHeartbeat() {
  if (!hubConnected()) return;
  const address = loadHubConfig().address;
  if (hubMixedContentBlocked(address)) return;
  try {
    await hubFetch(address, "/api/heartbeat", {
      method: "POST",
      auth: true,
      body: {
        deviceName: loadHubConfig().deviceName || guessDeviceName(),
        platform: navigator.platform || ""
      }
    });
  } catch (error) {
    // Offline/asleep network: presence simply ages on the hub.
  }
}

// Presence + queue loops run only while paired. Started on load and
// after pairing; stopped on disconnect.
function startAgentLoops() {
  stopAgentLoops();
  if (!hubConnected()) return;
  sendHeartbeat();
  pollAgentCommands();
  refreshAgent();
  agentHeartbeatTimer = setInterval(sendHeartbeat, 45000);
  agentPollTimer = setInterval(() => { pollAgentCommands(); refreshAgent(); }, 30000);
}

function stopAgentLoops() {
  clearInterval(agentHeartbeatTimer);
  clearInterval(agentPollTimer);
  agentHeartbeatTimer = null;
  agentPollTimer = null;
}

// ---------- Wiring ----------

function wire() {
  el("runBtn").addEventListener("click", () => runCommand(el("cmd").value));
  el("cmd").addEventListener("keydown", (event) => {
    if (event.key === "Enter") runCommand(el("cmd").value);
  });
  el("speakLinesBtn").addEventListener("click", () => say(MORNING_LINES.join(". ") + "."));
  el("speakBriefBtn").addEventListener("click", () => say(briefText()));
  el("voiceBtn").addEventListener("click", startVoice);
  el("speechToggle").addEventListener("change", (event) => {
    state.speech = event.target.checked;
    saveState();
    if (!state.speech && "speechSynthesis" in window) window.speechSynthesis.cancel();
  });

  document.querySelectorAll("[data-mode]").forEach((button) => {
    button.addEventListener("click", () => {
      setMode(button.getAttribute("data-mode"));
      say(MODE_TEXT[state.mode]);
    });
  });

  el("addTaskBtn").addEventListener("click", () => {
    if (addTask(el("taskInput").value.trim())) el("taskInput").value = "";
  });
  el("addReminderBtn").addEventListener("click", () => {
    if (addReminder(el("reminderInput").value.trim(), el("reminderWhen").value)) {
      el("reminderInput").value = "";
      el("reminderWhen").value = "";
    }
  });
  el("addNoteBtn").addEventListener("click", () => {
    if (addNote(el("noteInput").value.trim())) el("noteInput").value = "";
  });
  el("addMoneyBtn").addEventListener("click", () => {
    const label = el("moneyLabel").value.trim();
    const amount = parseFloat(el("moneyAmount").value);
    if (!label || !(amount > 0)) {
      say("Add a money label and an amount above zero.");
      return;
    }
    addItem("money", { id: makeId(), label: label, amount: amount, type: el("moneyType").value });
    el("moneyLabel").value = "";
    el("moneyAmount").value = "";
  });
  el("addHealthBtn").addEventListener("click", () => {
    const text = el("healthInput").value.trim();
    if (!text) return;
    addItem("health", { id: makeId(), text: text, when: el("healthWhen").value });
    el("healthInput").value = "";
    el("healthWhen").value = "";
  });
  el("addDeviceBtn").addEventListener("click", () => {
    const name = el("deviceName").value.trim();
    if (!name) {
      say("Give the device a name first.");
      return;
    }
    const permissions = {};
    PERMISSION_KEYS.forEach((key) => { permissions[key] = key !== "money"; });
    addItem("devices", {
      id: makeId(), name: name, type: el("deviceType").value, permissions: permissions
    });
    el("deviceName").value = "";
  });

  el("saveSyncSettingsBtn").addEventListener("click", saveSyncSettings);
  el("sendCodeBtn").addEventListener("click", sendSignInCode);
  el("verifyCodeBtn").addEventListener("click", verifySignInCode);
  el("syncNowBtn").addEventListener("click", syncNow);
  el("signOutBtn").addEventListener("click", signOutSync);

  el("hubConnectBtn").addEventListener("click", pairWithHub);
  el("hubSyncBtn").addEventListener("click", hubSyncNow);
  el("hubDisconnectBtn").addEventListener("click", disconnectHub);

  el("agentSendBtn").addEventListener("click", () => {
    sendAgentCommand(el("agentCommand").value);
  });
  el("agentCommand").addEventListener("keydown", (event) => {
    if (event.key === "Enter") sendAgentCommand(el("agentCommand").value);
  });
  el("agentVoiceBtn").addEventListener("click", () => {
    startVoice((heard) => {
      el("agentCommand").value = heard;
      sendAgentCommand(heard);
    });
  });
  el("agentRefreshBtn").addEventListener("click", () => {
    if (agentReady()) refreshAgent();
  });
  document.querySelectorAll("[data-agent-quick]").forEach((button) => {
    button.addEventListener("click", () => {
      el("agentTarget").value = "main-pc";
      el("agentCommand").value = button.getAttribute("data-agent-quick");
      sendAgentCommand(el("agentCommand").value);
    });
  });

  el("exportBtn").addEventListener("click", exportJson);
  el("importFile").addEventListener("change", (event) => {
    if (event.target.files && event.target.files[0]) importJson(event.target.files[0]);
    event.target.value = "";
  });

  // One delegated handler for list buttons and permission toggles.
  document.addEventListener("click", (event) => {
    const toggleId = event.target.getAttribute && event.target.getAttribute("data-toggle");
    if (toggleId) {
      const task = state.tasks.find((t) => t.id === toggleId);
      if (task) { task.done = !task.done; saveState(); render(); }
      return;
    }
    const deleteSpec = event.target.getAttribute && event.target.getAttribute("data-delete");
    if (deleteSpec) {
      const parts = deleteSpec.split(":");
      const collectionByList = {
        taskList: "tasks", reminderList: "reminders", noteList: "notes",
        moneyList: "money", healthList: "health"
      };
      const collection = collectionByList[parts[0]];
      if (collection) {
        state[collection] = state[collection].filter((item) => item.id !== parts[1]);
        saveState();
        render();
      }
      return;
    }
    const deviceId = event.target.getAttribute && event.target.getAttribute("data-delete-device");
    if (deviceId) {
      state.devices = state.devices.filter((device) => device.id !== deviceId);
      saveState();
      render();
    }
    // Incoming open_url: opens only on AB's tap, then acks to the hub.
    const openId = event.target.getAttribute && event.target.getAttribute("data-agent-open");
    if (openId) {
      const url = agentIncomingUrls[openId] || "";
      delete agentIncomingUrls[openId];
      el("agentIncoming").innerHTML = "";
      if (/^https:\/\//i.test(url)) {
        window.open(url, "_blank", "noopener");
        ackAgentCommand(openId, "done", { opened: url });
      } else {
        ackAgentCommand(openId, "failed", { error: "Refused a non-https link." });
      }
      return;
    }
    const dismissId = event.target.getAttribute && event.target.getAttribute("data-agent-dismiss");
    if (dismissId) {
      delete agentIncomingUrls[dismissId];
      el("agentIncoming").innerHTML = "";
      agentStatus("Incoming link dismissed. Nothing was opened.");
      ackAgentCommand(dismissId, "failed", { error: "Dismissed by AB on this device." });
    }
  });
  document.addEventListener("change", (event) => {
    const permSpec = event.target.getAttribute && event.target.getAttribute("data-perm");
    if (!permSpec) return;
    const parts = permSpec.split(":");
    const device = state.devices.find((d) => d.id === parts[0]);
    if (device) {
      device.permissions[parts[1]] = event.target.checked;
      saveState();
    }
  });

  if ("serviceWorker" in navigator) {
    // Relative path: correct at a domain root and under /ab-jarvis/ on GitHub Pages.
    navigator.serviceWorker.register("service-worker.js").catch(() => {
      // Offline install is a bonus; the app still works without it.
    });
  }
}

wire();
render();
fillSyncForm();
fillHubForm();
// Pull the newest synced data on load when this device is signed in.
// With no sync configured this does nothing and Jarvis stays local-only.
if (syncConfigured(loadSyncConfig()) && isSignedIn()) {
  syncNow();
}
// Pull the newest hub data on load when this device is paired, and
// start presence heartbeat + command-queue polling for the Agent section.
if (hubConnected()) {
  hubSyncNow();
  startAgentLoops();
}

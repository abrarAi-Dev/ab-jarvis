// AB Jarvis Phase 1 - local-first browser assistant.
// Everything is stored in this browser's localStorage. Nothing is uploaded.
// Automatic sync across Windows/Mac/phone is a later phase (see ROADMAP.md);
// today you can move data between devices with Export/Import JSON.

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

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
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

function setMode(mode) {
  if (!MODE_TEXT[mode]) return;
  state.mode = mode;
  saveState();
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
    " <span class='muted'>(" + escapeHtml(device.type) + ", not connected yet)</span></h3>" +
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
  setMode(state.mode || "home");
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

function startVoice() {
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
    el("cmd").value = heard;
    el("voiceStatus").textContent = "Heard: " + heard;
    runCommand(heard);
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
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "ab-jarvis-export.json";
  link.click();
  URL.revokeObjectURL(link.href);
  el("syncStatus").textContent =
    "Exported. Move this file to your other device (Windows, Mac, or phone) and import it there. " +
    "Treat the file as private: it contains everything saved in Jarvis.";
}

function importJson(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.tasks)) {
        throw new Error("not an AB Jarvis export");
      }
      state = Object.assign(emptyState(), parsed);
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

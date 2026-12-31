"use strict";

let langSetting = localStorage.getItem("cs_lang_setting") || "sync";

function tCount(key, count) {
  return count === 1 ? t(key + "One") : t(key, { count });
}

function applyI18n(root) {
  const scope = root || document;
  scope.querySelectorAll("[data-i18n]").forEach((el) => {
    el.textContent = t(el.getAttribute("data-i18n"));
  });
  scope.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    el.setAttribute("placeholder", t(el.getAttribute("data-i18n-placeholder")));
  });
  scope.querySelectorAll("[data-i18n-title]").forEach((el) => {
    el.setAttribute("title", t(el.getAttribute("data-i18n-title")));
  });
  scope.querySelectorAll("[data-i18n-aria-label]").forEach((el) => {
    el.setAttribute("aria-label", t(el.getAttribute("data-i18n-aria-label")));
  });
}

function resolveLang() {
  if (langSetting === "he" || langSetting === "en") return langSetting;
  if (linkState.linked && linkState.language) return linkState.language;
  return localStorage.getItem("cs_lang") || DEFAULT_LANG;
}

let windowTitleSet = null;
let windowThemeSet = null;
let titlebarDirectionSet = null;

function setWindowTitle() {
  try {
    const w = window.__TAURI__ && window.__TAURI__.window;
    if (w && w.getCurrentWindow) windowTitleSet = w.getCurrentWindow().setTitle(t("app.name"));
  } catch (e) {
  }
}

function setWindowTheme() {
  try {
    const w = window.__TAURI__ && window.__TAURI__.window;
    const theme = themeSetting === "dark" ? "dark" : themeSetting === "system" ? null : "light";
    if (w && w.getCurrentWindow) windowThemeSet = w.getCurrentWindow().setTheme(theme).catch(() => {});
  } catch (e) {
  }
}

function setTitlebarDirection() {
  titlebarDirectionSet = invoke("set_titlebar_rtl", { rtl: LANG === "he" })
    .then((applied) => { window.__csTitlebarRtl = { applied: !!applied, rtl: LANG === "he" }; })
    .catch(() => {});
}

function firstContentPainted() {
  return new Promise((resolve) => {
    new PerformanceObserver((entries, observer) => {
      if (entries.getEntriesByName("first-contentful-paint").length === 0) return;
      observer.disconnect();
      resolve();
    }).observe({ type: "paint", buffered: true });
  });
}

async function reportMainWindowReady() {
  const firstScreen = document.querySelector(".screen.active");
  if (firstScreen) firstScreen.getAnimations().forEach((fade) => fade.finish());
  const painted = new Promise((resolve) => {
    if (!firstScreen) return resolve();
    setTimeout(resolve, 300);
    firstContentPainted().then(resolve);
  });
  await Promise.allSettled([windowTitleSet, windowThemeSet, titlebarDirectionSet, painted]);
  invoke("main_window_ready").catch(() => {});
}

function applyLanguage() {
  LANG = resolveLang();
  localStorage.setItem("cs_lang", LANG);
  document.documentElement.lang = LANG;
  document.documentElement.dir = LANG === "he" ? "rtl" : "ltr";
  document.body.dir = LANG === "he" ? "rtl" : "ltr";
  applyI18n();
  setWindowTitle();
  setTitlebarDirection();
  updateTray();
  syncFirstrunLangToggle();
  renderPills();
  renderCodes();
  renderSyncChip();
  renderSettingsTexts();
  applyOrgPolicy();
  renderExportFormat();
  updateStrength();
  updateChangePwStrength();
}

async function updateTray(retries) {
  const left = retries === undefined ? 3 : retries;
  try {
    await invoke("tray_update", {
      open: t("tray.open"),
      lock: t("tray.lock"),
      sync: t("tray.sync"),
      quit: t("tray.quit"),
      tooltip: t("tray.tooltip"),
      syncEnabled: !!linkState.linked,
    });
    window.__csTrayUpdates = (window.__csTrayUpdates || 0) + 1;
  } catch (e) {
    if (left > 0) setTimeout(() => updateTray(left - 1), 400);
  }
}

function setLangSetting(setting) {
  langSetting = setting;
  localStorage.setItem("cs_lang_setting", setting);
  applyLanguage();
}

function syncFirstrunLangToggle() {
  document.querySelectorAll(".lang-toggle [data-lang]").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-lang") === LANG);
  });
}

let themeSetting = localStorage.getItem("cs_theme") || "system";
const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");
let themeGuardFrame = 0;

function guardThemePaint(root) {
  root.classList.add("theme-switching");
  if (themeGuardFrame) cancelAnimationFrame(themeGuardFrame);
  themeGuardFrame = requestAnimationFrame(() => {
    themeGuardFrame = requestAnimationFrame(() => {
      root.classList.remove("theme-switching");
      themeGuardFrame = 0;
    });
  });
}

function applyTheme() {
  const dark =
    themeSetting === "dark" ||
    (themeSetting === "system" && prefersDark.matches);
  const root = document.documentElement;
  guardThemePaint(root);
  root.setAttribute("data-theme", dark ? "dark" : "light");
  syncFirstrunThemeToggle();
}

function syncFirstrunThemeToggle() {
  const effective =
    document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
  document.querySelectorAll(".theme-toggle [data-theme-set]").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-theme-set") === effective);
  });
}

function setThemeSetting(setting) {
  themeSetting = setting;
  localStorage.setItem("cs_theme", setting);
  applyTheme();
  setWindowTheme();
}

prefersDark.addEventListener("change", () => {
  if (themeSetting === "system") applyTheme();
});

let credentials = [];
let folders = [];
let codeMap = {};
let activeFolder = "all";
let orgCollections = [];
let orgName = null;
let activeCollection = null;
let orgCollectionsHidden = false;
let editingId = null;
let editingOpened = null;
let editingShared = false;
let editFormSession = 0;
let selectedFolderIds = [];
let selectMode = false;
let selectedIds = [];
let bulkPhones = [];
let pollTimer = null;
let autoLockTimer = null;
let autoLockMinutes = 5;
let autoLockCeiling = null;
let clipboardClearEnabled = (localStorage.getItem("cs_clipclear") ?? "1") === "1";
let selectedLogo = "generic";
let currentScreen = "create";

let closeToTray = (localStorage.getItem("cs_close_tray") ?? "1") === "1";
let autostartEnabled = false;
let hotkey = localStorage.getItem("cs_hotkey") ?? "Ctrl+Shift+6";
let autotypeEnabled = (localStorage.getItem("cs_autotype") ?? "1") === "1";
let autotypeEnter = (localStorage.getItem("cs_autotype_enter") ?? "0") === "1";

let updateAutoCheck = (localStorage.getItem("cs_update_autocheck") ?? "1") === "1";
let updateChannel = localStorage.getItem("cs_update_channel") === "beta" ? "beta" : "stable";
let updateBusy = false;
let lastUpdateInfo = null;
let forcedUpdateInfo = null;
let forcedSkips = { used: 0, remaining: 0, blocked: true };
let lastUpdateCheckAt = 0;
let appOsVersion = "";
const UPDATE_CHECK_PERIOD_MS = 4 * 60 * 60 * 1000;
const UPDATE_NOTIFIED_KEY = "cs_update_notified_version";

let linkState = {
  linked: false, email: null, language: null, server_url: null, last_sync_at: null,
  needs_reauth: false,
  plan_max_credentials: null,
  credentials_used: 0,
  offline: false,
  next_retry_at: 0,
};
let connectAfterCreate = false;
let connectReturnScreen = "main";
let syncing = false;
let syncQueued = false;
let syncFloorTimer = null;
let vaultUnlocked = false;
let lastSyncAt = 0;
let limitNoticeShown = false;
const CONNECT_POLL_MS = 3000;
const SYNC_MUTATION_FLOOR_MS = 2000;
const SYNC_PERIOD_MS = 5 * 60 * 1000;
const SYNC_MIN_GAP_MS = 30 * 1000;

function shouldSyncNow(o) {
  if (!o.linked || !o.unlocked || o.syncing) return false;
  const since = o.now - (o.lastRunAt || 0);
  if (since < o.minGapMs) return false;
  if (o.trigger === "focus") return true;
  return since >= o.periodMs;
}

function syncRequestDecision(o) {
  if (!o.linked) return "skip";
  if (o.syncing) return o.queued ? "skip" : "queue";
  if (o.queued) return "skip";
  const since = o.now - (o.lastRunAt || 0);
  if (since < o.floorMs) return "delay";
  return "run";
}

function shouldCheckUpdatesNow(o) {
  if (o.busy) return false;
  return o.now - (o.lastCheckAt || 0) >= o.periodMs;
}

const SCREENS = ["firstrun", "connect", "create", "unlock", "main", "edit", "settings", "phones", "account"];

const TAB_SCREENS = { main: "codes", account: "account", settings: "settings", phones: "settings" };
const ACCOUNT_ONLY_SCREENS = ["account", "phones"];
const LOCKED_SCREENS = ["firstrun", "create", "unlock"];

function showScreen(name) {
  if (!vaultUnlocked && !LOCKED_SCREENS.includes(name)) return;
  const leavesSelection = name !== "main" && selectMode;
  if (currentScreen === "settings" && name !== "settings") resetChangePwForm();
  if (leavesSelection) {
    selectMode = false;
    selectedIds = [];
  }
  currentScreen = name;
  window.currentScreen = name;
  SCREENS.forEach((s) => {
    document.getElementById("screen-" + s).classList.toggle("active", s === name);
  });
  if (leavesSelection) renderCodes();
  if (name === "main") startPolling();
  else stopPolling();
  renderBottomNav(name);
}

function renderBottomNav(name) {
  const nav = $("bottom-nav");
  if (!nav) return;
  const tab = name === "settings" && settingsPage === "password" ? null : TAB_SCREENS[name];
  const show = !!tab && !selectMode;
  nav.classList.toggle("hidden", !show);
  document.body.classList.toggle("has-bottom-nav", show);
  document.body.classList.toggle("is-selecting", selectMode);
  if (!show) return;
  nav.querySelectorAll(".nav-item").forEach((item) => {
    const current = item.getAttribute("data-tab") === tab;
    item.classList.toggle("active", current);
    if (current) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
}

let toastTimer = null;
function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 1600);
}

function showError(id, code) {
  const el = $(id);
  el.textContent = code;
  el.classList.remove("hidden");
}
let INSTALL_ID = "";

async function resolveInstallId() {
  if (!INSTALL_ID) INSTALL_ID = await invoke("install_id");
  return INSTALL_ID;
}

function installId() {
  return INSTALL_ID;
}

function hideError(id) {
  $(id).classList.add("hidden");
}

const filledAtRunTime = [
  ...document.querySelectorAll(".modal-overlay :empty:not([data-i18n], input, img, svg *)"),
];

const FORGET_WITH_WINDOW = {
  "bulk-sheet": () => setBehindBulkSheetInert(false),
  "confirm-modal": () => { confirmCb = null; },
  "disconnect-modal": () => {
    disconnectSession += 1;
    disconnectPreview = null;
    setLoading($("disconnect-confirm"), false);
    $("disconnect-cancel").disabled = false;
  },
  "folders-modal": () => { renamingFolderId = null; },
  "import-modal": () => {
    stopImportPasteWatch();
    showImportEncryptedPane(null);
    importItems = [];
    importSource = null;
  },
  "phone-reveal-modal": () => clearInterval(phoneRevealTimer),
};

const windowSessions = new Map();
let lastWindowSession = 0;

function emptyTypedText(scope) {
  scope.querySelectorAll("input:not([type=checkbox], [type=radio]), textarea").forEach((field) => { field.value = ""; });
}

function emptyWindow(id) {
  const overlay = $(id);
  emptyTypedText(overlay);
  overlay.querySelectorAll(".reveal-toggle").forEach((btn) => {
    showTypedPassword(btn, btn.parentElement.querySelector("input"), false);
  });
  filledAtRunTime.filter((el) => overlay.contains(el)).forEach((el) => { el.textContent = ""; });
  if (FORGET_WITH_WINDOW[id]) FORGET_WITH_WINDOW[id]();
}

function openWindow(id) {
  const overlay = $(id);
  if (!vaultUnlocked && !overlay.hasAttribute("data-outlives-lock")) return false;
  emptyWindow(id);
  windowSessions.set(id, ++lastWindowSession);
  overlay.classList.remove("hidden");
  return true;
}

function closeWindow(id) {
  $(id).classList.add("hidden");
  windowSessions.delete(id);
  emptyWindow(id);
}

function windowStillOpen(id, session) {
  return windowSessions.get(id) === session;
}

function clearInputField(inputId, btnId, onChange) {
  const input = $(inputId);
  const btn = $(btnId);
  if (!input) return;
  input.value = "";
  if (btn) btn.classList.add("hidden");
  if (onChange) onChange();
}

let orgPolicy = { locked: true, managed: false, update_required: false };

async function refreshOrgPolicy() {
  try {
    orgPolicy = await invoke("policy_status");
  } catch (e) {
    return;
  }
  applyOrgPolicy();
}

function applyOrgPolicy() {
  const managed = !!orgPolicy.managed;

  const exportBtn = $("export-open");
  const exportNote = $("export-policy-note");
  if (exportBtn) exportBtn.classList.toggle("hidden", managed && !!orgPolicy.forbid_export);
  if (exportNote) exportNote.classList.toggle("hidden", !(managed && orgPolicy.forbid_export));

  renderAutoLockOptions();
  renderPolicyUpdateWall();
  renderServerCheckWall();
}

function renderServerCheckWall() {
  const wall = $("server-check-wall");
  if (!wall) return;
  const locked = !!orgPolicy.codes_locked;
  wall.classList.toggle("hidden", !locked);
  const fab = $("fab-add");
  if (fab) fab.classList.toggle("hidden", locked);
  if (!locked) return;

  const denied = !!orgPolicy.server_denied;
  const org = (orgPolicy.org_name || "").trim();
  const title = $("server-check-title");
  const desc = $("server-check-desc");
  const kept = $("server-check-kept");
  const last = $("server-check-last");
  const retryLabel = $("server-check-retry-label");

  if (title) title.textContent = t(denied ? "serverCheck.deniedTitle" : "serverCheck.title");
  if (desc) {
    const key = denied
      ? org
        ? "serverCheck.deniedBodyNamed"
        : "serverCheck.deniedBody"
      : org
        ? "serverCheck.bodyNamed"
        : "serverCheck.body";
    desc.textContent = t(key, { org });
  }
  if (kept) {
    kept.textContent = t("serverCheck.codesReturn");
    kept.classList.toggle("hidden", denied);
  }
  if (last) {
    last.textContent = orgPolicy.last_server_check
      ? t("serverCheck.lastCheck", {
          when: formatDateTime(orgPolicy.last_server_check),
          ago: relativeTime(orgPolicy.last_server_check),
        })
      : t("serverCheck.neverChecked");
  }
  if (retryLabel) retryLabel.textContent = t("serverCheck.retry");
  setServerCheckNote("");
}

function setServerCheckNote(text) {
  const el = $("server-check-note");
  if (!el) return;
  el.textContent = text || "";
  el.classList.toggle("hidden", !text);
}

function formatDateTime(unixSecs) {
  if (!unixSecs) return "";
  try {
    return new Date(unixSecs * 1000).toLocaleString(LANG === "he" ? "he-IL" : "en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return "";
  }
}

function renderAutoLockOptions() {
  const sel = $("autolock-select");
  if (!sel) return;
  const ceiling = orgPolicy.managed ? orgPolicy.max_autolock_minutes : null;
  autoLockCeiling = ceiling === undefined ? null : ceiling;
  const custom = sel.querySelector("option[data-policy-option]");
  if (custom) custom.remove();
  const known = [...sel.querySelectorAll("option")].some(
    (opt) => parseInt(opt.value, 10) === autoLockMinutes
  );
  if (!known) {
    const opt = document.createElement("option");
    opt.value = String(autoLockMinutes);
    opt.textContent = t("policy.autoLockCustom", { minutes: autoLockMinutes });
    opt.setAttribute("data-policy-option", "1");
    sel.appendChild(opt);
  }
  sel.querySelectorAll("option").forEach((opt) => {
    const value = parseInt(opt.value, 10);
    const tooLong = autoLockCeiling !== null && (value === 0 || value > autoLockCeiling);
    opt.hidden = tooLong;
    opt.disabled = tooLong;
  });
  const note = $("autolock-policy-note");
  if (note) {
    note.classList.toggle("hidden", autoLockCeiling === null);
    if (autoLockCeiling !== null) {
      note.textContent = t("policy.autoLockCeiling", { minutes: autoLockCeiling });
    }
  }
  sel.value = String(autoLockMinutes);
}

function renderPolicyUpdateWall() {
  const modal = $("policy-update-modal");
  if (!modal) return;
  const blocked = vaultUnlocked && !!orgPolicy.update_required;
  if (!blocked) {
    closeWindow("policy-update-modal");
    return;
  }
  const opening = modal.classList.contains("hidden");
  if (opening) openWindow("policy-update-modal");
  const floor = orgPolicy.min_app_version || "";
  const versions = $("policy-update-versions");
  if (versions) {
    versions.textContent = floor
      ? t("policy.updateVersions", {
          current: orgPolicy.current_version || "",
          version: floor,
        })
      : t("policy.updateVersionCurrent", { current: orgPolicy.current_version || "" });
  }
  const org = $("policy-update-org");
  if (org) {
    org.textContent = orgPolicy.org_name
      ? t("policy.byOrg", { org: orgPolicy.org_name })
      : "";
    org.classList.toggle("hidden", !orgPolicy.org_name);
  }
  if (opening) {
    hideError("policy-update-error");
    $("policy-update-progress").classList.add("hidden");
  }
}

function policyWallOpen() {
  const modal = $("policy-update-modal");
  return !!modal && !modal.classList.contains("hidden");
}

async function updateFromPolicyWall() {
  hideError("policy-update-error");
  $("policy-update-progress").classList.remove("hidden");
  setUpdateButtonsBusy(true);
  const info = await runUpdateCheck("manual");
  if (!info || !info.available) {
    setUpdateButtonsBusy(false);
    $("policy-update-progress").classList.add("hidden");
    showError("policy-update-error", t("policy.updateNotAvailable"));
    return;
  }
  await installUpdate();
}

async function loadAutoLock() {
  let state;
  try {
    state = await invoke("autolock_get");
  } catch (e) {
    return;
  }
  autoLockMinutes = state.minutes;
  autoLockCeiling = state.ceiling === undefined ? null : state.ceiling;
  resetAutoLock();
}

const ACTIVITY_PING_MS = 15000;
let lastActivityPing = 0;

function pingActivity() {
  const now = Date.now();
  if (now - lastActivityPing < ACTIVITY_PING_MS) return;
  lastActivityPing = now;
  invoke("activity_ping").catch(() => {
  });
}

function resetAutoLock() {
  clearTimeout(autoLockTimer);
  if (autoLockMinutes > 0 && (currentScreen !== "create" && currentScreen !== "unlock")) {
    autoLockTimer = setTimeout(lockNow, autoLockMinutes * 60 * 1000);
    pingActivity();
  }
}

function closeForLock() {
  clearTimeout(autoLockTimer);
  vaultUnlocked = false;
  cancelQueuedSync();
  connectPoller.stop();
  closeDevices();
  document.querySelectorAll(".modal-overlay:not([data-outlives-lock])").forEach((overlay) => closeWindow(overlay.id));
  closeContextMenu();
  emptyTypedText($("edit-form"));
  bulkPhones = [];
  window.Analytics && window.Analytics.track("app_locked");
  showScreen("unlock");
  $("unlock-pw").value = "";
  $("unlock-pw").focus();
}

async function lockNow() {
  closeForLock();
  try {
    await invoke("vault_lock");
  } catch (e) {
  }
}

["click", "keydown", "mousemove"].forEach((ev) =>
  document.addEventListener(ev, resetAutoLock, { passive: true })
);

async function wireTauriEvents() {
  try {
    const ev = window.__TAURI__ && window.__TAURI__.event;
    if (!ev || !ev.listen) return;
    await ev.listen("tray-action", (e) => handleTrayAction(e.payload));
    await ev.listen("update-progress", (e) => renderUpdateProgress(e.payload));
    await ev.listen("account-unlinked", () => handleAccountUnlinked());
    await ev.listen("account-state", () => onAccountState());
    await ev.listen("background-tick", () => onBackgroundTick());
    await ev.listen("vault-locked", () => {
      if (vaultUnlocked) closeForLock();
    });
  } catch (e) {
  }
}

function onAccountState() {
  if (vaultUnlocked) reloadAccountState().catch(() => {});
}

async function reloadAccountState() {
  await refreshOrgPolicy();
  try {
    await loadData();
  } catch (e) {
  }
  if (currentScreen === "settings") renderAccountSettings();
}

function handleTrayAction(action) {
  if (action === "open") {
    window.Analytics && window.Analytics.track("tray_opened");
  } else if (action === "lock") {
    lockNow();
  } else if (action === "sync") {
    triggerSync(false);
  } else if (action === "close-to-tray") {
    hideToTrayWithNotice();
  }
}

function hideToTrayWithNotice() {
  const notified = localStorage.getItem("cs_tray_notified") === "1";
  if (!notified) {
    localStorage.setItem("cs_tray_notified", "1");
    toast(t("tray.hidToTray"));
    setTimeout(() => invoke("hide_to_tray").catch(() => {}), 1700);
  } else {
    invoke("hide_to_tray").catch(() => {});
  }
}

async function pollCodes() {
  if (document.hidden || currentScreen !== "main") return;
  try {
    const list = await invoke("codes_now");
    codeMap = {};
    for (const c of list) codeMap[c.id] = c;
    updateCodeCards();
    renderBulkBar();
  } catch (e) {
    if (String(e) !== "app_update_required") return;
    codeMap = {};
    if (!orgPolicy.update_required) await refreshOrgPolicy();
    renderCodes();
  }
}

function startPolling() {
  stopPolling();
  pollCodes();
  pollTimer = setInterval(() => {
    pollCodes();
    tickSyncTime();
  }, 1000);
  startCountdownAnim();
}
function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
  stopCountdownAnim();
}

let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    hiddenAt = Date.now();
    stopPolling();
  } else {
    if (
      hiddenAt &&
      autoLockMinutes > 0 &&
      currentScreen !== "create" &&
      currentScreen !== "unlock" &&
      Date.now() - hiddenAt >= autoLockMinutes * 60 * 1000
    ) {
      hiddenAt = 0;
      lockNow();
      return;
    }
    hiddenAt = 0;
    if (currentScreen === "main") startPolling();
    resetAutoLock();
    maybeBackgroundSync("focus");
  }
});

window.addEventListener("focus", () => {
  maybeBackgroundSync("focus");
  if (vaultUnlocked && window.Analytics) window.Analytics.flush();
});

async function loadData() {
  const data = await invoke("list_data");
  credentials = data.credentials;
  folders = data.folders;
  orgCollections = data.collections || [];
  orgName = data.organization_name || null;
  if (activeCollection !== null && !orgCollections.some((c) => c.id === activeCollection)) {
    activeCollection = null;
  }
  pruneSelection();
  renderPills();
  renderCodes();
  if (foldersModalOpen() && renamingFolderId === null) renderFoldersManage();
  if (currentScreen === "edit") renderFolderChips();
  await refreshLinkStatus();
}

function folderName(id) {
  const f = folders.find((x) => x.id === id);
  return f ? f.name : "";
}

function orgGroupings() {
  const counts = new Map();
  for (const c of credentials) {
    for (const id of c.collection_ids || []) counts.set(id, (counts.get(id) || 0) + 1);
  }
  return orgCollections.filter((c) => (counts.get(c.id) || 0) > 0);
}

function orgCollectionHint() {
  return orgName
    ? t("codes.orgCollectionHintNamed", { org: orgName })
    : t("codes.orgCollectionHint");
}

function renderPills() {
  const wrap = $("folder-pills");
  wrap.innerHTML = "";
  const mk = (id, label) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className =
      "folder-pill" + (activeCollection === null && activeFolder === id ? " active" : "");
    b.dataset.folderId = String(id);
    b.textContent = label;
    b.onclick = () => {
      if (pillDragMoved) return;
      activeFolder = id;
      activeCollection = null;
      renderPills();
      renderCodes();
    };
    b.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      openFolderContextMenu(e, id);
    });
    wrap.appendChild(b);
  };
  mk("all", t("codes.allFolders"));
  folders.forEach((f) => mk(f.id, f.name));

  const groupings = orgGroupings();
  if (!orgCollectionsHidden) {
    for (const col of groupings) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "folder-pill org" + (activeCollection === col.id ? " active" : "");
      b.dataset.collectionId = String(col.id);
      b.title = orgCollectionHint();
      b.innerHTML = ORG_GLYPH + "<span></span>";
      b.querySelector("span").textContent = col.name;
      b.onclick = () => {
        if (pillDragMoved) return;
        activeCollection = col.id;
        activeFolder = "all";
        renderPills();
        renderCodes();
      };
      wrap.appendChild(b);
    }
  }
  renderOrgToggle(groupings.length > 0);

  scrollActivePillIntoView();
  updatePillFades();
}

const EYE_SVG =
  '<svg viewBox="0 0 24 24" class="ic" aria-hidden="true">' +
  '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF_SVG =
  '<svg viewBox="0 0 24 24" class="ic" aria-hidden="true">' +
  '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/>' +
  '<path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/>' +
  '<path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/>' +
  '<line x1="2" x2="22" y1="2" y2="22"/></svg>';

function renderOrgToggle(hasAny) {
  const btn = $("btn-org-collections");
  if (!btn) return;
  btn.classList.toggle("hidden", !hasAny);
  if (!hasAny) return;
  const label = orgCollectionsHidden
    ? t("codes.orgCollectionsShow")
    : t("codes.orgCollectionsHide");
  btn.innerHTML = orgCollectionsHidden ? EYE_SVG : EYE_OFF_SVG;
  btn.title = label;
  btn.setAttribute("aria-label", label);
  btn.setAttribute("aria-pressed", orgCollectionsHidden ? "true" : "false");
}

function orgCollectionsKey() {
  return "cs_org_collections_hidden_" + (linkState.email || "local");
}

function loadOrgCollectionsPreference() {
  try {
    orgCollectionsHidden = localStorage.getItem(orgCollectionsKey()) === "1";
  } catch (e) {
    orgCollectionsHidden = false;
  }
}

function toggleOrgCollections() {
  orgCollectionsHidden = !orgCollectionsHidden;
  if (orgCollectionsHidden) activeCollection = null;
  try {
    if (orgCollectionsHidden) localStorage.setItem(orgCollectionsKey(), "1");
    else localStorage.removeItem(orgCollectionsKey());
  } catch (e) {
  }
  renderPills();
  renderCodes();
}

let pillDragMoved = false;

function updatePillFades() {
  const bar = $("folder-pills");
  const wrap = $("folder-pills-wrap");
  if (!bar || !wrap) return;
  const max = bar.scrollWidth - bar.clientWidth;
  const pos = Math.abs(bar.scrollLeft);
  const scrollable = max > 2;
  wrap.classList.toggle("can-start", scrollable && pos > 2);
  wrap.classList.toggle("can-end", scrollable && pos < max - 2);
}

function scrollActivePillIntoView() {
  const bar = $("folder-pills");
  if (!bar) return;
  const pill = bar.querySelector(".folder-pill.active");
  if (!pill) return;
  const br = bar.getBoundingClientRect();
  const pr = pill.getBoundingClientRect();
  const pad = 16;
  if (pr.left < br.left + pad) bar.scrollLeft -= br.left + pad - pr.left;
  else if (pr.right > br.right - pad) bar.scrollLeft += pr.right - (br.right - pad);
}

function wireFolderPillScroll() {
  const bar = $("folder-pills");
  if (!bar) return;

  bar.addEventListener(
    "wheel",
    (e) => {
      const max = bar.scrollWidth - bar.clientWidth;
      if (max <= 2) return;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!delta) return;
      e.preventDefault();
      const rtl = (document.documentElement.dir || "rtl") === "rtl";
      const prev = bar.style.scrollBehavior;
      bar.style.scrollBehavior = "auto";
      bar.scrollLeft += rtl ? -delta : delta;
      bar.style.scrollBehavior = prev;
      updatePillFades();
    },
    { passive: false }
  );

  let dragging = false;
  let startX = 0;
  let startScroll = 0;
  bar.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    dragging = true;
    pillDragMoved = false;
    startX = e.clientX;
    startScroll = bar.scrollLeft;
  });
  document.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    const dx = e.clientX - startX;
    if (!pillDragMoved && Math.abs(dx) < 4) return;
    pillDragMoved = true;
    bar.classList.add("dragging");
    bar.scrollLeft = startScroll - dx;
    updatePillFades();
  });
  document.addEventListener("mouseup", () => {
    if (!dragging) return;
    dragging = false;
    bar.classList.remove("dragging");
    // Cleared synchronously, the click that ends a drag would also switch folders.
    setTimeout(() => { pillDragMoved = false; }, 0);
  });

  bar.addEventListener("scroll", updatePillFades, { passive: true });
  window.addEventListener("resize", updatePillFades);
}

function filteredCreds() {
  const q = $("search-input").value.trim().toLowerCase();
  return credentials.filter((c) => {
    if (activeCollection !== null) {
      if (!(c.collection_ids || []).includes(activeCollection)) return false;
    } else if (activeFolder !== "all" && !c.folder_ids.includes(activeFolder)) {
      return false;
    }
    if (q) {
      const hay = (c.label + " " + (c.account || "")).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function groupCode(code) {
  const c = String(code);
  if (/^[-]+$/.test(c)) return c;
  if (c.length === 6) return c.slice(0, 3) + " " + c.slice(3);
  if (c.length === 8) return c.slice(0, 4) + " " + c.slice(4);
  if (c.length === 7) return c.slice(0, 4) + " " + c.slice(4);
  return c;
}

const ORG_GLYPH =
  '<svg viewBox="0 0 24 24" class="ic" aria-hidden="true">' +
  '<path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/>' +
  '<path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/>' +
  '<path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/>' +
  '<path d="M10 6h4M10 10h4M10 14h4M10 18h4"/></svg>';

function orgCodeTooltip(c) {
  return c.shared_by
    ? t("codes.orgBadgeTooltipNamed", { org: c.shared_by })
    : t("codes.orgBadgeTooltip");
}

function orgBadgeHtml(c) {
  if (!c.is_shared) return "";
  return (
    '<span class="code-org" title="' +
    escapeAttr(orgCodeTooltip(c)) +
    '">' +
    ORG_GLYPH +
    '<span dir="auto">' +
    escapeHtml(c.shared_by || t("codes.orgBadge")) +
    "</span></span>"
  );
}

const REJECTED_GLYPH =
  '<svg viewBox="0 0 24 24" class="ic" aria-hidden="true">' +
  '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>' +
  '<path d="M12 9v4M12 17h.01"/></svg>';

function rejectedReasons(c) {
  return (c.rejected || []).map((r) =>
    t("credential.rejectedGroup." + r.group, { reason: te(r.code) })
  );
}

function rejectedBadgeHtml(c) {
  if (!c.rejected || c.rejected.length === 0) return "";
  return (
    '<span class="code-rejected" title="' +
    escapeAttr(rejectedReasons(c).join("\n")) +
    '">' +
    REJECTED_GLYPH +
    "<span>" +
    escapeHtml(t("credential.rejectedBadge")) +
    "</span></span>"
  );
}

function renderRejectedNotice(c) {
  const notice = $("edit-rejected-notice");
  if (!notice) return;
  const reasons = c ? rejectedReasons(c) : [];
  notice.classList.toggle("hidden", reasons.length === 0);
  const list = $("edit-rejected-list");
  list.innerHTML = "";
  reasons.forEach((text) => {
    const li = document.createElement("li");
    li.textContent = text;
    list.appendChild(li);
  });
}

function renderOrgCollectionHint() {
  const el = $("org-collection-hint");
  if (!el) return;
  const open = activeCollection !== null && !orgCollectionsHidden;
  el.classList.toggle("hidden", !open);
  if (!open) return;
  const span = el.querySelector("[data-hint]");
  if (span) span.textContent = orgCollectionHint();
}

function renderCodes() {
  const list = $("codes-list");
  const empty = $("codes-empty");
  const searchEmpty = $("search-empty");
  const folderEmpty = $("folder-empty");
  const creds = filteredCreds();
  const searching = $("search-input").value.trim().length > 0;

  $("screen-main").classList.toggle("select-mode", selectMode);
  renderBulkBar();
  renderOrgCollectionHint();

  renderServerCheckWall();

  if (orgPolicy.codes_locked || orgPolicy.update_required) {
    list.innerHTML = "";
    list.classList.add("hidden");
    empty.classList.add("hidden");
    searchEmpty.classList.add("hidden");
    folderEmpty.classList.add("hidden");
    return;
  }

  if (creds.length === 0) {
    list.innerHTML = "";
    list.classList.add("hidden");
    const inFolder = !searching && (activeFolder !== "all" || activeCollection !== null);
    searchEmpty.classList.toggle("hidden", !searching);
    folderEmpty.classList.toggle("hidden", !inFolder);
    empty.classList.toggle("hidden", searching || inFolder);
    return;
  }
  list.classList.remove("hidden");
  empty.classList.add("hidden");
  searchEmpty.classList.add("hidden");
  folderEmpty.classList.add("hidden");

  const focusedCard = list.contains(document.activeElement) ? document.activeElement.closest(".code-card") : null;
  list.innerHTML = "";
  for (const c of creds) {
    const card = document.createElement("div");
    card.className = "code-card";
    card.dataset.id = c.id;
    card.dataset.period = String(c.period || 30);
    card.tabIndex = 0;
    card.setAttribute("aria-describedby", "select-hint");

    const acct = c.account
      ? '<span class="code-account" dir="auto">' + escapeHtml(c.account) + "</span>"
      : "";
    const sub = acct + orgBadgeHtml(c) + rejectedBadgeHtml(c);

    if (selectedIds.includes(c.id)) card.classList.add("selected");
    card.setAttribute("aria-selected", selectedIds.includes(c.id) ? "true" : "false");

    card.innerHTML =
      '<span class="code-check"><svg viewBox="0 0 24 24" class="ic"><path d="M20 6L9 17l-5-5"/></svg></span>' +
      '<div class="code-mark"><div class="code-logo"></div>' +
      (c.position ? '<span class="code-number">' + c.position + "</span>" : "") +
      "</div>" +
      '<div class="code-info"><div class="code-label" dir="auto">' +
      escapeHtml(c.label) +
      "</div>" + (sub ? '<div class="code-sub">' + sub + "</div>" : "") + "</div>" +
      '<div class="code-value">' +
      '<span class="code-digits" data-code>------</span>' +
      '<span class="code-next" data-next></span>' +
      '<span class="code-copied">' + escapeHtml(t("codes.copied")) + "</span>" +
      "</div>" +
      '<div class="code-ring" data-ring role="img"><span data-secs></span>' +
      '<svg viewBox="0 0 24 24" class="ic"><path d="M20 6L9 17l-5-5"/></svg></div>';
    window.Brands.drawBrandLogo(card.querySelector(".code-logo"), c.logo, c.label);

    card.addEventListener("click", () => {
      if (selectMode) toggleSelection(c.id);
      else copyCode(c.id);
    });
    card.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      if (selectMode) toggleSelection(c.id);
      else copyCode(c.id);
    });
    card.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button === 0) armLongPress(c.id);
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach((ev) =>
      card.addEventListener(ev, cancelLongPress)
    );
    card.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      cancelLongPress();
      if (selectMode) toggleSelection(c.id);
      else enterSelectMode(c.id);
    });

    list.appendChild(card);
  }
  const rebuiltCard = focusedCard && codeCard(focusedCard.dataset.id);
  if (rebuiltCard) rebuiltCard.focus({ preventScroll: true });
  updateCodeCards();
  tickCountdowns();
}

function codeCard(id) {
  return [...document.querySelectorAll("#codes-list .code-card")].find((card) => card.dataset.id === id) || null;
}

function updateCodeCards() {
  document.querySelectorAll(".code-card").forEach((card) => {
    const id = card.dataset.id;
    const info = codeMap[id];
    const digits = card.querySelector("[data-code]");
    if (!info || !digits) return;
    const grouped = groupCode(info.code);
    if (digits.textContent !== grouped) digits.textContent = grouped;
    card.setAttribute("aria-label", info.code);
    const nextEl = card.querySelector("[data-next]");
    if (nextEl) {
      if (info.next_code) {
        const html =
          '<span class="next-label">' + escapeHtml(t("codes.next")) + "</span> " +
          '<bdi class="next-digits">' + escapeHtml(groupCode(info.next_code)) + "</bdi>";
        if (nextEl.innerHTML !== html) nextEl.innerHTML = html;
      } else if (nextEl.textContent) {
        nextEl.textContent = "";
      }
    }
  });
}

let countdownRaf = null;
function tickCountdowns() {
  const cards = document.querySelectorAll(".code-card");
  const nowMs = Date.now();
  cards.forEach((card) => {
    const period = parseInt(card.dataset.period, 10) || 30;
    const elapsed = (nowMs / 1000) % period;
    const fracRemaining = 1 - elapsed / period;
    const secondsLeft = period - elapsed;
    const state = otpUrgency(secondsLeft);
    const ring = card.querySelector("[data-ring]");
    const num = card.querySelector("[data-secs]");
    if (ring) {
      ring.style.setProperty("--p", (fracRemaining * 100).toFixed(2));
      ring.classList.toggle("warning", state === "warning");
      ring.classList.toggle("urgent", state === "urgent");
    }
    if (ring && num) {
      const whole = String(Math.ceil(secondsLeft));
      if (num.textContent !== whole) {
        num.textContent = whole;
        ring.setAttribute("aria-label", t("palette.secondsLeft", { seconds: whole }));
      }
    }
    const digits = card.querySelector("[data-code]");
    if (digits) {
      digits.classList.toggle("expiring", state === "urgent");
    }
  });
}

function startCountdownAnim() {
  stopCountdownAnim();
  const loop = () => {
    if (currentScreen !== "main" || document.hidden) { countdownRaf = null; return; }
    tickCountdowns();
    countdownRaf = requestAnimationFrame(loop);
  };
  countdownRaf = requestAnimationFrame(loop);
}
function stopCountdownAnim() {
  if (countdownRaf) cancelAnimationFrame(countdownRaf);
  countdownRaf = null;
}

async function clipboardRead() {
  try {
    return (await invoke("clipboard_read_text")) || "";
  } catch (e) {
    return "";
  }
}

async function clipboardWrite(text) {
  try {
    await invoke("clipboard_write_text", { text });
    return true;
  } catch (e) {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const copied = document.execCommand("copy");
    ta.remove();
    return copied;
  }
}

const COPIED_MARK_MS = 1600;
let copiedMarkTimer = null;

function markCopied(id) {
  clearTimeout(copiedMarkTimer);
  document.querySelectorAll(".code-card.copied").forEach((card) => card.classList.remove("copied"));
  const card = codeCard(id);
  if (!card) return;
  card.classList.add("copied");
  copiedMarkTimer = setTimeout(() => card.classList.remove("copied"), COPIED_MARK_MS);
}

async function copyCode(id) {
  const info = codeMap[id];
  if (!info) return false;
  if (!(await clipboardWrite(info.code))) {
    toast(te("clipboard_error"));
    return false;
  }
  window.Analytics && window.Analytics.track("code_copied");
  markCopied(id);
  if (clipboardClearEnabled) {
    toast(t("codes.copiedClear"));
    scheduleClipboardClear(info.code);
  } else {
    toast(t("codes.copied"));
  }
  return true;
}

function escapeAttr(s) {
  return escapeHtml(s);
}

function isOtpauthLink(text) {
  return /^otpauth:\/\//i.test(String(text || "").trim());
}

function readOtpauthLink(text) {
  return invoke("otpauth_link_fields", { text: String(text).trim() });
}

function editFormStillShown(session) {
  return session === editFormSession && currentScreen === "edit";
}

function fillFormFromLink(link) {
  $("f-secret").value = link.secret_base32;
  if (!$("f-label").value.trim()) $("f-label").value = link.label;
  if (!$("f-account").value.trim()) $("f-account").value = link.account;
  $("f-algorithm").value = link.algorithm;
  $("f-digits").value = String(link.digits);
  $("f-period").value = String(link.period);
  renderLogoPreview();
}

async function fillFormFromTypedLink(text) {
  if (!isOtpauthLink(text)) return;
  const session = editFormSession;
  let link = null;
  try {
    link = await readOtpauthLink(text);
  } catch (e) {
    return;
  }
  if (link && editFormStillShown(session) && $("f-secret").value.trim() === String(text).trim()) {
    fillFormFromLink(link);
  }
}

async function applyScannedPayloads(payloads, session) {
  if (!payloads || payloads.length === 0) return false;
  let link = null;
  for (const payload of payloads.filter(isOtpauthLink)) {
    try {
      link = await readOtpauthLink(payload);
    } catch (e) {
      link = null;
    }
    if (link) break;
  }
  if (!editFormStillShown(session)) return null;
  if (link) {
    fillFormFromLink(link);
  } else {
    $("f-secret").value = String(payloads[0]).trim();
  }
  hideError("edit-error");
  if (selectedLogo === "generic" && currentScreen === "edit") renderLogoGrid();
  window.Analytics && window.Analytics.track("qr_scanned");
  return true;
}

async function runQrAction(btn, invoker, noneKey) {
  if (btn.classList.contains("loading")) return;
  btn.classList.add("loading");
  btn.disabled = true;
  const session = editFormSession;
  try {
    const payloads = await invoker();
    if (payloads === null) return;
    const applied = await applyScannedPayloads(payloads, session);
    if (applied) toast(t("credential.qrFound"));
    else if (applied === false) toast(t(noneKey));
  } catch (err) {
    const code = String(err);
    const specific = I18N[LANG].errors && I18N[LANG].errors[code];
    toast(specific || t("credential.qrError"));
  } finally {
    btn.classList.remove("loading");
    btn.disabled = false;
  }
}

async function captureScreens() {
  const cue = $("screen-capture-cue");
  cue.classList.remove("hidden");
  await new Promise((r) => setTimeout(r, 30));
  try {
    return await invoke("qr_scan_screens");
  } finally {
    cue.classList.add("hidden");
  }
}

const QR_SOURCES = {
  screen: {
    noneKey: "credential.qrNoneScreen",
    run: () => captureScreens(),
  },
  image: {
    noneKey: "credential.qrNoneImage",
    run: async () => {
      const dialog = window.__TAURI__ && window.__TAURI__.dialog;
      if (!dialog) throw new Error("qr_error");
      const path = await dialog.open({
        multiple: false,
        directory: false,
        filters: [{ name: t("fileDialog.images"), extensions: ["png", "jpg", "jpeg", "webp", "bmp", "gif"] }],
      });
      if (!path) return null;
      return invoke("qr_from_image_path", { path });
    },
  },
  clipboard: {
    noneKey: "credential.qrNoneImage",
    run: () => invoke("qr_from_clipboard_image"),
  },
};

async function qrScanScreens() {
  await runQrAction($("qr-scan"), QR_SOURCES.screen.run, QR_SOURCES.screen.noneKey);
}

async function qrPickImage() {
  await runQrAction($("qr-pick"), QR_SOURCES.image.run, QR_SOURCES.image.noneKey);
}

async function qrPasteImage() {
  await runQrAction($("qr-paste"), QR_SOURCES.clipboard.run, QR_SOURCES.clipboard.noneKey);
}

const LONG_PRESS_MS = 500;
let longPressTimer = null;
let pressEndedInSelection = false;

function armLongPress(id) {
  cancelLongPress();
  longPressTimer = setTimeout(() => {
    longPressTimer = null;
    pressEndedInSelection = true;
    if (selectMode) toggleSelection(id);
    else enterSelectMode(id);
  }, LONG_PRESS_MS);
}

function wireLongPressClick() {
  const list = $("codes-list");
  list.addEventListener("pointerdown", () => { pressEndedInSelection = false; }, true);
  list.addEventListener("click", (e) => {
    if (!pressEndedInSelection) return;
    pressEndedInSelection = false;
    e.stopPropagation();
  }, true);
}

function cancelLongPress() {
  clearTimeout(longPressTimer);
  longPressTimer = null;
}

function enterSelectMode(seedId) {
  selectMode = true;
  selectedIds = seedId ? [seedId] : [];
  loadBulkPhones();
  renderCodes();
}

function exitSelectMode() {
  selectMode = false;
  selectedIds = [];
  renderCodes();
}

function toggleSelection(id) {
  const i = selectedIds.indexOf(id);
  if (i > -1) selectedIds.splice(i, 1);
  else selectedIds.push(id);
  syncSelectionUi();
}

function bulkSelectAll() {
  selectedIds = filteredCreds().map((c) => c.id);
  syncSelectionUi();
}

function syncSelectionUi() {
  document.querySelectorAll("#codes-list .code-card").forEach((card) => {
    const on = selectedIds.includes(card.dataset.id);
    card.classList.toggle("selected", on);
    card.setAttribute("aria-selected", on ? "true" : "false");
  });
  renderBulkBar();
}

function pruneSelection() {
  if (!selectedIds.length) return;
  const live = new Set(credentials.map((c) => c.id));
  selectedIds = selectedIds.filter((id) => live.has(id));
}

async function loadBulkPhones() {
  bulkPhones = [];
  if (!linkState.linked) {
    renderBulkBar();
    return;
  }
  try {
    const list = await invoke("phones_list");
    if (Array.isArray(list)) {
      bulkPhones = list
        .filter((p) => !p.is_disabled)
        .map((p) => ({ id: p.id, phone: p.phone_e164, ids: parseCredentialIds(p.totp_credential_ids) }));
    }
  } catch (err) {
  }
  renderBulkBar();
}

function selectedCredentials() {
  return credentials.filter((c) => selectedIds.includes(c.id));
}

function renderBulkBar() {
  const bar = $("bulk-bar");
  if (!bar) return;
  const on = selectMode && currentScreen === "main";
  bar.classList.toggle("hidden", !on);
  renderBottomNav(currentScreen);
  const chosen = on ? selectedCredentials() : [];
  const n = chosen.length;
  if (n === 0 && bulkSheetOpen()) closeBulkSheet();
  const countLabel = on ? tCount("codes.bulk.selected", n) : "";
  if ($("select-status").textContent !== countLabel) $("select-status").textContent = countLabel;
  if (!on) {
    $("select-notes").classList.add("hidden");
    return;
  }
  const only = n === 1 ? chosen[0] : null;
  if ($("bulk-count-label").textContent !== countLabel) $("bulk-count-label").textContent = countLabel;
  $("bulk-copy").classList.toggle("hidden", !only);
  $("bulk-copy").disabled = !only || !codeMap[only.id];
  $("bulk-edit").classList.toggle("hidden", !only);
  $("bulk-folders").disabled = n === 0;
  $("bulk-delete").disabled = n === 0;
  const phonesUsable =
    !!linkState.linked && bulkPhones.length > 0 && !(n > 0 && chosen.every((c) => c.server_id == null));
  $("bulk-phones").classList.toggle("hidden", !phonesUsable);
  $("bulk-phones").disabled = n === 0;

  const rejected = only ? rejectedReasons(only) : [];
  $("select-note-rejected").classList.toggle("hidden", rejected.length === 0);
  $("select-note-rejected-text").textContent = rejected.join("\n");
  $("select-note-org").classList.toggle("hidden", !(only && only.is_shared));
  $("select-note-org-text").textContent = only && only.is_shared ? orgCodeTooltip(only) : "";
  $("select-notes").classList.toggle("hidden", rejected.length === 0 && !(only && only.is_shared));
}

async function copySelectedCode() {
  if (selectedIds.length !== 1) return;
  if (await copyCode(selectedIds[0])) exitSelectMode();
}

function editSelectedCode() {
  if (selectedIds.length === 1) openEdit(selectedIds[0]);
}

function deleteSelection() {
  const chosen = selectedCredentials();
  if (chosen.length === 1) confirmDeleteCredential(chosen[0]);
  else confirmBulkDelete();
}

const BEHIND_BULK_SHEET = ["screen-main", "update-banner"];

function setBehindBulkSheetInert(inert) {
  BEHIND_BULK_SHEET.forEach((id) => { $(id).inert = inert; });
}

function bulkSheetOpen() {
  return !$("bulk-sheet").classList.contains("hidden");
}

function closeBulkSheet() {
  closeWindow("bulk-sheet");
}

function openBulkSheet(title, sections) {
  if (!openWindow("bulk-sheet")) return;
  const body = $("bulk-sheet-body");
  $("bulk-sheet-title").textContent = title;
  sections.forEach((section) => {
    if (section.label) {
      const label = document.createElement("div");
      label.className = "section-label";
      label.textContent = section.label;
      body.appendChild(label);
    }
    if (!section.rows.length) return;
    const group = document.createElement("div");
    group.className = "group";
    section.rows.forEach((item) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "row has-tile" + (item.danger ? " danger" : "");
      row.innerHTML =
        '<span class="row-tile">' + item.icon + "</span>" +
        '<span class="row-text"><span class="row-label"></span></span>';
      const label = row.querySelector(".row-label");
      label.textContent = item.label;
      if (item.ltr) label.setAttribute("dir", "ltr");
      if (item.badge) {
        const badge = document.createElement("span");
        badge.className = "row-badge";
        badge.textContent = item.badge;
        row.appendChild(badge);
      }
      row.addEventListener("click", () => {
        closeBulkSheet();
        item.onClick();
      });
      group.appendChild(row);
    });
    body.appendChild(group);
  });
  setBehindBulkSheetInert(true);
  const first = body.querySelector(".row");
  if (first) first.focus();
}

function openBulkFolderSheet() {
  if (!selectedIds.length) return;
  openBulkSheet(t("codes.bulk.folders"), [
    {
      label: folders.length ? t("codes.bulk.foldersAssign") : t("codes.bulk.foldersNone"),
      rows: folders.map((f) => ({ label: f.name, icon: CTX_ICONS.folder, onClick: () => applyBulkFolder(f.id) })),
    },
    {
      rows: [{
        label: t("codes.bulk.foldersRemove"),
        icon: CTX_ICONS.trash,
        danger: true,
        onClick: () => applyBulkFolder(null),
      }],
    },
  ]);
}

async function applyBulkFolder(folderId) {
  if (!selectedIds.length) return;
  try {
    const changed = await invoke("credentials_bulk_folder", {
      ids: [...selectedIds],
      folderId: folderId || null,
    });
    await loadData();
    requestSync();
    toast(tCount(folderId ? "codes.bulk.folderDone" : "codes.bulk.foldersCleared", changed));
    exitSelectMode();
  } catch (err) {
    toast(te(String(err)));
  }
}

function openBulkPhoneSheet() {
  if (!selectedIds.length || !bulkPhones.length) return;
  openBulkSheet(t("codes.bulk.phones"), [
    {
      label: t("codes.bulk.phonesAttach"),
      rows: bulkPhones.map((p) => ({
        label: p.phone,
        badge: p.ids === null ? t("codes.bulk.phoneAllHint") : "",
        icon: CTX_ICONS.phone,
        ltr: true,
        onClick: () => applyBulkPhone(p.id, "add"),
      })),
    },
    {
      label: t("codes.bulk.phonesDetach"),
      rows: bulkPhones.map((p) => ({
        label: p.phone,
        icon: CTX_ICONS.trash,
        danger: true,
        ltr: true,
        onClick: () => applyBulkPhone(p.id, "remove"),
      })),
    },
  ]);
}

async function applyBulkPhone(phoneId, action) {
  const phone = bulkPhones.find((p) => p.id === phoneId);
  if (!phone || !selectedIds.length) return;

  const chosen = credentials.filter((c) => selectedIds.includes(c.id));
  const synced = chosen.filter((c) => c.server_id != null).map((c) => c.id);
  const skipped = chosen.length - synced.length;
  if (synced.length === 0) {
    toast(t("codes.bulk.noneSynced"));
    return;
  }
  try {
    const updated = await invoke("phone_assign", {
      id: phone.id,
      add: action === "add" ? synced : [],
      remove: action === "add" ? [] : synced,
    });
    phone.ids = parseCredentialIds(updated.totp_credential_ids);
    requestSync();
    if (action === "add" && phone.ids === null) toast(t("codes.bulk.phoneNoChange"));
    else toast(skipped > 0 ? tCount("codes.bulk.phoneDoneSkipped", skipped) : t("codes.bulk.phoneDone"));
    exitSelectMode();
  } catch (err) {
    toast(te(String(err)));
  }
}

function confirmBulkDelete() {
  if (!selectedIds.length) return;
  const chosen = credentials.filter((c) => selectedIds.includes(c.id));
  const sharedCount = chosen.filter((c) => c.is_shared).length;
  const deletable = chosen.length - sharedCount;
  if (deletable === 0) {
    toast(tCount("codes.bulk.deleteOrgOnly", sharedCount));
    return;
  }
  const syncedCount = chosen.filter((c) => !c.is_shared && c.server_id != null).length;
  const question =
    syncedCount === 0
      ? "codes.bulk.deleteConfirm"
      : syncedCount === deletable
        ? "codes.bulk.deleteConfirmSynced"
        : "codes.bulk.deleteConfirmMixed";
  const message =
    tCount(question, deletable) +
    (sharedCount > 0 ? " " + tCount("codes.bulk.deleteOrgKept", sharedCount) : "");
  const ids = chosen.map((c) => c.id);
  openConfirm(message, async () => {
    try {
      const removed = await invoke("credentials_bulk_delete", { ids });
      await loadData();
      requestSync();
      toast(tCount("codes.bulk.deleteDone", removed));
      exitSelectMode();
    } catch (err) {
      toast(te(String(err)));
    }
  });
}

const CTX_ICONS = {
  edit: '<svg viewBox="0 0 24 24" class="ic"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  phone: '<svg viewBox="0 0 24 24" class="ic"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/></svg>',
  trash: '<svg viewBox="0 0 24 24" class="ic"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>',
  folderPlus: '<svg viewBox="0 0 24 24" class="ic"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M12 11v5M9.5 13.5h5"/></svg>',
  folder: '<svg viewBox="0 0 24 24" class="ic"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>',
};

let ctxTeardown = null;

function contextMenuOpen() {
  const menu = $("ctx-menu");
  return !!menu && !menu.classList.contains("hidden");
}

function closeContextMenu() {
  const menu = $("ctx-menu");
  if (!menu) return;
  menu.classList.add("hidden");
  menu.innerHTML = "";
  if (ctxTeardown) {
    ctxTeardown();
    ctxTeardown = null;
  }
}

function openContextMenu(x, y, items) {
  closeContextMenu();
  const menu = $("ctx-menu");
  if (!menu) return;

  const usable = items.filter(Boolean);
  usable.forEach((it) => {
    if (it.separator) {
      const sep = document.createElement("div");
      sep.className = "ctx-sep";
      menu.appendChild(sep);
      return;
    }
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ctx-item" + (it.danger ? " danger" : "");
    btn.setAttribute("role", "menuitem");
    btn.innerHTML = (it.icon || "") + "<span></span>";
    const label = btn.querySelector("span");
    label.textContent = it.label;
    btn.addEventListener("click", () => {
      closeContextMenu();
      it.onClick();
    });
    menu.appendChild(btn);
  });
  if (!menu.querySelector(".ctx-item")) return;

  menu.style.left = "0px";
  menu.style.top = "0px";
  menu.classList.remove("hidden");
  const rect = menu.getBoundingClientRect();
  const rtl = (document.documentElement.dir || "rtl") === "rtl";
  const pad = 6;
  let left = rtl ? x - rect.width : x;
  let top = y;
  left = Math.max(pad, Math.min(left, window.innerWidth - rect.width - pad));
  top = Math.max(pad, Math.min(top, window.innerHeight - rect.height - pad));
  menu.style.left = left + "px";
  menu.style.top = top + "px";

  const first = menu.querySelector(".ctx-item");
  if (first) first.focus();

  const onPointer = (e) => {
    if (e.target.closest && e.target.closest("#ctx-menu")) return;
    closeContextMenu();
  };
  const onKey = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeContextMenu();
      return;
    }
    const list = [...menu.querySelectorAll(".ctx-item")];
    if (!list.length) return;
    const idx = list.indexOf(document.activeElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      list[idx < 0 || idx === list.length - 1 ? 0 : idx + 1].focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      list[idx <= 0 ? list.length - 1 : idx - 1].focus();
    }
  };
  const onScroll = () => closeContextMenu();
  document.addEventListener("mousedown", onPointer, true);
  document.addEventListener("contextmenu", onPointer, true);
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("scroll", onScroll, true);
  window.addEventListener("resize", onScroll);
  window.addEventListener("blur", onScroll);
  ctxTeardown = () => {
    document.removeEventListener("mousedown", onPointer, true);
    document.removeEventListener("contextmenu", onPointer, true);
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("scroll", onScroll, true);
    window.removeEventListener("resize", onScroll);
    window.removeEventListener("blur", onScroll);
  };
}

function openFolderContextMenu(e, folderId) {
  const newFolder = { label: t("menu.newFolder"), icon: CTX_ICONS.folderPlus, onClick: openFolderCreate };
  if (folderId === "all") {
    openContextMenu(e.clientX, e.clientY, [newFolder]);
    return;
  }
  const f = folders.find((x) => x.id === folderId);
  if (!f) return;
  openContextMenu(e.clientX, e.clientY, [
    { label: t("menu.rename"), icon: CTX_ICONS.edit, onClick: () => openFolderRename(f) },
    newFolder,
    { separator: true },
    { label: t("menu.delete"), icon: CTX_ICONS.trash, danger: true, onClick: () => confirmDeleteFolder(f) },
  ]);
}

function openFolderCreate() {
  openFoldersModal();
  $("folder-name").value = "";
  $("folder-name").focus();
}

function openFolderRename(f) {
  openFoldersModal();
  const idx = folders.findIndex((x) => x.id === f.id);
  const item = $("folders-manage-list").children[idx];
  if (item) beginRename(item, f);
}

function openAddChooser() {
  if (atCodeLimit()) {
    openAlert(codeLimitMessage());
    return;
  }
  if (!openWindow("add-choose-modal")) return;
  ["choose-scan", "choose-upload", "choose-paste", "choose-manual"].forEach((id) => {
    const b = $(id);
    b.classList.remove("loading");
    b.disabled = false;
  });
  $("choose-scan").focus();
  window.Analytics && window.Analytics.track("add_chooser_opened");
}

function closeAddChooser() {
  closeWindow("add-choose-modal");
}

function addChooserOpen() {
  const m = $("add-choose-modal");
  return !!m && !m.classList.contains("hidden");
}

async function chooseQrSource(btnId, source) {
  const btn = $(btnId);
  if (btn.classList.contains("loading")) return;
  const cards = ["choose-scan", "choose-upload", "choose-paste", "choose-manual"];
  btn.classList.add("loading");
  cards.forEach((id) => { $(id).disabled = true; });
  let payloads = null;
  let failed = false;
  const session = editFormSession;
  try {
    payloads = await source.run();
  } catch (err) {
    failed = true;
    const code = String(err);
    const specific = I18N[LANG].errors && I18N[LANG].errors[code];
    toast(specific || t("credential.qrError"));
  } finally {
    btn.classList.remove("loading");
    cards.forEach((id) => { $(id).disabled = false; });
  }
  if (failed) return;
  if (payloads === null) return;
  if (session !== editFormSession) return;
  if (!payloads.length) {
    toast(t(source.noneKey));
    return;
  }
  closeAddChooser();
  openAddForm();
  const applied = await applyScannedPayloads(payloads, editFormSession);
  if (applied) toast(t("credential.qrFound"));
  else if (applied === false) toast(t(source.noneKey));
}

function openAddForm() {
  editFormSession++;
  editingId = null;
  selectedFolderIds = [];
  selectedLogo = "generic";
  loadPhoneAssoc(null);
  $("edit-title").textContent = t("credential.addTitle");
  $("f-label").value = "";
  $("f-account").value = "";
  $("f-secret").value = "";
  $("f-secret").setAttribute("placeholder", t("credential.secretPlaceholder"));
  $("f-algorithm").value = "SHA1";
  $("f-digits").value = "6";
  $("f-period").value = "30";
  $("advanced-panel").classList.add("hidden");
  $("advanced-toggle").classList.remove("open");
  $("edit-delete").classList.add("hidden");
  $("edit-reveal").classList.add("hidden");
  $("f-secret").closest(".input-group").classList.remove("hidden");
  applySharedEditMode(null);
  renderRejectedNotice(null);
  hideError("edit-error");
  resetFormPickers();
  renderFolderChips();
  renderLogoPreview();
  renderLogoGrid();
  showScreen("edit");
  $("f-label").focus();
}

function openEdit(id, opts) {
  const c = credentials.find((x) => x.id === id);
  if (!c) return;
  editFormSession++;
  editingId = id;
  selectedFolderIds = [...c.folder_ids];
  selectedLogo = c.logo || "generic";
  editingOpened = {
    label: c.label,
    account: c.account || "",
    algorithm: c.algorithm,
    digits: c.digits,
    period: c.period,
    folder_ids: [...c.folder_ids],
    logo: logoValue(),
  };
  loadPhoneAssoc(c.server_id ?? null, opts && opts.focusPhones);
  $("edit-title").textContent = c.is_shared
    ? t("credential.sharedEditTitle")
    : t("credential.editTitle");
  $("f-label").value = c.label;
  $("f-account").value = c.account || "";
  $("f-secret").value = "";
  $("f-secret").setAttribute("placeholder", "••••••••  (" + t("common.edit") + ")");
  $("f-algorithm").value = c.algorithm;
  $("f-digits").value = String(c.digits);
  $("f-period").value = String(c.period);
  $("advanced-panel").classList.add("hidden");
  $("advanced-toggle").classList.remove("open");
  $("edit-delete").classList.toggle("hidden", !!c.is_shared);
  $("edit-reveal").classList.remove("hidden");
  applySharedEditMode(c);
  renderRejectedNotice(c);
  hideError("edit-error");
  resetFormPickers();
  renderFolderChips();
  renderLogoPreview();
  renderLogoGrid();
  showScreen("edit");
}

function applySharedEditMode(c) {
  editingShared = !!(c && c.is_shared);
  const form = $("edit-form");
  if (form) form.classList.toggle("shared-readonly", editingShared);

  [
    "f-label",
    "f-account",
    "f-secret",
    "f-paste",
    "f-algorithm",
    "f-digits",
    "f-period",
    "qr-scan",
    "qr-pick",
    "qr-paste",
    "logo-search",
    "logo-search-clear",
  ].forEach((id) => {
    const el = $(id);
    if (el) el.disabled = editingShared;
  });

  const notice = $("edit-shared-notice");
  const noticeText = $("edit-shared-notice-text");
  if (notice) notice.classList.toggle("hidden", !editingShared);
  if (noticeText && editingShared) {
    noticeText.textContent = c.shared_by
      ? t("credential.sharedNotice", { org: c.shared_by })
      : t("credential.sharedNoticeGeneric");
  }
}

function resetFormPickers() {
  closeFolderDropdown();
  closePhoneDropdown();
  clearInputField("logo-search", "logo-search-clear");
}

function renderLogoPreview() {
  const label = $("f-label").value;
  window.Brands.drawBrandLogo($("logo-preview"), selectedLogo, label);
}

const LOGO_BATCH = 60;
let logoMatches = [];
let logoShown = 0;

function renderLogoGrid() {
  const grid = $("logo-grid");
  if (!grid) return;
  const started = performance.now();
  const q = $("logo-search").value.trim().toLowerCase();
  grid.innerHTML = "";
  logoShown = 0;

  if (!q) {
    const auto = document.createElement("button");
    auto.type = "button";
    auto.className = "logo-tile auto" + (selectedLogo === "generic" ? " selected" : "");
    auto.disabled = editingShared;
    auto.title = t("credential.logoHint");
    auto.innerHTML =
      '<svg viewBox="0 0 24 24" class="ic"><path d="M12 2v4M12 18v4M2 12h4M18 12h4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M19.1 4.9l-2.8 2.8M7.7 16.3l-2.8 2.8"/></svg>';
    auto.onclick = () => { selectedLogo = "generic"; renderLogoGrid(); renderLogoPreview(); };
    grid.appendChild(auto);
  }

  const source = q ? window.Brands.SEARCHABLE_BRANDS : window.Brands.PICKER_BRANDS;
  logoMatches = q ? source.filter((slug) => slug.includes(q)) : source.slice();
  if (!q && window.Brands.hasBrandLogo(selectedLogo) && !logoMatches.includes(selectedLogo)) {
    logoMatches.unshift(selectedLogo);
  }
  appendLogoBatch();
  window.__csLogoGridRenderMs = Math.round((performance.now() - started) * 100) / 100;
}

function appendLogoBatch() {
  const grid = $("logo-grid");
  const more = $("logo-grid-more");
  if (!grid) return;
  const slice = logoMatches.slice(logoShown, logoShown + LOGO_BATCH);
  const frag = document.createDocumentFragment();
  slice.forEach((slug) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "logo-tile" + (selectedLogo === slug ? " selected" : "");
    b.disabled = editingShared;
    b.title = slug;
    b.dataset.slug = slug;
    window.Brands.drawBrandLogo(b, slug, slug, { lazy: true });
    b.onclick = () => { selectedLogo = slug; markSelectedLogoTile(); renderLogoPreview(); };
    frag.appendChild(b);
  });
  grid.appendChild(frag);
  logoShown += slice.length;
  if (more) {
    const left = logoMatches.length - logoShown;
    more.textContent = left > 0 ? t("credential.logoMore", { n: logoShown }) : "";
    more.classList.toggle("hidden", left <= 0);
  }
}

function markSelectedLogoTile() {
  const grid = $("logo-grid");
  if (!grid) return;
  grid.querySelectorAll(".logo-tile").forEach((tile) => {
    const on = tile.classList.contains("auto")
      ? selectedLogo === "generic"
      : tile.dataset.slug === selectedLogo;
    tile.classList.toggle("selected", on);
  });
}

function wireLogoGridScroll() {
  const grid = $("logo-grid");
  if (!grid) return;
  grid.addEventListener(
    "scroll",
    () => {
      if (logoShown >= logoMatches.length) return;
      if (grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 80) appendLogoBatch();
    },
    { passive: true }
  );
}

function renderFolderChips() {
  const wrap = $("folder-chips");
  if (!wrap) return;
  wrap.innerHTML = "";
  selectedFolderIds = selectedFolderIds.filter((id) => folders.some((f) => f.id === id));

  if (selectedFolderIds.length === 0) {
    const e = document.createElement("span");
    e.className = "tag-chip-empty";
    e.textContent = t(folders.length === 0 ? "credential.noFolders" : "credential.foldersNoneSelected");
    wrap.appendChild(e);
  }
  selectedFolderIds.forEach((id) => {
    const f = folders.find((x) => x.id === id);
    if (!f) return;
    const chip = document.createElement("span");
    chip.className = "tag-chip";
    chip.dataset.folderId = String(id);
    chip.innerHTML =
      '<svg viewBox="0 0 24 24" class="ic"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>' +
      '<span class="tag-chip-name"></span>' +
      '<button type="button" class="tag-chip-x" title="' + escapeAttr(t("common.delete")) + '">✕</button>';
    chip.querySelector(".tag-chip-name").textContent = f.name;
    chip.querySelector(".tag-chip-x").onclick = () => {
      selectedFolderIds = selectedFolderIds.filter((x) => x !== id);
      renderFolderChips();
      if (folderDropdownOpen()) renderFolderOptions();
    };
    wrap.appendChild(chip);
  });

  const add = document.createElement("button");
  add.type = "button";
  add.className = "tag-add-btn";
  add.id = "folder-add-chip";
  add.innerHTML =
    '<svg viewBox="0 0 24 24" class="ic"><path d="M12 5v14M5 12h14"/></svg><span></span>';
  add.querySelector("span").textContent = t("credential.addFolder");
  add.onclick = toggleFolderDropdown;
  wrap.appendChild(add);
}

function folderDropdownOpen() {
  const d = $("folder-dropdown");
  return !!d && !d.classList.contains("hidden");
}

function closeFolderDropdown() {
  const d = $("folder-dropdown");
  if (d) d.classList.add("hidden");
}

function toggleFolderDropdown() {
  if (folderDropdownOpen()) {
    closeFolderDropdown();
    return;
  }
  closePhoneDropdown();
  $("folder-search").value = "";
  $("folder-dropdown").classList.remove("hidden");
  renderFolderOptions();
  $("folder-search").focus();
}

function renderFolderOptions() {
  const list = $("folder-options");
  if (!list) return;
  const raw = $("folder-search").value.trim();
  const q = raw.toLowerCase();
  list.innerHTML = "";

  const available = folders.filter(
    (f) => !selectedFolderIds.includes(f.id) && (!q || f.name.toLowerCase().includes(q))
  );
  available.forEach((f) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tag-option";
    b.innerHTML =
      '<svg viewBox="0 0 24 24" class="ic"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>' +
      '<span class="tag-option-name"></span>';
    b.querySelector(".tag-option-name").textContent = f.name;
    b.onclick = () => {
      if (!selectedFolderIds.includes(f.id)) selectedFolderIds.push(f.id);
      $("folder-search").value = "";
      renderFolderChips();
      closeFolderDropdown();
    };
    list.appendChild(b);
  });

  const exists = folders.some((f) => f.name.toLowerCase() === q);
  if (raw && !exists) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tag-option is-create";
    b.id = "folder-create-option";
    b.innerHTML =
      '<svg viewBox="0 0 24 24" class="ic"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M12 11v5M9.5 13.5h5"/></svg>' +
      '<span class="tag-option-name"></span>';
    b.querySelector(".tag-option-name").textContent = t("credential.folderCreate", { name: raw });
    b.onclick = () => createFolderFromForm(raw);
    list.appendChild(b);
  } else if (available.length === 0) {
    const none = document.createElement("div");
    none.className = "tag-dropdown-none";
    none.textContent = t(folders.length === 0 ? "credential.noFolders" : "credential.foldersAllSelected");
    list.appendChild(none);
  }
}

async function createFolderFromForm(name) {
  const trimmed = String(name || "").trim();
  if (!trimmed) return;
  try {
    const createdId = await invoke("folder_add", { name: trimmed });
    await loadData();
    requestSync();
    if (!selectedFolderIds.includes(createdId)) selectedFolderIds.push(createdId);
    $("folder-search").value = "";
    renderFolderChips();
    closeFolderDropdown();
    toast(t("credential.folderCreated"));
  } catch (err) {
    toast(te(String(err)));
  }
}

function logoValue() {
  return selectedLogo && selectedLogo !== "generic" ? selectedLogo : null;
}

function changedFields(opened, current) {
  const patch = {};
  for (const [key, value] of Object.entries(current)) {
    if (JSON.stringify(value) !== JSON.stringify(opened[key])) patch[key] = value;
  }
  return patch;
}

let assocPhones = [];
let assocChecked = {};
let assocOriginal = {};
let assocLoadToken = 0;

function setPhoneAssocState(text) {
  const list = $("phone-assoc-list");
  list.innerHTML = "";
  closePhoneDropdown();
  const el = document.createElement("div");
  el.className = "phone-assoc-state";
  el.textContent = text;
  list.appendChild(el);
}

async function loadPhoneAssoc(serverId, focus) {
  const section = $("phone-assoc-section");
  section.classList.remove("flash");
  assocPhones = [];
  assocChecked = {};
  assocOriginal = {};
  const token = ++assocLoadToken;

  if (!linkState.linked) {
    section.classList.add("hidden");
    return;
  }
  section.classList.remove("hidden");
  setPhoneAssocState(t("credential.phonesLoading"));
  if (focus) focusPhoneAssoc();

  let phones;
  try {
    phones = await invoke("phones_list");
  } catch (err) {
    if (token !== assocLoadToken) return;
    if (isUnlinkedError(err)) return;
    setPhoneAssocState(t("credential.phonesError"));
    return;
  }
  if (token !== assocLoadToken) return;
  if (!Array.isArray(phones)) {
    setPhoneAssocState(t("credential.phonesError"));
    return;
  }

  assocPhones = phones.map((p) => ({
    id: p.id,
    phone: p.phone_e164,
    primary: !!p.is_primary,
    ids: parseCredentialIds(p.totp_credential_ids),
  }));
  assocPhones.forEach((p) => {
    const on = p.ids === null ? true : serverId != null && p.ids.includes(serverId);
    assocChecked[p.id] = on;
    assocOriginal[p.id] = on;
  });
  renderPhoneAssoc();
  if (focus) focusPhoneAssoc();
}

function renderPhoneAssoc() {
  const list = $("phone-assoc-list");
  list.innerHTML = "";
  if (assocPhones.length === 0) {
    setPhoneAssocState(t("credential.phonesNone"));
    return;
  }
  const attached = assocPhones.filter((p) => p.ids === null || assocChecked[p.id]);
  if (attached.length === 0) {
    const e = document.createElement("span");
    e.className = "tag-chip-empty";
    e.textContent = t("credential.phonesNoneSelected");
    list.appendChild(e);
  }
  attached.forEach((p) => {
    const all = p.ids === null;
    const chip = document.createElement("span");
    chip.className = "tag-chip" + (all ? " is-locked" : "");
    chip.dataset.phoneId = String(p.id);
    chip.innerHTML =
      '<svg viewBox="0 0 24 24" class="ic"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/></svg>' +
      '<span class="tag-chip-name" dir="ltr"></span>';
    chip.querySelector(".tag-chip-name").textContent = p.phone;
    if (p.primary) {
      const badge = document.createElement("span");
      badge.className = "tag-chip-badge";
      badge.textContent = t("credential.phonePrimary");
      chip.appendChild(badge);
    }
    if (all) {
      const hint = document.createElement("span");
      hint.className = "tag-chip-badge";
      hint.textContent = t("credential.phonesAll");
      chip.appendChild(hint);
    } else {
      const x = document.createElement("button");
      x.type = "button";
      x.className = "tag-chip-x";
      x.title = t("common.delete");
      x.textContent = "✕";
      x.onclick = () => {
        assocChecked[p.id] = false;
        renderPhoneAssoc();
        if (phoneDropdownOpen()) renderPhoneOptions();
      };
      chip.appendChild(x);
    }
    list.appendChild(chip);
  });

  const add = document.createElement("button");
  add.type = "button";
  add.className = "tag-add-btn";
  add.id = "phone-add-chip";
  add.innerHTML = '<svg viewBox="0 0 24 24" class="ic"><path d="M12 5v14M5 12h14"/></svg><span></span>';
  add.querySelector("span").textContent = t("credential.addPhone");
  add.onclick = togglePhoneDropdown;
  list.appendChild(add);
}

function phoneDropdownOpen() {
  const d = $("phone-assoc-dropdown");
  return !!d && !d.classList.contains("hidden");
}

function closePhoneDropdown() {
  const d = $("phone-assoc-dropdown");
  if (d) d.classList.add("hidden");
}

function togglePhoneDropdown() {
  if (phoneDropdownOpen()) {
    closePhoneDropdown();
    return;
  }
  closeFolderDropdown();
  $("phone-assoc-search").value = "";
  $("phone-assoc-dropdown").classList.remove("hidden");
  renderPhoneOptions();
  $("phone-assoc-search").focus();
}

function renderPhoneOptions() {
  const list = $("phone-assoc-options");
  if (!list) return;
  const q = $("phone-assoc-search").value.trim().toLowerCase();
  list.innerHTML = "";
  const available = assocPhones.filter(
    (p) => p.ids !== null && !assocChecked[p.id] && (!q || p.phone.toLowerCase().includes(q))
  );
  available.forEach((p) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tag-option";
    b.innerHTML =
      '<svg viewBox="0 0 24 24" class="ic"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/></svg>' +
      '<span class="tag-option-name" dir="ltr"></span>';
    b.querySelector(".tag-option-name").textContent = p.phone;
    if (p.primary) {
      const badge = document.createElement("span");
      badge.className = "tag-option-badge";
      badge.textContent = t("credential.phonePrimary");
      b.appendChild(badge);
    }
    b.onclick = () => {
      assocChecked[p.id] = true;
      renderPhoneAssoc();
      closePhoneDropdown();
    };
    list.appendChild(b);
  });
  if (available.length === 0) {
    const none = document.createElement("div");
    none.className = "tag-dropdown-none";
    none.textContent = t("credential.phonesAllSelected");
    list.appendChild(none);
  }
}

function focusPhoneAssoc() {
  const section = $("phone-assoc-section");
  if (section.classList.contains("hidden")) return;
  section.scrollIntoView({ block: "center", behavior: "smooth" });
  section.classList.add("flash");
  setTimeout(() => section.classList.remove("flash"), 1600);
}

function credentialServerId(localId) {
  const c = credentials.find((x) => x.id === localId);
  return c && c.server_id != null ? c.server_id : null;
}

function pendingPhoneAssociations() {
  return assocPhones
    .filter((p) => p.ids !== null && !!assocChecked[p.id] !== !!assocOriginal[p.id])
    .map((p) => ({ phone: p, checked: !!assocChecked[p.id] }));
}

async function applyPhoneAssociations(localId, changed) {
  if (!linkState.linked) return;
  if (changed.length === 0) return;

  if (credentialServerId(localId) == null) {
    try {
      await invoke("sync_now", { force: true });
      await loadData();
    } catch (err) {
      if (isUnlinkedError(err)) return;
    }
  }

  let applied = 0;
  for (const { phone, checked } of changed) {
    try {
      const updated = await invoke("phone_assign", {
        id: phone.id,
        add: checked ? [localId] : [],
        remove: checked ? [] : [localId],
      });
      phone.ids = parseCredentialIds(updated.totp_credential_ids);
      applied++;
    } catch (err) {
      if (isUnlinkedError(err)) return;
      toast(te(String(err)));
      if (String(err) === "credential_not_synced") break;
    }
  }
  if (applied > 0) requestSync();
}

async function saveCredential(e) {
  e.preventDefault();
  const btn = $("edit-save");
  if (btn.disabled) return;
  const session = editFormSession;
  const id = editingId;
  const shared = editingShared;
  const opened = editingOpened;
  const folderIds = [...selectedFolderIds];
  const logo = logoValue();
  const phoneChanges = pendingPhoneAssociations();
  let label = $("f-label").value.trim();
  let secretRaw = $("f-secret").value.trim();
  let account = $("f-account").value.trim();
  let algorithm = $("f-algorithm").value;
  let digits = parseInt($("f-digits").value, 10);
  let period = parseInt($("f-period").value, 10) || 30;

  btn.disabled = true;
  hideError("edit-error");
  try {
    if (isOtpauthLink(secretRaw)) {
      const link = await readOtpauthLink(secretRaw);
      if (!editFormStillShown(session)) return;
      if (link) {
        secretRaw = link.secret_base32;
        if (!label) label = link.label;
        if (!account) account = link.account;
        algorithm = link.algorithm;
        digits = link.digits;
        period = link.period;
      }
    }

    if (!label) {
      showError("edit-error", t("credential.errors.labelRequired"));
      return;
    }

    let savedId = id;
    if (id === null) {
      if (!secretRaw) {
        showError("edit-error", t("credential.errors.secretRequired"));
        return;
      }
      savedId = await invoke("credential_add", {
        input: { label, account, secret_base32: secretRaw, algorithm, digits, period, folder_ids: folderIds, logo },
      });
      window.Analytics && window.Analytics.track("code_added");
    } else if (shared) {
      await invoke("credential_update", {
        id,
        patch: changedFields(opened, { folder_ids: folderIds }),
      });
    } else {
      const patch = changedFields(opened, {
        label,
        account,
        algorithm,
        digits,
        period,
        folder_ids: folderIds,
        logo,
      });
      if (secretRaw) Object.assign(patch, { secret_base32: secretRaw, algorithm, digits, period });
      await invoke("credential_update", { id, patch });
    }
    await loadData();
    await applyPhoneAssociations(savedId, phoneChanges);
    requestSync();
    if (editFormStillShown(session)) showScreen("main");
  } catch (err) {
    if (!editFormStillShown(session)) return;
    const code = String(err);
    showError("edit-error", code.includes("credential_limit_reached")
      ? codeLimitMessage()
      : te(code));
  } finally {
    btn.disabled = false;
  }
}

function confirmDeleteCredential(c) {
  if (c.is_shared) {
    toast(t("codes.bulk.deleteOrgOnlyOne"));
    return;
  }
  const question = c.server_id != null ? "credential.deleteConfirmSynced" : "credential.deleteConfirm";
  openConfirm(t(question, { label: c.label }), async () => {
    try {
      await invoke("credential_delete", { id: c.id });
      await loadData();
      requestSync();
      if (selectMode) {
        toast(tCount("codes.bulk.deleteDone", 1));
        exitSelectMode();
      }
    } catch (err) {
      toast(te(String(err)));
    }
  });
}

function openReveal() {
  if (editingId === null) return;
  if (!openWindow("reveal-modal")) return;
  $("reveal-result").classList.add("hidden");
  hideError("reveal-error");
  $("reveal-pw").focus();
}

async function doReveal() {
  hideError("reveal-error");
  const pw = $("reveal-pw").value;
  if (!pw) return;
  const session = windowSessions.get("reveal-modal");
  try {
    const secret = await invoke("credential_reveal", { id: editingId, masterPassword: pw });
    if (!windowStillOpen("reveal-modal", session)) return;
    $("reveal-secret").textContent = secret;
    $("reveal-result").classList.remove("hidden");
  } catch (err) {
    if (windowStillOpen("reveal-modal", session)) showError("reveal-error", te(String(err)));
  }
}

let confirmCb = null;
function openConfirm(text, cb, opts) {
  if (!openWindow("confirm-modal")) return;
  $("confirm-text").textContent = text;
  confirmCb = cb;
  $("confirm-no").classList.remove("hidden");
  const yes = $("confirm-yes");
  yes.className = opts && opts.primary ? "text-btn strong" : "text-btn strong danger";
  yes.textContent = (opts && opts.label) || t("common.delete");
}

function openAlert(text) {
  if (!openWindow("confirm-modal")) return;
  $("confirm-text").textContent = text;
  $("confirm-no").classList.add("hidden");
  const yes = $("confirm-yes");
  yes.className = "text-btn strong";
  yes.textContent = t("common.ok");
}

function codeQuota() {
  if (!linkState.linked) return null;
  const max = linkState.plan_max_credentials;
  if (max === null || max === undefined) return null;
  const used = linkState.credentials_used ?? credentials.length;
  const room = linkState.credential_room;
  const remaining = room === null || room === undefined ? Math.max(0, max - used) : room;
  return {
    max,
    used,
    remaining,
    atLimit: remaining <= 0,
  };
}

function atCodeLimit() {
  const q = codeQuota();
  return !!(q && q.atLimit);
}

function codeLimitMessage() {
  const q = codeQuota();
  return t("codes.limitReached", { max: q ? q.max : "" });
}

let renamingFolderId = null;

const FOLDER_TILE =
  '<span class="row-tile"><svg viewBox="0 0 24 24" class="ic"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg></span>';

function foldersModalOpen() {
  const m = $("folders-modal");
  return !!m && !m.classList.contains("hidden");
}

function openFoldersModal() {
  if (openWindow("folders-modal")) renderFoldersManage();
}

function closeFoldersModal() {
  closeWindow("folders-modal");
}

function renderFoldersManage() {
  renamingFolderId = null;
  const wrap = $("folders-manage-list");
  wrap.innerHTML = "";
  $("folders-empty").classList.toggle("hidden", folders.length > 0);
  folders.forEach((f) => {
    const item = document.createElement("div");
    item.className = "row has-tile";
    item.innerHTML =
      FOLDER_TILE +
      '<span class="row-text"><span class="row-label" dir="auto">' + escapeHtml(f.name) + "</span></span>" +
      '<button type="button" class="icon-btn small" data-act="rename" title="' + escapeAttr(t("folders.rename")) +
      '" aria-label="' + escapeAttr(t("folders.rename")) + '">' +
      '<svg viewBox="0 0 24 24" class="ic"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></button>' +
      '<button type="button" class="icon-btn small danger" data-act="delete" title="' + escapeAttr(t("folders.delete")) +
      '" aria-label="' + escapeAttr(t("folders.delete")) + '">' +
      '<svg viewBox="0 0 24 24" class="ic"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg></button>';
    item.querySelector('[data-act="rename"]').onclick = () => beginRename(item, f);
    item.querySelector('[data-act="delete"]').onclick = () => confirmDeleteFolder(f);
    wrap.appendChild(item);
  });
}

function beginRename(item, f) {
  renamingFolderId = f.id;
  item.innerHTML = FOLDER_TILE;
  const input = document.createElement("input");
  input.type = "text";
  input.className = "row-field";
  input.value = f.name;
  input.setAttribute("aria-label", t("folders.rename"));
  const save = document.createElement("button");
  save.type = "button";
  save.className = "icon-btn small";
  save.title = t("common.save");
  save.setAttribute("aria-label", t("common.save"));
  save.innerHTML = '<svg viewBox="0 0 24 24" class="ic"><path d="M20 6L9 17l-5-5"/></svg>';
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "icon-btn small";
  cancel.title = t("common.cancel");
  cancel.setAttribute("aria-label", t("common.cancel"));
  cancel.innerHTML = '<svg viewBox="0 0 24 24" class="ic"><path d="M18 6L6 18M6 6l12 12"/></svg>';
  item.appendChild(input);
  item.appendChild(save);
  item.appendChild(cancel);
  input.focus();
  input.select();
  const commit = async () => {
    const name = input.value.trim();
    if (!name) { toast(t("folders.nameEmpty")); return; }
    try {
      await invoke("folder_rename", { id: f.id, name });
      await loadData();
      requestSync();
      renderFoldersManage();
    } catch (err) { toast(te(String(err))); }
  };
  save.onclick = commit;
  cancel.onclick = renderFoldersManage;
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") commit();
    else if (e.key === "Escape") {
      e.stopPropagation();
      renderFoldersManage();
    }
  });
}

function confirmDeleteFolder(f) {
  openConfirm(t("folders.deleteConfirm", { name: f.name }), async () => {
    try {
      await invoke("folder_delete", { id: f.id });
      if (activeFolder === f.id) activeFolder = "all";
      await loadData();
      requestSync();
      renderFoldersManage();
    } catch (err) { toast(te(String(err))); }
  });
}

function relativeTime(unixSecs) {
  if (!unixSecs) return "";
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSecs);
  if (diff < 60) return t("sync.justNow");
  const mins = Math.floor(diff / 60);
  if (mins === 1) return t("sync.minuteAgo");
  if (mins < 60) return t("sync.minutesAgo", { n: mins });
  const hours = Math.floor(mins / 60);
  if (hours === 1) return t("sync.hourAgo");
  if (hours === 2) return t("sync.twoHoursAgo");
  if (hours < 24) return t("sync.hoursAgo", { n: hours });
  const days = Math.floor(hours / 24);
  if (days === 1) return t("sync.yesterday");
  if (days === 2) return t("sync.twoDaysAgo");
  return t("sync.daysAgo", { n: days });
}

function renderSyncChip() {
  const chip = $("sync-chip");
  const label = $("sync-chip-label");
  const timeEl = $("sync-chip-time");
  const local = $("sync-local");
  if (!chip || !label) return;

  $("header-connect").classList.toggle("hidden", !!linkState.linked);
  if (!linkState.linked) {
    chip.classList.add("hidden");
    if (timeEl) timeEl.classList.add("hidden");
    if (local) local.classList.remove("hidden");
    return;
  }
  if (local) local.classList.add("hidden");
  chip.classList.remove("hidden");

  let state, text, title, timeText;
  if (syncing) {
    state = "syncing";
    text = t("sync.syncing");
    title = t("sync.syncing");
    timeText = relativeTime(linkState.last_sync_at);
  } else if (linkState.needs_reauth) {
    state = "reauth";
    text = t("sync.reauth");
    title = t("sync.reauthHint");
  } else if (linkState.offline) {
    state = "offline";
    text = t("sync.offline");
    timeText = relativeTime(linkState.last_sync_at);
    title = linkState.last_sync_at
      ? t("sync.offlineSince", { time: timeText })
      : t("sync.offlineHint");
  } else if (linkState.last_sync_at) {
    state = "synced";
    text = t("sync.synced");
    timeText = relativeTime(linkState.last_sync_at);
    title = t("sync.syncedAgo", { time: timeText });
  } else {
    state = "local";
    text = t("sync.notSynced");
    title = text;
  }
  chip.setAttribute("data-state", state);
  chip.setAttribute("title", title);
  label.textContent = text;
  if (timeEl) {
    timeEl.textContent = timeText || "";
    timeEl.classList.toggle("hidden", !timeText);
  }
}

function tickSyncTime() {
  const el = $("sync-chip-time");
  if (!el || el.classList.contains("hidden") || !linkState.last_sync_at) return;
  const txt = relativeTime(linkState.last_sync_at);
  if (el.textContent !== txt) el.textContent = txt;
}

async function refreshLinkStatus() {
  try {
    linkState = await invoke("link_status");
    if (linkState && linkState.server_url) {
      localStorage.setItem("cs_server_url", linkState.server_url);
    }
  } catch (e) {
  }
  loadOrgCollectionsPreference();
  if (langSetting === "sync" && LANG !== resolveLang()) applyLanguage();
  renderSyncChip();
  renderBottomNav(currentScreen);
  updateTray();
}

const UNLINKED_ERROR = "desktop_unlinked";

function isUnlinkedError(err) {
  return String(err) === UNLINKED_ERROR;
}

async function handleAccountUnlinked() {
  const modal = $("unlinked-modal");
  if (!modal.classList.contains("hidden")) return;
  cancelQueuedSync();
  closeContextMenu();
  try {
    await refreshLinkStatus();
  } catch (e) {
  }
  try {
    await loadData();
  } catch (e) {
  }
  if (currentScreen !== "unlock" && currentScreen !== "create" && currentScreen !== "firstrun") {
    showScreen("main");
  }
  openWindow("unlinked-modal");
}

async function triggerSync(background) {
  if (!linkState.linked || syncing) return;
  syncing = true;
  lastSyncAt = Date.now();
  renderSyncChip();
  try {
    const report = await invoke("sync_now", { force: !background });
    if (report && report.skipped) {
      return;
    }
    if (!report || !report.offline) await refreshOrgPolicy();
    try {
      await loadData();
    } catch (e) {
    }
    if (report && report.errors && report.errors.length) {
      linkState.needs_reauth = report.errors.includes("reauth_required") || linkState.needs_reauth;
      if (report.errors.includes("app_update_required")) {
        return;
      }
      if (report.errors.includes("credential_limit_reached")) {
        if (!limitNoticeShown) {
          limitNoticeShown = true;
          await refreshLinkStatus();
          openAlert(codeLimitMessage());
        }
      } else if (!background) {
        toast(report.offline ? t("sync.offlineToast") : t("sync.error"));
      }
    } else {
      window.Analytics && window.Analytics.track("sync_completed", {
        pulled: report.pulled, pushed: report.pushed, deleted: report.deleted,
      });
    }
  } catch (err) {
    if (isUnlinkedError(err)) {
      syncing = false;
      renderSyncChip();
      await handleAccountUnlinked();
      return;
    }
    if (!background) toast(t("sync.error"));
  } finally {
    syncing = false;
    await refreshLinkStatus();
    renderSyncChip();
    if (syncQueued) scheduleQueuedSync();
  }
}

function requestSync() {
  const action = syncRequestDecision({
    linked: !!linkState.linked,
    syncing,
    queued: syncQueued,
    now: Date.now(),
    lastRunAt: lastSyncAt,
    floorMs: SYNC_MUTATION_FLOOR_MS,
  });
  if (action === "run") {
    triggerSync(true);
  } else if (action === "queue") {
    syncQueued = true;
  } else if (action === "delay") {
    syncQueued = true;
    scheduleQueuedSync();
  }
}

function scheduleQueuedSync() {
  if (!syncQueued) return;
  clearTimeout(syncFloorTimer);
  const wait = Math.max(0, SYNC_MUTATION_FLOOR_MS - (Date.now() - lastSyncAt));
  syncFloorTimer = setTimeout(flushQueuedSync, wait);
}

function flushQueuedSync() {
  clearTimeout(syncFloorTimer);
  syncFloorTimer = null;
  if (!syncQueued || !linkState.linked) { syncQueued = false; return; }
  if (syncing) return;
  syncQueued = false;
  triggerSync(true);
}

function cancelQueuedSync() {
  syncQueued = false;
  clearTimeout(syncFloorTimer);
  syncFloorTimer = null;
}

function maybeBackgroundSync(trigger) {
  const due = shouldSyncNow({
    now: Date.now(),
    lastRunAt: lastSyncAt,
    linked: !!linkState.linked,
    unlocked: vaultUnlocked,
    syncing,
    trigger,
    periodMs: SYNC_PERIOD_MS,
    minGapMs: SYNC_MIN_GAP_MS,
  });
  if (due) triggerSync(true);
}

function maybeCheckUpdates() {
  const due = shouldCheckUpdatesNow({
    now: Date.now(),
    lastCheckAt: lastUpdateCheckAt,
    busy: updateBusy,
    periodMs: UPDATE_CHECK_PERIOD_MS,
  });
  if (due) runUpdateCheck("periodic");
}

function onBackgroundTick() {
  maybeBackgroundSync("periodic");
  maybeCheckUpdates();
}

function connectServerValue() {
  const v = $("connect-server").value.trim();
  return v || "";
}

function showConnectWaiting(waiting) {
  $("connect-idle").classList.toggle("hidden", waiting);
  $("connect-waiting").classList.toggle("hidden", !waiting);
}

async function linkStillPending() {
  try {
    return !!(await invoke("pending_link"));
  } catch (e) {
    return true;
  }
}

function openConnect(returnScreen, server) {
  connectReturnScreen = returnScreen;
  resetConnectScreen();
  $("connect-server").value = server || "";
  showScreen("connect");
}

function connectActive() {
  return vaultUnlocked && currentScreen === "connect";
}

function leaveConnect() {
  connectPoller.stop();
  showConnectWaiting(false);
  showScreen(connectReturnScreen);
}

async function startConnect() {
  hideError("connect-error");
  const btn = $("connect-start");
  setLoading(btn, true);
  $("connect-back").disabled = true;
  try {
    await invoke("link_start", { serverUrl: connectServerValue() || null });
    if (!connectActive()) return;
    showConnectWaiting(true);
    connectPoller.start();
  } catch (err) {
    await showConnectFailure(err);
  } finally {
    setLoading(btn, false);
    $("connect-back").disabled = false;
  }
}

function startReauth() {
  openConnect("main", linkState.server_url);
  return startConnect();
}

async function showConnectFailure(err) {
  if (!connectActive()) return;
  const pending = await linkStillPending();
  if (!connectActive()) return;
  if (pending) {
    showConnectWaiting(true);
    showError("connect-waiting-error", te(String(err)));
    connectPoller.start();
    return;
  }
  await onConnectFailed(err);
}

async function reopenConnectPage() {
  hideError("connect-waiting-error");
  try {
    await invoke("link_open");
  } catch (err) {
    await showConnectFailure(err);
  }
}

async function cancelConnect() {
  hideError("connect-waiting-error");
  const btn = $("connect-cancel");
  setLoading(btn, true);
  let nothingPending = false;
  try {
    await invoke("link_cancel");
    nothingPending = true;
  } catch (err) {
    nothingPending = !(await linkStillPending());
    if (!nothingPending) showError("connect-waiting-error", te(String(err)));
  } finally {
    setLoading(btn, false);
  }
  if (nothingPending) leaveConnect();
}

function createLinkPoller(onConnected, onFailed) {
  let timer = null;
  let run = 0;
  function stop() {
    run += 1;
    clearTimeout(timer);
  }
  function start() {
    stop();
    const mine = run;
    const beat = async () => {
      let res = null;
      let failure = null;
      try {
        res = await invoke("link_poll");
      } catch (e) {
        failure = e;
      }
      if (mine !== run) return;
      if (res && res.connected) {
        stop();
        await onConnected(res);
        return;
      }
      if (failure !== null && !(await linkStillPending())) {
        if (mine !== run) return;
        stop();
        onFailed(failure);
        return;
      }
      if (mine !== run) return;
      timer = setTimeout(beat, CONNECT_POLL_MS);
    };
    timer = setTimeout(beat, CONNECT_POLL_MS);
  }
  return { start, stop };
}

const connectPoller = createLinkPoller(onConnectApproved, onConnectFailed);

async function onConnectFailed(err) {
  connectPoller.stop();
  showConnectWaiting(false);
  if (String(err) === "link_account_unknown") {
    await refreshLinkStatus();
    if (!linkState.linked) return;
    leaveConnect();
    offerRelinkByDisconnect();
    return;
  }
  showError("connect-error", te(String(err)));
}

async function onConnectApproved(res) {
  if (res.language && langSetting === "sync") {
    localStorage.setItem("cs_lang", res.language);
    applyLanguage();
  }
  try {
    linkState = await invoke("link_finalize");
  } catch (err) {
    await showConnectFailure(err);
    return;
  }
  window.Analytics && window.Analytics.track("account_linked");
  if (linkState.server_url) localStorage.setItem("cs_server_url", linkState.server_url);
  showConnectWaiting(false);
  showScreen("main");
  await triggerSync(false);
  await loadData();
}

function offerRelinkByDisconnect() {
  openConfirm(t("sync.relinkUnknownAccount"), () => openDisconnect({ thenConnect: true }), {
    label: t("sync.relinkDisconnectAndConnect"),
    primary: true,
  });
}

async function resumePendingLink() {
  const pending = await invoke("pending_link").catch(() => null);
  if (!pending) return false;
  openConnect("main", pending.server_url);
  showConnectWaiting(true);
  connectPoller.start();
  return true;
}

let currentPhones = [];
let originalPhones = [];
let activePhoneDropdownId = null;
let phoneDropdownSearchQuery = "";
let phoneModalId = null;
let phoneRevealTimer = null;
let phoneDropdownOutsideHandler = null;

function serverCodes() {
  return credentials
    .filter((c) => c.server_id != null)
    .map((c) => ({ id: c.server_id, label: c.label, account: c.account || "" }));
}

function serverCodeLabel(serverId) {
  const c = credentials.find((x) => x.server_id === serverId);
  return c ? c.label : t("phones.unnamedCode");
}

function serverCodeAccount(serverId) {
  const c = credentials.find((x) => x.server_id === serverId);
  return c && c.account ? c.account : "";
}

function parseCredentialIds(value) {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value;
  return String(value)
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

function isPhoneCredentialsDirty(phone) {
  const orig = originalPhones.find((p) => p.id === phone.id);
  if (!orig) return false;
  const a = orig.totp_credential_ids;
  const b = phone.totp_credential_ids;
  if (a === null && b === null) return false;
  if (a === null || b === null) return true;
  if (a.length !== b.length) return true;
  return !a.every((id, i) => id === b[i]);
}

function showPhonesState(which) {
  ["phones-loading", "phones-empty", "phones-error"].forEach((id) =>
    $(id).classList.toggle("hidden", id !== "phones-" + which)
  );
  $("phones-list").classList.toggle("hidden", which !== "list");
  $("phones-info").classList.toggle("hidden", which !== "list");
}

async function openPhones() {
  showScreen("phones");
  await loadPhones();
}

function closePhoneCodeList() {
  const phoneId = activePhoneDropdownId;
  if (phoneId === null) return false;
  activePhoneDropdownId = null;
  renderPhones();
  document.querySelector('[data-toggle-dropdown="' + CSS.escape(phoneId) + '"]').focus();
  return true;
}

async function loadPhones() {
  showPhonesState("loading");
  try {
    const phones = await invoke("phones_list");
    if (!Array.isArray(phones)) {
      showPhonesError("phones.loadError");
      return;
    }
    currentPhones = phones.map((p) => ({
      ...p,
      totp_credential_ids: parseCredentialIds(p.totp_credential_ids),
    }));
    originalPhones = JSON.parse(JSON.stringify(currentPhones));
    if (currentPhones.length === 0) {
      showPhonesState("empty");
    } else {
      showPhonesState("list");
      renderPhones();
    }
  } catch (err) {
    if (isUnlinkedError(err)) {
      await handleAccountUnlinked();
      return;
    }
    showPhonesError("phones.loadError");
  }
}

function showPhonesError(msgKey) {
  $("phones-error-text").textContent = t(msgKey);
  showPhonesState("error");
}

function renderPhones() {
  const listEl = $("phones-list");
  const codes = serverCodes();

  listEl.innerHTML = currentPhones
    .map((phone) => {
      const isDirty = isPhoneCredentialsDirty(phone);
      const isAll = phone.totp_credential_ids === null;

      let badges = "";
      if (phone.is_primary)
        badges += '<span class="row-badge">' + escapeHtml(t("phones.primary")) + "</span>";
      badges += phone.is_verified
        ? '<span class="row-badge ok">' + escapeHtml(t("phones.verified")) + "</span>"
        : '<span class="row-badge danger">' + escapeHtml(t("phones.unverified")) + "</span>";

      let selector = "";
      if (!isAll) {
        const ids = phone.totp_credential_ids || [];
        const tags = ids
          .map((credId, i) => {
            const acct = serverCodeAccount(credId);
            const label = serverCodeLabel(credId);
            const removeText = escapeAttr(
              t("phones.removeCode", { name: acct ? label + " (" + acct + ")" : label })
            );
            return (
              '<div class="assoc-tag"><span class="tag-position">' +
              (i + 1) +
              '</span><span class="assoc-tag-text">' +
              '<span class="assoc-tag-label">' +
              escapeHtml(label) +
              "</span>" +
              (acct ? '<span class="assoc-tag-account">' + escapeHtml(acct) + "</span>" : "") +
              '</span><button type="button" class="tag-remove" data-remove-cred="' +
              credId +
              '" data-phone-id="' +
              escapeAttr(phone.id) +
              '" title="' +
              removeText +
              '" aria-label="' +
              removeText +
              '"><svg viewBox="0 0 24 24" class="ic"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>'
            );
          })
          .join("");

        const unassociated = codes.filter((c) => !ids.includes(c.id));
        const q = phoneDropdownSearchQuery.toLowerCase();
        const filtered = q
          ? unassociated.filter(
              (c) => c.label.toLowerCase().includes(q) || (c.account || "").toLowerCase().includes(q)
            )
          : unassociated;
        const items = filtered
          .map(
            (c) =>
              '<button type="button" class="tag-option" data-add-cred="' +
              c.id +
              '" data-phone-id="' +
              escapeAttr(phone.id) +
              '"><span class="assoc-tag-text">' +
              '<span class="assoc-tag-label">' +
              escapeHtml(c.label) +
              "</span>" +
              (c.account ? '<span class="assoc-tag-account">' + escapeHtml(c.account) + "</span>" : "") +
              '</span><svg viewBox="0 0 24 24" class="ic"><path d="M12 5v14M5 12h14"/></svg></button>'
          )
          .join("");
        const dropHidden = activePhoneDropdownId === phone.id ? "" : "hidden";

        selector =
          '<div class="codes-selector">' +
          '<div class="tags-container">' +
          tags +
          (ids.length === 0
            ? '<span class="tags-empty">' + escapeHtml(t("phones.noCodesAssociated")) + "</span>"
            : "") +
          '<button type="button" class="tag-add-btn" data-toggle-dropdown="' +
          escapeAttr(phone.id) +
          '"><svg viewBox="0 0 24 24" class="ic"><path d="M12 5v14M5 12h14"/></svg><span>' +
          escapeHtml(t("phones.addCode")) +
          "</span></button>" +
          "</div>" +
          '<div class="code-dropdown tag-dropdown ' +
          dropHidden +
          '">' +
          '<input type="text" class="tag-dropdown-search" placeholder="' +
          escapeAttr(t("phones.searchCode")) +
          '" value="' +
          escapeAttr(phoneDropdownSearchQuery) +
          '" data-search-phone-id="' +
          escapeAttr(phone.id) +
          '">' +
          '<div class="tag-dropdown-list">' +
          items +
          (filtered.length === 0
            ? '<div class="tag-dropdown-none">' + escapeHtml(t("phones.noCodesAvailable")) + "</div>"
            : "") +
          "</div></div></div>";
      }

      const saveBtn = isDirty
        ? '<button type="button" class="btn-primary phone-save-btn" data-save-credentials="' +
          escapeAttr(phone.id) +
          '">' +
          escapeHtml(t("phones.saveChanges")) +
          "</button>"
        : "";

      return (
        '<div class="group">' +
        '<div class="row has-big-tile">' +
        '<span class="row-tile big"><svg viewBox="0 0 24 24" class="ic"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/></svg></span>' +
        '<span class="row-text">' +
        '<span class="phone-number" dir="ltr">' +
        escapeHtml(phone.phone_e164) +
        "</span>" +
        '<span class="badge-row">' +
        badges +
        "</span></span>" +
        '<button type="button" class="icon-btn" data-reveal-pin="' +
        escapeAttr(phone.id) +
        '" ' +
        (phone.has_pin ? "" : "disabled") +
        ' title="' +
        escapeAttr(t("phones.revealPin")) +
        '" aria-label="' +
        escapeAttr(t("phones.revealPin")) +
        '"><svg viewBox="0 0 24 24" class="ic"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg></button>' +
        '<button type="button" class="icon-btn" data-set-pin="' +
        escapeAttr(phone.id) +
        '" title="' +
        escapeAttr(t("phones.setPin")) +
        '" aria-label="' +
        escapeAttr(t("phones.setPin")) +
        '"><svg viewBox="0 0 24 24" class="ic"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg></button>' +
        "</div>" +
        '<label class="row"><span class="row-text"><span class="row-label">' +
        escapeHtml(t("phones.allCodesDefault")) +
        '</span></span><span class="switch"><input type="checkbox" data-toggle-all="' +
        escapeAttr(phone.id) +
        '" ' +
        (isAll ? "checked" : "") +
        '><span class="switch-track"><span class="switch-thumb"></span></span></span></label>' +
        selector +
        saveBtn +
        "</div>"
      );
    })
    .join("");

  bindPhoneEvents();
  positionCodeDropdown();
}

function positionCodeDropdown() {
  const listEl = $("phones-list");
  if (!listEl) return;
  const drop = listEl.querySelector(".code-dropdown:not(.hidden)");
  if (!drop) return;
  const selector = drop.closest(".codes-selector");
  const anchor = selector ? selector.querySelector(".tags-container") : null;
  if (!anchor) return;

  const nav = $("bottom-nav");
  const margin = 8;
  const topLimit = margin;
  const navTop = nav && !nav.classList.contains("hidden") ? nav.getBoundingClientRect().top : window.innerHeight;
  const bottomLimit = navTop - margin;

  const ar = anchor.getBoundingClientRect();
  drop.style.width = Math.round(ar.width) + "px";
  drop.style.left = Math.round(ar.left) + "px";

  const inner = drop.querySelector(".tag-dropdown-list");
  drop.style.maxHeight = "none";
  if (inner) inner.style.maxHeight = "";
  const natural = drop.getBoundingClientRect().height;

  const gap = 6;
  const spaceBelow = bottomLimit - (ar.bottom + gap);
  const spaceAbove = ar.top - gap - topLimit;
  let top;
  let height = natural;
  if (natural <= spaceBelow) {
    top = ar.bottom + gap;
  } else if (natural <= spaceAbove) {
    top = ar.top - gap - natural;
  } else if (spaceBelow >= spaceAbove) {
    height = Math.max(96, spaceBelow);
    top = ar.bottom + gap;
  } else {
    height = Math.max(96, spaceAbove);
    top = ar.top - gap - height;
  }
  top = Math.max(topLimit, Math.min(top, bottomLimit - height));
  drop.style.top = Math.round(top) + "px";
  if (height < natural) {
    drop.style.maxHeight = Math.round(height) + "px";
    if (inner) {
      const search = drop.querySelector(".tag-dropdown-search");
      const chrome = (search ? search.getBoundingClientRect().height : 0) + 28;
      inner.style.maxHeight = Math.max(60, Math.round(height - chrome)) + "px";
    }
  } else {
    drop.style.maxHeight = "";
  }
}

function wireCodeDropdownReposition() {
  const body = document.querySelector("#screen-phones .tab-body");
  if (body) body.addEventListener("scroll", positionCodeDropdown, { passive: true });
  window.addEventListener("resize", positionCodeDropdown);
}

function bindPhoneEvents() {
  const listEl = $("phones-list");

  listEl.querySelectorAll("[data-toggle-dropdown]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const pid = btn.dataset.toggleDropdown;
      if (activePhoneDropdownId === pid) {
        activePhoneDropdownId = null;
      } else {
        activePhoneDropdownId = pid;
        phoneDropdownSearchQuery = "";
      }
      renderPhones();
    })
  );

  listEl.querySelectorAll(".code-dropdown").forEach((d) =>
    d.addEventListener("click", (e) => e.stopPropagation())
  );

  if (phoneDropdownOutsideHandler) {
    document.removeEventListener("click", phoneDropdownOutsideHandler);
    phoneDropdownOutsideHandler = null;
  }
  if (activePhoneDropdownId !== null) {
    phoneDropdownOutsideHandler = () => {
      activePhoneDropdownId = null;
      document.removeEventListener("click", phoneDropdownOutsideHandler);
      phoneDropdownOutsideHandler = null;
      renderPhones();
    };
    setTimeout(() => document.addEventListener("click", phoneDropdownOutsideHandler), 0);
  }

  listEl.querySelectorAll("[data-search-phone-id]").forEach((input) =>
    input.addEventListener("input", (e) => {
      phoneDropdownSearchQuery = e.target.value;
      renderPhones();
      const again = listEl.querySelector('[data-search-phone-id="' + input.dataset.searchPhoneId + '"]');
      if (again) {
        again.focus();
        again.selectionStart = again.selectionEnd = again.value.length;
      }
    })
  );

  listEl.querySelectorAll("[data-remove-cred]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const pid = btn.dataset.phoneId;
      const cid = btn.dataset.removeCred;
      const phone = currentPhones.find((p) => p.id === pid);
      if (phone && phone.totp_credential_ids) {
        phone.totp_credential_ids = phone.totp_credential_ids.filter((id) => id !== cid);
        renderPhones();
      }
    })
  );

  listEl.querySelectorAll("[data-add-cred]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const pid = btn.dataset.phoneId;
      const cid = btn.dataset.addCred;
      const phone = currentPhones.find((p) => p.id === pid);
      if (phone) {
        if (!phone.totp_credential_ids) phone.totp_credential_ids = [];
        if (!phone.totp_credential_ids.includes(cid)) phone.totp_credential_ids.push(cid);
        activePhoneDropdownId = null;
        renderPhones();
      }
    })
  );

  listEl.querySelectorAll("[data-toggle-all]").forEach((cb) =>
    cb.addEventListener("change", () => {
      const pid = cb.dataset.toggleAll;
      const phone = currentPhones.find((p) => p.id === pid);
      if (phone) {
        if (cb.checked) {
          phone.heldCredentialIds = phone.totp_credential_ids;
          phone.totp_credential_ids = null;
        } else {
          phone.totp_credential_ids = phone.heldCredentialIds || [];
          phone.heldCredentialIds = null;
        }
        renderPhones();
      }
    })
  );

  listEl.querySelectorAll("[data-save-credentials]").forEach((btn) =>
    btn.addEventListener("click", () => savePhoneCredentials(btn.dataset.saveCredentials, btn))
  );

  listEl.querySelectorAll("[data-reveal-pin]").forEach((btn) =>
    btn.addEventListener("click", () => openPhoneReveal(btn.dataset.revealPin))
  );
  listEl.querySelectorAll("[data-set-pin]").forEach((btn) =>
    btn.addEventListener("click", () => openPhonePin(btn.dataset.setPin))
  );
}

async function savePhoneCredentials(phoneId, btn) {
  const phone = currentPhones.find((p) => p.id === phoneId);
  if (!phone) return;
  const stored = originalPhones.find((p) => p.id === phoneId);
  const sent = phone.totp_credential_ids ? [...phone.totp_credential_ids] : null;
  btn.disabled = true;
  btn.textContent = t("common.saving");
  try {
    await invoke("phone_set_credentials", { id: phoneId, csv: sent === null ? null : sent.join(",") });
    if (stored) stored.totp_credential_ids = sent;
    if (sent === null) phone.heldCredentialIds = null;
    requestSync();
  } catch (err) {
    toast(te(String(err)));
  } finally {
    renderPhones();
  }
}

function openPhoneReveal(phoneId) {
  if (!openWindow("phone-reveal-modal")) return;
  phoneModalId = phoneId;
  hideError("phone-reveal-error");
  $("phone-reveal-result").classList.add("hidden");
  $("phone-reveal-form").classList.remove("hidden");
  $("phone-reveal-submit").classList.remove("hidden");
  $("phone-reveal-pw").focus();
}

function closePhoneReveal() {
  closeWindow("phone-reveal-modal");
}

async function doPhoneReveal() {
  hideError("phone-reveal-error");
  const pw = $("phone-reveal-pw").value.trim();
  if (!pw) return;
  const session = windowSessions.get("phone-reveal-modal");
  const btn = $("phone-reveal-submit");
  setLoading(btn, true);
  try {
    const res = await invoke("phone_reveal_pin", { id: phoneModalId, password: pw });
    if (!windowStillOpen("phone-reveal-modal", session)) return;
    $("phone-reveal-form").classList.add("hidden");
    btn.classList.add("hidden");
    $("phone-reveal-pin").textContent = res.pin || "----";
    $("phone-reveal-result").classList.remove("hidden");
    let secs = 30;
    const cd = $("phone-reveal-countdown");
    cd.textContent = t("phones.revealCountdown", { s: secs });
    if (phoneRevealTimer) clearInterval(phoneRevealTimer);
    phoneRevealTimer = setInterval(() => {
      secs--;
      if (secs <= 0) closePhoneReveal();
      else cd.textContent = t("phones.revealCountdown", { s: secs });
    }, 1000);
  } catch (err) {
    if (windowStillOpen("phone-reveal-modal", session)) showError("phone-reveal-error", te(String(err)));
  } finally {
    setLoading(btn, false);
  }
}

function openPhonePin(phoneId) {
  if (!openWindow("phone-pin-modal")) return;
  phoneModalId = phoneId;
  hideError("phone-pin-error");
  $("phone-pin-new").focus();
}

function closePhonePin() {
  closeWindow("phone-pin-modal");
}

async function doPhonePin() {
  hideError("phone-pin-error");
  const pin = $("phone-pin-new").value.trim();
  const pw = $("phone-pin-pw").value.trim();
  if (!pin) {
    showError("phone-pin-error", t("phones.pinRequired"));
    return;
  }
  if (!pw) {
    showError("phone-pin-error", t("phones.passwordRequired"));
    return;
  }
  const btn = $("phone-pin-submit");
  setLoading(btn, true);
  try {
    await invoke("phone_update_pin", { id: phoneModalId, pin, password: pw });
    const phone = currentPhones.find((p) => p.id === phoneModalId);
    if (phone) phone.has_pin = true;
    closePhonePin();
    renderPhones();
  } catch (err) {
    showError("phone-pin-error", te(String(err)));
  } finally {
    setLoading(btn, false);
  }
}

function showAccountState(which) {
  ["account-loading", "account-error", "account-content"].forEach((id) =>
    $(id).classList.toggle("hidden", id !== "account-" + which)
  );
}

async function openAccount() {
  showScreen("account");
  await loadAccount();
}

async function loadAccount() {
  showAccountState("loading");
  try {
    const [user, phones] = await Promise.all([
      invoke("account_info"),
      invoke("phones_list").catch(() => null),
    ]);
    if (!user || typeof user !== "object") {
      showAccountState("error");
      return;
    }
    const codesUsed = linkState.credentials_used ?? credentials.length;
    const phonesUsed = Array.isArray(phones) ? phones.length : currentPhones.length;

    $("account-email-val").textContent = user.email || "·";

    const isPremium = user.plan_icon === "Crown";
    const planName = user.plan_display_name || user.plan || "·";
    const planEl = $("account-plan-val");
    planEl.className = "row-value account-info-val account-plan " + (isPremium ? "plan-premium" : "plan-free");
    const planIcon = isPremium
      ? '<svg viewBox="0 0 24 24" class="ic"><path d="M2 20h20M3 17l2-9 5 5 2-7 2 7 5-5 2 9"/></svg>'
      : '<svg viewBox="0 0 24 24" class="ic"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
    planEl.innerHTML = planIcon + "<span>" + escapeHtml(planName) + "</span>";

    if (linkState.linked) {
      linkState.plan_max_credentials =
        user.plan_max_credentials === undefined ? null : user.plan_max_credentials;
    }

    setLimitBar("account-codes", codesUsed, user.plan_max_credentials);
    setLimitBar("account-phones", phonesUsed, user.plan_max_phones);

    $("account-lastsync-val").textContent = linkState.last_sync_at
      ? relativeTime(linkState.last_sync_at)
      : t("sync.notSynced");

    showAccountState("content");
    loadDevices();
  } catch (err) {
    if (isUnlinkedError(err)) {
      await handleAccountUnlinked();
      return;
    }
    showAccountState("error");
  }
}

let disconnectSession = 0;
let disconnectPreview = null;
let disconnectThenConnect = false;

async function openDisconnect(opts) {
  const session = ++disconnectSession;
  disconnectThenConnect = !!(opts && opts.thenConnect);
  let preview;
  try {
    preview = await invoke("disconnect_preview");
  } catch (err) {
    if (session === disconnectSession) toast(te(String(err)));
    return;
  }
  if (session !== disconnectSession || !openWindow("disconnect-modal")) return;
  showDisconnectPreview(preview, false);
}

function closeDisconnect() {
  closeWindow("disconnect-modal");
}

function disconnectCodeText(c) {
  const label = (c.label || "").trim() || t("disconnect.unnamed");
  return c.account ? label + " · " + c.account : label;
}

function renderDisconnectGroup(kind, codes, count) {
  $("disconnect-" + kind + "-group").classList.toggle("hidden", count === 0);
  $("disconnect-" + kind + "-title").textContent = tCount("disconnect." + kind, count);
  const list = $("disconnect-" + kind + "-list");
  list.innerHTML = "";
  codes.forEach((c) => {
    const li = document.createElement("li");
    li.textContent = disconnectCodeText(c);
    li.classList.toggle("is-shared", !!c.is_shared);
    list.appendChild(li);
  });
  if (count > codes.length) {
    const li = document.createElement("li");
    li.className = "disconnect-more";
    li.textContent = t("disconnect.more", { count: count - codes.length });
    list.appendChild(li);
  }
}

function showDisconnectPreview(preview, changed) {
  disconnectPreview = preview;
  renderDisconnectGroup("deleted", preview.deleted || [], preview.deleted_count || 0);
  renderDisconnectGroup("kept", preview.kept || [], preview.kept_count || 0);
  const pending = $("disconnect-pending");
  pending.classList.toggle("hidden", !preview.pending_changes);
  if (preview.pending_changes) {
    pending.textContent = tCount("disconnect.pendingChanges", preview.pending_changes);
  }
  $("disconnect-changed").classList.toggle("hidden", !changed);
  hideError("disconnect-error");
}

async function confirmDisconnect() {
  if (!disconnectPreview) return;
  const session = disconnectSession;
  const relinkServer = linkState.server_url;
  setLoading($("disconnect-confirm"), true);
  $("disconnect-cancel").disabled = true;
  let outcome = null;
  let failure = null;
  try {
    outcome = await invoke("disconnect", { preview: disconnectPreview });
  } catch (err) {
    failure = err;
  }
  if (session !== disconnectSession) return;
  cancelQueuedSync();
  await reloadAccountState();
  if (session !== disconnectSession) return;
  setLoading($("disconnect-confirm"), false);
  $("disconnect-cancel").disabled = false;
  if (!linkState.linked && ACCOUNT_ONLY_SCREENS.includes(currentScreen)) showScreen("main");
  if (failure !== null) {
    showError("disconnect-error", te(String(failure)));
    return;
  }
  if (outcome.outcome === "disconnect_changed") {
    showDisconnectPreview(outcome.preview, true);
    return;
  }
  const thenConnect = disconnectThenConnect;
  closeDisconnect();
  if (thenConnect) openConnect("main", relinkServer);
  if (outcome.server_unreachable) openAlert(t("settings.disconnectedOffline"));
}

let devicesSession = 0;

function closeDevices() {
  devicesSession += 1;
}

function showDevicesState(which) {
  ["devices-loading", "devices-error", "devices-list"].forEach((id) =>
    $(id).classList.toggle("hidden", id !== "devices-" + which)
  );
}

async function loadDevices() {
  const session = ++devicesSession;
  showDevicesState("loading");
  let devices;
  try {
    devices = await invoke("devices_list");
  } catch (err) {
    if (session !== devicesSession) return;
    $("devices-error-text").textContent = te(String(err));
    showDevicesState("error");
    return;
  }
  if (session !== devicesSession) return;
  renderDevices(devices || []);
  showDevicesState("list");
}

function deviceSeenText(d) {
  if (!d.last_seen_at) return "";
  const at = Math.floor(Date.parse(d.last_seen_at) / 1000);
  return Number.isFinite(at) ? t("devices.lastSeen", { time: relativeTime(at) }) : "";
}

function renderDevices(devices) {
  const list = $("devices-list");
  list.innerHTML = "";
  devices.forEach((d) => {
    const row = document.createElement("div");
    row.className = "row";
    const info = document.createElement("div");
    info.className = "row-text";
    const name = document.createElement("div");
    name.className = "row-label device-name";
    name.textContent = (d.name || "").trim() || t("devices.unnamed");
    info.appendChild(name);
    const meta = document.createElement("div");
    meta.className = "row-desc device-meta";
    meta.textContent = [d.app_version ? t("devices.version", { version: d.app_version }) : "", deviceSeenText(d)]
      .filter(Boolean)
      .join(" · ");
    info.appendChild(meta);
    row.appendChild(info);
    if (d.is_this_device) {
      const tag = document.createElement("span");
      tag.className = "row-badge";
      tag.textContent = t("devices.thisDevice");
      row.appendChild(tag);
    } else {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "text-btn danger device-remove";
      btn.textContent = t("devices.remove");
      btn.addEventListener("click", () => confirmRemoveDevice(d));
      row.appendChild(btn);
    }
    list.appendChild(row);
  });
  if (devices.length === 0) {
    const empty = document.createElement("div");
    empty.className = "sheet-empty";
    empty.textContent = t("devices.none");
    list.appendChild(empty);
  }
}

function confirmRemoveDevice(d) {
  const name = (d.name || "").trim() || t("devices.unnamed");
  openConfirm(
    t("devices.removeConfirm", { name }),
    async () => {
      try {
        await invoke("device_revoke", { id: d.id });
        toast(t("devices.removed"));
      } catch (err) {
        toast(te(String(err)));
      }
      await loadDevices();
    },
    { label: t("devices.remove") }
  );
}

function setLimitBar(prefix, used, max) {
  const unlimited = max === null || max === undefined;
  $(prefix + "-text").textContent = used + " / " + (unlimited ? t("account.unlimited") : max);
  const bar = $(prefix + "-bar");
  const row = bar.closest(".limit-card");
  const full = !unlimited && max > 0 && used >= max;
  const over = !unlimited && max > 0 && used > max;
  if (unlimited) {
    bar.style.width = "100%";
    bar.classList.add("progress-unlimited");
  } else {
    bar.classList.remove("progress-unlimited");
    bar.style.width = Math.min(100, max > 0 ? (used / max) * 100 : 0) + "%";
  }
  bar.classList.toggle("progress-over", full);
  if (row) row.classList.toggle("limit-over", full);
  const hint = $(prefix + "-over");
  if (hint) {
    hint.textContent = over ? t("account.limitOver", { used, max }) : "";
    hint.classList.toggle("hidden", !over);
  }
}

let statusInfo = { portable: false, data_dir: "" };

const SETTINGS_PAGES = {
  root: { title: "settings.title", parent: null },
  data: { title: "settings.secData", parent: "root" },
  security: { title: "settings.security", parent: "root" },
  display: { title: "settings.secDisplay", parent: "root" },
  general: { title: "settings.secGeneral", parent: "root" },
  updates: { title: "updates.title", parent: "root" },
  about: { title: "settings.secAbout", parent: "root" },
  password: { title: "settings.changePassword", parent: "security" },
};

let settingsPage = "root";

function openSettingsPage(name) {
  const from = settingsPage;
  if (from !== name && (from === "password" || name === "password")) resetChangePwForm();
  settingsPage = name;
  document.querySelectorAll("#screen-settings .settings-page").forEach((page) => {
    page.classList.toggle("hidden", page.getAttribute("data-page") !== name);
  });
  renderSettingsTexts();
  $("settings-scroll").scrollTop = 0;
  if (currentScreen === "settings") renderBottomNav(currentScreen);
}

function enterSettingsPage(name) {
  openSettingsPage(name);
  $(name === "password" ? "cp-current" : "settings-back").focus();
}

function settingsBack() {
  const from = settingsPage;
  const parent = SETTINGS_PAGES[from].parent;
  if (!parent) return;
  openSettingsPage(parent);
  document.querySelector(from === "password" ? "#change-pw-open" : '#settings-topics [data-topic="' + from + '"]').focus();
}

function showSettingsRoot() {
  openSettingsPage("root");
  if (currentScreen !== "settings") showScreen("settings");
}

function leavePhones() {
  showSettingsRoot();
  $("phones-open").focus();
}

function renderSettingsTexts() {
  const page = SETTINGS_PAGES[settingsPage];
  $("settings-title").textContent = t(page.title);
  $("settings-back-label").textContent = page.parent ? t(SETTINGS_PAGES[page.parent].title) : "";
  $("storage-mode").textContent = statusInfo.portable ? t("settings.portable") : t("settings.installed");
  renderSettingsFooter();
}

function renderSettingsFooter() {
  const ver = $("settings-footer-version");
  const inst = $("settings-footer-install");
  if (ver) {
    const v = $("app-version");
    ver.textContent = v ? v.textContent : "";
  }
  if (inst) {
    inst.textContent = statusInfo.portable
      ? t("settings.installPortable")
      : t("settings.installInstalled");
  }
}

function refreshAutostart() {
  invoke("autostart_status")
    .then((s) => {
      if (!s) return;
      autostartEnabled = !!s.enabled;
      const row = $("autostart-row");
      if (row) row.classList.toggle("hidden", !s.supported);
      $("autostart-toggle").checked = autostartEnabled;
    })
    .catch(() => {});
}

function openSettings() {
  renderLanguageSelect();
  $("theme-select").value = themeSetting;
  loadAutoLock().then(renderAutoLockOptions);
  refreshOrgPolicy();
  $("autolock-select").value = String(autoLockMinutes);
  $("clipboard-clear-toggle").checked = clipboardClearEnabled;
  $("autostart-toggle").checked = autostartEnabled;
  refreshAutostart();
  $("close-tray-toggle").checked = closeToTray;
  $("hotkey-select").value = hotkey;
  $("autotype-toggle").checked = autotypeEnabled;
  $("autotype-enter-toggle").checked = autotypeEnter;
  $("analytics-toggle").checked = window.Analytics ? window.Analytics.isEnabled() : true;
  hideError("analytics-save-error");
  if (window.Analytics) {
    window.Analytics.refresh()
      .then((on) => { $("analytics-toggle").checked = on; })
      .catch(() => {});
  }
  $("crash-toggle").checked = window.CrashReporter ? window.CrashReporter.isEnabled() : true;
  $("data-path").textContent = statusInfo.data_dir;
  $("install-id-value").textContent = installId();
  resolveInstallId()
    .then((id) => { $("install-id-value").textContent = id; })
    .catch(() => {});
  $("update-autocheck-toggle").checked = updateAutoCheck;
  $("update-beta-toggle").checked = updateChannel === "beta";
  resetUpdateUi();
  resetChangePwForm();
  renderAccountSettings();
  openSettingsPage("root");
  showScreen("settings");
}

function resetUpdateUi() {
  if (updateBusy) return;
  const status = $("update-status");
  status.className = "update-status hidden";
  status.textContent = "";
  $("update-available-panel").classList.add("hidden");
  $("update-progress").classList.add("hidden");
  const from = $("update-from-server");
  if (linkState.linked && linkState.server_url) {
    from.textContent = t("updates.fromServer", { server: linkState.server_url });
    from.classList.remove("hidden");
  } else {
    from.classList.add("hidden");
  }
}

function setUpdateStatus(text, state) {
  const el = $("update-status");
  el.textContent = text;
  el.className = "update-status is-" + state;
}

const UPDATE_NOTES_SURFACES = {
  banner: { scope: "update-banner", toggle: "update-banner-notes-toggle", body: "update-banner-notes-body" },
  panel: { scope: "update-available-panel", toggle: "update-notes-toggle", body: "update-notes-body" },
};

function renderReleaseNotes(bodyEl, notes) {
  bodyEl.textContent = "";
  const lines = String(notes || "")
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return false;
  lines.forEach((line) => {
    const bullet = /^[-*•]\s+/.test(line);
    const el = document.createElement("div");
    el.className = bullet ? "update-note-line is-bullet" : "update-note-line";
    el.dir = "auto";
    el.textContent = bullet ? line.replace(/^[-*•]\s+/, "") : line;
    bodyEl.appendChild(el);
  });
  return true;
}

function setUpdateNotes(surface, notes) {
  const has = renderReleaseNotes($(surface.body), notes);
  $(surface.toggle).classList.toggle("hidden", !has);
  setUpdateNotesOpen(surface, false);
}

function setUpdateNotesOpen(surface, open) {
  $(surface.scope).classList.toggle("is-notes-open", open);
  $(surface.toggle).setAttribute("aria-expanded", open ? "true" : "false");
}

function toggleUpdateNotes(surface) {
  setUpdateNotesOpen(surface, !$(surface.scope).classList.contains("is-notes-open"));
}

function collapseUpdateNotes() {
  let closed = false;
  Object.keys(UPDATE_NOTES_SURFACES).forEach((key) => {
    const surface = UPDATE_NOTES_SURFACES[key];
    const el = $(surface.scope);
    if (el.getClientRects().length && el.classList.contains("is-notes-open")) {
      setUpdateNotesOpen(surface, false);
      closed = true;
    }
  });
  return closed;
}

function showUpdateAvailable(info) {
  drawUpdateAvailable(info);
  revealUpdatesPage();
}

function drawUpdateAvailable(info) {
  lastUpdateInfo = info;
  if (info.from_server) {
    const from = $("update-from-server");
    from.textContent = t("updates.fromServer", { server: info.from_server });
    from.classList.remove("hidden");
  }
  $("update-status").classList.add("hidden");
  $("update-available-title").textContent = t("updates.availableVersion", { version: info.version || "" });
  setUpdateNotes(UPDATE_NOTES_SURFACES.panel, info.notes);
  $("update-available-panel").classList.remove("hidden");
}

function revealUpdatesPage() {
  if (currentScreen !== "settings" || settingsPage === "password") return;
  if (settingsPage !== "updates") enterSettingsPage("updates");
}

async function updateTelemetry(args) {
  const id = await resolveInstallId().catch(() => "");
  return Object.assign({}, args, { installId: id, os: appOsVersion });
}

async function runUpdateCheck(trigger) {
  if (updateBusy) return null;
  const manual = trigger === "manual";
  updateBusy = true;
  if (manual) setUpdateStatus(t("updates.checking"), "checking");
  refreshServerConfig();
  try {
    const info = await invoke("check_for_update", await updateTelemetry({ channel: updateChannel, lang: LANG }));
    lastUpdateCheckAt = Date.now();
    if (info && info.available) {
      lastUpdateInfo = info;
      if (info.forced) {
        await enforceForcedUpdate(info);
      } else if (manual) {
        showUpdateAvailable(info);
      } else if (updateAutoCheck) {
        notifyUpdateAvailable(info);
      }
    } else if (info && info.insecure_endpoint) {
      if (manual) setUpdateStatus(t("updates.insecureServer"), "error");
    } else if (manual) {
      setUpdateStatus(t("updates.upToDate"), "uptodate");
    }
    return info;
  } catch (e) {
    if (manual) setUpdateStatus(t("updates.checkFailed"), "error");
    return null;
  } finally {
    updateBusy = false;
  }
}

async function refreshServerConfig() {
  try {
    await invoke("fetch_desktop_config");
  } catch (e) {
  }
}

function notifyUpdateAvailable(info) {
  if (!info || !info.version) return;
  drawUpdateAvailable(info);
  if (currentScreen === "settings" && settingsPage === "updates") return;
  if (localStorage.getItem(UPDATE_NOTIFIED_KEY) === info.version) return;
  localStorage.setItem(UPDATE_NOTIFIED_KEY, info.version);
  showUpdateBanner(info);
}

function showUpdateBanner(info) {
  $("update-banner-text").textContent = t("updates.bannerAvailable", { version: info.version });
  setUpdateNotes(UPDATE_NOTES_SURFACES.banner, info.notes);
  $("update-banner").classList.remove("hidden");
  document.body.classList.add("has-update-banner");
}

function hideUpdateBanner() {
  setUpdateNotesOpen(UPDATE_NOTES_SURFACES.banner, false);
  $("update-banner-progress").classList.add("hidden");
  $("update-banner").classList.add("hidden");
  document.body.classList.remove("has-update-banner");
}

async function enforceForcedUpdate(info) {
  forcedUpdateInfo = info;
  hideUpdateBanner();
  let skips = { used: 0, remaining: 0, blocked: true };
  try {
    skips = await invoke("forced_update_skips", { version: info.version || "" });
  } catch (e) {
  }
  renderForcedModal(info, skips);
}

function skipsLeftText(count) {
  return count === 1
    ? t("updates.forcedSkipsLeftOne")
    : t("updates.forcedSkipsLeft", { count });
}

function renderForcedModal(info, skips) {
  forcedSkips = skips;
  openWindow("forced-modal");
  $("forced-version").textContent = t("updates.forcedVersions", {
    current: info.current_version || "",
    version: info.version || "",
  });
  const blocked = !!skips.blocked;
  $("forced-text").textContent = blocked ? t("updates.forcedBlocked") : t("updates.forcedText");
  const skipBtn = $("forced-skip");
  skipBtn.textContent = t("updates.forcedSkip", { count: skips.remaining });
  skipBtn.classList.toggle("hidden", blocked);
  $("forced-skips-left").textContent = blocked ? "" : skipsLeftText(skips.remaining);
  const notes = (info.notes || "").trim();
  $("forced-notes-title").classList.toggle("hidden", !notes);
  $("forced-notes").textContent = notes;
  hideError("forced-error");
  $("forced-progress").classList.add("hidden");
  if (blocked && vaultUnlocked) lockNow();
}

async function skipForcedUpdate() {
  if (!forcedUpdateInfo || (forcedSkips && forcedSkips.blocked)) return;
  const version = forcedUpdateInfo.version || "";
  const next = await invoke("forced_update_skip", { version });
  closeWindow("forced-modal");
  toast(skipsLeftText(next.remaining));
}

function forcedModalOpen() {
  return !$("forced-modal").classList.contains("hidden");
}

function renderUpdateProgress(payload) {
  const phase = (payload && payload.phase) || "download";
  const total = payload && payload.total ? Number(payload.total) : 0;
  const done = payload && payload.downloaded ? Number(payload.downloaded) : 0;
  let text;
  let pct = null;
  if (phase === "download") {
    if (total > 0) {
      pct = Math.max(0, Math.min(100, Math.round((done / total) * 100)));
      text = t("updates.downloading", { percent: pct });
    } else {
      text = t("updates.downloadingStart");
    }
  } else if (phase === "install") {
    text = t("updates.installingNow");
  } else {
    text = t("updates.restarting");
  }

  [["update-progress", "update-progress-text", "update-progress-bar"],
   ["forced-progress", "forced-progress-text", "forced-progress-bar"],
   ["policy-update-progress", "policy-update-progress-text", "policy-update-progress-bar"]].forEach(([wrapId, textId, barId]) => {
    $(wrapId).classList.remove("hidden");
    $(textId).textContent = text;
    const bar = $(barId);
    if (pct === null) {
      bar.classList.add("indeterminate");
      bar.style.width = "";
    } else {
      bar.classList.remove("indeterminate");
      bar.style.width = pct + "%";
    }
  });

  if (!$("update-banner").classList.contains("hidden")) {
    $("update-banner-text").textContent = text;
    setUpdateNotesOpen(UPDATE_NOTES_SURFACES.banner, false);
    $("update-banner-notes-toggle").classList.add("hidden");
    $("update-banner-progress").classList.remove("hidden");
    const bannerBar = $("update-banner-progress-bar");
    if (pct === null) {
      bannerBar.classList.add("indeterminate");
      bannerBar.style.width = "";
    } else {
      bannerBar.classList.remove("indeterminate");
      bannerBar.style.width = pct + "%";
    }
  }
  $("update-status").classList.add("hidden");
}

function setUpdateButtonsBusy(busy) {
  ["update-now-btn", "update-banner-now", "update-banner-dismiss", "forced-now", "forced-skip",
   "policy-update-now", "policy-update-disconnect", "update-check-btn"].forEach((id) => {
    const el = $(id);
    if (el) el.disabled = busy;
  });
}

async function installUpdate() {
  if (updateBusy) return;
  updateBusy = true;
  setUpdateButtonsBusy(true);
  hideError("forced-error");
  $("update-available-panel").classList.add("hidden");
  revealUpdatesPage();
  renderUpdateProgress({ phase: "download", downloaded: 0, total: 0 });
  try {
    await invoke("install_update", await updateTelemetry({ channel: updateChannel, lang: LANG }));
    renderUpdateProgress({ phase: "restart" });
  } catch (e) {
    const msg = te(String(e));
    setUpdateStatus(msg, "error");
    $("update-progress").classList.add("hidden");
    $("forced-progress").classList.add("hidden");
    $("policy-update-progress").classList.add("hidden");
    $("update-banner-progress").classList.add("hidden");
    if (forcedModalOpen()) showError("forced-error", msg);
    if (policyWallOpen()) showError("policy-update-error", msg);
    if (!$("update-banner").classList.contains("hidden")) {
      $("update-banner-text").textContent = msg;
    }
    if (lastUpdateInfo && !forcedModalOpen() && !policyWallOpen()) showUpdateAvailable(lastUpdateInfo);
  } finally {
    setUpdateButtonsBusy(false);
    updateBusy = false;
  }
}

function renderLanguageSelect() {
  const sel = $("lang-select");
  const syncOpt = sel.querySelector('option[value="sync"]');
  if (linkState.linked) {
    syncOpt.classList.remove("hidden");
    syncOpt.disabled = false;
    sel.value = langSetting;
  } else {
    syncOpt.classList.add("hidden");
    syncOpt.disabled = true;
    sel.value = langSetting === "en" ? "en" : langSetting === "he" ? "he" : LANG;
  }
}

function renderAccountSettings() {
  const linked = linkState.linked;
  $("settings-user").classList.toggle("hidden", !linked);
  $("settings-local").classList.toggle("hidden", linked);
  $("settings-closing").classList.toggle("hidden", !linked);
  if (!linked) return;
  const email = linkState.email || "";
  $("settings-user-email").textContent = email;
  $("settings-user-initial").textContent = email.trim().charAt(0).toUpperCase();
}

function resetChangePwForm() {
  $("cp-current").value = "";
  $("cp-new").value = "";
  $("cp-confirm").value = "";
  hideError("cp-error");
  $("cp-success").classList.add("hidden");
  updateChangePwStrength();
}

async function doChangePassword(e) {
  e.preventDefault();
  hideError("cp-error");
  $("cp-success").classList.add("hidden");
  const cur = $("cp-current").value;
  const nw = $("cp-new").value;
  const cf = $("cp-confirm").value;
  if (nw.length < 8) { showError("cp-error", t("settings.errors.tooShort")); return; }
  if (nw !== cf) { showError("cp-error", t("settings.errors.mismatch")); return; }
  try {
    await invoke("change_master_password", { current: cur, new: nw });
    $("cp-current").value = "";
    $("cp-new").value = "";
    $("cp-confirm").value = "";
    updateChangePwStrength();
    $("cp-success").classList.remove("hidden");
  } catch (err) {
    showError("cp-error", te(String(err)));
  }
}

const IMPORT_SOURCES = [
  { id: "google", logo: "", kind: "qr" },
  { id: "aegis", logo: "", kind: "file" },
  { id: "ente", logo: "", kind: "file" },
  { id: "2fas", logo: "", kind: "file" },
  { id: "andotp", logo: "", kind: "file" },
  { id: "bitwarden", logo: "", kind: "file" },
  { id: "raivo", logo: "", kind: "file" },
  { id: "lastpass", logo: "", kind: "file" },
  { id: "shesh", logo: "assets/apps/Code_Shesh.svg", kind: "file" },
  { id: "plain", logo: "", kind: "qr" },
];

const IMPORT_DOC_EXTS = { bitwarden: ["csv"] };
const IMPORT_IMAGE_EXTS = ["png", "jpg", "jpeg", "webp", "bmp", "gif"];

let importItems = [];
let importSource = null;
let importPasteHandler = null;

const EXPORT_EXT = { "aegis-encrypted": "json", json: "json", uri: "txt", csv: "csv" };

const EXPORT_MIN_FILE_PASSWORD = 8;

function exportFormat() {
  const checked = document.querySelector('input[name="export-format"]:checked');
  return checked ? checked.value : "json";
}

function exportIsEncrypted() {
  return exportFormat() === "aegis-encrypted";
}

function renderExportFormat() {
  if (!$("export-warn-text")) return;
  const encrypted = exportIsEncrypted();
  $("export-enc-wrap").classList.toggle("hidden", !encrypted);
  $("export-account-pw-note").classList.toggle("hidden", !encrypted);
  $("export-format-note").textContent = t(
    encrypted ? "exportImport.formatEncryptedNote" : "exportImport.formatPlainNote"
  );
  $("export-warn-text").textContent = t(
    encrypted ? "exportImport.exportWarningEncrypted" : "exportImport.exportWarning"
  );
  renderExportEncHint();
  updateExportSubmitState();
}

function exportEncProblem() {
  if (!exportIsEncrypted()) return "";
  const pw = $("export-enc-pw").value;
  if ([...pw].length < EXPORT_MIN_FILE_PASSWORD) return "tooShort";
  if (pw !== $("export-enc-pw2").value) return "mismatch";
  return "";
}

function renderExportEncHint() {
  const hint = $("export-enc-hint");
  if (!hint) return;
  const pw = $("export-enc-pw").value;
  const problem = exportEncProblem();
  if (problem === "tooShort" && pw) {
    hint.textContent = t("exportImport.exportEncryptedPasswordTooShort", {
      min: EXPORT_MIN_FILE_PASSWORD,
    });
  } else if (problem === "mismatch" && $("export-enc-pw2").value) {
    hint.textContent = t("exportImport.exportEncryptedPasswordMismatch");
  } else {
    hint.textContent = t("exportImport.exportEncryptedPasswordHint");
  }
}

function updateExportSubmitState() {
  $("export-submit").disabled =
    !$("export-ack").checked || !$("export-pw").value || !!exportEncProblem();
}

function openExport() {
  if (!openWindow("export-modal")) return;
  const preferred = document.querySelector(
    'input[name="export-format"][value="aegis-encrypted"]'
  );
  if (preferred) preferred.checked = true;
  $("export-ack").checked = false;
  $("export-success").classList.add("hidden");
  hideError("export-error");
  setLoading($("export-submit"), false);
  renderExportFormat();
  $("export-enc-pw").focus();
}

function closeExport() {
  closeWindow("export-modal");
}

async function doExport() {
  if ($("export-submit").disabled) return;
  hideError("export-error");
  $("export-success").classList.add("hidden");
  const pw = $("export-pw").value;
  const format = exportFormat();
  const session = windowSessions.get("export-modal");

  const dialog = window.__TAURI__ && window.__TAURI__.dialog;
  if (!dialog) return;
  const date = new Date().toISOString().slice(0, 10);
  const ext = EXPORT_EXT[format] || "txt";
  let path;
  try {
    path = await dialog.save({
      defaultPath: "shesh-backup-" + date + "." + ext,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
  } catch (e) { return; }
  if (!path || !windowStillOpen("export-modal", session)) return;

  setLoading($("export-submit"), true);
  try {
    const count = await invoke("vault_export", {
      masterPassword: pw,
      format,
      path,
      exportPassword: exportIsEncrypted() ? $("export-enc-pw").value : null,
    });
    if (!windowStillOpen("export-modal", session)) return;
    $("export-success").textContent = tCount("exportImport.exportSuccess", count);
    $("export-success").classList.remove("hidden");
    setTimeout(() => {
      if (windowStillOpen("export-modal", session)) closeExport();
    }, 2500);
  } catch (err) {
    if (windowStillOpen("export-modal", session)) showError("export-error", te(String(err)));
  } finally {
    setLoading($("export-submit"), false);
    updateExportSubmitState();
  }
}

function renderImportSources() {
  const grid = $("import-src-grid");
  if (!grid || grid.childElementCount > 0) return;
  IMPORT_SOURCES.forEach((src) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "row has-tile";
    btn.dataset.source = src.id;
    const logo = src.logo
      ? '<img src="' + src.logo + '" alt="" />'
      : '<svg viewBox="0 0 24 24" class="ic"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h5"/></svg>';
    btn.innerHTML =
      '<span class="row-tile">' + logo + "</span>" +
      '<span class="row-text"><span class="row-label" data-i18n="exportImport.importSrc_' + src.id + '"></span></span>' +
      '<svg viewBox="0 0 24 24" class="ic row-chevron"><path d="M9 18l6-6-6-6"/></svg>';
    btn.addEventListener("click", () => selectImportSource(src.id));
    grid.appendChild(btn);
  });
  applyI18n(grid);
}

function openImport() {
  if (!openWindow("import-modal")) return;
  renderImportSources();
  showImportStep("source");
  hideError("import-error");
  hideError("import-error2");
}

function closeImport() {
  closeWindow("import-modal");
}

function showImportStep(step) {
  $("import-step-source").classList.toggle("hidden", step !== "source");
  $("import-step-input").classList.toggle("hidden", step !== "input");
  $("import-step-preview").classList.toggle("hidden", step !== "preview");
  if (step !== "input") stopImportPasteWatch();
}

function selectImportSource(id) {
  importSource = IMPORT_SOURCES.find((s) => s.id === id) || null;
  if (!importSource) return;
  hideError("import-error");
  $("import-scanning").classList.add("hidden");
  showImportEncryptedPane(null);

  const logo = $("import-src-logo");
  const fallback = $("import-src-logo-fallback");
  if (importSource.logo) {
    logo.src = importSource.logo;
    logo.classList.remove("hidden");
    fallback.classList.add("hidden");
  } else {
    logo.removeAttribute("src");
    logo.classList.add("hidden");
    fallback.classList.remove("hidden");
  }
  $("import-src-name").textContent = t("exportImport.importSrc_" + id);
  $("import-src-desc").textContent = t("exportImport.importSrc_" + id + "_desc");
  $("import-doc-desc").textContent = t("exportImport.importDropzoneDesc");

  const isQr = importSource.kind === "qr";
  $("import-qr-wrap").classList.toggle("hidden", !isQr);
  $("import-file-wrap").classList.toggle("hidden", isQr);
  if (isQr) {
    selectImportQrTab("file");
  } else {
    stopImportPasteWatch();
  }
  showImportStep("input");
}

function selectImportQrTab(tab) {
  const isFile = tab === "file";
  $("import-tab-file").classList.toggle("active", isFile);
  $("import-tab-screen").classList.toggle("active", !isFile);
  $("import-pane-file").classList.toggle("hidden", !isFile);
  $("import-pane-screen").classList.toggle("hidden", isFile);
  hideError("import-error");
  if (isFile) startImportPasteWatch();
  else stopImportPasteWatch();
}

function startImportPasteWatch() {
  if (importPasteHandler) return;
  importPasteHandler = (e) => {
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    e.preventDefault();
    importFromClipboardImage();
  };
  document.addEventListener("paste", importPasteHandler);
}

function stopImportPasteWatch() {
  if (!importPasteHandler) return;
  document.removeEventListener("paste", importPasteHandler);
  importPasteHandler = null;
}

async function runImportAction(invoker, emptyKey) {
  hideError("import-error");
  $("import-scanning").classList.remove("hidden");
  const session = windowSessions.get("import-modal");
  try {
    const parsed = await invoker(session);
    if (parsed === null || !windowStillOpen("import-modal", session)) return;
    showImportParsed(parsed, emptyKey);
  } catch (err) {
    if (!windowStillOpen("import-modal", session)) return;
    const code = String(err);
    const specific = I18N[LANG].errors && I18N[LANG].errors[code];
    showError("import-error", specific || te(code));
  } finally {
    $("import-scanning").classList.add("hidden");
  }
}

const NOTHING_PARSED = { items: [], skipped: 0 };

function showImportParsed(parsed, emptyKey) {
  const items = (parsed && parsed.items) || [];
  const skipped = (parsed && parsed.skipped) || 0;
  if (items.length === 0) {
    showError(
      "import-error",
      skipped > 0 ? tCount("exportImport.importAllSkipped", skipped) : t(emptyKey)
    );
    return false;
  }
  showImportPreview(items, skipped);
  return true;
}

let importEncryptedPath = null;

function showImportEncryptedPane(path) {
  importEncryptedPath = path;
  const asking = !!path;
  $("import-enc-wrap").classList.toggle("hidden", !asking);
  $("import-qr-wrap").classList.toggle("hidden", asking || !importSource || importSource.kind !== "qr");
  $("import-file-wrap").classList.toggle("hidden", asking || !importSource || importSource.kind === "qr");
  $("import-enc-pw").value = "";
  setLoading($("import-enc-submit"), false);
  if (asking) {
    stopImportPasteWatch();
    $("import-enc-pw").focus();
  }
}

async function submitImportEncrypted() {
  if (!importEncryptedPath) return;
  hideError("import-error");
  setLoading($("import-enc-submit"), true);
  const session = windowSessions.get("import-modal");
  try {
    const parsed = await invoke("import_parse_encrypted_file", {
      path: importEncryptedPath,
      password: $("import-enc-pw").value,
    });
    if (!windowStillOpen("import-modal", session)) return;
    if (showImportParsed(parsed, "exportImport.importNoData")) showImportEncryptedPane(null);
  } catch (err) {
    if (windowStillOpen("import-modal", session)) showError("import-error", te(String(err)));
  } finally {
    setLoading($("import-enc-submit"), false);
  }
}

async function importPickFile(mode) {
  const dialog = window.__TAURI__ && window.__TAURI__.dialog;
  if (!dialog) return;
  const filters =
    mode === "qr"
      ? [{ name: t("fileDialog.qrOrText"), extensions: IMPORT_IMAGE_EXTS.concat(["txt"]) }]
      : [{
          name: t("fileDialog.authExport"),
          extensions: (importSource && IMPORT_DOC_EXTS[importSource.id]) || ["json", "csv", "txt"],
        }];
  await runImportAction(async (session) => {
    let path;
    try {
      path = await dialog.open({ multiple: false, directory: false, filters });
    } catch (e) { return null; }
    if (!path || !windowStillOpen("import-modal", session)) return null;
    try {
      return await invoke("import_parse_file", { path });
    } catch (err) {
      if (String(err) === "import_password_required" && windowStillOpen("import-modal", session)) {
        showImportEncryptedPane(path);
        return null;
      }
      throw err;
    }
  }, mode === "qr" ? "exportImport.importNoQrFound" : "exportImport.importNoData");
}

async function importFromClipboardImage() {
  await runImportAction(async () => {
    const payloads = await invoke("qr_from_clipboard_image");
    if (!payloads || payloads.length === 0) return NOTHING_PARSED;
    return invoke("import_parse_text", { text: payloads.join("\n") });
  }, "exportImport.importNoQrFound");
}

async function importFromScreens() {
  await runImportAction(async () => {
    const payloads = await captureScreens();
    if (!payloads || payloads.length === 0) return NOTHING_PARSED;
    return invoke("import_parse_text", { text: payloads.join("\n") });
  }, "exportImport.importNoQrScreen");
}

function showImportPreview(items, skipped) {
  importItems = items.map((it) => ({ item: it, selected: true }));
  const skippedNote = $("import-skipped-note");
  skippedNote.classList.toggle("hidden", !skipped);
  if (skipped) skippedNote.textContent = tCount("exportImport.importSomeSkipped", skipped);
  $("import-selectall").checked = true;
  renderImportPreview();
  hideError("import-error2");
  showImportStep("preview");
}

function renderImportPreview() {
  $("import-preview-count").textContent =
    t("exportImport.importPreviewTitle") + " (" + importItems.length + ")";
  renderImportQuotaNote();

  const anyTags = importItems.some((r) => r.item.tags && r.item.tags.length > 0);
  document.querySelectorAll("#import-step-preview .col-tags").forEach((el) => {
    el.classList.toggle("hidden", !anyTags);
  });

  const body = $("import-preview-list");
  body.innerHTML = "";
  importItems.forEach((row, idx) => {
    const secret = String(row.item.secret_base32 || "");
    const masked = secret.slice(0, 4) + "******";
    const tags = (row.item.tags || [])
      .map((tag) => '<span class="import-tag">' + escapeHtml(tag) + "</span>")
      .join("");
    const tr = document.createElement("tr");
    tr.innerHTML =
      '<td class="col-check"><input type="checkbox" class="check" ' + (row.selected ? "checked" : "") + " /></td>" +
      '<td class="cell-label">' + escapeHtml(row.item.label || "") + "</td>" +
      '<td class="cell-account" dir="ltr">' + escapeHtml(row.item.account || "·") + "</td>" +
      '<td class="cell-secret" dir="ltr">' + escapeHtml(masked) + "</td>" +
      '<td class="col-tags' + (anyTags ? "" : " hidden") + '">' + (tags || "·") + "</td>";
    tr.querySelector("input").addEventListener("change", (e) => {
      importItems[idx].selected = e.target.checked;
      $("import-selectall").checked = importItems.every((r) => r.selected);
      updateImportConfirmLabel();
    });
    body.appendChild(tr);
  });
  updateImportConfirmLabel();
}

function renderImportQuotaNote() {
  const note = $("import-quota-note");
  if (!note) return;
  const q = codeQuota();
  const selected = importItems.filter((r) => r.selected).length;
  if (!q || selected <= q.remaining) {
    note.classList.add("hidden");
    note.textContent = "";
    return;
  }
  const key = q.remaining === 1
    ? "exportImport.importQuotaNoteOne"
    : "exportImport.importQuotaNote";
  note.textContent = q.remaining === 0
    ? codeLimitMessage()
    : t(key, { remaining: q.remaining, max: q.max });
  note.classList.remove("hidden");
}

function updateImportConfirmLabel() {
  const count = importItems.filter((r) => r.selected).length;
  $("import-confirm-label").textContent = t("exportImport.importConfirm", { count });
  $("import-confirm").disabled = count === 0;
  renderImportQuotaNote();
}

async function doImport() {
  hideError("import-error2");
  const selected = importItems.filter((r) => r.selected).map((r) => r.item);
  if (selected.length === 0) { showError("import-error2", t("exportImport.importSelectNone")); return; }
  const skipDuplicates = $("import-skipdup").checked;
  setLoading($("import-confirm"), true);
  try {
    const res = await invoke("vault_import", { items: selected, skipDuplicates });
    closeImport();
    window.Analytics && window.Analytics.track("codes_imported", { count: res.imported });
    await loadData();
    requestSync();
    let msg = res.skipped > 0
      ? t("exportImport.importPartial", { imported: res.imported, skipped: res.skipped })
      : t(res.imported === 1 ? "exportImport.importSuccessOne" : "exportImport.importSuccess",
          { imported: res.imported });
    if (res.folders_created > 0) {
      msg += " · " + t("exportImport.importFoldersCreated", { count: res.folders_created });
    }
    if (res.limit_skipped > 0) {
      const max = res.limit_max != null ? res.limit_max : (codeQuota() || {}).max;
      const limitMsg = max == null
        ? tCount("exportImport.importLimitSkippedNoMax", res.limit_skipped)
        : t(res.limit_skipped === 1 ? "exportImport.importLimitSkippedOne" : "exportImport.importLimitSkipped",
            { count: res.limit_skipped, max });
      if (res.imported === 0) {
        openAlert(limitMsg);
        return;
      }
      msg += " · " + limitMsg;
    }
    toast(msg);
  } catch (err) {
    showError("import-error2", te(String(err)));
  } finally {
    setLoading($("import-confirm"), false);
    updateImportConfirmLabel();
  }
}

const STRENGTH_LEVELS = [
  null,
  { cls: "s1", key: "create.strengthWeak" },
  { cls: "s2", key: "create.strengthFair" },
  { cls: "s3", key: "create.strengthGood" },
  { cls: "s4", key: "create.strengthStrong" },
];

const STRENGTH_WARNINGS = {
  common: "create.strengthWarnCommon",
  sequence: "create.strengthWarnSequence",
  repeat: "create.strengthWarnRepeat",
};

function renderStrength(inputId, segsId, hintId, warnId) {
  const input = $(inputId);
  const segs = $(segsId);
  const hint = $(hintId);
  const warn = $(warnId);
  if (!input || !segs || !hint || !warn) return;
  const scorer = window.PasswordStrength;
  const result = scorer ? scorer.scorePassword(input.value) : { score: 0, warning: null };
  const s = result.score;

  segs.className = "strength-segs" + (s ? " " + STRENGTH_LEVELS[s].cls : "");
  segs.querySelectorAll("span").forEach((el, i) => el.classList.toggle("on", i < s));
  hint.textContent = s ? t(STRENGTH_LEVELS[s].key) : "";

  const key = result.warning && STRENGTH_WARNINGS[result.warning];
  warn.textContent = key ? t(key) : "";
  warn.classList.toggle("hidden", !key);
}

function updateStrength() {
  renderStrength("create-pw", "strength-segs", "strength-hint", "strength-warning");
}

function updateChangePwStrength() {
  renderStrength("cp-new", "cp-strength-segs", "cp-strength-hint", "cp-strength-warning");
}

function setLoading(btn, on) {
  btn.classList.toggle("loading", on);
  btn.disabled = on;
}

function openCreate(thenConnect) {
  connectAfterCreate = thenConnect;
  const subtitle = $("create-subtitle");
  const key = thenConnect ? "create.subtitleConnectNext" : "create.subtitle";
  subtitle.setAttribute("data-i18n", key);
  subtitle.textContent = t(key);
  showScreen("create");
  $("create-pw").focus();
}

async function doCreate(e) {
  e.preventDefault();
  hideError("create-error");
  const pw = $("create-pw").value;
  const pw2 = $("create-pw2").value;
  if (pw.length < 8) { showError("create-error", t("create.errors.tooShort")); return; }
  if (pw !== pw2) { showError("create-error", t("create.errors.mismatch")); return; }
  const btn = $("create-submit");
  setLoading(btn, true);
  await new Promise((r) => setTimeout(r, 30));
  try {
    await invoke("vault_create", { masterPassword: pw });
    $("create-pw").value = "";
    $("create-pw2").value = "";
    updateStrength();
    window.Analytics && window.Analytics.track("vault_created");
    await afterUnlock();
    if (connectAfterCreate) {
      connectAfterCreate = false;
      openConnect("main");
    }
  } catch (err) {
    showError("create-error", te(String(err)));
  } finally {
    setLoading(btn, false);
  }
}

async function doUnlock(e) {
  e.preventDefault();
  hideError("unlock-error");
  const pw = $("unlock-pw").value;
  const btn = $("unlock-submit");
  setLoading(btn, true);
  await new Promise((r) => setTimeout(r, 30));
  try {
    await invoke("vault_unlock", { masterPassword: pw });
    $("unlock-pw").value = "";
    await afterUnlock();
  } catch (err) {
    showError("unlock-error", te(String(err)));
    const box = $("unlock-container");
    box.classList.remove("shake");
    void box.offsetWidth;
    box.classList.add("shake");
  } finally {
    setLoading(btn, false);
  }
}

async function afterUnlock() {
  vaultUnlocked = true;
  limitNoticeShown = false;
  sendAnalyticsAfterUnlock();
  await loadAutoLock();
  await refreshOrgPolicy();
  await loadData();
  showScreen("main");
  resetAutoLock();
  await refreshLinkStatus();
  const pending = await resumePendingLink();
  if (linkState.linked && !pending) {
    triggerSync(true);
  }
}

function wire() {
  $("create-form").addEventListener("submit", doCreate);
  $("create-pw").addEventListener("input", updateStrength);
  $("unlock-form").addEventListener("submit", doUnlock);

  $("search-input").addEventListener("input", renderCodes);
  wireClearableInput("search-input", "search-clear", renderCodes);
  $("fab-add").addEventListener("click", openAddChooser);
  $("empty-add-btn").addEventListener("click", openAddChooser);

  $("choose-scan").addEventListener("click", () => chooseQrSource("choose-scan", QR_SOURCES.screen));
  $("choose-upload").addEventListener("click", () => chooseQrSource("choose-upload", QR_SOURCES.image));
  $("choose-paste").addEventListener("click", () => chooseQrSource("choose-paste", QR_SOURCES.clipboard));
  $("choose-manual").addEventListener("click", () => {
    closeAddChooser();
    openAddForm();
  });
  $("choose-cancel").addEventListener("click", closeAddChooser);

  $("unlinked-ok").addEventListener("click", () => closeWindow("unlinked-modal"));

  wirePwToggle("create-pw-toggle", "create-pw");
  wirePwToggle("unlock-pw-toggle", "unlock-pw");

  $("logo-search").addEventListener("input", renderLogoGrid);
  wireClearableInput("logo-search", "logo-search-clear", renderLogoGrid);
  wireLogoGridScroll();
  $("f-label").addEventListener("input", renderLogoPreview);

  $("folder-search").addEventListener("input", renderFolderOptions);
  $("folder-search").addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const create = $("folder-create-option");
    const first = $("folder-options").querySelector(".tag-option");
    if (create) create.click();
    else if (first) first.click();
  });
  $("phone-assoc-search").addEventListener("input", renderPhoneOptions);
  document.addEventListener("mousedown", (e) => {
    if (currentScreen !== "edit") return;
    if (folderDropdownOpen() && !e.target.closest("#folder-picker")) closeFolderDropdown();
    if (phoneDropdownOpen() && !e.target.closest("#phone-picker")) closePhoneDropdown();
  });

  $("qr-scan").addEventListener("click", qrScanScreens);
  $("qr-pick").addEventListener("click", qrPickImage);
  $("qr-paste").addEventListener("click", qrPasteImage);
  $("select-done").addEventListener("click", exitSelectMode);
  $("bulk-select-all").addEventListener("click", bulkSelectAll);
  $("bulk-copy").addEventListener("click", copySelectedCode);
  $("bulk-edit").addEventListener("click", editSelectedCode);
  $("bulk-folders").addEventListener("click", openBulkFolderSheet);
  $("bulk-phones").addEventListener("click", openBulkPhoneSheet);
  $("bulk-delete").addEventListener("click", deleteSelection);
  $("bulk-sheet-cancel").addEventListener("click", closeBulkSheet);
  $("bulk-sheet").addEventListener("click", (e) => {
    if (e.target === e.currentTarget) closeBulkSheet();
  });
  wireLongPressClick();
  $("btn-folders").addEventListener("click", openFoldersModal);
  $("btn-org-collections").addEventListener("click", toggleOrgCollections);
  $("folders-close").addEventListener("click", closeFoldersModal);

  $("edit-back").addEventListener("click", () => showScreen("main"));
  $("edit-cancel").addEventListener("click", () => showScreen("main"));
  $("edit-form").addEventListener("submit", saveCredential);
  $("advanced-toggle").addEventListener("click", () => {
    $("advanced-panel").classList.toggle("hidden");
    $("advanced-toggle").classList.toggle("open");
  });
  $("f-paste").addEventListener("click", async () => {
    const session = editFormSession;
    const txt = await clipboardRead();
    if (!txt || !editFormStillShown(session)) return;
    $("f-secret").value = txt.trim();
    await fillFormFromTypedLink(txt);
  });
  $("f-secret").addEventListener("blur", () => fillFormFromTypedLink($("f-secret").value));
  $("edit-delete").addEventListener("click", () => {
    const c = credentials.find((x) => x.id === editingId);
    if (c) confirmDeleteCredential(c);
  });
  $("edit-reveal").addEventListener("click", openReveal);

  $("reveal-show").addEventListener("click", doReveal);
  $("reveal-cancel").addEventListener("click", () => closeWindow("reveal-modal"));
  $("reveal-pw").addEventListener("keydown", (e) => { if (e.key === "Enter") doReveal(); });

  $("confirm-no").addEventListener("click", () => closeWindow("confirm-modal"));
  $("confirm-yes").addEventListener("click", () => {
    const confirmed = confirmCb;
    closeWindow("confirm-modal");
    if (confirmed) confirmed();
  });

  $("folder-add-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("folder-name").value.trim();
    if (!name) { toast(t("folders.nameEmpty")); return; }
    try {
      await invoke("folder_add", { name });
      $("folder-name").value = "";
      await loadData();
      requestSync();
      renderFoldersManage();
    } catch (err) { toast(te(String(err))); }
  });

  $("settings-back").addEventListener("click", settingsBack);
  document.querySelectorAll("#settings-topics [data-topic]").forEach((row) => {
    row.addEventListener("click", () => enterSettingsPage(row.getAttribute("data-topic")));
  });
  $("install-id-row").addEventListener("click", async () => {
    if (await clipboardWrite(installId())) toast(t("settings.installIdCopied"));
  });
  $("change-pw-form").addEventListener("submit", doChangePassword);
  $("cp-new").addEventListener("input", updateChangePwStrength);
  $("change-pw-open").addEventListener("click", () => enterSettingsPage("password"));

  $("update-check-btn").addEventListener("click", () => runUpdateCheck("manual"));
  $("update-now-btn").addEventListener("click", installUpdate);
  $("update-later-btn").addEventListener("click", () => {
    $("update-available-panel").classList.add("hidden");
  });
  $("update-notes-toggle").addEventListener("click", () => toggleUpdateNotes(UPDATE_NOTES_SURFACES.panel));
  $("update-banner-now").addEventListener("click", installUpdate);
  $("update-banner-dismiss").addEventListener("click", hideUpdateBanner);
  $("update-banner-notes-toggle").addEventListener("click", () => toggleUpdateNotes(UPDATE_NOTES_SURFACES.banner));
  $("forced-now").addEventListener("click", installUpdate);
  $("forced-skip").addEventListener("click", skipForcedUpdate);
  $("forced-quit").addEventListener("click", () => {
    invoke("quit_app").catch(() => window.close());
  });
  $("policy-update-now").addEventListener("click", updateFromPolicyWall);
  $("policy-update-disconnect").addEventListener("click", () => openDisconnect());
  $("policy-update-quit").addEventListener("click", () => {
    invoke("quit_app").catch(() => window.close());
  });
  $("update-autocheck-toggle").addEventListener("change", (e) => {
    updateAutoCheck = e.target.checked;
    localStorage.setItem("cs_update_autocheck", updateAutoCheck ? "1" : "0");
  });
  $("update-beta-toggle").addEventListener("change", (e) => {
    updateChannel = e.target.checked ? "beta" : "stable";
    localStorage.setItem("cs_update_channel", updateChannel);
    resetUpdateUi();
  });

  $("export-open").addEventListener("click", openExport);
  $("export-cancel").addEventListener("click", closeExport);
  $("export-submit").addEventListener("click", doExport);
  $("export-ack").addEventListener("change", updateExportSubmitState);
  $("export-pw").addEventListener("input", updateExportSubmitState);
  $("export-pw").addEventListener("keydown", (e) => { if (e.key === "Enter") doExport(); });
  wirePwToggle("export-pw-toggle", "export-pw");
  document.querySelectorAll('input[name="export-format"]').forEach((radio) => {
    radio.addEventListener("change", renderExportFormat);
  });
  ["export-enc-pw", "export-enc-pw2"].forEach((id) => {
    $(id).addEventListener("input", () => {
      renderExportEncHint();
      updateExportSubmitState();
    });
    $(id).addEventListener("keydown", (e) => { if (e.key === "Enter") doExport(); });
  });
  wirePwToggle("export-enc-pw-toggle", "export-enc-pw");

  $("import-open").addEventListener("click", openImport);
  $("import-cancel").addEventListener("click", closeImport);
  $("import-back-source").addEventListener("click", () => {
    hideError("import-error");
    showImportStep("source");
  });
  $("import-back-input").addEventListener("click", () => {
    importItems = [];
    hideError("import-error2");
    showImportStep("input");
    if (importSource && importSource.kind === "qr") selectImportQrTab("file");
  });
  $("import-tab-file").addEventListener("click", () => selectImportQrTab("file"));
  $("import-tab-screen").addEventListener("click", () => selectImportQrTab("screen"));
  $("import-pane-file").addEventListener("click", () => importPickFile("qr"));
  $("import-pane-doc").addEventListener("click", () => importPickFile("doc"));
  $("import-pane-screen").addEventListener("click", importFromScreens);
  $("import-enc-submit").addEventListener("click", submitImportEncrypted);
  $("import-enc-cancel").addEventListener("click", () => showImportEncryptedPane(null));
  $("import-enc-pw").addEventListener("keydown", (e) => {
    if (e.key === "Enter") submitImportEncrypted();
  });
  wirePwToggle("import-enc-pw-toggle", "import-enc-pw");
  $("import-confirm").addEventListener("click", doImport);
  $("import-selectall").addEventListener("change", (e) => {
    importItems.forEach((r) => { r.selected = e.target.checked; });
    renderImportPreview();
    $("import-selectall").checked = e.target.checked;
  });
  $("lang-select").addEventListener("change", (e) => setLangSetting(e.target.value));
  $("theme-select").addEventListener("change", (e) => setThemeSetting(e.target.value));
  $("autolock-select").addEventListener("change", async (e) => {
    const asked = parseInt(e.target.value, 10);
    try {
      const state = await invoke("autolock_set", { minutes: asked });
      autoLockMinutes = state.minutes;
      autoLockCeiling = state.ceiling === undefined ? null : state.ceiling;
      if (state.minutes !== asked) toast(t("policy.autoLockClamped", { minutes: state.minutes }));
    } catch (err) {
      toast(te(String(err)));
    }
    e.target.value = String(autoLockMinutes);
    resetAutoLock();
  });
  $("clipboard-clear-toggle").addEventListener("change", (e) => {
    clipboardClearEnabled = e.target.checked;
    localStorage.setItem("cs_clipclear", clipboardClearEnabled ? "1" : "0");
  });

  $("autostart-toggle").addEventListener("change", async (e) => {
    const wanted = e.target.checked;
    try {
      const s = await invoke("autostart_set", { enabled: wanted });
      autostartEnabled = !!(s && s.enabled);
    } catch (err) {
      autostartEnabled = !wanted;
      toast(te(String(err)));
    }
    $("autostart-toggle").checked = autostartEnabled;
  });

  $("close-tray-toggle").addEventListener("change", (e) => {
    closeToTray = e.target.checked;
    localStorage.setItem("cs_close_tray", closeToTray ? "1" : "0");
    invoke("set_close_to_tray", { enabled: closeToTray }).catch(() => {});
  });
  $("hotkey-select").addEventListener("change", async (e) => {
    hotkey = e.target.value;
    localStorage.setItem("cs_hotkey", hotkey);
    try {
      await invoke("set_hotkey", { accelerator: hotkey });
    } catch (err) {
      hotkey = "";
      localStorage.setItem("cs_hotkey", "");
      $("hotkey-select").value = "";
      toast(te(String(err)));
    }
  });
  $("autotype-toggle").addEventListener("change", (e) => {
    autotypeEnabled = e.target.checked;
    localStorage.setItem("cs_autotype", autotypeEnabled ? "1" : "0");
  });
  $("autotype-enter-toggle").addEventListener("change", (e) => {
    autotypeEnter = e.target.checked;
    localStorage.setItem("cs_autotype_enter", autotypeEnter ? "1" : "0");
  });
  $("lock-now-btn").addEventListener("click", lockNow);

  document.querySelectorAll(".lang-toggle").forEach((pill) => {
    pill.addEventListener("click", (e) => {
      const b = e.target.closest("[data-lang]");
      if (!b) return;
      const chosen = b.getAttribute("data-lang");
      localStorage.setItem("cs_lang", chosen);
      if (resolveLang() !== chosen) {
        setLangSetting(chosen);
        return;
      }
      applyLanguage();
    });
  });
  document.querySelectorAll(".theme-toggle").forEach((pill) => {
    pill.addEventListener("click", (e) => {
      const b = e.target.closest("[data-theme-set]");
      if (!b) return;
      setThemeSetting(b.getAttribute("data-theme-set"));
      const sel = $("theme-select");
      if (sel) sel.value = themeSetting;
    });
  });

  $("firstrun-account").addEventListener("click", () => openCreate(true));
  $("firstrun-local").addEventListener("click", () => openCreate(false));

  $("connect-advanced-toggle").addEventListener("click", () => {
    $("connect-advanced-panel").classList.toggle("hidden");
    $("connect-advanced-toggle").classList.toggle("open");
  });
  $("connect-start").addEventListener("click", startConnect);
  $("connect-back").addEventListener("click", leaveConnect);
  $("connect-cancel").addEventListener("click", cancelConnect);
  $("connect-reopen").addEventListener("click", reopenConnectPage);

  $("sync-chip").addEventListener("click", () => {
    if (linkState.needs_reauth) startReauth();
    else triggerSync(false);
  });

  $("header-connect").addEventListener("click", () => openConnect("main"));

  $("sync-now-btn").addEventListener("click", async () => {
    const btn = $("sync-now-btn");
    btn.classList.add("is-busy");
    try {
      await triggerSync(false);
    } finally {
      btn.classList.remove("is-busy");
    }
    renderAccountSettings();
  });
  $("connect-account-btn").addEventListener("click", () => openConnect("settings"));
  $("disconnect-btn").addEventListener("click", () => openDisconnect());
  $("disconnect-cancel").addEventListener("click", closeDisconnect);
  $("disconnect-confirm").addEventListener("click", confirmDisconnect);

  const serverCheckRetry = $("server-check-retry");
  if (serverCheckRetry) {
    serverCheckRetry.addEventListener("click", async () => {
      serverCheckRetry.disabled = true;
      setServerCheckNote(t("serverCheck.trying"));
      await invoke("sync_now").catch(() => {});
      await reloadAccountState();
      serverCheckRetry.disabled = false;
      if (orgPolicy.codes_locked) {
        setServerCheckNote(
          t(orgPolicy.server_denied ? "serverCheck.stillDenied" : "serverCheck.stillOffline")
        );
      }
    });
  }

  $("bottom-nav").addEventListener("click", (e) => {
    const item = e.target.closest(".nav-item");
    if (!item) return;
    const tab = item.getAttribute("data-tab");
    if (tab === "codes") showScreen("main");
    else if (tab === "account" && linkState.linked) openAccount();
    else if (tab === "account") openConnect(currentScreen);
    else if (TAB_SCREENS[currentScreen] === "settings") showSettingsRoot();
    else openSettings();
  });
  $("phones-open").addEventListener("click", openPhones);
  $("phones-back").addEventListener("click", leavePhones);

  $("phones-retry").addEventListener("click", loadPhones);
  $("phone-reveal-cancel").addEventListener("click", closePhoneReveal);
  $("phone-reveal-submit").addEventListener("click", doPhoneReveal);
  $("phone-reveal-pw").addEventListener("keydown", (e) => { if (e.key === "Enter") doPhoneReveal(); });
  $("phone-pin-cancel").addEventListener("click", closePhonePin);
  $("phone-pin-submit").addEventListener("click", doPhonePin);
  $("phone-pin-pw").addEventListener("keydown", (e) => { if (e.key === "Enter") doPhonePin(); });

  $("account-retry").addEventListener("click", loadAccount);
  $("account-sync-btn").addEventListener("click", async () => {
    const btn = $("account-sync-btn");
    setLoading(btn, true);
    await triggerSync(false);
    setLoading(btn, false);
    await loadAccount();
  });
  $("account-disconnect-btn").addEventListener("click", () => openDisconnect());
  $("devices-retry").addEventListener("click", loadDevices);

  $("analytics-toggle").addEventListener("change", (e) => saveAnalyticsChoice(e.target.checked));
  $("analytics-save-retry").addEventListener("click", () => saveAnalyticsChoice(analyticsWanted));
  $("crash-toggle").addEventListener("change", (e) => {
    window.CrashReporter && window.CrashReporter.setEnabled(e.target.checked);
  });

  wireFolderPillScroll();
  wireCodeDropdownReposition();
  wireGlobalKeys();
}

let analyticsWanted = true;

async function saveAnalyticsChoice(wanted) {
  analyticsWanted = wanted;
  const toggle = $("analytics-toggle");
  const note = $("analytics-save-error");
  toggle.disabled = true;
  hideError("analytics-save-error");
  try {
    toggle.checked = await window.Analytics.setEnabled(wanted);
  } catch (e) {
    toggle.checked = await window.Analytics.refresh().catch(() => toggle.checked);
    note.classList.remove("hidden");
  } finally {
    toggle.disabled = false;
  }
}

function resetConnectScreen() {
  connectPoller.stop();
  showConnectWaiting(false);
  hideError("connect-error");
  hideError("connect-waiting-error");
  $("connect-advanced-panel").classList.add("hidden");
  $("connect-advanced-toggle").classList.remove("open");
}

function showTypedPassword(btn, input, show) {
  input.type = show ? "text" : "password";
  btn.classList.toggle("revealed", show);
  btn.setAttribute("title", t(show ? "common.hidePassword" : "common.showPassword"));
}

function wirePwToggle(btnId, inputId) {
  const btn = $(btnId);
  const input = $(inputId);
  if (!btn || !input) return;
  btn.addEventListener("click", () => {
    showTypedPassword(btn, input, input.type === "password");
    input.focus();
  });
}

function wireGlobalKeys() {
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!$("disconnect-modal").classList.contains("hidden")) {
        e.preventDefault();
        if (!$("disconnect-cancel").disabled) closeDisconnect();
        return;
      }
      if (forcedModalOpen() || policyWallOpen()) { e.preventDefault(); return; }
      if (contextMenuOpen()) return;
      const openModals = document.querySelectorAll(".modal-overlay:not(.hidden)");
      const openModal = openModals[openModals.length - 1];
      if (openModal) {
        closeWindow(openModal.id);
        return;
      }
      if (selectMode) {
        exitSelectMode();
        return;
      }
      if (collapseUpdateNotes()) return;
      if (currentScreen === "main" && $("search-input").value) {
        clearInputField("search-input", "search-clear", renderCodes);
        $("search-input").focus();
        return;
      }
      if (currentScreen === "edit" && (folderDropdownOpen() || phoneDropdownOpen())) {
        closeFolderDropdown();
        closePhoneDropdown();
        return;
      }
      if (currentScreen === "settings") settingsBack();
      else if (currentScreen === "phones" && !closePhoneCodeList()) leavePhones();
      else if (currentScreen === "edit") showScreen("main");
      return;
    }
    const tag = (e.target.tagName || "").toLowerCase();
    const inField = tag === "input" || tag === "textarea" || tag === "select";
    if (document.querySelector(".modal-overlay:not(.hidden)")) return;
    if (selectMode && currentScreen === "main" && !inField && !contextMenuOpen()) {
      if ((e.ctrlKey || e.metaKey) && (e.key === "a" || e.key === "A")) {
        e.preventDefault();
        bulkSelectAll();
        return;
      }
      if (e.key === "Delete") {
        e.preventDefault();
        deleteSelection();
        return;
      }
    }
    if (e.key === "/" && currentScreen === "main") {
      if (inField) return;
      e.preventDefault();
      $("search-input").focus();
    }
  });
}

let analyticsStarted = Promise.resolve(false);

async function startAnalytics() {
  if (!window.Analytics) return false;
  try {
    await window.Analytics.carryOver();
  } catch (e) {
    return false;
  }
  window.Analytics.track("app_opened");
  return true;
}

async function sendAnalyticsAfterUnlock() {
  if (!(await analyticsStarted)) return;
  await refreshServerConfig();
  await window.Analytics.flush();
}

async function init() {
  document.addEventListener("contextmenu", (e) => {
    if (!e.target.closest(".code-digits, .reveal-secret, .settings-path, input, textarea")) {
      e.preventDefault();
    }
  });

  await loadI18n();

  applyTheme();
  setWindowTheme();

  if (!localStorage.getItem("cs_lang")) {
    let osLang = DEFAULT_LANG;
    try {
      const loc = await invoke("os_locale");
      osLang = String(loc || "").toLowerCase().startsWith("he") ? "he" : "en";
    } catch (e) {
    }
    localStorage.setItem("cs_lang", osLang);
  }

  applyLanguage();
  wire();

  invoke("set_close_to_tray", { enabled: closeToTray }).catch(() => {});
  invoke("set_hotkey", { accelerator: hotkey }).catch(() => {});
  refreshAutostart();
  wireTauriEvents();
  updateTray();

  resolveInstallId().catch(() => {});
  analyticsStarted = startAnalytics();
  window.CrashReporter && window.CrashReporter.uploadPending();
  invoke("app_runtime_info").then((info) => {
    if (info && info.app_version) {
      const el = $("app-version");
      if (el) el.textContent = info.app_version;
      const uv = $("update-current-version");
      if (uv) uv.textContent = info.app_version;
      renderSettingsFooter();
    }
    if (info && info.os_version) appOsVersion = info.os_version;
  }).catch(() => {});

  setTimeout(() => { runUpdateCheck("startup"); }, 4000);

  try {
    const st = await invoke("vault_status");
    statusInfo = st;
    if (!st.exists) {
      showScreen("firstrun");
    } else if (st.unlocked) {
      await afterUnlock();
    } else {
      showScreen("unlock");
      $("unlock-pw").focus();
    }
  } catch (e) {
    showScreen("unlock");
  }
}

window.__csInternals = {
  shouldSyncNow,
  shouldCheckUpdatesNow,
  syncRequestDecision,
  requestSync,
  positionCodeDropdown,
  updatePillFades,
  scrollActivePillIntoView,
  handleAccountUnlinked,
  openContextMenu,
  closeContextMenu,
  loadPhoneAssoc,
  runUpdateCheck,
  maybeBackgroundSync,
  maybeCheckUpdates,
  onBackgroundTick,
  renderForcedModal,
  skipForcedUpdate,
  renderUpdateProgress,
  showUpdateAvailable,
  renderReleaseNotes,
  toggleUpdateNotes,
  collapseUpdateNotes,
  UPDATE_NOTES_SURFACES,
  notifyUpdateAvailable,
  enforceForcedUpdate,
  enterSelectMode,
  exitSelectMode,
  toggleSelection,
  bulkSelectAll,
  applyBulkFolder,
  applyBulkPhone,
  confirmBulkDelete,
  setState(patch) {
    if ("credentials" in patch) credentials = patch.credentials;
    if ("folders" in patch) folders = patch.folders;
    if ("activeFolder" in patch) activeFolder = patch.activeFolder;
    if ("orgCollections" in patch) orgCollections = patch.orgCollections;
    if ("orgName" in patch) orgName = patch.orgName;
    if ("activeCollection" in patch) activeCollection = patch.activeCollection;
    if ("orgCollectionsHidden" in patch) orgCollectionsHidden = patch.orgCollectionsHidden;
    if ("linkState" in patch) linkState = patch.linkState;
    if ("vaultUnlocked" in patch) vaultUnlocked = patch.vaultUnlocked;
    if ("bulkPhones" in patch) bulkPhones = patch.bulkPhones;
  },
  getState() {
    return {
      activeFolder, activeCollection, orgCollectionsHidden,
      orgGroupings: orgGroupings().map((c) => c.id),
      lang: LANG, vaultUnlocked, lastSyncAt, syncing, syncQueued,
      settingsPage, selectMode, selectedIds: [...selectedIds], bulkPhones,
      editingId, selectedLogo, selectedFolderIds: [...selectedFolderIds],
      logoShown, logoMatches: logoMatches.length, logoGridRenderMs: window.__csLogoGridRenderMs,
      assocChecked: { ...assocChecked },
      linkState, quota: codeQuota(), codeCount: credentials.length,
    };
  },
  codeQuota,
  atCodeLimit,
  openAddChooser,
  closeAddChooser,
  addChooserOpen,
  openAddForm,
  openEdit,
  renderLogoGrid,
  appendLogoBatch,
  toggleFolderDropdown,
  renderFolderOptions,
  createFolderFromForm,
  togglePhoneDropdown,
  renderPhoneOptions,
  renderPhoneAssoc,
  renderFolderChips,
  openFoldersModal,
  closeFoldersModal,
  foldersModalOpen,
  renderFoldersManage,
  serverCodes,
  render() {
    renderPills();
    renderCodes();
  },
  orgGroupings,
  toggleOrgCollections,
  renderSyncChip,
};

window.addEventListener("DOMContentLoaded", () => { init().finally(reportMainWindowReady); });

"use strict";


function applyLang() {
  LANG = localStorage.getItem("cs_lang") || "he";
  document.documentElement.lang = LANG;
  document.documentElement.dir = LANG === "he" ? "rtl" : "ltr";
  document.body.dir = LANG === "he" ? "rtl" : "ltr";
  $("pal-search").setAttribute("placeholder", t("palette.search"));
  $("pal-unlock-pw").setAttribute("placeholder", t("palette.unlockPlaceholder"));
  $("pal-unlock-btn").textContent = t("palette.unlockBtn");
  $("pal-locked-title").textContent = t("palette.lockedTitle");
  renderFooter();
}

let credentials = [];
let codeMap = {};
let updateBlocked = false;
let results = [];
let selected = 0;
let pollTimer = null;
let locked = true;
let target = { available: false, label: "" };
let toastTimer = null;

const MAX_RESULTS = 50;
const TOAST_MS = 550;

function clipboardClearEnabled() {
  return (localStorage.getItem("cs_clipclear") ?? "1") === "1";
}
function autotypeEnabled() {
  return (localStorage.getItem("cs_autotype") ?? "1") === "1";
}
function autotypeEnter() {
  return (localStorage.getItem("cs_autotype_enter") ?? "0") === "1";
}

function groupCode(code) {
  const c = String(code);
  if (/^[-]+$/.test(c)) return c;
  if (c.length === 6) return c.slice(0, 3) + " " + c.slice(3);
  if (c.length === 8) return c.slice(0, 4) + " " + c.slice(4);
  if (c.length === 7) return c.slice(0, 4) + " " + c.slice(4);
  return c;
}

function syncClearBtn() {
  const input = $("pal-search");
  const btn = $("pal-search-clear");
  if (input && btn) btn.classList.toggle("hidden", input.value.length === 0);
}

async function refreshStatus() {
  try {
    const st = await invoke("vault_status");
    locked = !st.unlocked;
  } catch (e) {
    locked = true;
  }
  $("pal-locked").classList.toggle("hidden", !locked);
  $("pal-search-wrap").classList.toggle("hidden", locked);
  if (locked) {
    stopPolling();
    $("pal-unlock-pw").value = "";
    $("pal-unlock-pw").focus();
  } else {
    await loadData();
    startPolling();
    $("pal-search").focus();
  }
}

async function loadData() {
  try {
    const data = await invoke("list_data");
    credentials = data.credentials || [];
  } catch (e) {
    credentials = [];
  }
  renderResults();
}

async function pollCodes() {
  if (locked || !document.hasFocus()) return;
  try {
    const list = await invoke("codes_now");
    codeMap = {};
    for (const c of list) codeMap[c.id] = c;
    if (updateBlocked) {
      updateBlocked = false;
      await loadData();
    }
    const shown = credentials.filter((c) => codeMap[c.id]);
    if (shown.length !== credentials.length) {
      credentials = shown;
      renderResults();
    }
    updateRowCodes();
  } catch (e) {
    if (String(e) !== "app_update_required") return;
    updateBlocked = true;
    codeMap = {};
    renderResults();
  }
}
function startPolling() {
  stopPolling();
  pollCodes();
  pollTimer = setInterval(pollCodes, 1000);
}
function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
}

const ORG_GLYPH =
  '<svg viewBox="0 0 24 24" class="ic pal-org-glyph" aria-hidden="true">' +
  '<path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/>' +
  '<path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/>' +
  '<path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/>' +
  '<path d="M10 6h4M10 10h4M10 14h4M10 18h4"/></svg>';

function filterCreds() {
  const q = $("pal-search").value.trim().toLowerCase();
  const matched = credentials.filter((c) => {
    if (!q) return true;
    const hay = (c.label + " " + (c.account || "")).toLowerCase();
    return hay.includes(q);
  });
  return matched.slice(0, MAX_RESULTS);
}

function renderResults() {
  results = updateBlocked ? [] : filterCreds();
  if (selected >= results.length) selected = Math.max(0, results.length - 1);
  const wrap = $("pal-results");
  const empty = $("pal-empty");

  if (results.length === 0) {
    wrap.innerHTML = "";
    empty.classList.remove("hidden");
    if (updateBlocked) empty.textContent = t("errors.app_update_required");
    else empty.textContent = credentials.length === 0 ? t("palette.empty") : t("palette.noResults");
    return;
  }
  empty.classList.add("hidden");

  wrap.innerHTML = "";
  results.forEach((c, i) => {
    const row = document.createElement("div");
    row.className = "pal-row" + (i === selected ? " active" : "");
    row.dataset.id = c.id;
    row.dataset.index = String(i);
    const logoClass = window.Brands.hasBrandLogo(c.logo, c.label) ? "pal-logo has-brand" : "pal-logo";
    const acct = c.account ? '<div class="pal-account">' + escapeHtml(c.account) + "</div>" : "";
    const orgGlyph = c.is_shared ? ORG_GLYPH : "";
    row.title =
      c.label +
      (c.account ? " · " + c.account : "") +
      (c.is_shared
        ? "\n" +
          (c.shared_by
            ? t("codes.orgBadgeTooltipNamed", { org: c.shared_by })
            : t("codes.orgBadgeTooltip"))
        : "");
    row.innerHTML =
      '<div class="' + logoClass + '">' + window.Brands.brandLogoInner(c.logo, c.label) + "</div>" +
      '<div class="pal-info"><div class="pal-label">' + orgGlyph + escapeHtml(c.label) + "</div>" + acct + "</div>" +
      '<div class="pal-code"><span class="pal-digits" data-code>------</span>' +
      '<span class="pal-secs" data-secs></span></div>' +
      '<div class="pal-progress-track" aria-hidden="true">' +
      '<div class="pal-progress" data-bar></div></div>';
    row.addEventListener("click", () => {
      selected = i;
      renderSelection();
      runAutoType(true);
    });
    wrap.appendChild(row);
  });
  updateRowCodes();
}

function renderSelection() {
  document.querySelectorAll(".pal-row").forEach((r) => {
    r.classList.toggle("active", parseInt(r.dataset.index, 10) === selected);
  });
}

function updateRowCodes() {
  document.querySelectorAll(".pal-row").forEach((row) => {
    const info = codeMap[row.dataset.id];
    const digits = row.querySelector("[data-code]");
    const secs = row.querySelector("[data-secs]");
    const bar = row.querySelector("[data-bar]");
    if (!info || !digits) return;
    const grouped = groupCode(info.code);
    if (digits.textContent !== grouped) digits.textContent = grouped;

    const left = Number(info.seconds_remaining) || 0;
    const period = Number(info.period) > 0 ? Number(info.period) : 30;
    const state = otpUrgency(left);
    digits.classList.toggle("expiring", state === "urgent");
    if (secs) {
      secs.textContent = t("codes.secondsShort", { s: String(left) });
      secs.classList.toggle("warning", state === "warning");
      secs.classList.toggle("urgent", state === "urgent");
      secs.setAttribute("title", t("palette.secondsLeft", { seconds: left }));
    }
    if (bar) {
      const frac = Math.max(0, Math.min(1, left / period));
      bar.style.width = (frac * 100).toFixed(2) + "%";
      bar.classList.toggle("warning", state === "warning");
      bar.classList.toggle("urgent", state === "urgent");
    }
  });
}

function willType() {
  return autotypeEnabled() && target.available;
}

function shortLabel(s) {
  const str = String(s || "").trim();
  return str.length > 32 ? str.slice(0, 31) + "…" : str;
}

function renderFooter() {
  const tgt = $("pal-target");
  const hint = $("pal-hint");
  if (!tgt || !hint) return;
  const typing = willType();
  const name = typing ? shortLabel(target.label) : "";
  if (typing && name) {
    tgt.innerHTML =
      '<svg viewBox="0 0 24 24" class="ic" aria-hidden="true">' +
      '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M7 15h10"/>' +
      "</svg><span class='pal-target-name'></span>";
    tgt.querySelector(".pal-target-name").textContent = t("palette.typesInto", { name: name });
    tgt.classList.remove("hidden");
  } else {
    tgt.textContent = "";
    tgt.classList.add("hidden");
  }
  hint.textContent = typing ? t("palette.hintTypes") : t("palette.hintCopy");
}

async function refreshTarget() {
  try {
    const info = await invoke("autotype_target");
    target = { available: !!(info && info.available), label: (info && info.label) || "" };
  } catch (e) {
    target = { available: false, label: "" };
  }
  renderFooter();
}

function confirmAndHide(msgKey, done) {
  const toast = $("pal-toast");
  const tgt = $("pal-target");
  const hint = $("pal-hint");
  if (toast) {
    toast.innerHTML =
      '<svg viewBox="0 0 24 24" class="ic" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>' +
      "<span></span>";
    toast.querySelector("span").textContent = t(msgKey);
    toast.classList.remove("hidden");
    if (tgt) tgt.classList.add("hidden");
    if (hint) hint.classList.add("hidden");
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (toast) toast.classList.add("hidden");
    if (hint) hint.classList.remove("hidden");
    renderFooter();
    if (done) done();
  }, TOAST_MS);
}

function selectedCred() {
  return results[selected] || null;
}

async function writeClipboard(code) {
  let copied = true;
  try {
    await invoke("clipboard_write_text", { text: code });
  } catch (e) {
    const ta = document.createElement("textarea");
    ta.value = code;
    document.body.appendChild(ta);
    ta.select();
    copied = document.execCommand("copy");
    ta.remove();
  }
  if (copied && clipboardClearEnabled()) scheduleClipboardClear(code);
  return copied;
}

async function copySelected() {
  const c = selectedCred();
  if (!c) return;
  const info = codeMap[c.id];
  if (!info) return;
  if (!(await writeClipboard(info.code))) {
    const hint = $("pal-hint");
    if (hint) hint.textContent = t("errors.clipboard_error");
    return;
  }
  confirmAndHide("palette.copied", hidePalette);
}

async function runAutoType(copy) {
  const c = selectedCred();
  if (!c || !codeMap[c.id]) return;
  await refreshTarget();
  if (!willType()) {
    copySelected();
    return;
  }
  window.Analytics && window.Analytics.track("autotype_used");
  confirmAndHide(copy ? "palette.copiedTyped" : "palette.typed", () => {
    invoke("auto_type", {
      credentialId: c.id,
      pressEnter: autotypeEnter(),
      copy: copy,
    }).catch(() => hidePalette());
  });
}

function forgetCodes() {
  codeMap = {};
  renderResults();
}

function hidePalette() {
  forgetCodes();
  invoke("palette_hide").catch(() => {});
}

function move(delta) {
  if (results.length === 0) return;
  selected = (selected + delta + results.length) % results.length;
  renderSelection();
  const row = document.querySelector('.pal-row[data-index="' + selected + '"]');
  if (row) row.scrollIntoView({ block: "nearest" });
}

function wireKeys() {
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      hidePalette();
      return;
    }
    if (locked) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      move(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      move(-1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      runAutoType(!(e.ctrlKey || e.metaKey));
    }
  });
}

async function doUnlock(e) {
  e.preventDefault();
  $("pal-unlock-error").classList.add("hidden");
  const pw = $("pal-unlock-pw").value;
  if (!pw) return;
  try {
    await invoke("vault_unlock", { masterPassword: pw });
    $("pal-unlock-pw").value = "";
    await refreshStatus();
  } catch (err) {
    $("pal-unlock-error").textContent = te(String(err));
    $("pal-unlock-error").classList.remove("hidden");
  }
}

async function wireFocus() {
  try {
    const w = window.__TAURI__ && window.__TAURI__.window;
    if (w && w.getCurrentWindow) {
      await w.getCurrentWindow().onFocusChanged(({ payload: focused }) => {
        if (!focused) hidePalette();
      });
    }
  } catch (e) {
  }
}

async function wireOpenEvent() {
  try {
    const ev = window.__TAURI__ && window.__TAURI__.event;
    if (!ev || !ev.listen) return;
    await ev.listen("palette-open", () => onPaletteOpen());
    await ev.listen("account-state", async () => {
      if (locked) return;
      codeMap = {};
      await loadData();
      await pollCodes();
    });
    await ev.listen("autotype-done", (e) => {
      const code = e && e.payload && e.payload.code;
      if (code && clipboardClearEnabled()) scheduleClipboardClear(code);
    });
  } catch (e) {
  }
}

async function onPaletteOpen() {
  forgetCodes();
  window.Analytics && window.Analytics.track("hotkey_used");
  applySavedTheme();
  applyLang();
  clearTimeout(toastTimer);
  $("pal-toast").classList.add("hidden");
  $("pal-hint").classList.remove("hidden");
  $("pal-search").value = "";
  syncClearBtn();
  selected = 0;
  await refreshTarget();
  await refreshStatus();
  renderResults();
}

async function init() {
  document.addEventListener("contextmenu", (e) => {
    if (!e.target.closest("input")) e.preventDefault();
  });

  await loadI18n();
  applySavedTheme();
  applyLang();

  const onSearch = () => {
    selected = 0;
    renderResults();
  };
  $("pal-search").addEventListener("input", onSearch);
  wireClearableInput("pal-search", "pal-search-clear", onSearch);
  $("pal-unlock-form").addEventListener("submit", doUnlock);
  wireKeys();
  wireFocus();
  wireOpenEvent();

  await refreshStatus();
}

window.addEventListener("DOMContentLoaded", init);

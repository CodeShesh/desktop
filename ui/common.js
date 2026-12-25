"use strict";

const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);
const $ = (id) => document.getElementById(id);

const I18N = { he: {}, en: {} };
const DEFAULT_LANG = "he";
let LANG = localStorage.getItem("cs_lang") || DEFAULT_LANG;

function t(key, vars) {
  const parts = key.split(".");
  let node = I18N[LANG];
  for (const p of parts) {
    node = node && node[p];
  }
  let str = typeof node === "string" ? node : key;
  if (vars) {
    for (const k in vars) str = str.split("{" + k + "}").join(String(vars[k]));
  }
  return str;
}

function te(code) {
  const msg = I18N[LANG].errors && I18N[LANG].errors[code];
  return msg || t("errors.generic");
}

async function loadI18n() {
  const [he, en] = await Promise.all([
    fetch("i18n/he.json").then((r) => r.json()),
    fetch("i18n/en.json").then((r) => r.json()),
  ]);
  I18N.he = he;
  I18N.en = en;
}

function wireClearableInput(inputId, btnId, onChange) {
  const input = $(inputId);
  const btn = $(btnId);
  if (!input || !btn) return;
  const sync = () => btn.classList.toggle("hidden", input.value.length === 0);
  input.addEventListener("input", sync);
  btn.addEventListener("click", () => {
    if (!input.value) return;
    input.value = "";
    sync();
    input.focus();
    if (onChange) onChange();
  });
  sync();
}

const scrollThumbTimers = new WeakMap();

document.addEventListener(
  "scroll",
  (e) => {
    const area = e.target;
    if (!(area instanceof Element)) return;
    area.classList.add("is-scrolling");
    clearTimeout(scrollThumbTimers.get(area));
    scrollThumbTimers.set(area, setTimeout(() => area.classList.remove("is-scrolling"), 800));
  },
  { capture: true, passive: true }
);

const OTP_WARN_SECONDS = 10;
const OTP_URGENT_SECONDS = 5;

function otpUrgency(secondsLeft) {
  const s = Math.ceil(Math.max(0, secondsLeft));
  if (s <= OTP_URGENT_SECONDS) return "urgent";
  if (s <= OTP_WARN_SECONDS) return "warning";
  return "calm";
}

const CLIPBOARD_CLEAR_MS = 30000;

let clipboardClearTimer = null;
function scheduleClipboardClear(code) {
  clearTimeout(clipboardClearTimer);
  clipboardClearTimer = setTimeout(() => {
    invoke("clipboard_clear_if_matches", { expected: code }).catch(() => {});
  }, CLIPBOARD_CLEAR_MS);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

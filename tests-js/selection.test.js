"use strict";

const crypto = require("crypto");

const { puppeteer, serveUi, findChrome } = require("./ui-harness");
const catalog = require("../ui/i18n/en.json");
const CATALOGS = { en: catalog, he: require("../ui/i18n/he.json") };

const WAIT_MS = 4000;
const PAST_HOLD_TIMER_MS = 400;
const LONG_HOLD_MS = 2000;
const MAX_TAB_STOPS = 30;
const ALL_ACTIONS = ["bulk-copy", "bulk-edit", "bulk-folders", "bulk-phones", "bulk-delete"];
const ACTION_LABELS = [catalog.menu.copyCode, catalog.menu.edit, catalog.codes.bulk.folders, catalog.codes.bulk.phones, catalog.codes.bulk.delete];
const MANY_ACTIONS = ["bulk-folders", "bulk-phones", "bulk-delete"];
const SUBPIXEL = 0.5;
const SMALLEST_WINDOW = { width: 420, height: 640, deviceScaleFactor: 1 };
const LIST_SCROLL_PX = 24;
const WITHOUT_ACCOUNT = { link_status: { linked: false } };
const DELETE_QUESTIONS = [
  { what: "one code on this computer only", codes: ["notes"], question: () => t("credential.deleteConfirm", { label: "Paper Notes" }) },
  { what: "one synced code", codes: ["mail"], question: () => t("credential.deleteConfirmSynced", { label: "Northwind Mail" }) },
  { what: "several codes on this computer only", codes: ["notes", "lamp"], question: () => tCount("codes.bulk.deleteConfirm", 2) },
  { what: "several synced codes", codes: ["github", "mail"], question: () => tCount("codes.bulk.deleteConfirmSynced", 2) },
  { what: "synced codes with one on this computer only", codes: ["notes", "github", "mail"], question: () => tCount("codes.bulk.deleteConfirmMixed", 3) },
  {
    what: "one code on this computer only with an organization code",
    codes: ["notes", "cloud"],
    question: () => tCount("codes.bulk.deleteConfirm", 1) + " " + tCount("codes.bulk.deleteOrgKept", 1),
  },
  {
    what: "one synced code with organization codes",
    codes: ["mail", "cloud", "wiki"],
    question: () => tCount("codes.bulk.deleteConfirmSynced", 1) + " " + tCount("codes.bulk.deleteOrgKept", 2),
  },
  {
    what: "a synced code and one on this computer only with an organization code",
    codes: ["lamp", "mail", "cloud"],
    question: () => tCount("codes.bulk.deleteConfirmMixed", 2) + " " + tCount("codes.bulk.deleteOrgKept", 1),
  },
];
const CROWDED_CODE = {
  account: "dana.operations.and.infrastructure@accounts.example.com",
  shared_by: "Northwind International Trading Partners",
};

const failures = [];
let passed = 0;
function check(ok, label, detail) {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : "  " + JSON.stringify(detail)}`);
  if (ok) passed++;
  else failures.push(label);
}

function demoVault() {
  const credential = (id, label, extra) => ({
    id, label, account: "dana@example.com", server_id: "server-" + id, folder_ids: [], collection_ids: [],
    is_shared: false, logo: "generic", period: 30, digits: 6, algorithm: "SHA1", rejected: [], ...extra,
  });
  const organization = { is_shared: true, shared_by: "Acme" };
  const unsaved = { rejected: [{ group: "identity", code: "network_error" }] };
  const credentials = [
    credential("github", "GitHub"),
    credential("mail", "Northwind Mail"),
    credential("notes", "Paper Notes", { server_id: null }),
    credential("lamp", "Lamp Store", { server_id: null }),
    credential("cloud", "Atlas Cloud", organization),
    credential("bank", "Harbor Bank", unsaved),
    credential("wiki", "Team Wiki", { ...organization, ...unsaved }),
  ];
  const digits = new Set();
  while (digits.size < credentials.length * 2) digits.add(String(crypto.randomInt(100000, 1000000)));
  const values = [...digits];
  return {
    credentials,
    codes: credentials.map((c, i) => ({ id: c.id, code: values[i * 2], next_code: values[i * 2 + 1] })),
  };
}

function stubApp(vault, options) {
  localStorage.setItem("cs_lang", options.lang);
  window.__calls = [];
  window.__fallbackCopies = [];
  window.__fallbackCopyWorks = false;
  window.__contextMenus = [];
  window.__presses = [];
  window.__listeners = {};
  window.__refusals = {};
  document.execCommand = (command) => {
    window.__fallbackCopies.push({ command, text: document.activeElement.value });
    return window.__fallbackCopyWorks;
  };
  window.addEventListener("contextmenu", (e) => window.__contextMenus.push(e.pointerType), true);
  window.addEventListener("pointerdown", (e) => window.__presses.push(e.pointerType), true);
  window.__answers = {
    vault_status: { exists: true, unlocked: true, portable: false, data_dir: "" },
    install_id: "demo-install-id",
    policy_status: { locked: false, managed: false, update_required: false, codes_locked: false },
    autolock_get: { minutes: 0 },
    codes_now: vault.codes,
    list_data: {
      credentials: vault.credentials,
      folders: [{ id: "work", name: "Work" }],
      collections: [],
      organization_name: "Acme",
    },
    link_status: {
      linked: true, email: "dana@example.com", language: null, server_url: "https://account.example.test",
      last_sync_at: Math.floor(Date.now() / 1000), needs_reauth: false,
    },
    sync_now: { pulled: 0, pushed: 0, deleted: 0, errors: [] },
    analytics_carry_over: true,
    analytics_enabled: false,
    app_runtime_info: { app_version: "0.0.0", os_version: "Windows" },
    autostart_status: { supported: true, enabled: false },
    phones_list: [
      { id: "phone-on", phone_e164: "+12025550101", is_disabled: false, is_primary: true, is_verified: true, totp_credential_ids: "" },
      { id: "phone-off", phone_e164: "+12025550102", is_disabled: true, is_primary: false, is_verified: true, totp_credential_ids: "" },
    ],
    ...options.answers,
  };
  window.__removeFromVault = (id) => {
    const data = window.__answers.list_data;
    window.__answers.list_data = { ...data, credentials: data.credentials.filter((c) => c.id !== id) };
  };
  window.__TAURI__ = {
    core: {
      invoke: async (cmd, args) => {
        window.__calls.push({ cmd, args });
        if (window.__refusals[cmd]) throw window.__refusals[cmd];
        if (cmd === "credential_delete") window.__removeFromVault(args.id);
        return cmd in window.__answers ? structuredClone(window.__answers[cmd]) : null;
      },
    },
    window: {},
    event: {
      listen: async (name, handler) => {
        window.__listeners[name] = handler;
        return () => {};
      },
    },
  };
}

function row(id) {
  return `#codes-list .code-card[data-id="${id}"]`;
}

function until(page, predicate, ...args) {
  return page.waitForFunction(predicate, { timeout: WAIT_MS }, ...args);
}

function settles(page, predicate, ...args) {
  return until(page, predicate, ...args).then(() => true, () => false);
}

function callsOf(page, cmd) {
  return page.evaluate((c) => window.__calls.filter((x) => x.cmd === c).map((x) => x.args), cmd);
}

function keepPressedFor(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function centerOf(page, selector) {
  await page.$eval(selector, (el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const point = await until(page, (sel) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    const box = el.getBoundingClientRect();
    const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const previous = window.__lastCenter;
    window.__lastCenter = { sel, ...center };
    const still = previous && previous.sel === sel && previous.x === center.x && previous.y === center.y;
    return still && el.contains(document.elementFromPoint(center.x, center.y)) ? center : false;
  }, selector);
  return point.jsonValue();
}

function topOf(page, id) {
  return page.$eval(row(id), (el) => el.getBoundingClientRect().top);
}

async function rightClickWhereItIs(page, id) {
  const { x, y } = await page.$eval(row(id), (el) => {
    const box = el.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  });
  await page.mouse.click(x, y, { button: "right" });
}

function stayed(before, after) {
  return Math.abs(after - before) <= SUBPIXEL;
}

async function click(page, selector, options) {
  const { x, y } = await centerOf(page, selector);
  await page.mouse.click(x, y, options);
}

function rightClick(page, id) {
  return click(page, row(id), { button: "right" });
}

async function hold(page, id, ms, button) {
  const { x, y } = await centerOf(page, row(id));
  await page.mouse.move(x, y);
  await page.mouse.down({ button });
  await keepPressedFor(ms);
  const beforeRelease = await screen(page);
  await page.mouse.up({ button });
  return beforeRelease;
}

async function touchHold(page, id, ms) {
  const { x, y } = await centerOf(page, row(id));
  const pressesBefore = await page.evaluate(() => window.__presses.length);
  const session = await page.createCDPSession();
  const released = session.send("Input.synthesizeTapGesture", { x, y, duration: ms * 2, gestureSourceType: "touch" });
  await until(page, (n) => window.__presses.length > n, pressesBefore);
  await keepPressedFor(ms);
  const beforeMenuEvent = await screen(page);
  await page.evaluate((clientX, clientY) => {
    document.elementFromPoint(clientX, clientY).dispatchEvent(new PointerEvent("contextmenu", {
      bubbles: true, cancelable: true, pointerType: "touch", clientX, clientY,
    }));
  }, x, y);
  await released;
  await session.detach();
  return beforeMenuEvent;
}
async function pressWithControl(page, key) {
  await page.keyboard.down("Control");
  await page.keyboard.press(key);
  await page.keyboard.up("Control");
}

function screen(page) {
  return page.evaluate(() => {
    const shown = (el) => !!el && el.checkVisibility({ visibilityProperty: true });
    const byId = (id) => document.getElementById(id);
    const actions = [...document.querySelectorAll("#bulk-bar button")].filter(shown);
    const { selectMode, selectedIds } = window.__csInternals.getState();
    return {
      selecting: selectMode,
      ids: [...selectedIds].sort(),
      rows: [...document.querySelectorAll("#codes-list .code-card.selected")].map((c) => c.dataset.id).sort(),
      bar: shown(byId("bulk-bar")),
      tabBar: shown(byId("bottom-nav")),
      addButton: shown(byId("fab-add")),
      menu: shown(byId("ctx-menu")),
      actions: actions.map((b) => b.id),
      disabled: actions.filter((b) => b.disabled).map((b) => b.id),
      labels: actions.map((b) => b.textContent.trim()),
      sheet: shown(byId("bulk-sheet")),
      confirm: shown(byId("confirm-modal")),
      confirmText: byId("confirm-text").textContent,
      notes: ["select-note-rejected", "select-note-org"].filter((id) => shown(byId(id))),
      count: byId("bulk-count-label").textContent,
      focusedRow: document.activeElement.dataset.id || null,
    };
  });
}

function same(a, b) {
  return [...a].sort().join(",") === [...b].sort().join(",");
}

function hasSelected(state, ...ids) {
  return state.selecting && state.bar && same(state.ids, ids) && same(state.rows, ids);
}

function hasStoppedSelecting(state) {
  return !state.selecting && !state.bar && state.ids.length === 0 && state.rows.length === 0 && state.addButton;
}

function hasLeft(state) {
  return hasStoppedSelecting(state) && state.tabBar;
}

function offers(state, actions) {
  return state.actions.join(",") === actions.join(",");
}

function phonesLoaded(page) {
  return until(page, () => window.__csInternals.getState().bulkPhones.length > 0);
}

function showsToast(page, key, count) {
  return settles(page, (k, n) => {
    const toast = document.getElementById("toast");
    const expected = k.startsWith("errors.") ? te(k.slice("errors.".length)) : n === null ? t(k) : tCount(k, n);
    return toast.classList.contains("show") && toast.textContent === expected;
  }, key, count ?? null);
}

function sheetContent(page) {
  return page.evaluate(() => ({
    screen: window.currentScreen,
    hidden: document.getElementById("bulk-sheet").classList.contains("hidden"),
    rows: document.getElementById("bulk-sheet-body").childElementCount,
  }));
}

function searchField(page) {
  return page.evaluate(() => {
    const field = document.getElementById("search-input");
    return { text: field.value, focused: document.activeElement === field };
  });
}

async function syncWithout(page, id) {
  await page.evaluate((gone) => {
    window.__removeFromVault(gone);
    window.__listeners["tray-action"]({ payload: "sync" });
  }, id);
  await until(page, (sel) => !document.querySelector(sel) && !window.__csInternals.getState().syncing, row(id));
}

function rings(page) {
  return page.evaluate(() => [...document.querySelectorAll("#codes-list .code-ring")].map((ring) => ({
    seconds: ring.querySelector("[data-secs]").textContent,
    role: ring.getAttribute("role"),
    hidden: ring.hasAttribute("aria-hidden"),
    label: ring.getAttribute("aria-label"),
  })));
}

function readsItsSeconds(ring) {
  return ring.seconds !== "" && ring.role === "img" && !ring.hidden &&
    ring.label === catalog.palette.secondsLeft.replace("{seconds}", ring.seconds);
}

async function crowdedRow({ page }) {
  await rightClick(page, "wiki");
  const state = await screen(page);
  const layout = await page.evaluate(async (sel, slack) => {
    await document.fonts.ready;
    const card = document.querySelector(sel);
    const info = card.querySelector(".code-info").getBoundingClientRect();
    const value = card.querySelector(".code-value").getBoundingClientRect();
    const sub = card.querySelector(".code-sub");
    const parts = [sub, ...sub.querySelectorAll("*")].map((el) => ({
      name: el.getAttribute("class") || el.tagName, box: el.getBoundingClientRect(),
    }));
    const outside = parts.filter(({ box }) =>
      box.left < info.left - slack || box.right > info.right + slack ||
      box.top < info.top - slack || box.bottom > info.bottom + slack);
    const overDigits = parts.filter(({ box }) =>
      box.left < value.right - slack && box.right > value.left + slack &&
      box.top < value.bottom - slack && box.bottom > value.top + slack);
    const widthOf = (part) => Math.round(sub.querySelector(part).getBoundingClientRect().width);
    return {
      lang: document.documentElement.lang,
      info: [info.left, info.right].map(Math.round),
      value: [value.left, value.right].map(Math.round),
      outside: outside.map(({ name, box }) => [name, Math.round(box.left), Math.round(box.right)]),
      overDigits: overDigits.map(({ name }) => name),
      widths: { account: widthOf(".code-account"), org: widthOf(".code-org"), rejected: widthOf(".code-rejected") },
    };
  }, row("wiki"), SUBPIXEL);
  const tagsShow = hasSelected(state, "wiki") && layout.widths.org > 0 && layout.widths.rejected > 0;
  check(tagsShow && layout.outside.length === 0, `both tags and the account stay inside the text column (${layout.lang})`, layout);
  check(tagsShow && layout.overDigits.length === 0, `no tag covers the digits (${layout.lang})`, layout);
  const marker = await readMarker(page, "wiki");
  check(readsWhole(marker), `the sync error marker reads whole beside the organization tag (${layout.lang})`, marker);
}

function readMarker(page, id) {
  return page.evaluate(async (sel, slack) => {
    await document.fonts.ready;
    const card = document.querySelector(sel);
    const info = card.querySelector(".code-info").getBoundingClientRect();
    const tag = card.querySelector(".code-rejected");
    const text = tag.querySelector("span");
    const box = tag.getBoundingClientRect();
    return {
      lang: document.documentElement.lang,
      text: text.textContent,
      inCatalog: t("credential.rejectedBadge"),
      shown: text.checkVisibility({ visibilityProperty: true }) && text.getBoundingClientRect().width > 0,
      cut: text.scrollWidth > text.clientWidth,
      inside: box.left >= info.left - slack && box.right <= info.right + slack,
    };
  }, row(id), SUBPIXEL);
}

function readsWhole(marker) {
  return marker.text !== "" && marker.text === marker.inCatalog && marker.shown && !marker.cut && marker.inside;
}

async function markerAlone({ page }) {
  const marker = await readMarker(page, "bank");
  check(readsWhole(marker), `the sync error marker reads whole on a code without an account (${marker.lang})`, marker);
}

function sentencesOf(text) {
  return (text || "").split(/(?<=[.?])\s+/);
}

function allEqual(values) {
  return values.every((value) => value !== "" && value === values[0]);
}

function checkDeleteQuestionTexts() {
  for (const [lang, { credential, codes }] of Object.entries(CATALOGS)) {
    const oneLocal = [credential.deleteConfirm, codes.bulk.deleteConfirmOne].map(sentencesOf);
    const oneSynced = [credential.deleteConfirmSynced, codes.bulk.deleteConfirmSyncedOne].map(sentencesOf);
    const severalLocal = sentencesOf(codes.bulk.deleteConfirm);
    const severalSynced = sentencesOf(codes.bulk.deleteConfirmSynced);
    const severalMixed = sentencesOf(codes.bulk.deleteConfirmMixed);
    const second = (parts) => parts[1];
    const last = (parts) => parts[parts.length - 1];
    const every = [...oneLocal, ...oneSynced, severalLocal, severalSynced, severalMixed];
    const shape = every.map((parts) => parts.length);
    check(shape.join() === "3,3,3,3,3,3,4", `${lang}: each delete question is a question, the warning and what can be restored`, shape);
    check(every.every((parts) => parts[0].endsWith("?")), `${lang}: each delete question opens with the question`, shape);
    check(
      allEqual([...oneLocal, ...oneSynced].map(second)),
      `${lang}: the four questions about one code carry the same warning that the service still asks for a code`,
      [...oneLocal, ...oneSynced].map(second)
    );
    check(
      allEqual([severalLocal, severalSynced, severalMixed].map(second)),
      `${lang}: the three questions about several codes carry the same warning`,
      [severalLocal, severalSynced, severalMixed].map(second)
    );
    check(
      allEqual([severalSynced, severalMixed].map((parts) => parts.slice(0, 3).join(" "))) && !codes.bulk.deleteConfirmMixedOne,
      `${lang}: the question about synced and other codes together is the synced one plus one sentence, and has no form for one code`,
      severalMixed
    );
    check(
      allEqual([...oneLocal, severalLocal].map(last)),
      `${lang}: the questions about codes on this computer only end with the same sentence`,
      [...oneLocal, severalLocal].map(last)
    );
    check(
      allEqual(oneSynced.map(last)) && last(oneSynced[0]) !== last(oneLocal[0]),
      `${lang}: the two questions about one synced code end with the same sentence about the trash`,
      oneSynced.map(last)
    );
  }
}

const pageErrors = [];

async function openApp(browser, port, options) {
  const vault = demoVault();
  for (const c of vault.credentials) Object.assign(c, (options.changedCodes || {})[c.id]);
  for (const code of vault.codes) {
    if (!(options.eightDigits || []).includes(code.id)) continue;
    code.code += code.code.slice(0, 2);
    code.next_code += code.next_code.slice(0, 2);
  }
  const page = await browser.newPage();
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.setViewport({ width: 420, height: 680, deviceScaleFactor: 1, hasTouch: !!options.touch });
  await page.evaluateOnNewDocument(stubApp, vault, { answers: options.answers || {}, lang: options.lang || "en" });
  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: "networkidle0" });
  await until(page, (rows) =>
    !!window.__csInternals &&
    !window.__csInternals.getState().syncing &&
    document.querySelectorAll("#codes-list .code-card").length === rows, vault.credentials.length);
  const codeOf = (id) => vault.codes.find((c) => c.id === id).code;
  return { page, codeOf, codes: vault.codes };
}

const scenarios = [
  {
    name: "right click",
    run: async ({ page }) => {
      const before = await screen(page);
      check(before.tabBar && before.addButton && !before.bar, "the tab bar and the add button show before selecting", before);

      await rightClick(page, "mail");
      const one = await screen(page);
      check(hasSelected(one, "mail"), "a right click selects that code and shows the action bar", one);
      check(!one.tabBar && !one.addButton, "selecting hides the tab bar and the add button", one);
      check(!one.menu, "a right click opens no menu", one);

      await phonesLoaded(page);
      const full = await screen(page);
      check(offers(full, ALL_ACTIONS) && full.disabled.length === 0, "one code offers the five actions, all enabled", full);
      check(
        full.labels.join("|") === ACTION_LABELS.join("|"),
        "the five actions carry their catalog names",
        { shown: full.labels, expected: ACTION_LABELS }
      );

      await rightClick(page, "github");
      const two = await screen(page);
      check(hasSelected(two, "mail", "github") && !two.menu, "a right click on a second code adds it", two);
      check(offers(two, MANY_ACTIONS) && two.disabled.length === 0, "two codes leave Folders, Phones, Delete", two);

      await rightClick(page, "mail");
      const removed = await screen(page);
      check(hasSelected(removed, "github"), "a right click on a selected code removes it", removed);
      check(offers(removed, ALL_ACTIONS), "back to one code, the five actions return", removed);
    },
  },
  {
    name: "context-menu key",
    run: async ({ page }) => {
      await page.focus(row("mail"));
      await page.keyboard.press("ContextMenu");
      const raised = await page.evaluate(() => window.__contextMenus.length);
      const state = await screen(page);
      check(raised === 1 && hasSelected(state, "mail"), "the context-menu key selects the focused code", { raised, state });
      check(!state.menu && !state.tabBar && !state.addButton, "the context-menu key opens no menu and hides the tab bar and the add button", state);
      check(state.focusedRow === "mail", "focus stays on that row", state);

      let reached = false;
      for (let i = 0; i < MAX_TAB_STOPS && !reached; i++) {
        await page.keyboard.press("Tab");
        reached = await page.evaluate(() => !!document.activeElement.closest("#bulk-bar"));
      }
      check(reached, "Tab reaches the action bar from that row", await page.evaluate(() => document.activeElement.outerHTML.slice(0, 120)));

      await page.focus(row("github"));
      await page.keyboard.press("ContextMenu");
      const added = await screen(page);
      check(hasSelected(added, "mail", "github") && added.focusedRow === "github", "the key while selecting adds the focused code and keeps focus", added);
    },
  },
  {
    name: "held right click",
    run: async ({ page, holdMs }) => {
      await hold(page, "mail", holdMs, "right");
      const entered = await screen(page);
      check(hasSelected(entered, "mail"), "a held right click selects once", entered);
      await hold(page, "github", holdMs, "right");
      const added = await screen(page);
      check(hasSelected(added, "mail", "github"), "a held right click selects once while already selecting", added);
      const raised = await page.evaluate(() => window.__contextMenus.length);
      check(raised === 2, "each held right click raised one context-menu event", raised);
    },
  },
  {
    name: "touch hold",
    touch: true,
    run: async ({ page, holdMs }) => {
      const pressed = await touchHold(page, "mail", holdMs);
      const entered = await screen(page);
      check(!pressed.selecting, "a touch press alone starts no timer of the app", pressed);
      check(hasSelected(entered, "mail") && !entered.menu, "a touch hold selects once", entered);
      const pressedAgain = await touchHold(page, "github", holdMs);
      const added = await screen(page);
      check(
        hasSelected(pressedAgain, "mail") && hasSelected(added, "mail", "github"),
        "a touch hold selects once while already selecting",
        { pressedAgain, added }
      );
      const events = await page.evaluate(() => ({ presses: window.__presses, menus: window.__contextMenus }));
      check(
        same(events.presses, ["touch", "touch"]) && same(events.menus, ["touch", "touch"]),
        "each touch hold was one touch press and one context-menu event",
        events
      );
    },
  },
  {
    name: "held primary button",
    run: async ({ page, holdMs }) => {
      const held = await hold(page, "mail", holdMs, "left");
      check(hasSelected(held, "mail"), "holding the primary button enters selection with that code", held);
      const released = await screen(page);
      check(hasSelected(released, "mail"), "the release after a hold leaves the code selected", released);

      await click(page, row("github"));
      const quick = await screen(page);
      check(hasSelected(quick, "mail", "github"), "a quick click on another row right after the hold is not swallowed", quick);

      const twoSeconds = await hold(page, "notes", LONG_HOLD_MS, "left");
      check(hasSelected(twoSeconds, "mail", "github", "notes"), "holding for two seconds while selecting toggles the row", twoSeconds);
      const afterTwoSeconds = await screen(page);
      check(hasSelected(afterTwoSeconds, "mail", "github", "notes"), "the release after two seconds does not toggle it back", afterTwoSeconds);

      await hold(page, "notes", LONG_HOLD_MS, "left");
      const off = await screen(page);
      check(hasSelected(off, "mail", "github"), "the same hold on a selected row removes it once", off);
      check((await callsOf(page, "clipboard_write_text")).length === 0, "no hold copied a code", null);
    },
  },
  {
    name: "copy through the app",
    run: async ({ page, codeOf }) => {
      await rightClick(page, "mail");
      await click(page, "#bulk-copy");
      const copied = await showsToast(page, "codes.copiedClear");
      const state = await screen(page);
      const written = await callsOf(page, "clipboard_write_text");
      const fallback = await page.evaluate(() => window.__fallbackCopies);
      check(written.length === 1 && written[0].text === codeOf("mail") && fallback.length === 0, "Copy hands the selected code to the app", { written, fallback });
      check(copied && hasLeft(state), "Copy leaves selection when the app copied", { copied, state });
    },
  },
  {
    name: "copy through the fallback",
    run: async ({ page, codeOf }) => {
      await page.evaluate(() => {
        window.__refusals.clipboard_write_text = "clipboard_error";
        window.__fallbackCopyWorks = true;
      });
      await rightClick(page, "mail");
      await click(page, "#bulk-copy");
      const copied = await showsToast(page, "codes.copiedClear");
      const state = await screen(page);
      const fallback = await page.evaluate(() => window.__fallbackCopies);
      check(
        fallback.length === 1 && fallback[0].command === "copy" && fallback[0].text === codeOf("mail"),
        "a refused app copy goes to the fallback with the same code",
        fallback
      );
      check(copied && hasLeft(state), "Copy leaves selection when only the fallback copied", { copied, state });
    },
  },
  {
    name: "copy that fails",
    run: async ({ page }) => {
      await page.evaluate(() => { window.__refusals.clipboard_write_text = "clipboard_error"; });
      await rightClick(page, "mail");
      await click(page, "#bulk-copy");
      const told = await showsToast(page, "errors.clipboard_error");
      const state = await screen(page);
      const fallback = await page.evaluate(() => window.__fallbackCopies.length);
      check(told && fallback === 1, "a copy that failed both ways shows the error", { told, fallback });
      check(hasSelected(state, "mail"), "a copy that failed both ways stays in selection", state);
    },
  },
  {
    name: "copy before the digits",
    answers: { codes_now: [] },
    run: async ({ page, codes }) => {
      await rightClick(page, "mail");
      const waiting = await screen(page);
      check(waiting.actions.includes("bulk-copy") && same(waiting.disabled, ["bulk-copy"]), "Copy is disabled until the digits arrive", waiting);
      await page.evaluate((list) => { window.__answers.codes_now = list; }, codes);
      const enabled = await settles(page, () => !document.getElementById("bulk-copy").disabled);
      check(enabled && hasSelected(await screen(page), "mail"), "Copy is enabled once the digits arrive", enabled);
    },
  },
  {
    name: "edit",
    run: async ({ page }) => {
      await rightClick(page, "mail");
      await click(page, "#bulk-edit");
      const form = await page.evaluate(() => ({
        open: document.getElementById("screen-edit").classList.contains("active"),
        id: window.__csInternals.getState().editingId,
        label: document.getElementById("f-label").value,
      }));
      check(form.open && form.id === "mail" && form.label === "Northwind Mail", "Edit opens the form of the selected code", form);
      const state = await screen(page);
      check(!state.selecting && state.ids.length === 0 && !state.bar, "Edit leaves selection", state);
      await click(page, "#edit-back");
      const back = await screen(page);
      check(hasLeft(back), "going back shows the codes with the tab bar and nothing selected", back);
    },
  },
  {
    name: "leaving",
    run: async ({ page }) => {
      await rightClick(page, "mail");
      await click(page, "#select-done");
      const done = await screen(page);
      check(hasLeft(done), "Done leaves selection and the tab bar returns", done);
      await rightClick(page, "mail");
      const again = await screen(page);
      check(hasSelected(again, "mail") && !again.tabBar, "selection can be entered again after Done", again);
      await page.keyboard.press("Escape");
      const escaped = await screen(page);
      check(hasLeft(escaped), "Escape leaves selection and the tab bar returns", escaped);
    },
  },
  {
    name: "nothing selected",
    run: async ({ page }) => {
      await click(page, "#btn-select-toggle");
      await phonesLoaded(page);
      const empty = await screen(page);
      check(hasSelected(empty), "the header button enters selection with nothing selected", empty);
      check(
        offers(empty, MANY_ACTIONS) && same(empty.disabled, MANY_ACTIONS),
        "with nothing selected Folders, Phones, Delete are disabled and Copy and Edit are absent",
        empty
      );
      await click(page, row("mail"));
      const one = await screen(page);
      check(hasSelected(one, "mail") && one.disabled.length === 0, "a click on a row selects it and enables the actions", one);
      await rightClick(page, "mail");
      const none = await screen(page);
      check(hasSelected(none) && same(none.disabled, MANY_ACTIONS), "removing the last code disables the actions again", none);
      await page.keyboard.press("Delete");
      const key = await screen(page);
      check(!key.confirm && hasSelected(key), "Delete with nothing selected asks nothing", key);
    },
  },
  {
    name: "keys",
    run: async ({ page }) => {
      await rightClick(page, "mail");
      await phonesLoaded(page);
      await click(page, "#bulk-folders");
      await pressWithControl(page, "a");
      const overFolders = await screen(page);
      check(overFolders.sheet && same(overFolders.ids, ["mail"]), "Ctrl+A does nothing while the folders sheet is open", overFolders);
      await page.keyboard.press("Delete");
      const deleteOverFolders = await screen(page);
      check(deleteOverFolders.sheet && !deleteOverFolders.confirm, "Delete does nothing while the folders sheet is open", deleteOverFolders);
      await page.keyboard.press("Escape");
      const closed = await screen(page);
      check(!closed.sheet && hasSelected(closed, "mail"), "Escape closes the sheet and keeps the selection", closed);

      await click(page, "#bulk-phones");
      await pressWithControl(page, "a");
      await page.keyboard.press("Delete");
      const overPhones = await screen(page);
      check(
        overPhones.sheet && !overPhones.confirm && same(overPhones.ids, ["mail"]),
        "Ctrl+A and Delete do nothing while the phones sheet is open",
        overPhones
      );
      await click(page, "#bulk-sheet-cancel");

      await pressWithControl(page, "a");
      const all = await screen(page);
      check(hasSelected(all, "github", "mail", "notes", "lamp", "cloud", "bank", "wiki"), "Ctrl+A selects every code", all);

      await page.keyboard.press("Escape");
      await rightClick(page, "github");
      await rightClick(page, "mail");
      await page.keyboard.press("Delete");
      const asked = await screen(page);
      const question = await page.evaluate(() => tCount("codes.bulk.deleteConfirmSynced", 2));
      check(asked.confirm && asked.confirmText === question, "Delete asks before removing the selected codes", asked);
      await page.keyboard.press("Escape");
      const dismissed = await screen(page);
      check(!dismissed.confirm && hasSelected(dismissed, "github", "mail"), "Escape closes the question and keeps the selection", dismissed);
      check((await callsOf(page, "credentials_bulk_delete")).length === 0, "no code was deleted without an answer", null);
    },
  },
  {
    name: "phones without an account",
    answers: { link_status: { linked: false } },
    run: async ({ page }) => {
      await rightClick(page, "mail");
      const state = await screen(page);
      check(
        hasSelected(state, "mail") && offers(state, ["bulk-copy", "bulk-edit", "bulk-folders", "bulk-delete"]),
        "Phones is absent without an account",
        state
      );
    },
  },
  {
    name: "phones with every number disabled",
    answers: {
      phones_list: [{ id: "phone-off", phone_e164: "+12025550102", is_disabled: true, is_primary: true, is_verified: true, totp_credential_ids: "" }],
    },
    run: async ({ page }) => {
      const loadedBefore = (await callsOf(page, "phones_list")).length;
      await rightClick(page, "mail");
      await until(page, (n) => window.__calls.filter((x) => x.cmd === "phones_list").length > n, loadedBefore);
      const state = await screen(page);
      check(
        hasSelected(state, "mail") && offers(state, ["bulk-copy", "bulk-edit", "bulk-folders", "bulk-delete"]),
        "Phones is absent when every number is disabled",
        state
      );
    },
  },
  {
    name: "phones for codes on this computer only",
    run: async ({ page }) => {
      await rightClick(page, "notes");
      await phonesLoaded(page);
      const one = await screen(page);
      check(hasSelected(one, "notes") && !one.actions.includes("bulk-phones"), "Phones is absent for a code that exists only on this computer", one);
      await rightClick(page, "lamp");
      const two = await screen(page);
      check(hasSelected(two, "notes", "lamp") && !two.actions.includes("bulk-phones"), "Phones is absent when every selected code exists only on this computer", two);
      await rightClick(page, "mail");
      const mixed = await screen(page);
      check(hasSelected(mixed, "notes", "lamp", "mail") && mixed.actions.includes("bulk-phones"), "Phones returns once a synced code is selected too", mixed);
    },
  },
  {
    name: "copy of a hidden code",
    run: async ({ page, codeOf }) => {
      await rightClick(page, "mail");
      await page.type("#search-input", "GitHub");
      const hidden = await page.$(row("mail"));
      const state = await screen(page);
      check(hidden === null && state.selecting && same(state.ids, ["mail"]), "a search that hides the selected code keeps it selected", state);
      await click(page, "#bulk-copy");
      const copied = await showsToast(page, "codes.copiedClear");
      const written = await callsOf(page, "clipboard_write_text");
      check(copied && written.length === 1 && written[0].text === codeOf("mail"), "a selected code hidden by a search can be copied", written);
      check(hasLeft(await screen(page)), "copying the hidden code leaves selection", await screen(page));
    },
  },
  {
    name: "edit of a hidden code",
    run: async ({ page }) => {
      await rightClick(page, "mail");
      await page.type("#search-input", "GitHub");
      await click(page, "#bulk-edit");
      const form = await page.evaluate(() => ({
        open: document.getElementById("screen-edit").classList.contains("active"),
        label: document.getElementById("f-label").value,
      }));
      check(form.open && form.label === "Northwind Mail", "a selected code hidden by a search can be edited", form);
    },
  },
  {
    name: "delete of one code",
    run: async ({ page }) => {
      await rightClick(page, "mail");
      await click(page, "#bulk-delete");
      const asked = await screen(page);
      check(asked.confirm && asked.confirmText.includes("Northwind Mail"), "the confirmation names the code", asked);
      await click(page, "#confirm-no");
      const cancelled = await screen(page);
      const untouched = await callsOf(page, "credential_delete");
      check(!cancelled.confirm && hasSelected(cancelled, "mail") && untouched.length === 0, "a cancel keeps the selection and deletes nothing", { cancelled, untouched });

      await page.evaluate(() => { window.__refusals.credential_delete = "network_error"; });
      await click(page, "#bulk-delete");
      await click(page, "#confirm-yes");
      const told = await showsToast(page, "errors.network_error");
      const failed = await screen(page);
      check(told && hasSelected(failed, "mail"), "a failed delete shows the error and keeps the selection", { told, failed });

      await page.evaluate(() => { delete window.__refusals.credential_delete; });
      await page.focus(row("mail"));
      await page.keyboard.press("Delete");
      const byKey = await screen(page);
      check(byKey.confirm && byKey.confirmText.includes("Northwind Mail"), "the Delete key asks the same question", byKey);
      await click(page, "#confirm-yes");
      const confirmed = await showsToast(page, "codes.bulk.deleteDone", 1);
      const deleted = await screen(page);
      const calls = await callsOf(page, "credential_delete");
      check(calls.length === 2 && calls.every((c) => c.id === "mail"), "only the selected code is deleted", calls);
      check(confirmed && hasLeft(deleted) && (await page.$(row("mail"))) === null, "a delete ends the selection with the toast", { confirmed, deleted });
    },
  },
  {
    name: "delete questions",
    run: async ({ page }) => {
      for (const { what, codes, question } of DELETE_QUESTIONS) {
        for (const id of codes) await rightClick(page, id);
        await page.keyboard.press("Delete");
        const asked = await screen(page);
        const expected = await page.evaluate(question);
        check(
          hasSelected(asked, ...codes) && asked.confirm && expected !== "" && asked.confirmText === expected,
          `Delete on ${what} asks its own question`,
          { asked, expected }
        );
        await page.keyboard.press("Escape");
        await page.keyboard.press("Escape");
        const left = await screen(page);
        if (!hasLeft(left)) throw new Error(`selection did not end after ${what}`);
      }

      await rightClick(page, "cloud");
      await rightClick(page, "wiki");
      await page.keyboard.press("Delete");
      const told = await showsToast(page, "codes.bulk.deleteOrgOnly", 2);
      const state = await screen(page);
      const calls = [...(await callsOf(page, "credential_delete")), ...(await callsOf(page, "credentials_bulk_delete"))];
      check(
        told && !state.confirm && hasSelected(state, "cloud", "wiki") && calls.length === 0,
        "Delete on organization codes alone explains and asks nothing",
        { told, state, calls }
      );
    },
  },
  {
    name: "delete of an organization code",
    run: async ({ page }) => {
      await rightClick(page, "cloud");
      await click(page, "#bulk-delete");
      const told = await showsToast(page, "codes.bulk.deleteOrgOnlyOne");
      const state = await screen(page);
      const calls = [...(await callsOf(page, "credential_delete")), ...(await callsOf(page, "credentials_bulk_delete"))];
      check(told && !state.confirm, "deleting an organization code shows the explanation", { told, state });
      check(hasSelected(state, "cloud") && calls.length === 0, "an organization code stays selected and nothing is deleted", { state, calls });
    },
  },
  {
    name: "sync removes a selected code",
    run: async ({ page }) => {
      await rightClick(page, "mail");
      await rightClick(page, "github");
      await syncWithout(page, "mail");
      const one = await screen(page);
      const count = await page.evaluate(() => tCount("codes.bulk.selected", 1));
      check(hasSelected(one, "github") && one.count === count, "a selected code that a sync removes leaves the selection", one);
      check(offers(one, ALL_ACTIONS), "the bar then offers the actions of the one code left", one);
      await syncWithout(page, "github");
      const none = await screen(page);
      check(hasSelected(none) && same(none.disabled, MANY_ACTIONS), "when a sync removes the last selected code the actions are disabled", none);
    },
  },
  {
    name: "notes",
    run: async ({ page }) => {
      const noteTexts = () => page.evaluate(() => ({
        rejected: document.getElementById("select-note-rejected-text").textContent,
        org: document.getElementById("select-note-org-text").textContent,
        aboveBar:
          document.getElementById("select-notes").getBoundingClientRect().bottom <=
          document.getElementById("bulk-bar").getBoundingClientRect().top,
        expectedRejected: t("credential.rejectedGroup.identity", { reason: te("network_error") }),
        expectedOrg: t("codes.orgBadgeTooltipNamed", { org: "Acme" }),
      }));
      const only = async (id) => {
        await rightClick(page, id);
        const state = await screen(page);
        const texts = await noteTexts();
        await page.keyboard.press("Escape");
        return { state, texts };
      };

      const plain = await only("mail");
      check(hasSelected(plain.state, "mail") && plain.state.notes.length === 0, "an ordinary code shows no note", plain);
      const unsaved = await only("bank");
      check(
        same(unsaved.state.notes, ["select-note-rejected"]) && unsaved.texts.rejected === unsaved.texts.expectedRejected && unsaved.texts.aboveBar,
        "a code with a sync error shows its explanation above the bar",
        unsaved
      );
      const organization = await only("cloud");
      check(
        same(organization.state.notes, ["select-note-org"]) && organization.texts.org === organization.texts.expectedOrg && organization.texts.aboveBar,
        "an organization code shows the organization note above the bar",
        organization
      );
      const both = await only("wiki");
      check(
        same(both.state.notes, ["select-note-org", "select-note-rejected"]) &&
          both.texts.org === both.texts.expectedOrg &&
          both.texts.rejected === both.texts.expectedRejected &&
          both.texts.aboveBar,
        "an organization code with a sync error shows both notes above the bar",
        both
      );
      const left = await screen(page);
      check(hasLeft(left) && left.notes.length === 0, "the notes go away with the selection", left);

      await rightClick(page, "wiki");
      await rightClick(page, "bank");
      const two = await screen(page);
      check(hasSelected(two, "wiki", "bank") && two.notes.length === 0, "two selected codes show no note", two);
    },
  },
  {
    name: "selection changed behind the delete question",
    answers: { credentials_bulk_delete: 2 },
    run: async ({ page }) => {
      await rightClick(page, "github");
      await rightClick(page, "mail");
      await page.focus(row("notes"));
      await page.keyboard.press("Delete");
      const asked = await screen(page);
      const question = await page.evaluate(() => tCount("codes.bulk.deleteConfirmSynced", 2));
      await page.keyboard.press("Enter");
      const toggled = await screen(page);
      await click(page, "#confirm-yes");
      await until(page, () => window.__calls.some((c) => c.cmd === "credentials_bulk_delete"));
      const calls = await callsOf(page, "credentials_bulk_delete");
      check(
        asked.confirm && asked.confirmText === question && asked.focusedRow === "notes" &&
          toggled.confirm && hasSelected(toggled, "github", "mail", "notes") &&
          calls.length === 1 && same(calls[0].ids, ["github", "mail"]),
        "a delete removes only the codes the question was about",
        { asked, toggled, calls }
      );
    },
  },
  {
    name: "lock over the folders sheet",
    run: async ({ page }) => {
      await rightClick(page, "mail");
      await click(page, "#bulk-folders");
      const open = await sheetContent(page);
      await page.evaluate(() => window.__listeners["vault-locked"]({}));
      await until(page, () => window.currentScreen === "unlock");
      const locked = await sheetContent(page);
      check(!open.hidden && open.rows > 0 && locked.hidden && locked.rows === 0, "a lock closes and empties the folders sheet", { open, locked });
    },
  },
  {
    name: "sync removes the selected code under the folders sheet",
    run: async ({ page }) => {
      await rightClick(page, "mail");
      await click(page, "#bulk-folders");
      const open = await sheetContent(page);
      await syncWithout(page, "mail");
      const left = await sheetContent(page);
      const state = await screen(page);
      check(
        !open.hidden && open.rows > 0 && left.hidden && left.rows === 0 && hasSelected(state),
        "the folders sheet closes when a sync leaves nothing selected",
        { open, left, state }
      );
    },
  },
  {
    name: "Escape over the folders sheet during a search",
    run: async ({ page }) => {
      await rightClick(page, "github");
      await page.type("#search-input", "GitHub");
      await click(page, "#bulk-folders");
      const open = await screen(page);
      await page.keyboard.press("Escape");
      const first = { state: await screen(page), search: await searchField(page) };
      check(
        open.sheet && !first.state.sheet && first.search.text === "GitHub" && hasSelected(first.state, "github"),
        "the first Escape closes the sheet and keeps the search and the selection",
        { open, first }
      );
      await page.keyboard.press("Escape");
      const second = { state: await screen(page), search: await searchField(page) };
      check(hasLeft(second.state) && second.search.text === "GitHub", "the second Escape leaves selection and keeps the search", second);
    },
  },
  {
    name: "slash over the folders sheet",
    run: async ({ page }) => {
      await rightClick(page, "github");
      await click(page, "#bulk-folders");
      await page.keyboard.press("/");
      const state = await screen(page);
      const search = await searchField(page);
      check(state.sheet && !search.focused && search.text === "", "a slash over the folders sheet does not move to the search", { state, search });
    },
  },
  {
    name: "keyboard behind the folders sheet",
    run: async ({ page }) => {
      await rightClick(page, "github");
      await click(page, "#bulk-folders");
      const behind = await page.evaluate(() => {
        const remove = document.getElementById("bulk-delete");
        remove.focus();
        return document.activeElement === remove;
      });
      await page.keyboard.down("Shift");
      await page.keyboard.press("Tab");
      await page.keyboard.up("Shift");
      const reached = await page.evaluate(() => !!document.activeElement.closest("#screen-main"));
      const open = await screen(page);
      check(open.sheet && !behind && !reached, "the actions behind an open sheet cannot take the keyboard", { open, behind, reached });
      await page.keyboard.press("Escape");
      await page.evaluate(() => document.getElementById("bulk-delete").focus());
      const back = await page.evaluate(() => document.activeElement.id);
      check(back === "bulk-delete", "the actions take the keyboard again after the sheet closes", back);
    },
  },
  {
    name: "update notice behind the folders sheet",
    run: async ({ page }) => {
      await page.evaluate(() => showUpdateBanner({ version: "9.9.9", notes: "" }));
      await rightClick(page, "github");
      await click(page, "#bulk-folders");
      const notice = () => page.evaluate(() => {
        const install = document.getElementById("update-banner-now");
        const shown = install.getClientRects().length > 0;
        install.focus();
        const focused = document.activeElement === install;
        install.blur();
        return { shown, focused };
      });
      const behind = await notice();
      const open = await screen(page);
      check(open.sheet && behind.shown && !behind.focused, "the update notice behind an open sheet cannot take the keyboard", { open, behind });
      await page.keyboard.press("Escape");
      const after = await notice();
      check(after.shown && after.focused, "the update notice takes the keyboard again after the sheet closes", after);
    },
  },
  {
    name: "delete question under the folders sheet",
    run: async ({ page }) => {
      await rightClick(page, "mail");
      await page.focus("#bulk-folders");
      await page.keyboard.press("Delete");
      await page.keyboard.press("Enter");
      const covered = await screen(page);
      await page.keyboard.press("Escape");
      const uncovered = await screen(page);
      await click(page, "#confirm-yes");
      const confirmed = await showsToast(page, "codes.bulk.deleteDone", 1);
      const calls = await callsOf(page, "credential_delete");
      check(
        covered.confirm && covered.sheet && uncovered.confirm && !uncovered.sheet && confirmed && calls.length === 1 && calls[0].id === "mail",
        "a delete question that a sheet covered still deletes after the sheet closes",
        { covered, uncovered, confirmed, calls }
      );
    },
  },
  {
    name: "rows keep their place without an account",
    answers: WITHOUT_ACCOUNT,
    run: async ({ page }) => {
      const start = await topOf(page, "mail");
      await rightClickWhereItIs(page, "mail");
      const byPointer = await screen(page);
      const underPointer = await topOf(page, "mail");
      check(
        hasSelected(byPointer, "mail") && stayed(start, underPointer),
        "a right click starts selecting without moving the row under the pointer",
        { start, underPointer, byPointer }
      );

      await page.click("#select-done");
      const done = await screen(page);
      const afterDone = await topOf(page, "mail");
      check(hasStoppedSelecting(done) && stayed(start, afterDone), "Done returns the header without moving the rows", { start, afterDone, done });

      await page.focus(row("github"));
      const focused = await topOf(page, "github");
      await page.keyboard.press("ContextMenu");
      const byKey = await screen(page);
      const afterKey = await topOf(page, "github");
      check(
        hasSelected(byKey, "github") && stayed(focused, afterKey),
        "the context-menu key starts selecting without moving the rows",
        { focused, afterKey, byKey }
      );
      await page.keyboard.press("Escape");

      await page.setViewport(SMALLEST_WINDOW);
      const scrolledBy = await page.$eval(row("lamp"), (el, distance) => {
        let list = el.parentElement;
        while (list && list.scrollHeight <= list.clientHeight) list = list.parentElement;
        if (!list) return 0;
        list.scrollTop = distance;
        return list.scrollTop;
      }, LIST_SCROLL_PX);
      const scrolled = await topOf(page, "lamp");
      await rightClickWhereItIs(page, "lamp");
      const inScrolled = await screen(page);
      const afterScrolled = await topOf(page, "lamp");
      check(
        scrolledBy === LIST_SCROLL_PX && hasSelected(inScrolled, "lamp") && stayed(scrolled, afterScrolled),
        "in a scrolled list a right click starts selecting without moving the row under the pointer",
        { scrolledBy, scrolled, afterScrolled, inScrolled }
      );
    },
  },
  {
    name: "codes header without an account while selecting",
    answers: WITHOUT_ACCOUNT,
    run: async ({ page }) => {
      await rightClick(page, "mail");
      const hidden = await settles(page, () =>
        [...document.querySelectorAll(".topbar button")].every((button) => !button.checkVisibility({ visibilityProperty: true }))
      );
      const stops = [];
      for (let i = 0; i < MAX_TAB_STOPS; i++) {
        await page.keyboard.press("Tab");
        stops.push(await page.evaluate(() => {
          const el = document.activeElement;
          return { header: !!el.closest(".topbar"), bar: !!el.closest("#bulk-bar"), what: el.id || el.className };
        }));
      }
      check(
        hidden && stops.some((s) => s.bar) && stops.every((s) => !s.header),
        "while selecting, the codes header is hidden and Tab never lands in it",
        { hidden, stops: stops.map((s) => s.what) }
      );

      await page.keyboard.press("Escape");
      const left = await screen(page);
      await click(page, "#header-connect");
      const opened = await settles(page, () => window.currentScreen === "connect");
      check(hasStoppedSelecting(left) && opened, "after selecting ends, the connect button opens the connect screen", { left, opened });
    },
  },
  { name: "crowded organization code in Hebrew", lang: "he", changedCodes: { wiki: CROWDED_CODE }, run: crowdedRow },
  { name: "crowded organization code in English", lang: "en", changedCodes: { wiki: CROWDED_CODE }, run: crowdedRow },
  { name: "crowded organization code with eight digits in Hebrew", lang: "he", changedCodes: { wiki: CROWDED_CODE }, eightDigits: ["wiki"], run: crowdedRow },
  { name: "crowded organization code with eight digits in English", lang: "en", changedCodes: { wiki: CROWDED_CODE }, eightDigits: ["wiki"], run: crowdedRow },
  { name: "sync error on a code without an account in Hebrew", lang: "he", changedCodes: { bank: { account: "" } }, run: markerAlone },
  { name: "sync error on a code without an account in English", lang: "en", changedCodes: { bank: { account: "" } }, run: markerAlone },
  {
    name: "countdown for a screen reader",
    run: async ({ page, codes }) => {
      const first = await rings(page);
      check(first.length === codes.length && first.every(readsItsSeconds), "each countdown ring is named by its seconds left", first);
      await until(page, (seconds) => document.querySelector("#codes-list [data-secs]").textContent !== seconds, first[0].seconds);
      const next = await rings(page);
      check(next.length === codes.length && next.every(readsItsSeconds), "the ring names follow the countdown", next);
    },
  },
  {
    name: "selected count for a screen reader",
    run: async ({ page }) => {
      await rightClick(page, "mail");
      await phonesLoaded(page);
      const refreshes = await page.evaluate(() => {
        window.__countWrites = 0;
        new MutationObserver((records) => { window.__countWrites += records.length; })
          .observe(document.getElementById("bulk-count-label"), { childList: true, characterData: true, subtree: true });
        return window.__calls.filter((c) => c.cmd === "codes_now").length;
      });
      await until(page, (n) => window.__calls.filter((c) => c.cmd === "codes_now").length >= n + 2, refreshes);
      const writes = await page.evaluate(() => window.__countWrites);
      const state = await screen(page);
      const count = await page.evaluate(() => tCount("codes.bulk.selected", 1));
      check(writes === 0 && hasSelected(state, "mail") && state.count === count, "code refreshes do not announce an unchanged selected count again", { writes, count: state.count });
    },
  },
];

async function run() {
  const server = await serveUi();
  let browser = null;
  try {
    browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: ["--no-first-run"] });
    for (const scenario of scenarios) {
      console.log(scenario.name);
      let page = null;
      try {
        const app = await openApp(browser, server.address().port, scenario);
        page = app.page;
        const holdMs = (await page.evaluate(() => LONG_PRESS_MS)) + PAST_HOLD_TIMER_MS;
        await scenario.run({ ...app, holdMs });
      } catch (e) {
        check(false, `${scenario.name} ran to its end`, e.message);
      } finally {
        if (page) await page.close();
      }
    }
    check(pageErrors.length === 0, "no script error on the page", pageErrors);
    console.log("delete question texts");
    checkDeleteQuestionTexts();
  } finally {
    if (browser) await browser.close();
    server.close();
  }
  console.log(failures.length ? `\n${failures.length} FAILED, ${passed} passed` : `\nall passed (${passed} checks)`);
  process.exit(failures.length ? 1 : 0);
}

run().catch((e) => {
  console.error(e);
  process.exit(2);
});

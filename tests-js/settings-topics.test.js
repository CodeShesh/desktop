"use strict";

const crypto = require("crypto");
const path = require("path");
const { puppeteer, serveUi, findChrome } = require("./ui-harness");

const CATALOGS = {
  he: require(path.resolve(__dirname, "../ui/i18n/he.json")),
  en: require(path.resolve(__dirname, "../ui/i18n/en.json")),
};

const EMAIL = "dana@example.com";
const APP_VERSION = "0.3.1";
const DATA_DIR = "C:\\Users\\dana\\AppData\\Roaming\\Code Shesh";
const INSTALL_ID = "demo-install-id";
const UPDATE = { available: true, version: "0.4.0", current_version: APP_VERSION, notes: "- First demo line\n- Second demo line" };

const LINKED = { linked: true, email: EMAIL, language: null, server_url: "https://account.example.test", last_sync_at: 1798000000, needs_reauth: false };
const UNLINKED = { linked: false };

const TOPICS = {
  data: { title: "settings.secData", controls: ["export-open", "import-open"] },
  security: { title: "settings.security", controls: ["change-pw-open", "autolock-select", "clipboard-clear-toggle"] },
  display: { title: "settings.secDisplay", controls: ["theme-select", "lang-select"] },
  general: {
    title: "settings.secGeneral",
    controls: ["autostart-toggle", "close-tray-toggle", "hotkey-select", "autotype-toggle", "autotype-enter-toggle"],
  },
  updates: {
    title: "updates.title",
    controls: ["update-current-version", "update-check-btn", "update-autocheck-toggle", "update-beta-toggle"],
  },
  about: {
    title: "settings.secAbout",
    controls: ["app-version", "storage-mode", "data-path", "install-id-row", "install-id-value", "analytics-toggle", "crash-toggle"],
  },
};
const TOPIC_NAMES = Object.keys(TOPICS);
const TOPIC_ROWS = TOPIC_NAMES.map((name) => "topic:" + name);

const failures = [];
let checks = 0;
function check(ok, label, detail) {
  checks += 1;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : "  " + JSON.stringify(detail)}`);
  if (!ok) failures.push(label);
}

function text(lang, key) {
  return key.split(".").reduce((node, part) => (node ? node[part] : undefined), CATALOGS[lang]);
}

function same(actual, expected) {
  return JSON.stringify(actual) === JSON.stringify(expected);
}

function randomPassword() {
  return crypto.randomBytes(12).toString("base64url");
}

async function openApp(context, port, options) {
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.setViewport({ width: 420, height: 680 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.evaluateOnNewDocument((o) => {
    localStorage.setItem("cs_lang", o.lang);
    window.__calls = [];
    window.__dialogs = [];
    window.__listeners = {};
    window.__held = {};
    window.__answers = {
      vault_status: { exists: true, unlocked: true, portable: false, data_dir: o.dataDir },
      install_id: o.installId,
      policy_status: { locked: false, managed: false, update_required: false, codes_locked: false },
      autolock_get: { minutes: 0 },
      codes_now: [],
      list_data: { credentials: [], folders: [], collections: [], organization_name: null },
      link_status: o.linkStatus,
      sync_now: { pulled: 0, pushed: 0, deleted: 0, errors: [] },
      analytics_carry_over: true,
      analytics_enabled: false,
      app_runtime_info: { app_version: o.appVersion, os_version: "Windows 11" },
      autostart_status: { supported: true, enabled: false },
      disconnect_preview: { deleted: [], kept: [], deleted_count: 0, kept_count: 0, pending_changes: 0, local_changes: 0 },
    };
    window.__hold = (cmd) => {
      const held = {};
      held.promise = new Promise((resolve) => { held.resolve = resolve; });
      window.__held[cmd] = held;
    };
    window.__release = (cmd, answer) => {
      const held = window.__held[cmd];
      delete window.__held[cmd];
      held.resolve(answer);
    };
    window.__emit = (name, payload) => window.__listeners[name]({ payload });
    window.__shown = (selector) => {
      const el = document.querySelector(selector);
      return !!el && el.getClientRects().length > 0;
    };
    window.__TAURI__ = {
      core: {
        invoke: async (cmd, args) => {
          window.__calls.push({ cmd, args });
          if (window.__held[cmd]) return window.__held[cmd].promise;
          return cmd in window.__answers ? window.__answers[cmd] : null;
        },
      },
      dialog: {
        open: async (request) => {
          window.__dialogs.push(request);
          return null;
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
  }, {
    lang: options.lang,
    linkStatus: options.linked ? LINKED : UNLINKED,
    dataDir: DATA_DIR,
    installId: INSTALL_ID,
    appVersion: APP_VERSION,
  });

  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: "networkidle0" });
  await page.waitForFunction(
    (linked) =>
      !!window.__csInternals &&
      window.currentScreen === "main" &&
      !!window.__listeners["update-progress"] &&
      window.__calls.some((c) => c.cmd === (linked ? "sync_now" : "pending_link")) &&
      !window.__csInternals.getState().syncing,
    {},
    options.linked
  );
  return { page, errors };
}

async function press(page, selector) {
  await page.waitForFunction((s) => window.__shown(s), {}, selector);
  await page.evaluate((s) => document.querySelector(s).click(), selector);
}

function where(page) {
  return page.evaluate(() => ({
    screen: window.currentScreen,
    page: window.__csInternals.getState().settingsPage,
    visible: [...document.querySelectorAll("#screen-settings .settings-page")]
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => el.getAttribute("data-page")),
  }));
}

function onPage(state, name) {
  return state.screen === "settings" && state.page === name && same(state.visible, [name]);
}

function visibleControls(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("#settings-scroll :is(button, input, select, textarea, .row-value, .settings-path, .install-id-value)")]
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => (el.dataset.topic ? "topic:" + el.dataset.topic : el.id))
  );
}

function textOf(page, selector) {
  return page.evaluate((s) => document.querySelector(s).textContent.trim(), selector);
}

function shown(page, selector) {
  return page.evaluate((s) => window.__shown(s), selector);
}

function countCalls(page, cmd) {
  return page.evaluate((c) => window.__calls.filter((x) => x.cmd === c).length, cmd);
}

async function openTopic(page, name) {
  await press(page, `#settings-topics [data-topic="${name}"]`);
}

async function rootWithAccount(page) {
  await press(page, "#btn-settings");
  const state = await where(page);
  check(onPage(state, "root"), "the settings button opens the root", state);

  const rows = await page.evaluate(() =>
    [...document.querySelectorAll("#settings-topics [data-topic]")]
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => [el.dataset.topic, el.querySelector(".row-label").textContent.trim()])
  );
  const expectedRows = TOPIC_NAMES.map((name) => [name, text("he", TOPICS[name].title)]);
  check(same(rows, expectedRows), "the root lists the six topics by their names", rows);

  const controls = await visibleControls(page);
  const expected = ["sync-now-btn", ...TOPIC_ROWS, "lock-now-btn", "disconnect-btn"];
  check(same(controls, expected), "the root shows no setting control and closes with lock and disconnect", controls);

  const account = await page.evaluate(() => ({
    email: document.getElementById("settings-user-email").textContent,
    initial: document.getElementById("settings-user-initial").textContent,
    state: document.querySelector("#settings-user .state-line").textContent.trim(),
    dot: window.__shown("#settings-user .state-dot"),
    glyph: window.__shown("#sync-now-btn svg"),
    glyphName: document.getElementById("sync-now-btn").getAttribute("aria-label"),
    local: window.__shown("#settings-local"),
  }));
  check(account.email === EMAIL && account.initial === EMAIL[0].toUpperCase(), "the account row shows the address and its initial", account);
  check(account.dot && account.state === text("he", "account.linked"), "the account row says it is connected", account);
  check(account.glyph && account.glyphName === text("he", "settings.syncNow"), "the account row has the named sync glyph", account);
  check(!account.local, "a connected account hides the row for this computer only", account);

  const syncsBefore = await countCalls(page, "sync_now");
  await page.evaluate(() => window.__hold("sync_now"));
  await press(page, "#sync-now-btn");
  await page.waitForFunction((n) => window.__calls.filter((c) => c.cmd === "sync_now").length > n, {}, syncsBefore);
  const during = await page.evaluate(() => ({
    busy: document.getElementById("sync-now-btn").classList.contains("is-busy"),
    args: window.__calls.filter((c) => c.cmd === "sync_now").pop().args,
  }));
  await page.evaluate(() => window.__release("sync_now", window.__answers.sync_now));
  await page.waitForFunction(() => !document.getElementById("sync-now-btn").classList.contains("is-busy"));
  check(during.busy && during.args.force === true, "the sync glyph starts a sync and is busy until it ends", during);

  await press(page, "#disconnect-btn");
  await page.waitForFunction(() => window.__shown("#disconnect-modal"));
  await page.keyboard.press("Escape");
  const closed = { modal: await shown(page, "#disconnect-modal"), state: await where(page) };
  check(!closed.modal && onPage(closed.state, "root"), "disconnect opens its confirmation and Escape returns to the root", closed);
}

async function topicPages(page) {
  await press(page, "#btn-settings");
  for (const name of TOPIC_NAMES) {
    await openTopic(page, name);
    const opened = await where(page);
    const controls = await visibleControls(page);
    const head = { title: await textOf(page, "#settings-title"), back: await textOf(page, "#settings-back-label") };
    check(onPage(opened, name) && same(controls, TOPICS[name].controls), `the ${name} page shows exactly its settings`, { opened, controls });
    check(
      head.title === text("he", TOPICS[name].title) && head.back === text("he", "settings.title"),
      `the ${name} page is titled by its topic and leads back to Settings`,
      head
    );
    await press(page, "#settings-back");
    const afterBack = await where(page);
    check(onPage(afterBack, "root"), `Back returns from the ${name} page to the root`, afterBack);
    await openTopic(page, name);
    await page.keyboard.press("Escape");
    const afterEscape = await where(page);
    check(onPage(afterEscape, "root"), `Escape returns from the ${name} page to the root`, afterEscape);
  }

  await openTopic(page, "about");
  const about = {
    version: await textOf(page, "#app-version"),
    storage: await textOf(page, "#storage-mode"),
    folder: await textOf(page, "#data-path"),
    id: await textOf(page, "#install-id-value"),
  };
  check(
    same(about, { version: APP_VERSION, storage: text("he", "settings.installed"), folder: DATA_DIR, id: INSTALL_ID }),
    "the about page shows this installation's values",
    about
  );
  await press(page, "#settings-back");

  await openTopic(page, "updates");
  const version = await textOf(page, "#update-current-version");
  check(version === APP_VERSION, "the updates page shows the current version", version);
  await press(page, "#settings-back");

  for (const [label, leave] of [
    ["Back", () => press(page, "#settings-back")],
    ["Escape", () => page.keyboard.press("Escape")],
  ]) {
    await openTopic(page, "security");
    await press(page, "#change-pw-open");
    const steps = [await where(page)];
    const backLabel = await textOf(page, "#settings-back-label");
    for (let i = 0; i < 3; i++) {
      await leave();
      steps.push(await where(page));
    }
    check(
      onPage(steps[0], "password") && backLabel === text("he", "settings.security") && onPage(steps[1], "security") &&
        onPage(steps[2], "root") && steps[3].screen === "main",
      `${label} goes from the password page to Security, the root and the codes`,
      { steps, backLabel }
    );
    await press(page, "#btn-settings");
  }
}

async function rootWithoutAccount(page) {
  await press(page, "#btn-settings");
  const controls = await visibleControls(page);
  check(
    same(controls, ["connect-account-btn", ...TOPIC_ROWS, "lock-now-btn"]),
    "without an account the closing group holds only the lock",
    controls
  );
  const row = await page.evaluate(() => ({
    account: window.__shown("#settings-user"),
    label: document.querySelector("#settings-local .row-label").textContent.trim(),
    desc: document.querySelector("#settings-local .row-desc").textContent.trim(),
    connect: document.getElementById("connect-account-btn").textContent.trim(),
  }));
  check(
    same(row, {
      account: false,
      label: text("en", "firstrun.local"),
      desc: text("en", "settings.localOnlyDesc"),
      connect: text("en", "settings.connectAccount"),
    }),
    "without an account the first row explains the use on this computer only",
    row
  );
  await press(page, "#connect-account-btn");
  const connect = await where(page);
  check(connect.screen === "connect", "the first row leads to connecting an account", connect);
  await press(page, "#connect-back");
  const back = await where(page);
  check(onPage(back, "root"), "leaving the connect screen returns to Settings", back);

  await press(page, "#lock-now-btn");
  await page.waitForFunction(() => window.currentScreen === "unlock");
  const locks = await countCalls(page, "vault_lock");
  check(locks === 1, "the lock row locks the vault", locks);
}

async function foundUpdates(page) {
  await page.waitForFunction(() => window.__calls.some((c) => c.cmd === "check_for_update") && !updateBusy);

  await press(page, "#btn-settings");
  await openTopic(page, "updates");
  await page.evaluate(() => window.__hold("check_for_update"));
  await press(page, "#update-check-btn");
  await press(page, "#settings-back");
  const waiting = await where(page);
  await page.evaluate((info) => window.__release("check_for_update", info), UPDATE);
  await page.waitForFunction(() => !updateBusy);
  const manual = { waiting, after: await where(page), panel: await shown(page, "#update-available-panel") };
  check(
    onPage(manual.waiting, "root") && onPage(manual.after, "updates") && manual.panel,
    "an update found by a check opens the Updates page from the root",
    manual
  );

  const checkInBackground = (version) => page.evaluate(async (info) => {
    window.__answers.check_for_update = info;
    await window.__csInternals.runUpdateCheck("periodic");
    window.__answers.check_for_update = null;
  }, Object.assign({}, UPDATE, { version }));

  await press(page, "#settings-back");
  await openTopic(page, "display");
  await checkInBackground("0.4.1");
  const automatic = {
    state: await where(page),
    panel: await shown(page, "#update-available-panel"),
    banner: await shown(page, "#update-banner"),
    title: await textOf(page, "#update-available-title"),
  };
  check(
    onPage(automatic.state, "updates") && automatic.panel && !automatic.banner && automatic.title.includes("0.4.1"),
    "an update found in the background opens the Updates page from another topic",
    automatic
  );

  await press(page, "#settings-back");
  await openTopic(page, "security");
  await press(page, "#change-pw-open");
  await page.type("#cp-current", randomPassword());
  await checkInBackground("0.4.2");
  const typing = {
    state: await where(page),
    banner: await shown(page, "#update-banner"),
    bannerText: await textOf(page, "#update-banner-text"),
    typedKept: await page.evaluate(() => document.getElementById("cp-current").value.length > 0),
  };
  check(
    onPage(typing.state, "password") && typing.banner && typing.bannerText.includes("0.4.2") && typing.typedKept,
    "an update found in the background leaves the password page in place and uses the banner",
    typing
  );
}

async function installProgress(page) {
  await page.waitForFunction(() => window.__calls.some((c) => c.cmd === "check_for_update") && !updateBusy);

  await page.evaluate((info) => {
    window.__csInternals.notifyUpdateAvailable(info);
    window.__hold("install_update");
  }, UPDATE);
  await press(page, "#btn-settings");
  const before = await where(page);
  await press(page, "#update-banner-now");
  await page.waitForFunction(() => window.__calls.some((c) => c.cmd === "install_update"));
  const started = { before, after: await where(page), progress: await shown(page, "#update-progress") };
  check(
    onPage(started.before, "root") && onPage(started.after, "updates") && started.progress,
    "the start of an install opens the Updates page while Settings is showing",
    started
  );

  const readProgress = () => page.evaluate(() => ({
    text: document.getElementById("update-progress-text").textContent,
    width: document.getElementById("update-progress-bar").style.width,
  }));

  await page.evaluate(() => window.__emit("update-progress", { phase: "download", downloaded: 20, total: 100 }));
  const first = await readProgress();
  await press(page, "#settings-back");
  await page.evaluate(() => window.__emit("update-progress", { phase: "download", downloaded: 55, total: 100 }));
  const second = await readProgress();
  const afterBack = await where(page);
  check(first.width === "20%" && second.width === "55%" && first.text !== second.text, "each progress event updates the Updates page", { first, second });
  check(onPage(afterBack, "root"), "after Back during an install a further progress event leaves the user on the root", afterBack);

  await openTopic(page, "updates");
  const reopened = await shown(page, "#update-progress");
  check(reopened, "the Updates page still shows the progress when it is opened again", reopened);
  await press(page, "#settings-back");

  await page.evaluate(() => window.__release("install_update", null));
  await page.waitForFunction(() => !updateBusy);
  const ended = await where(page);
  check(onPage(ended, "root"), "the end of an install leaves the user on the root", ended);
}

async function installFromCodes(page) {
  await page.evaluate((info) => {
    window.__csInternals.notifyUpdateAvailable(info);
    window.__hold("install_update");
  }, UPDATE);
  await press(page, "#update-banner-now");
  await page.waitForFunction(() => window.__calls.some((c) => c.cmd === "install_update"));
  await page.evaluate(() => window.__emit("update-progress", { phase: "download", downloaded: 20, total: 100 }));
  const state = { where: await where(page), progress: await shown(page, "#update-banner-progress") };
  check(state.where.screen === "main" && state.progress, "an install started from the codes stays there with its progress in the banner", state);
}

async function updateNotes(page) {
  const panelOpen = () => page.evaluate(() => document.getElementById("update-notes-toggle").getAttribute("aria-expanded") === "true");
  const bannerOpen = () => page.evaluate(() => document.getElementById("update-banner-notes-toggle").getAttribute("aria-expanded") === "true");

  await press(page, "#btn-settings");
  await page.evaluate((info) => window.__csInternals.notifyUpdateAvailable(info), UPDATE);
  await press(page, "#update-notes-toggle");
  const opened = await panelOpen();
  await page.keyboard.press("Escape");
  const first = { opened, open: await panelOpen(), state: await where(page) };
  await page.keyboard.press("Escape");
  const second = await where(page);
  check(
    first.opened && !first.open && onPage(first.state, "updates") && onPage(second, "root"),
    "Escape closes the update notes on screen first and only then leaves the page",
    { first, second }
  );

  await openTopic(page, "updates");
  await press(page, "#update-notes-toggle");
  await press(page, "#settings-back");
  await openTopic(page, "display");
  const leftOpen = await panelOpen();
  await page.keyboard.press("Escape");
  const fromDisplay = { state: await where(page), open: await panelOpen() };
  await page.keyboard.press("Escape");
  const fromRoot = await where(page);
  check(
    leftOpen && onPage(fromDisplay.state, "root") && fromDisplay.open && fromRoot.screen === "main",
    "notes left open on the Updates page do not take an Escape on another page",
    { leftOpen, fromDisplay, fromRoot }
  );

  await page.evaluate((info) => window.__csInternals.notifyUpdateAvailable(info), UPDATE);
  await press(page, "#btn-settings");
  await openTopic(page, "general");
  await press(page, "#update-banner-notes-toggle");
  const bannerOpened = await bannerOpen();
  await page.keyboard.press("Escape");
  const bannerFirst = { opened: bannerOpened, open: await bannerOpen(), state: await where(page) };
  await page.keyboard.press("Escape");
  const bannerSecond = await where(page);
  check(
    bannerFirst.opened && !bannerFirst.open && onPage(bannerFirst.state, "general") && onPage(bannerSecond, "root"),
    "Escape closes the banner's notes before it leaves a settings page",
    { bannerFirst, bannerSecond }
  );
}

async function languageChange(page) {
  const readTexts = () => page.evaluate(() => ({
    title: document.getElementById("settings-title").textContent,
    back: document.getElementById("settings-back-label").textContent,
    storage: document.getElementById("storage-mode").textContent,
    footerVersionLabel: document.querySelector(".settings-footer [data-i18n]").textContent,
    footerInstall: document.getElementById("settings-footer-install").textContent,
  }));
  const expected = (lang) => ({
    title: text(lang, "settings.secDisplay"),
    back: text(lang, "settings.title"),
    storage: text(lang, "settings.installed"),
    footerVersionLabel: text(lang, "settings.version"),
    footerInstall: text(lang, "settings.installInstalled"),
  });

  await press(page, "#btn-settings");
  await openTopic(page, "display");
  const hebrew = await readTexts();
  check(same(hebrew, expected("he")), "the Display page starts with the Hebrew texts", hebrew);
  for (const lang of ["en", "he"]) {
    await page.select("#lang-select", lang);
    const texts = await readTexts();
    const state = { where: await where(page), dir: await page.evaluate(() => document.documentElement.dir) };
    check(same(texts, expected(lang)), `the settings texts follow a change to ${lang}`, texts);
    check(onPage(state.where, "display") && state.dir === (lang === "he" ? "rtl" : "ltr"), `a change to ${lang} stays on the Display page and turns the direction`, state);
  }
  await page.select("#lang-select", "en");
  await press(page, "#settings-back");
  const root = {
    title: await textOf(page, "#settings-title"),
    rows: await page.evaluate(() => [...document.querySelectorAll("#settings-topics .row-label")].map((el) => el.textContent.trim())),
  };
  check(
    same(root, { title: text("en", "settings.title"), rows: TOPIC_NAMES.map((name) => text("en", TOPICS[name].title)) }),
    "the root reads in the new language after the return",
    root
  );
}

async function changePassword(page) {
  const current = randomPassword();
  const next = randomPassword();
  const submit = () => press(page, '#change-pw-form button[type="submit"]');

  await press(page, "#btn-settings");
  await openTopic(page, "security");
  await press(page, "#change-pw-open");
  await page.type("#cp-current", current);
  await page.type("#cp-new", next);
  await page.type("#cp-confirm", randomPassword());
  await submit();
  await page.waitForFunction(() => window.__shown("#cp-error"));
  const refused = { calls: await countCalls(page, "change_master_password"), error: await textOf(page, "#cp-error") };
  check(
    refused.calls === 0 && refused.error === text("en", "settings.errors.mismatch"),
    "passwords that differ are refused on the page",
    refused
  );

  await page.evaluate(() => { document.getElementById("cp-confirm").value = ""; });
  await page.type("#cp-confirm", next);
  await submit();
  await page.waitForFunction(() => window.__shown("#cp-success"));
  const sent = await page.evaluate(() => window.__calls.filter((c) => c.cmd === "change_master_password").map((c) => c.args));
  check(
    sent.length === 1 && same(Object.keys(sent[0]).sort(), ["current", "new"]) && sent[0].current === current && sent[0].new === next,
    "the password page submits the current and the new password through change_master_password",
    sent.map((args) => Object.keys(args))
  );
  const after = await page.evaluate(() => ({
    empty: ["cp-current", "cp-new", "cp-confirm"].every((id) => document.getElementById(id).value === ""),
    error: window.__shown("#cp-error"),
    message: document.getElementById("cp-success").textContent.trim(),
  }));
  check(
    after.empty && !after.error && after.message === text("en", "settings.passwordChanged") && onPage(await where(page), "password"),
    "a changed password clears the fields and says so on the same page",
    after
  );
}

async function passwordAnswerAfterLeaving(page) {
  const next = randomPassword();

  await press(page, "#btn-settings");
  await openTopic(page, "security");
  await press(page, "#change-pw-open");
  await page.type("#cp-current", randomPassword());
  await page.type("#cp-new", next);
  await page.type("#cp-confirm", next);
  await page.evaluate(() => window.__hold("change_master_password"));
  await press(page, '#change-pw-form button[type="submit"]');
  await page.waitForFunction(() => window.__calls.some((c) => c.cmd === "change_master_password"));
  await press(page, "#settings-back");
  await page.evaluate(() => window.__release("change_master_password", null));
  await page.waitForFunction(() => !document.getElementById("cp-success").classList.contains("hidden"));
  await press(page, "#change-pw-open");
  const reopened = await page.evaluate(() => ({
    success: window.__shown("#cp-success"),
    error: window.__shown("#cp-error"),
    empty: ["cp-current", "cp-new", "cp-confirm"].every((id) => document.getElementById(id).value === ""),
  }));
  check(
    onPage(await where(page), "password") && !reopened.success && !reopened.error && reopened.empty,
    "the password page opens clean after an answer that came while it was closed",
    reopened
  );
}

async function lockWhileTypingPassword(page) {
  const typed = randomPassword();
  const lengths = () => page.evaluate(() => ["cp-current", "cp-new", "cp-confirm"].map((id) => document.getElementById(id).value.length));

  await press(page, "#btn-settings");
  await openTopic(page, "security");
  await press(page, "#change-pw-open");
  await page.type("#cp-current", randomPassword());
  await page.type("#cp-new", typed);
  await page.type("#cp-confirm", typed);
  const before = await lengths();
  await page.evaluate(() => window.__emit("vault-locked"));
  await page.waitForFunction(() => window.currentScreen === "unlock" && window.__shown("#unlock-pw"));
  const after = await lengths();
  check(
    before.every((length) => length > 0) && same(after, [0, 0, 0]),
    "a lock empties the password fields that were typed in Settings",
    { before, after }
  );
}

function fileWindows(lang) {
  const steps = {
    images: async (page) => {
      await press(page, "#fab-add");
      await press(page, "#choose-upload");
    },
    qrOrText: async (page) => {
      await page.evaluate(() => {
        openImport();
        selectImportSource("google");
      });
      await press(page, "#import-pane-file");
    },
    authExport: async (page) => {
      await page.evaluate(() => {
        openImport();
        selectImportSource("aegis");
      });
      await press(page, "#import-pane-doc");
    },
  };
  return async (page) => {
    for (const [key, open] of Object.entries(steps)) {
      await page.evaluate(() => { window.__dialogs = []; });
      await open(page);
      await page.waitForFunction(() => window.__dialogs.length > 0);
      const names = await page.evaluate(() => window.__dialogs.map((d) => d.filters.map((f) => f.name)));
      const expected = text(lang, "fileDialog." + key);
      check(!!expected && same(names, [[expected]]), `the ${key} file window has its ${lang} name from the catalog`, { names, expected });
    }
  };
}

const SCENARIOS = [
  ["root with an account", { lang: "he", linked: true }, rootWithAccount],
  ["topic pages", { lang: "he", linked: true }, topicPages],
  ["root without an account", { lang: "en", linked: false }, rootWithoutAccount],
  ["found updates", { lang: "en", linked: true }, foundUpdates],
  ["install progress", { lang: "he", linked: true }, installProgress],
  ["install from the codes", { lang: "en", linked: true }, installFromCodes],
  ["update notes", { lang: "en", linked: true }, updateNotes],
  ["language change", { lang: "he", linked: true }, languageChange],
  ["password page", { lang: "en", linked: false }, changePassword],
  ["lock on the password page", { lang: "en", linked: false }, lockWhileTypingPassword],
  ["password answer after leaving the page", { lang: "en", linked: false }, passwordAnswerAfterLeaving],
  ["file windows in Hebrew", { lang: "he", linked: false }, fileWindows("he")],
  ["file windows in English", { lang: "en", linked: false }, fileWindows("en")],
];

async function run() {
  const server = await serveUi();
  let browser;
  try {
    browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: ["--no-first-run"] });
    for (const [name, options, scenario] of SCENARIOS) {
      console.log(`\n${name}`);
      const context = await browser.createBrowserContext();
      try {
        const { page, errors } = await openApp(context, server.address().port, options);
        await scenario(page);
        check(errors.length === 0, `${name}: no page errors`, errors);
      } catch (e) {
        check(false, `${name}: ran to its end`, e.message);
      } finally {
        await context.close();
      }
    }
  } finally {
    if (browser) await browser.close();
    server.close();
  }
  if (failures.length) {
    console.log(`\n${failures.length} of ${checks} failed`);
    process.exit(1);
  }
  console.log(`\nall passed (${checks} checks)`);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});

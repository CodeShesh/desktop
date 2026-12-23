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

const ACCOUNT = { email: EMAIL, plan: "free", plan_display_name: "Free", plan_max_credentials: 50, plan_max_phones: 3 };
const PREVIEW = { deleted: [], kept: [], deleted_count: 0, kept_count: 0, pending_changes: 0, local_changes: 0 };
const POLICY = { locked: false, managed: false, update_required: false, codes_locked: false };
const UPDATE_REQUIRED = { ...POLICY, update_required: true, min_app_version: "9.0.0", current_version: APP_VERSION };

const CODES = [
  { id: "code-1", server_id: "server-code-1", label: "Demo Mail", account: "dana@example.com" },
  { id: "code-2", server_id: "server-code-2", label: "Demo Bank", account: "dana@bank.test" },
].map((code) => ({ ...code, folder_ids: [], collection_ids: [], is_shared: false }));
const PHONES = ["phone-1", "phone-2", "phone-3"].map((id, i) => ({
  id,
  phone_e164: "+97250000000" + (i + 1),
  is_primary: i === 0,
  is_verified: true,
  has_pin: true,
  totp_credential_ids: CODES[0].server_id,
}));
const LAST_PHONE = PHONES[PHONES.length - 1].id;
const PHONE_LIST_BUTTON = `[data-toggle-dropdown="${LAST_PHONE}"]`;
const PHONE_SAVE_BUTTON = `[data-save-credentials="${LAST_PHONE}"]`;

const CHIP_CODES = [
  { id: "bank", label: "Cedar Bank", account: "savings@cedar.test" },
  { id: "mail-home", label: "Harbor Mail", account: "home@example.com" },
  { id: "mail-work", label: "Harbor Mail", account: "work@example.com" },
  { id: "bare", label: "Quiet Notes", account: "" },
  {
    id: "long-account",
    label: "Maple Cloud",
    account: "regional.equipment.lending.coordination.office.for.the.northern.and.eastern.branches@equipment-lending.example.com",
  },
  {
    id: "long-name",
    label: "Northern Lights Community Cooperative Savings, Equipment Lending and Neighbourhood Workshop Association",
    account: "desk@lights.test",
  },
  { id: "marked", label: 'Rowan "Pay" & <b>Sons</b>', account: '"front" & <desk>@rowan.invalid' },
].map((code) => ({ ...code, server_id: "server-" + code.id, folder_ids: [], collection_ids: [], is_shared: false }));
const BANK_CODE = "server-bank";
const FIRST_CARD = {
  id: "phone-first",
  codes: ["server-mail-work", "server-bare", "server-mail-home", "server-long-account", "server-long-name", "server-marked"],
};
const SECOND_CARD = { id: "phone-second", codes: ["server-bare", BANK_CODE] };
const CHIP_PHONES = [FIRST_CARD, SECOND_CARD].map(({ id, codes }, i) => ({
  id,
  phone_e164: "+97250000001" + (i + 1),
  is_primary: i === 0,
  is_verified: true,
  has_pin: true,
  totp_credential_ids: codes.join(","),
}));

const TABS = ["codes", "account", "settings"];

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
const ROOT_WITH_ACCOUNT = ["sync-now-btn", "phones-open", "lock-now-btn", ...TOPIC_ROWS, "disconnect-btn"];
const ROOT_WITHOUT_ACCOUNT = ["connect-account-btn", "lock-now-btn", ...TOPIC_ROWS];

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
    window.__errors = {};
    window.__answers = {
      vault_status: { exists: true, unlocked: true, portable: false, data_dir: o.dataDir },
      install_id: o.installId,
      policy_status: o.policy,
      autolock_get: { minutes: 0 },
      codes_now: [],
      list_data: { credentials: o.codes, folders: [], collections: [], organization_name: null },
      link_status: o.linkStatus,
      sync_now: { pulled: 0, pushed: 0, deleted: 0, errors: [] },
      analytics_carry_over: true,
      analytics_enabled: false,
      app_runtime_info: { app_version: o.appVersion, os_version: "Windows 11" },
      autostart_status: { supported: true, enabled: false },
      disconnect_preview: o.preview,
      account_info: o.account,
      devices_list: [],
      phones_list: o.phones,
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
          if (window.__errors[cmd]) throw window.__errors[cmd];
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
    policy: POLICY,
    preview: PREVIEW,
    account: ACCOUNT,
    codes: options.chips ? CHIP_CODES : options.codes ? CODES : [],
    phones: options.chips ? CHIP_PHONES : PHONES,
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

async function pressTab(page, tab) {
  await page.waitForFunction((t) => window.__shown(`#bottom-nav [data-tab="${t}"]`), {}, tab);
  await page.click(`#bottom-nav [data-tab="${tab}"]`);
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

function focused(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    const { topic, tab, toggleDropdown } = el.dataset;
    if (topic) return "topic:" + topic;
    if (tab) return "tab:" + tab;
    if (toggleDropdown) return "code list of " + toggleDropdown;
    return el.id;
  });
}

function transitionsEnd(page) {
  return page.evaluate(async () => {
    const running = () => document.getAnimations().filter((animation) => animation instanceof CSSTransition);
    for (let transitions = running(); transitions.length > 0; transitions = running()) {
      await Promise.allSettled(transitions.map((transition) => transition.finished));
    }
  });
}

async function resizeWindow(page, height) {
  await page.setViewport({ width: 420, height });
  await page.waitForFunction((h) => window.innerHeight === h, {}, height);
  await transitionsEnd(page);
}

async function bar(page) {
  await transitionsEnd(page);
  return page.evaluate(() => {
    const nav = document.getElementById("bottom-nav");
    const visibility = getComputedStyle(nav).visibility;
    const items = [...nav.querySelectorAll(".nav-item")];
    return {
      drawn: nav.getClientRects().length > 0 && visibility === "visible",
      visibility,
      tabs: items.map((el) => el.dataset.tab),
      texts: items.map((el) => el.textContent.trim()),
      lefts: items.map((el) => el.getBoundingClientRect().left),
      active: items.filter((el) => el.classList.contains("active")).map((el) => el.dataset.tab),
      current: items.filter((el) => el.hasAttribute("aria-current")).map((el) => [el.dataset.tab, el.getAttribute("aria-current")]),
    };
  });
}

function marks(state, tab) {
  return state.drawn && same(state.active, [tab]) && same(state.current, [[tab, "page"]]);
}

function barTexts(lang) {
  return TABS.map((tab) => text(lang, "nav." + tab));
}

async function openTopic(page, name) {
  await press(page, `#settings-topics [data-topic="${name}"]`);
}

async function rootWithAccount(page) {
  await pressTab(page, "settings");
  const state = await where(page);
  check(onPage(state, "root"), "the Settings tab opens the root", state);

  const rows = await page.evaluate(() =>
    [...document.querySelectorAll("#settings-topics [data-topic]")]
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => [el.dataset.topic, el.querySelector(".row-label").textContent.trim()])
  );
  const expectedRows = TOPIC_NAMES.map((name) => [name, text("he", TOPICS[name].title)]);
  check(same(rows, expectedRows), "the root lists the six topics by their names", rows);

  const controls = await visibleControls(page);
  check(same(controls, ROOT_WITH_ACCOUNT), "the root shows no setting control, has the phones and the lock before the topics and closes with disconnect", controls);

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
  await rootHasNoWayBack(page);
}

async function rootHasNoWayBack(page) {
  const before = await shown(page, "#settings-back");
  await page.keyboard.press("Escape");
  const after = { back: await shown(page, "#settings-back"), state: await where(page) };
  check(!before && !after.back && onPage(after.state, "root"), "the root has no Back and Escape stays on it", { before, after });
}

async function topicPages(page) {
  await pressTab(page, "settings");
  for (const name of TOPIC_NAMES) {
    await openTopic(page, name);
    const opened = await where(page);
    const controls = await visibleControls(page);
    const focusOnOpen = await focused(page);
    const head = { title: await textOf(page, "#settings-title"), back: await textOf(page, "#settings-back-label") };
    check(onPage(opened, name) && same(controls, TOPICS[name].controls), `the ${name} page shows exactly its settings`, { opened, controls });
    check(
      head.title === text("he", TOPICS[name].title) && head.back === text("he", "settings.title"),
      `the ${name} page is titled by its topic and leads back to Settings`,
      head
    );
    await press(page, "#settings-back");
    const afterBack = await where(page);
    const focusOnBack = await focused(page);
    check(onPage(afterBack, "root"), `Back returns from the ${name} page to the root`, afterBack);
    await openTopic(page, name);
    await page.keyboard.press("Escape");
    const afterEscape = await where(page);
    const focusOnEscape = await focused(page);
    check(onPage(afterEscape, "root"), `Escape returns from the ${name} page to the root`, afterEscape);
    check(
      focusOnOpen === "settings-back" && focusOnBack === "topic:" + name && focusOnEscape === "topic:" + name,
      `the focus goes to Back on the ${name} page and to its row after the return`,
      { focusOnOpen, focusOnBack, focusOnEscape }
    );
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
    const focus = [await focused(page)];
    const backLabel = await textOf(page, "#settings-back-label");
    for (const step of [leave, leave, () => page.keyboard.press("Escape")]) {
      await step();
      steps.push(await where(page));
      focus.push(await focused(page));
    }
    check(
      onPage(steps[0], "password") && backLabel === text("he", "settings.security") && onPage(steps[1], "security") &&
        onPage(steps[2], "root") && onPage(steps[3], "root"),
      `${label} goes from the password page to Security and the root and stays there`,
      { steps, backLabel }
    );
    check(
      same(focus.slice(0, 3), ["cp-current", "change-pw-open", "topic:security"]),
      `${label} from the password page leaves the focus on the row that opened each page`,
      focus
    );
  }
}

async function rootWithoutAccount(page) {
  await pressTab(page, "settings");
  const controls = await visibleControls(page);
  check(
    same(controls, ROOT_WITHOUT_ACCOUNT),
    "without an account the root has no phones and no disconnect",
    controls
  );
  const accountOnly = { phones: await shown(page, "#phones-open"), closing: await shown(page, "#settings-closing") };
  check(!accountOnly.phones && !accountOnly.closing, "without an account the phones row and the closing group are not drawn", accountOnly);
  await rootHasNoWayBack(page);
  const row = await page.evaluate(() => ({
    account: window.__shown("#settings-user"),
    label: document.querySelector("#settings-local .row-label").textContent.trim(),
    desc: document.querySelector("#settings-local .row-desc").textContent.trim(),
    connect: document.getElementById("connect-account-btn").textContent.trim(),
  }));
  check(
    same(row, {
      account: false,
      label: text("en", "settings.localOnlyTitle"),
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
  const locked = await bar(page);
  check(!locked.drawn, "the bar is not drawn on the unlock screen", locked);
}

function readWarningTile(page) {
  return page.evaluate(() => {
    const shapes = (root) => [...root.querySelectorAll("svg > *")].map((el) => [el.tagName, el.getAttribute("d")]);
    const glyph = document.createElement("template");
    glyph.innerHTML = REJECTED_GLYPH;
    const tile = document.querySelector("#settings-local .row-tile");
    return {
      drawn: window.__shown("#settings-local .row-tile svg"),
      hidden: tile.getAttribute("aria-hidden"),
      shapes: shapes(tile),
      triangle: shapes(glyph.content),
    };
  });
}

async function readWarningColours(page, theme) {
  await page.evaluate((name) => setThemeSetting(name), theme);
  await page.waitForFunction((name) => document.documentElement.getAttribute("data-theme") === name, {}, theme);
  await transitionsEnd(page);
  return page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.transition = "none";
    probe.style.color = "var(--warn)";
    probe.style.backgroundColor = "var(--wsoft)";
    document.body.append(probe);
    const { color: warn, backgroundColor: wsoft } = getComputedStyle(probe);
    const tile = document.querySelector("#settings-local .row-tile");
    const colours = {
      icon: getComputedStyle(tile.querySelector("svg")).color,
      background: getComputedStyle(tile).backgroundColor,
      warn,
      wsoft,
    };
    probe.remove();
    return colours;
  });
}

function localOnlyWarning(lang) {
  return async (page) => {
    await pressTab(page, "settings");
    const texts = {
      title: await textOf(page, "#settings-local .row-label"),
      body: await textOf(page, "#settings-local .row-desc"),
      action: await textOf(page, "#connect-account-btn"),
    };
    const expected = {
      title: text(lang, "settings.localOnlyTitle"),
      body: text(lang, "settings.localOnlyDesc"),
      action: text(lang, "settings.connectAccount"),
    };
    check(
      Object.values(expected).every(Boolean) && same(texts, expected) && (await shown(page, "#settings-local")),
      `without an account the warning has its ${lang} title, body and action from the catalog`,
      { texts, expected }
    );

    const tile = await readWarningTile(page);
    check(
      tile.drawn && tile.triangle.length === 2 && same(tile.shapes, tile.triangle),
      `the ${lang} warning shows the triangle that marks a sync problem in the codes list`,
      tile
    );
    check(tile.hidden === "true", `the ${lang} warning hides its tile from screen readers`, tile.hidden);

    const colours = {};
    for (const theme of ["light", "dark"]) {
      colours[theme] = await readWarningColours(page, theme);
      const { icon, background, warn, wsoft } = colours[theme];
      check(icon === warn, `the ${lang} warning icon has the warning colour in the ${theme} theme`, colours[theme]);
      check(background === wsoft, `the ${lang} warning tile has the soft warning background in the ${theme} theme`, colours[theme]);
    }
    check(
      colours.light.icon !== colours.dark.icon && colours.light.background !== colours.dark.background,
      `the ${lang} warning changes its colours with the theme`,
      colours
    );

    await page.evaluate(() => showScreen("firstrun"));
    const choice = { drawn: await shown(page, "#firstrun-local"), text: await textOf(page, "#firstrun-local") };
    check(
      choice.drawn && choice.text === text(lang, "firstrun.local"),
      `the first run screen keeps its own ${lang} text for the use on this computer only`,
      choice
    );
  };
}

function checkInBackground(page, version) {
  return page.evaluate(async (info) => {
    window.__answers.check_for_update = info;
    await window.__csInternals.runUpdateCheck("periodic");
    window.__answers.check_for_update = null;
  }, Object.assign({}, UPDATE, { version }));
}

async function shownUpdate(page) {
  return { shown: await shown(page, "#update-available-panel"), title: await textOf(page, "#update-available-title") };
}

async function foundUpdates(page) {
  await page.waitForFunction(() => window.__calls.some((c) => c.cmd === "check_for_update") && !updateBusy);

  await pressTab(page, "settings");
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

  const focused = () => page.evaluate(() => document.activeElement.id || document.activeElement.getAttribute("data-topic"));
  const foundInBackground = async (version) => {
    const before = { state: await where(page), focus: await focused() };
    await checkInBackground(page, version);
    return {
      before,
      state: await where(page),
      focus: await focused(),
      panelTitle: await textOf(page, "#update-available-title"),
      banner: await shown(page, "#update-banner"),
      bannerText: await textOf(page, "#update-banner-text"),
    };
  };
  const unmoved = (found) =>
    JSON.stringify(found.state) === JSON.stringify(found.before.state) && !!found.focus && found.focus === found.before.focus;

  await page.focus("#update-check-btn");
  const onUpdates = await foundInBackground("0.4.1");
  check(
    onPage(onUpdates.state, "updates") && unmoved(onUpdates) && onUpdates.panelTitle.includes("0.4.1") && !onUpdates.banner,
    "an update found in the background shows in place on the Updates page and leaves the focus",
    onUpdates
  );

  await press(page, "#settings-back");
  const onRoot = await foundInBackground("0.4.2");
  check(
    onPage(onRoot.state, "root") && unmoved(onRoot) && onRoot.banner && onRoot.bannerText.includes("0.4.2"),
    "an update found in the background leaves the root and the focus in place and uses the banner",
    onRoot
  );

  await openTopic(page, "display");
  await page.focus("#theme-select");
  const onTopic = await foundInBackground("0.4.3");
  check(
    onPage(onTopic.state, "display") && unmoved(onTopic) && onTopic.banner && onTopic.bannerText.includes("0.4.3"),
    "an update found in the background leaves another topic page and the focus in place and uses the banner",
    onTopic
  );

  await press(page, "#settings-back");
  await openTopic(page, "updates");
  const afterReturn = await shownUpdate(page);
  check(
    afterReturn.shown && afterReturn.title.includes("0.4.3"),
    "the Updates page shows the version that the banner announced while the user was on another page",
    afterReturn
  );
  await press(page, "#settings-back");
  await openTopic(page, "security");
  await press(page, "#change-pw-open");
  await page.type("#cp-current", randomPassword());
  await checkInBackground(page, "0.4.4");
  const typing = {
    state: await where(page),
    banner: await shown(page, "#update-banner"),
    bannerText: await textOf(page, "#update-banner-text"),
    typedKept: await page.evaluate(() => document.getElementById("cp-current").value.length > 0),
  };
  check(
    onPage(typing.state, "password") && typing.banner && typing.bannerText.includes("0.4.4") && typing.typedKept,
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
  await pressTab(page, "settings");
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

  await pressTab(page, "settings");
  await openTopic(page, "updates");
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
  const fromRoot = { state: await where(page), open: await panelOpen() };
  check(
    leftOpen && onPage(fromDisplay.state, "root") && fromDisplay.open && onPage(fromRoot.state, "root") && fromRoot.open,
    "notes left open on the Updates page do not take an Escape on another page",
    { leftOpen, fromDisplay, fromRoot }
  );

  await pressTab(page, "codes");
  await page.evaluate((info) => window.__csInternals.notifyUpdateAvailable(info), UPDATE);
  await pressTab(page, "settings");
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
    tabs: [...document.querySelectorAll("#bottom-nav .nav-item")].map((el) => el.textContent.trim()),
  }));
  const expected = (lang) => ({
    title: text(lang, "settings.secDisplay"),
    back: text(lang, "settings.title"),
    storage: text(lang, "settings.installed"),
    footerVersionLabel: text(lang, "settings.version"),
    footerInstall: text(lang, "settings.installInstalled"),
    tabs: barTexts(lang),
  });

  await pressTab(page, "settings");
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

  await pressTab(page, "settings");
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

  await pressTab(page, "settings");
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

  await pressTab(page, "settings");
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

async function openPhonesPage(page) {
  await press(page, "#phones-open");
  await page.waitForFunction(() => window.currentScreen === "phones" && window.__shown("#phones-list .group"));
}

async function changePhoneWithoutSaving(page) {
  await press(page, PHONE_LIST_BUTTON);
  await press(page, `[data-add-cred][data-phone-id="${LAST_PHONE}"]`);
  await page.waitForFunction((s) => window.__shown(s), {}, PHONE_SAVE_BUTTON);
}

async function barWithAccount(page) {
  const main = await bar(page);
  check(
    main.drawn && same(main.tabs, TABS) && same(main.texts, barTexts("he")),
    "the bar has Codes, Account and Settings with their Hebrew catalog names",
    main
  );
  check(main.lefts[0] > main.lefts[1] && main.lefts[1] > main.lefts[2], "in Hebrew the tabs run from right to left", main.lefts);
  check(marks(main, "codes"), "the codes mark the Codes tab", main);

  await pressTab(page, "account");
  await page.waitForFunction(() => window.currentScreen === "account" && window.__shown("#account-content"));
  const account = await bar(page);
  check(marks(account, "account"), "the account page marks the Account tab", account);

  await pressTab(page, "settings");
  const root = { state: await where(page), bar: await bar(page) };
  check(onPage(root.state, "root") && marks(root.bar, "settings"), "the settings root marks the Settings tab", root);

  for (const name of TOPIC_NAMES) {
    await openTopic(page, name);
    const topic = { state: await where(page), bar: await bar(page) };
    check(onPage(topic.state, name) && marks(topic.bar, "settings"), `the ${name} page marks the Settings tab`, topic);
    await press(page, "#settings-back");
  }

  await openPhonesPage(page);
  const phones = await bar(page);
  check(marks(phones, "settings"), "the phones page marks the Settings tab", phones);
  await press(page, "#phones-back");

  await openTopic(page, "security");
  await press(page, "#change-pw-open");
  const password = { state: await where(page), bar: await bar(page) };
  await press(page, "#settings-back");
  const security = { state: await where(page), bar: await bar(page) };
  check(onPage(password.state, "password") && !password.bar.drawn, "the bar is not drawn on the password page", password);
  check(onPage(security.state, "security") && marks(security.bar, "settings"), "the bar returns with the Security page", security);

  await pressTab(page, "codes");
  const codes = { state: await where(page), bar: await bar(page) };
  check(codes.state.screen === "main" && marks(codes.bar, "codes"), "the Codes tab returns to the codes", codes);

  await page.evaluate((id) => window.__csInternals.enterSelectMode(id), CODES[0].id);
  const selecting = await bar(page);
  await page.evaluate(() => window.__csInternals.exitSelectMode());
  const selected = await bar(page);
  check(!selecting.drawn && marks(selected, "codes"), "the bar is not drawn while codes are being selected", { selecting, selected });

  await page.evaluate((id) => window.__csInternals.openEdit(id), CODES[0].id);
  const editing = { state: await where(page), bar: await bar(page) };
  check(editing.state.screen === "edit" && !editing.bar.drawn, "the bar is not drawn on the edit screen", editing);
}

async function barWithoutAccount(page) {
  const main = await bar(page);
  check(
    main.drawn && same(main.tabs, TABS) && same(main.texts, barTexts("en")),
    "without an account the bar has the same three tabs with their English catalog names",
    main
  );
  check(main.lefts[0] < main.lefts[1] && main.lefts[1] < main.lefts[2], "in English the tabs run from left to right", main.lefts);
  check(marks(main, "codes"), "without an account the codes mark the Codes tab", main);

  await pressTab(page, "settings");
  const root = { state: await where(page), bar: await bar(page) };
  check(onPage(root.state, "root") && marks(root.bar, "settings"), "without an account the settings root marks the Settings tab", root);

  await openTopic(page, "about");
  const topic = { state: await where(page), bar: await bar(page) };
  check(onPage(topic.state, "about") && marks(topic.bar, "settings"), "without an account a topic page marks the Settings tab", topic);
}

function settingsTabWithoutCalls(page) {
  return page.evaluate(async () => {
    const callsSettled = () => new Promise((resolve) => { setTimeout(resolve, 100); });
    await callsSettled();
    const before = window.__calls.length;
    document.querySelector('#bottom-nav [data-tab="settings"]').click();
    await callsSettled();
    return window.__calls.slice(before).map((call) => call.cmd);
  });
}

async function settingsTab(page) {
  await pressTab(page, "settings");
  const focusFromCodes = await focused(page);

  for (const tab of ["codes", "account"]) {
    await openTopic(page, "display");
    await pressTab(page, tab);
    await page.waitForFunction((screen) => window.currentScreen === screen, {}, tab === "codes" ? "main" : "account");
    await pressTab(page, "settings");
    const state = await where(page);
    check(onPage(state, "root"), `the Settings tab from the ${tab} tab opens the root after a topic page was left open`, state);
  }

  await openTopic(page, "general");
  await pressTab(page, "settings");
  const fromTopic = { state: await where(page), focus: await focused(page) };
  check(
    focusFromCodes === "tab:settings" && onPage(fromTopic.state, "root") && fromTopic.focus === "tab:settings",
    "the Settings tab keeps the focus when it opens the root from the codes and from a topic page",
    { focusFromCodes, fromTopic }
  );

  const onRoot = { calls: await settingsTabWithoutCalls(page), state: await where(page) };
  check(onRoot.calls.length === 0 && onPage(onRoot.state, "root"), "the Settings tab on the root changes nothing and asks the backend nothing", onRoot);
}

async function foundUpdateStays(page) {
  await page.waitForFunction(() => window.__calls.some((c) => c.cmd === "check_for_update") && !updateBusy);
  await pressTab(page, "settings");
  await openTopic(page, "updates");
  await page.evaluate((info) => window.__csInternals.notifyUpdateAvailable(info), UPDATE);
  const found = { state: await where(page), panel: await shown(page, "#update-available-panel") };
  check(onPage(found.state, "updates") && found.panel, "a found update is shown on the Updates page", found);

  for (const [label, open] of [
    ["a topic page", async () => {}],
    ["the phones page", () => openPhonesPage(page)],
  ]) {
    await open();
    const calls = await settingsTabWithoutCalls(page);
    const root = await where(page);
    check(onPage(root, "root") && calls.length === 0, `the Settings tab from ${label} shows the root and asks the backend nothing`, { root, calls });
    await openTopic(page, "updates");
    const panel = await shownUpdate(page);
    check(panel.shown && panel.title.includes(UPDATE.version), `the found update is still shown after the Settings tab from ${label}`, panel);
    await press(page, "#settings-back");
  }

  await openPhonesPage(page);
  await checkInBackground(page, "0.4.5");
  await settingsTabWithoutCalls(page);
  await openTopic(page, "updates");
  const afterPhones = await shownUpdate(page);
  check(
    afterPhones.shown && afterPhones.title.includes("0.4.5"),
    "the Updates page shows a newer version that was found while the phones page was open",
    afterPhones
  );
}

async function rootGroups(page) {
  await pressTab(page, "settings");
  const rows = await page.evaluate(() => {
    const drawn = (id, part) => window.__shown(`#${id} ${part}`);
    const groups = [...document.querySelectorAll('#screen-settings [data-page="root"] .group')].filter((el) => el.getClientRects().length > 0);
    return {
      phones: {
        text: document.getElementById("phones-open").textContent.trim(),
        tile: drawn("phones-open", ".row-tile svg"),
        chevron: drawn("phones-open", ".row-chevron"),
      },
      lock: {
        text: document.getElementById("lock-now-btn").textContent.trim(),
        tile: drawn("lock-now-btn", ".row-tile svg"),
      },
      groups: groups.map((el) => el.id || [...el.querySelectorAll("button")].map((button) => button.id).join()),
    };
  });
  check(same(rows.phones, { text: text("en", "phones.title"), tile: true, chevron: true }), "the phones row has its catalog name, a tile and a chevron", rows.phones);
  check(same(rows.lock, { text: text("en", "settings.lockVault"), tile: true }), "the lock row has its catalog name and a tile", rows.lock);
  check(
    same(rows.groups, ["settings-user", "lock-now-btn", "settings-topics", "settings-closing"]),
    "the lock has a group of its own between the account and the topics",
    rows.groups
  );
}

async function phonesPage(page) {
  await pressTab(page, "settings");
  const callsBefore = await countCalls(page, "phones_list");
  await openPhonesPage(page);
  const opened = {
    calls: (await countCalls(page, "phones_list")) - callsBefore,
    phones: await page.evaluate(() => document.querySelectorAll("#phones-list .phone-number").length),
  };
  check(opened.calls === 1 && opened.phones === PHONES.length, "the phones row opens the phones page and loads its phones once", opened);

  const back = await page.evaluate(() => {
    const el = document.getElementById("phones-back");
    return { drawn: window.__shown("#phones-back"), label: el.textContent.trim(), title: el.title, name: el.getAttribute("aria-label") };
  });
  check(
    same(back, { drawn: true, label: text("he", "settings.title"), title: text("he", "common.back"), name: text("he", "common.back") }),
    "the phones page leads back to Settings and names the control Back",
    back
  );

  for (const [label, leave] of [
    ["Back", () => press(page, "#phones-back")],
    ["Escape", () => page.keyboard.press("Escape")],
  ]) {
    await leave();
    const after = { state: await where(page), focus: await focused(page) };
    check(
      onPage(after.state, "root") && after.focus === "phones-open",
      `${label} returns from the phones page to the root with the focus on the phones row`,
      after
    );
    await openPhonesPage(page);
  }
}

async function phonesEscape(page) {
  const readPhone = () => page.evaluate((list, save, id) => ({
    screen: window.currentScreen,
    list: window.__shown(".code-dropdown:not(.hidden)"),
    save: window.__shown(save),
    codes: document.querySelectorAll(`[data-remove-cred][data-phone-id="${id}"]`).length,
  }), PHONE_LIST_BUTTON, PHONE_SAVE_BUTTON, LAST_PHONE);

  await pressTab(page, "settings");
  await openPhonesPage(page);
  await changePhoneWithoutSaving(page);
  await press(page, PHONE_LIST_BUTTON);
  await page.focus(`[data-search-phone-id="${LAST_PHONE}"]`);
  const open = await readPhone();
  check(same(open, { screen: "phones", list: true, save: true, codes: CODES.length }), "a phone with an unsaved change shows its list of codes", open);

  await page.keyboard.press("Escape");
  const first = { phone: await readPhone(), focus: await focused(page) };
  check(
    same(first.phone, { screen: "phones", list: false, save: true, codes: CODES.length }) && first.focus === "code list of " + LAST_PHONE,
    "the first Escape closes only the list of codes, keeps the unsaved change and focuses the button that opened it",
    first
  );

  await page.keyboard.press("Escape");
  const second = { state: await where(page), focus: await focused(page), saved: await countCalls(page, "phone_set_credentials") };
  check(
    onPage(second.state, "root") && second.focus === "phones-open" && second.saved === 0,
    "the next Escape returns to the root without saving",
    second
  );
}

function readChips(page, phoneId) {
  return page.evaluate((id) => {
    const card = document.querySelector(`[data-toggle-all="${id}"]`).closest(".group");
    return [...card.querySelectorAll(".assoc-tag")].map((chip) => {
      const label = chip.querySelector(".assoc-tag-label");
      const account = chip.querySelector(".assoc-tag-account");
      const remove = chip.querySelector("button.tag-remove");
      return {
        position: chip.querySelector(".tag-position").textContent,
        label: label.textContent,
        account: account && account.textContent,
        accountUnderLabel: account && account.getBoundingClientRect().top >= label.getBoundingClientRect().bottom,
        removeName: remove.getAttribute("aria-label"),
        removeTitle: remove.getAttribute("title"),
      };
    });
  }, phoneId);
}

function measureChip(page, phoneId, codeId, textSelector) {
  return page.evaluate((phone, code, selector) => {
    const box = (el) => {
      const { left, right, top, bottom, width, height } = el.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    const remove = document.querySelector(`[data-remove-cred="${code}"][data-phone-id="${phone}"]`);
    const chip = remove.closest(".assoc-tag");
    const cut = chip.querySelector(selector);
    return {
      windowWidth: window.innerWidth,
      card: box(chip.closest(".group")),
      chip: box(chip),
      remove: box(remove),
      text: box(cut),
      scrollWidth: cut.scrollWidth,
      clientWidth: cut.clientWidth,
    };
  }, phoneId, codeId, textSelector);
}

function isInside(inner, outer) {
  return inner.left >= outer.left && inner.right <= outer.right && inner.top >= outer.top && inner.bottom <= outer.bottom;
}

function expectedChips(lang, codeIds) {
  return codeIds.map((codeId, i) => {
    const { label, account } = CHIP_CODES.find((code) => code.server_id === codeId);
    const removeText = text(lang, "phones.removeCode").split("{name}").join(account ? `${label} (${account})` : label);
    return {
      position: String(i + 1),
      label,
      account: account || null,
      accountUnderLabel: account ? true : null,
      removeName: removeText,
      removeTitle: removeText,
    };
  });
}

function phoneChips(lang) {
  return async (page) => {
    await pressTab(page, "settings");
    await openPhonesPage(page);
    await transitionsEnd(page);

    for (const [card, name] of [[FIRST_CARD, "first"], [SECOND_CARD, "second"]]) {
      const chips = await readChips(page, card.id);
      const expected = expectedChips(lang, card.codes);
      const pick = (list, keys) => list.map((chip) => keys.map((key) => chip[key]));
      const content = ["position", "label", "account", "accountUnderLabel"];
      const removal = ["removeName", "removeTitle"];
      check(
        same(pick(chips, content), pick(expected, content)),
        `the chips of the ${name} phone in ${lang} show their number, the service and the account under it, or the service alone`,
        pick(chips, content)
      );
      check(
        same(pick(chips, removal), pick(expected, removal)),
        `the remove buttons of the ${name} phone in ${lang} are named by the service and the account of their chip`,
        { shown: pick(chips, removal), expected: pick(expected, removal) }
      );
      const assign = await textOf(page, `[data-toggle-dropdown="${card.id}"]`);
      check(assign === text(lang, "phones.addCode"), `the assign button of the ${name} phone has its ${lang} text from the catalog`, assign);
    }

    for (const [codeId, selector, name] of [
      ["server-long-account", ".assoc-tag-account", "a long account"],
      ["server-long-name", ".assoc-tag-label", "a long service name"],
    ]) {
      const size = await measureChip(page, FIRST_CARD.id, codeId, selector);
      check(
        size.windowWidth === 420 && size.chip.width <= size.card.width && isInside(size.chip, size.card),
        `the chip with ${name} in ${lang} stays inside its card`,
        size
      );
      check(
        size.clientWidth > 0 && size.scrollWidth > size.clientWidth && isInside(size.text, size.chip),
        `${name} in ${lang} is cut inside its chip`,
        size
      );
      check(
        size.remove.width === 20 && size.remove.height === 20 && isInside(size.remove, size.card),
        `the remove button of the chip with ${name} in ${lang} keeps its size inside the card`,
        size
      );
    }
  };
}

function readCard(page, { id }) {
  return page.evaluate((phoneId) => {
    const drawn = (el) => el.getClientRects().length > 0;
    const toggle = document.querySelector(`[data-toggle-all="${phoneId}"]`);
    const card = toggle.closest(".group");
    return {
      all: toggle.checked,
      codes: [...card.querySelectorAll(".assoc-tag")].filter(drawn).map((chip) => chip.querySelector("[data-remove-cred]").dataset.removeCred),
      save: [...card.querySelectorAll("[data-save-credentials]")].some(drawn),
    };
  }, id);
}

function allCodesCard(save) {
  return { all: true, codes: [], save };
}

function listCard(codes, save) {
  return { all: false, codes, save };
}

function without(codes, removed) {
  return codes.filter((code) => code !== removed);
}

async function flipSwitch(page, card) {
  await press(page, `[data-toggle-all="${card.id}"]`);
}

async function removeChip(page, card, codeId) {
  await press(page, `[data-remove-cred="${codeId}"][data-phone-id="${card.id}"]`);
}

async function assignCode(page, card, codeId) {
  await press(page, `[data-toggle-dropdown="${card.id}"]`);
  await press(page, `[data-add-cred="${codeId}"][data-phone-id="${card.id}"]`);
}

async function startSave(page, card) {
  await press(page, `[data-save-credentials="${card.id}"]`);
}

async function saveCard(page, card) {
  await startSave(page, card);
  await page.waitForFunction(() => !document.querySelector(".phone-save-btn:disabled"));
}

async function holdSave(page, card) {
  await page.evaluate(() => window.__hold("phone_set_credentials"));
  await startSave(page, card);
}

async function answerHeldSave(page) {
  await page.evaluate(async () => {
    window.__release("phone_set_credentials", null);
    await new Promise((resolve) => setTimeout(resolve));
  });
}

async function leavePhones(page) {
  await press(page, "#phones-back");
}

async function reopenPhones(page) {
  await leavePhones(page);
  await openPhonesPage(page);
}

function sentSaves(page) {
  return page.evaluate(() => window.__calls.filter((call) => call.cmd === "phone_set_credentials").map((call) => call.args));
}

async function savesOnlyOnRequest(page) {
  await pressTab(page, "settings");
  await openPhonesPage(page);
  const opened = await readCard(page, FIRST_CARD);
  check(same(opened, listCard(FIRST_CARD.codes, false)), "a phone without a change has no Save", opened);

  for (const [name, change] of [
    ["turning the switch on", () => flipSwitch(page, FIRST_CARD)],
    ["turning the switch off", () => flipSwitch(page, FIRST_CARD)],
    ["removing a chip", () => removeChip(page, FIRST_CARD, "server-mail-home")],
    ["assigning a code", () => assignCode(page, FIRST_CARD, BANK_CODE)],
  ]) {
    await change();
    const sent = await sentSaves(page);
    check(sent.length === 0, `${name} sends nothing before Save`, sent);
  }

  const edited = [...without(FIRST_CARD.codes, "server-mail-home"), BANK_CODE];
  const beforeSave = await readCard(page, FIRST_CARD);
  await saveCard(page, FIRST_CARD);
  const list = { beforeSave, sent: await sentSaves(page), card: await readCard(page, FIRST_CARD) };
  check(
    same(list, { beforeSave: listCard(edited, true), sent: [{ id: FIRST_CARD.id, csv: edited.join(",") }], card: listCard(edited, false) }),
    "Save sends the list of its phone once, in the order of the chips, and then goes away",
    list
  );

  for (const codeId of SECOND_CARD.codes) await removeChip(page, SECOND_CARD, codeId);
  await saveCard(page, SECOND_CARD);
  const empty = { sent: (await sentSaves(page)).slice(1), card: await readCard(page, SECOND_CARD) };
  check(
    same(empty, { sent: [{ id: SECOND_CARD.id, csv: "" }], card: listCard([], false) }),
    "Save sends an empty list of its phone once as an empty text",
    empty
  );

  await flipSwitch(page, FIRST_CARD);
  await saveCard(page, FIRST_CARD);
  const all = { sent: (await sentSaves(page)).slice(2), card: await readCard(page, FIRST_CARD) };
  check(
    same(all, { sent: [{ id: FIRST_CARD.id, csv: null }], card: allCodesCard(false) }),
    "Save with the switch on sends all codes for its phone once",
    all
  );
}

async function pointerClick(page, selector) {
  await page.waitForFunction(
    (s) =>
      new Promise((resolve) => {
        const target = document.querySelector(s);
        if (!target) return resolve(false);
        target.scrollIntoView({ block: "nearest" });
        const place = () => JSON.stringify(target.getBoundingClientRect());
        const first = place();
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const box = target.getBoundingClientRect();
            const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
            resolve(target.isConnected && place() === first && !!top && target.contains(top));
          })
        );
      }),
    {},
    selector
  );
  await page.click(selector);
}

async function pointerChangesAndSave(page) {
  await pressTab(page, "settings");
  await openPhonesPage(page);
  const ofCard = (selector) => `${selector}[data-phone-id="${FIRST_CARD.id}"]`;
  const switchTrack = `.switch:has([data-toggle-all="${FIRST_CARD.id}"]) .switch-track`;

  await pointerClick(page, switchTrack);
  const on = await readCard(page, FIRST_CARD);
  await pointerClick(page, switchTrack);
  const off = await readCard(page, FIRST_CARD);
  check(
    same({ on, off }, { on: allCodesCard(true), off: listCard(FIRST_CARD.codes, false) }),
    "a pointer click on the drawn switch turns all codes on and off again",
    { on, off }
  );

  await pointerClick(page, ofCard('[data-remove-cred="server-mail-home"]'));
  await pointerClick(page, `[data-toggle-dropdown="${FIRST_CARD.id}"]`);
  await pointerClick(page, ofCard(`[data-add-cred="${BANK_CODE}"]`));
  const edited = [...without(FIRST_CARD.codes, "server-mail-home"), BANK_CODE];
  const beforeSave = await readCard(page, FIRST_CARD);
  await pointerClick(page, `[data-save-credentials="${FIRST_CARD.id}"]`);
  await page.waitForFunction(() => !document.querySelector(".phone-save-btn:disabled"));
  const saved = { beforeSave, sent: await sentSaves(page), card: await readCard(page, FIRST_CARD) };
  check(
    same(saved, { beforeSave: listCard(edited, true), sent: [{ id: FIRST_CARD.id, csv: edited.join(",") }], card: listCard(edited, false) }),
    "pointer clicks on a chip's remove button, the assign button, a code in the list and Save change and save the phone's list",
    saved
  );
}

async function switchKeepsChips(page) {
  await pressTab(page, "settings");
  await openPhonesPage(page);

  const throughSwitch = async () => {
    await flipSwitch(page, FIRST_CARD);
    const on = await readCard(page, FIRST_CARD);
    await flipSwitch(page, FIRST_CARD);
    return { on, off: await readCard(page, FIRST_CARD) };
  };

  const stored = await throughSwitch();
  check(
    same(stored, { on: allCodesCard(true), off: listCard(FIRST_CARD.codes, false) }),
    "the switch hides the chips, and turning it off brings the same chips back in order without a Save",
    stored
  );

  const shorter = without(FIRST_CARD.codes, "server-bare");
  await removeChip(page, FIRST_CARD, "server-bare");
  const removed = await throughSwitch();
  check(
    same(removed, { on: allCodesCard(true), off: listCard(shorter, true) }),
    "a list with a removed chip comes back edited after the switch, with Save",
    removed
  );

  await reopenPhones(page);
  await assignCode(page, FIRST_CARD, BANK_CODE);
  const assigned = await throughSwitch();
  check(
    same(assigned, { on: allCodesCard(true), off: listCard([...FIRST_CARD.codes, BANK_CODE], true) }),
    "an assigned code comes back in its place after the switch, with Save",
    assigned
  );

  await reopenPhones(page);
  await flipSwitch(page, FIRST_CARD);
  await saveCard(page, FIRST_CARD);
  const savedAll = await readCard(page, FIRST_CARD);
  await flipSwitch(page, FIRST_CARD);
  const afterSave = { savedAll, off: await readCard(page, FIRST_CARD) };
  check(
    same(afterSave, { savedAll: allCodesCard(false), off: listCard([], true) }),
    "after all codes are saved, turning the switch off gives an empty list",
    afterSave
  );

  await reopenPhones(page);
  await flipSwitch(page, FIRST_CARD);
  await flipSwitch(page, SECOND_CARD);
  await saveCard(page, FIRST_CARD);
  const secondOn = await readCard(page, SECOND_CARD);
  await flipSwitch(page, SECOND_CARD);
  await flipSwitch(page, FIRST_CARD);
  const apart = { secondOn, second: await readCard(page, SECOND_CARD), first: await readCard(page, FIRST_CARD) };
  check(
    same(apart, { secondOn: allCodesCard(true), second: listCard(SECOND_CARD.codes, false), first: listCard([], true) }),
    "saving all codes for one phone keeps the hidden chips of the other phone",
    apart
  );
}

async function failedAndHeldSaves(page) {
  await pressTab(page, "settings");
  await openPhonesPage(page);
  const shorter = without(FIRST_CARD.codes, "server-long-account");
  const longer = [...shorter, BANK_CODE];

  await removeChip(page, FIRST_CARD, "server-long-account");
  await flipSwitch(page, FIRST_CARD);
  await page.evaluate(() => { window.__errors.phone_set_credentials = "network_error"; });
  await saveCard(page, FIRST_CARD);
  await page.waitForFunction((message) => document.getElementById("toast").textContent === message, {}, text("en", "errors.network_error"));
  const failed = await readCard(page, FIRST_CARD);
  await page.evaluate(() => { delete window.__errors.phone_set_credentials; });
  await flipSwitch(page, FIRST_CARD);
  const afterFailure = { failed, off: await readCard(page, FIRST_CARD) };
  check(
    same(afterFailure, { failed: allCodesCard(true), off: listCard(shorter, true) }),
    "a failed Save leaves the switch on with Save, and turning it off brings back the exact chips",
    afterFailure
  );

  await reopenPhones(page);
  await flipSwitch(page, FIRST_CARD);
  await holdSave(page, FIRST_CARD);
  await flipSwitch(page, FIRST_CARD);
  const offWhileHeld = await readCard(page, FIRST_CARD);
  await answerHeldSave(page);
  const allAnswered = { offWhileHeld, answered: await readCard(page, FIRST_CARD) };
  check(
    same(allAnswered, { offWhileHeld: listCard(FIRST_CARD.codes, false), answered: listCard(FIRST_CARD.codes, true) }),
    "a switch turned off while all codes are being saved keeps its chips, and Save shows after the answer",
    allAnswered
  );

  await reopenPhones(page);
  await removeChip(page, FIRST_CARD, "server-long-account");
  await holdSave(page, FIRST_CARD);
  await flipSwitch(page, FIRST_CARD);
  await answerHeldSave(page);
  const onAfterAnswer = await readCard(page, FIRST_CARD);
  await flipSwitch(page, FIRST_CARD);
  const listAnswered = { onAfterAnswer, off: await readCard(page, FIRST_CARD) };
  check(
    same(listAnswered, { onAfterAnswer: allCodesCard(true), off: listCard(shorter, false) }),
    "a switch turned on while a list is being saved still brings the saved chips back",
    listAnswered
  );

  for (const [name, save, answer] of [
    ["while the list is being saved", holdSave, answerHeldSave],
    ["after the list is saved", saveCard, async () => {}],
  ]) {
    await reopenPhones(page);
    await removeChip(page, FIRST_CARD, "server-long-account");
    await save(page, FIRST_CARD);
    await assignCode(page, FIRST_CARD, BANK_CODE);
    await answer(page);
    const changed = await readCard(page, FIRST_CARD);
    await removeChip(page, FIRST_CARD, BANK_CODE);
    const undone = await readCard(page, FIRST_CARD);
    check(same(changed, listCard(longer, true)), `a code assigned ${name} is a new change with Save`, changed);
    check(same(undone, listCard(shorter, false)), `removing the code assigned ${name} returns to the saved list without Save`, undone);
  }
}

async function leavingDropsChanges(page) {
  await pressTab(page, "settings");
  await openPhonesPage(page);

  await removeChip(page, FIRST_CARD, "server-marked");
  await flipSwitch(page, FIRST_CARD);
  const changed = await readCard(page, FIRST_CARD);
  await reopenPhones(page);
  const returned = { changed, reopened: await readCard(page, FIRST_CARD), sent: await sentSaves(page) };
  check(
    same(returned, { changed: allCodesCard(true), reopened: listCard(FIRST_CARD.codes, false), sent: [] }),
    "leaving the page drops an unsaved change and shows the stored list again",
    returned
  );

  await removeChip(page, FIRST_CARD, "server-marked");
  await holdSave(page, FIRST_CARD);
  await reopenPhones(page);
  await answerHeldSave(page);
  const lateList = await readCard(page, FIRST_CARD);
  check(same(lateList, listCard(FIRST_CARD.codes, false)), "a late answer for a list leaves the newly loaded card as it was loaded", lateList);

  await flipSwitch(page, FIRST_CARD);
  await holdSave(page, FIRST_CARD);
  await reopenPhones(page);
  await flipSwitch(page, FIRST_CARD);
  await answerHeldSave(page);
  const lateOn = await readCard(page, FIRST_CARD);
  await flipSwitch(page, FIRST_CARD);
  const lateAll = { lateOn, off: await readCard(page, FIRST_CARD) };
  check(
    same(lateAll, { lateOn: allCodesCard(true), off: listCard(FIRST_CARD.codes, false) }),
    "a late answer for all codes leaves the hidden chips of the newly loaded card",
    lateAll
  );

  await page.evaluate((id) => {
    window.__answers.phones_list = window.__answers.phones_list.map((phone) => (phone.id === id ? { ...phone, totp_credential_ids: null } : phone));
  }, FIRST_CARD.id);
  await reopenPhones(page);
  await flipSwitch(page, FIRST_CARD);
  await assignCode(page, FIRST_CARD, BANK_CODE);
  const assigned = await readCard(page, FIRST_CARD);
  await flipSwitch(page, FIRST_CARD);
  await reopenPhones(page);
  const storedAll = await readCard(page, FIRST_CARD);
  await flipSwitch(page, FIRST_CARD);
  const dropped = { assigned, storedAll, off: await readCard(page, FIRST_CARD) };
  check(
    same(dropped, { assigned: listCard([BANK_CODE], true), storedAll: allCodesCard(false), off: listCard([], true) }),
    "chips hidden by the switch are gone after leaving the page",
    dropped
  );
}

async function accountTabWithoutAccount(page) {
  const origins = {
    "the codes": { open: () => pressTab(page, "codes"), returned: (state) => state.screen === "main", tab: "codes" },
    "the settings root": { open: () => pressTab(page, "settings"), returned: (state) => onPage(state, "root"), tab: "settings" },
    "a topic page": { open: () => openTopic(page, "general"), returned: (state) => onPage(state, "general"), tab: "settings" },
  };
  for (const [label, origin] of Object.entries(origins)) {
    await origin.open();
    await pressTab(page, "account");
    const connect = { state: await where(page), bar: await bar(page), asked: await countCalls(page, "account_info") };
    check(
      connect.state.screen === "connect" && !connect.bar.drawn && connect.asked === 0,
      `without an account the Account tab opens the connect screen without the bar from ${label}`,
      connect
    );
    await press(page, "#connect-back");
    const after = { state: await where(page), bar: await bar(page) };
    check(origin.returned(after.state) && marks(after.bar, origin.tab), `Back on the connect screen returns to ${label}`, after);
  }
}

async function tabReachesBar(page, presses) {
  await transitionsEnd(page);
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press("Tab");
    if (await page.evaluate(() => !!document.activeElement.closest(".nav-item"))) return true;
  }
  return false;
}

async function barUnderDialogs(page) {
  const SHORT_ENOUGH_TO_SCROLL = 200;
  await resizeWindow(page, SHORT_ENOUGH_TO_SCROLL);
  const scrollTop = () => page.evaluate(() => document.getElementById("settings-scroll").scrollTop);

  for (const { dialog, from, open, close } of [
    { dialog: "#disconnect-modal", from: "root", open: "#disconnect-btn", close: "#disconnect-cancel" },
    { dialog: "#export-modal", from: "data", open: "#export-open", close: "#export-cancel" },
    { dialog: "#import-modal", from: "data", open: "#import-open", close: "#import-cancel" },
  ]) {
    await pressTab(page, "settings");
    if (from !== "root") await openTopic(page, from);
    await transitionsEnd(page);
    await page.evaluate(() => { document.getElementById("settings-scroll").scrollTop = 30; });
    const before = await scrollTop();
    const openDialog = async () => {
      await press(page, open);
      await page.waitForFunction((s) => window.__shown(s), {}, dialog);
      return bar(page);
    };
    const closeDialog = async () => {
      await press(page, close);
      return { dialog: await shown(page, dialog), bar: await bar(page), before, scrollTop: await scrollTop(), state: await where(page) };
    };

    const under = { bar: await openDialog(), scrollTop: await scrollTop() };
    const after = await closeDialog();
    check(under.bar.visibility === "hidden" && !under.bar.drawn, `${dialog} hides the bar`, under);
    check(
      !after.dialog && onPage(after.state, from) && marks(after.bar, "settings"),
      `closing ${dialog} brings the bar back over the same page`,
      after
    );
    check(
      before > 0 && under.scrollTop === before && after.scrollTop === before,
      `opening and closing ${dialog} does not move the page under it`,
      { before, under: under.scrollTop, after: after.scrollTop }
    );

    await openDialog();
    const reached = await tabReachesBar(page, 40);
    const afterTabs = await closeDialog();
    check(!reached, `40 presses of Tab in ${dialog} never land on the bar`, { reached });
    check(marks(afterTabs.bar, "settings"), `closing ${dialog} after the Tab presses brings the bar back`, afterTabs);
    const reachedAgain = await tabReachesBar(page, 40);
    check(reachedAgain, `after ${dialog} closes the Tab key reaches the bar again`, { reachedAgain });
  }
}

async function confirmDisconnect(page) {
  await page.waitForFunction(() => window.__shown("#disconnect-modal"));
  await page.evaluate((unlinked, policy) => {
    window.__answers.disconnect = { outcome: "disconnected", server_unreachable: false };
    window.__answers.link_status = unlinked;
    window.__answers.policy_status = policy;
  }, UNLINKED, POLICY);
  await press(page, "#disconnect-confirm");
  await page.waitForFunction(() => !window.__shown("#disconnect-modal"));
  return { state: await where(page), bar: await bar(page), linked: await page.evaluate(() => window.__csInternals.getState().linkState.linked) };
}

async function disconnectFromSettings(page) {
  await pressTab(page, "settings");
  await press(page, "#disconnect-btn");
  const after = await confirmDisconnect(page);
  const controls = await visibleControls(page);
  check(
    !after.linked && onPage(after.state, "root") && marks(after.bar, "settings") && same(controls, ROOT_WITHOUT_ACCOUNT),
    "a disconnect confirmed in Settings stays on the root, which turns into the one without an account",
    { after, controls }
  );
}

async function disconnectFromAccount(page) {
  await pressTab(page, "account");
  await press(page, "#account-disconnect-btn");
  const after = await confirmDisconnect(page);
  check(
    !after.linked && after.state.screen === "main" && marks(after.bar, "codes"),
    "a disconnect confirmed on the account page lands on the codes",
    after
  );
}

async function disconnectFromPhones(page) {
  await pressTab(page, "settings");
  await openPhonesPage(page);
  await page.evaluate(async (required) => {
    window.__answers.policy_status = required;
    await refreshOrgPolicy();
  }, UPDATE_REQUIRED);
  await press(page, "#policy-update-disconnect");
  const under = await where(page);
  const after = await confirmDisconnect(page);
  check(
    under.screen === "phones" && !after.linked && after.state.screen === "main" && marks(after.bar, "codes"),
    "a disconnect confirmed over the phones page lands on the codes",
    { under, after }
  );
}

const LINKED_PAGES = {
  "the account page": async (page) => {
    await pressTab(page, "account");
    await page.waitForFunction(() => window.__shown("#account-content"));
  },
  "the phones page": async (page) => {
    await pressTab(page, "settings");
    await openPhonesPage(page);
  },
  "a settings topic page": async (page) => {
    await pressTab(page, "settings");
    await openTopic(page, "security");
  },
};

async function disconnectByServer(page, name) {
  await LINKED_PAGES[name](page);
  const before = await where(page);
  await page.evaluate(async (unlinked) => {
    window.__answers.link_status = unlinked;
    await window.__emit("account-unlinked");
  }, UNLINKED);
  await page.waitForFunction(() => window.__shown("#unlinked-modal"));
  const during = { state: await where(page), bar: await bar(page) };
  check(
    before.screen !== "main" && during.state.screen === "main" && !during.bar.drawn,
    `a disconnect by the server on ${name} moves to the codes and says so`,
    { before, during }
  );

  await press(page, "#unlinked-ok");
  const after = { notice: await shown(page, "#unlinked-modal"), state: await where(page), bar: await bar(page) };
  check(!after.notice && after.state.screen === "main" && marks(after.bar, "codes"), "closing the notice leaves the Codes tab marked", after);

  await pressTab(page, "settings");
  const root = { state: await where(page), controls: await visibleControls(page) };
  check(onPage(root.state, "root") && same(root.controls, ROOT_WITHOUT_ACCOUNT), "Settings then opens on the root without an account", root);
}

async function measureEnd(page, screen) {
  await transitionsEnd(page);
  return page.evaluate((s) => {
    const scroller = document.querySelector(`#screen-${s} .page-scroll`);
    const control = [...scroller.querySelectorAll("button, input, select, textarea")].filter((el) => el.getClientRects().length > 0).pop();
    const visiblePart = control.closest(".switch") || control;
    const barTop = document.getElementById("bottom-nav").getBoundingClientRect().top;
    const describe = (el) => (el ? el.id || el.className || el.tagName : null);

    scroller.scrollTop = scroller.scrollHeight;
    const end = visiblePart.getBoundingClientRect();
    const hit = document.elementFromPoint(end.left + end.width / 2, end.top + end.height / 2);
    const contentBottom = Math.max(
      ...[...scroller.querySelectorAll("*")].filter((el) => el.getClientRects().length > 0).map((el) => el.getBoundingClientRect().bottom)
    );

    document.activeElement.blur();
    scroller.scrollTop = 0;
    const startBottom = visiblePart.getBoundingClientRect().bottom;
    control.focus();
    const focused = visiblePart.getBoundingClientRect();
    return {
      control: describe(control),
      barTop,
      endBottom: end.bottom,
      contentBottom,
      hit: describe(hit),
      hitsControl: visiblePart.contains(hit),
      startsUnderBar: startBottom > barTop,
      hasFocus: document.activeElement === control,
      focusTop: focused.top - scroller.getBoundingClientRect().top,
      focusBottom: focused.bottom,
    };
  }, screen);
}

async function checkEnd(page, screen, control, label) {
  const end = await measureEnd(page, screen);
  check(
    (!control || end.control === control) && end.endBottom <= end.barTop && end.contentBottom <= end.barTop && end.hitsControl,
    `${label}: the last control ends above the bar and takes the click`,
    end
  );
  check(end.hasFocus && end.focusTop >= 0 && end.focusBottom <= end.barTop, `${label}: the last control is above the bar when it gets the focus`, end);
  return end;
}

const WINDOW_HEIGHTS = [680, 640];

async function endOfPagesWithAccount(page) {
  await pressTab(page, "settings");
  for (const height of WINDOW_HEIGHTS) {
    await resizeWindow(page, height);
    await checkEnd(page, "settings", "disconnect-btn", `the root at ${height}`);
    for (const name of TOPIC_NAMES) {
      await openTopic(page, name);
      await checkEnd(page, "settings", TOPICS[name].controls[TOPICS[name].controls.length - 1], `the ${name} page at ${height}`);
      await press(page, "#settings-back");
    }
    await openPhonesPage(page);
    await changePhoneWithoutSaving(page);
    const phones = await checkEnd(page, "phones", null, `the phones page with an unsaved change at ${height}`);
    const save = await page.evaluate((s) => document.activeElement.matches(s), PHONE_SAVE_BUTTON);
    check(save && phones.startsUnderBar, `the save button at ${height} starts under the bar, so the page has to scroll to it`, { save, phones });
    await press(page, "#phones-back");
  }
}

async function measureWarningBody(page) {
  await transitionsEnd(page);
  return page.evaluate(() => {
    const scroller = document.getElementById("settings-scroll");
    scroller.scrollTop = 0;
    const body = document.querySelector("#settings-local .row-desc");
    const box = body.getBoundingClientRect();
    return {
      scrollTop: scroller.scrollTop,
      visibleTop: scroller.getBoundingClientRect().top,
      visibleBottom: Math.min(scroller.getBoundingClientRect().bottom, document.getElementById("bottom-nav").getBoundingClientRect().top),
      top: box.top,
      bottom: box.bottom,
      scrollHeight: body.scrollHeight,
      clientHeight: body.clientHeight,
      scrollWidth: body.scrollWidth,
      clientWidth: body.clientWidth,
      textOverflow: getComputedStyle(body).textOverflow,
    };
  });
}

function endOfRootWithoutAccount(lang) {
  return async (page) => {
    await pressTab(page, "settings");
    for (const height of WINDOW_HEIGHTS) {
      await resizeWindow(page, height);
      const end = await measureEnd(page, "settings");
      const row = await focused(page);
      check(
        row === "topic:about" && end.endBottom <= end.barTop && end.contentBottom <= end.barTop && end.hitsControl,
        `the ${lang} root without an account at ${height}: the last control ends above the bar and takes the click`,
        { row, end }
      );
      check(
        end.hasFocus && end.focusTop >= 0 && end.focusBottom <= end.barTop,
        `the ${lang} root without an account at ${height}: the last control is above the bar when it gets the focus`,
        end
      );

      const body = await measureWarningBody(page);
      check(
        body.scrollTop === 0 && body.bottom > body.top && body.top >= body.visibleTop && body.bottom <= body.visibleBottom,
        `the ${lang} root without an account at ${height}: the warning body is in view before any scrolling`,
        body
      );
      check(
        body.clientHeight > 0 && body.scrollHeight <= body.clientHeight && body.scrollWidth <= body.clientWidth && body.textOverflow !== "ellipsis",
        `the ${lang} root without an account at ${height}: the warning body is not cut`,
        body
      );
    }
  };
}

const SCENARIOS = [
  ["root with an account", { lang: "he", linked: true }, rootWithAccount],
  ["topic pages", { lang: "he", linked: true }, topicPages],
  ["root without an account", { lang: "en", linked: false }, rootWithoutAccount],
  ["warning without an account in Hebrew", { lang: "he", linked: false }, localOnlyWarning("he")],
  ["warning without an account in English", { lang: "en", linked: false }, localOnlyWarning("en")],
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
  ["bar with an account", { lang: "he", linked: true, codes: true }, barWithAccount],
  ["bar without an account", { lang: "en", linked: false }, barWithoutAccount],
  ["Settings tab", { lang: "en", linked: true }, settingsTab],
  ["found update and the Settings tab", { lang: "he", linked: true }, foundUpdateStays],
  ["root groups", { lang: "en", linked: true }, rootGroups],
  ["phones page", { lang: "he", linked: true, codes: true }, phonesPage],
  ["phones page with an unsaved change", { lang: "en", linked: true, codes: true }, phonesEscape],
  ["phone chips in Hebrew", { lang: "he", linked: true, chips: true }, phoneChips("he")],
  ["phone chips in English", { lang: "en", linked: true, chips: true }, phoneChips("en")],
  ["phone changes and Save", { lang: "he", linked: true, chips: true }, savesOnlyOnRequest],
  ["phone changes by pointer", { lang: "he", linked: true, chips: true }, pointerChangesAndSave],
  ["phone switch and its chips", { lang: "en", linked: true, chips: true }, switchKeepsChips],
  ["phone saves that fail or wait", { lang: "en", linked: true, chips: true }, failedAndHeldSaves],
  ["leaving the phones page with a change", { lang: "he", linked: true, chips: true }, leavingDropsChanges],
  ["Account tab without an account", { lang: "he", linked: false }, accountTabWithoutAccount],
  ["bar under a dialog", { lang: "en", linked: true }, barUnderDialogs],
  ["disconnect from Settings", { lang: "he", linked: true }, disconnectFromSettings],
  ["disconnect from the account page", { lang: "en", linked: true }, disconnectFromAccount],
  ["disconnect from the phones page", { lang: "en", linked: true, codes: true }, disconnectFromPhones],
  ...Object.keys(LINKED_PAGES).map((name) => [
    `disconnect by the server on ${name}`,
    { lang: "en", linked: true, codes: true },
    (page) => disconnectByServer(page, name),
  ]),
  ["end of the pages with an account", { lang: "he", linked: true, codes: true }, endOfPagesWithAccount],
  ["end of the root without an account in Hebrew", { lang: "he", linked: false }, endOfRootWithoutAccount("he")],
  ["end of the root without an account in English", { lang: "en", linked: false }, endOfRootWithoutAccount("en")],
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

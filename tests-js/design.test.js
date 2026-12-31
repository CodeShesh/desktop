"use strict";

const { puppeteer, serveUi, findChrome } = require("./ui-harness");

const WAIT_MS = 4000;
const CLOCK_CYCLE_SECONDS = 6630;
const CLOCK_START_SECONDS = 1798000000 - (1798000000 % CLOCK_CYCLE_SECONDS) + 9;
const CLOCK_STEP_SECONDS = 10;

const COMBOS = [
  { lang: "he", theme: "dark" },
  { lang: "he", theme: "light" },
  { lang: "en", theme: "dark" },
  { lang: "en", theme: "light" },
];

const TOKENS = {
  dark: {
    page: "rgb(0, 0, 0)",
    surface: "rgb(23, 25, 30)",
    tile: "rgb(38, 41, 49)",
    ink: "rgb(244, 245, 247)",
    line: "rgba(255, 255, 255, 0.12)",
    sheet: "rgb(27, 29, 35)",
    sheetGroup: "rgb(40, 43, 51)",
    accent: "rgb(47, 107, 255)",
  },
  light: {
    page: "rgb(242, 242, 246)",
    surface: "rgb(255, 255, 255)",
    tile: "rgb(241, 242, 245)",
    ink: "rgb(11, 13, 18)",
    line: "rgba(12, 18, 34, 0.1)",
    sheet: "rgb(242, 242, 246)",
    sheetGroup: "rgb(255, 255, 255)",
    accent: "rgb(37, 99, 235)",
  },
};

const UNLOCK_LABEL = { he: "כניסה", en: "Unlock" };
const LEAST_AIR_BESIDE_CONNECT = 8;
const HALF_A_PIXEL = 0.5;
const SMALLEST_WINDOW = { width: 420, height: 640 };
const NARROW_PAGE = { width: 200, height: 680 };
const HEADER_SIDE_PADDING = 16;
const MAX_TAB_STOPS = 30;
const TOP_INSET = 16;
const CLEAR = "rgba(0, 0, 0, 0)";
const WINDOW_THEME = { light: "light", dark: "dark", system: null };
const SCROLL_LOOKS = [COMBOS[1], COMBOS[2]];

const LOCAL = { folder_ids: [], collection_ids: [], is_shared: false, logo: "generic", period: 30, digits: 6, algorithm: "SHA1" };
const CREDENTIALS = [
  { ...LOCAL, id: "c1", server_id: "s1", label: "GitHub", account: "dana-dev", logo: "github", folder_ids: ["f1"] },
  { ...LOCAL, id: "c2", server_id: "s2", label: "Northwind Mail", account: "dana@example.com" },
  { ...LOCAL, id: "c3", server_id: "s3", label: "Google", account: "dana@example.com", logo: "google" },
  { ...LOCAL, id: "c4", server_id: "s4", label: "Blue Harbor Bank", account: "dana.levi@example.com", period: 17 },
  { ...LOCAL, id: "c5", server_id: "s5", label: "Dropbox", account: "dana@example.com", logo: "dropbox" },
  { ...LOCAL, id: "c6", server_id: "s6", label: "Atlas Cloud", account: "ops-team", is_shared: true, shared_by: "Acme", collection_ids: ["k1"] },
];
const LIST_DATA = {
  credentials: CREDENTIALS,
  folders: [{ id: "f1", name: "Work" }],
  collections: [{ id: "k1", name: "Marketing" }],
  organization_name: "Acme",
};
const WITHOUT_ACCOUNT = { link_status: { linked: false } };
const SERVER_URL = "https://account.example.test";
const HEADERS_WITH_ACCOUNT = new Map();
const HEADERS_WITHOUT_ACCOUNT = new Map();

function linkedAccount(state) {
  return {
    linked: true,
    email: "dana@example.com",
    language: null,
    server_url: SERVER_URL,
    last_sync_at: CLOCK_START_SECONDS - 70,
    needs_reauth: false,
    ...state,
  };
}
const SYNCED_LOCAL_AND_ORGANIZATION_CODES = {
  list_data: {
    ...LIST_DATA,
    credentials: CREDENTIALS.map((c) => ({
      ...c,
      ...(c.id === "c2" && { server_id: null }),
      ...(c.id === "c5" && { is_shared: true, shared_by: "Acme", collection_ids: ["k1"] }),
    })),
  },
};
const DEMO_CODES = ["811943", "834882", "281069", "223321", "833221", "927719"];
const DEMO_NEXT_CODES = ["267394", "777836", "993679", "745588", "992624", "939760"];

function codesNow(secondsRemaining) {
  return CREDENTIALS.map((c, i) => ({
    id: c.id,
    code: DEMO_CODES[i],
    next_code: DEMO_NEXT_CODES[i],
    period: 30,
    seconds_remaining: secondsRemaining,
  }));
}

const FLAG = "\u{1F1EE}\u{1F1F1}";
const TILES = [
  { id: "three-words", label: "Blue Harbor Bank", letters: "BH" },
  { id: "two-words", label: "Northwind Mail", letters: "NM" },
  { id: "wide-letters", label: "Willow Market", letters: "WM" },
  { id: "signs-between-words", label: "(Acme) - Work", letters: "AW" },
  { id: "flag-before-digit", label: `${FLAG} 1 בנק`, letters: "1ב" },
  { id: "hebrew-and-latin", label: "מאגר Cloud", letters: "מC" },
];
const CODES_WITHOUT_A_LOGO = {
  list_data: {
    ...LIST_DATA,
    credentials: TILES.map(({ id, label }) => ({ ...LOCAL, id, server_id: id, label, account: "dana@example.com" })),
  },
  codes_now: codesNow(21).map((code, i) => ({ ...code, id: TILES[i].id })),
};
const LIST_TILE = { title: "a codes list tile", fontSize: "14px" };
const PREVIEW_TILE = { title: "the edit form preview", fontSize: "16px" };
const QUICK_SEARCH_TILE = { title: "a quick search tile", fontSize: "14px" };
const MOST_OFF_CENTRE = 1;

const FAMILY = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
const TILE_NAMES = [
  { title: "a name of three words", name: "Blue Harbor Bank", letters: "BH" },
  { title: "a name of two words", name: "Atlas Cloud", letters: "AC" },
  { title: "a name of one word", name: "Northwind", letters: "NO" },
  { title: "a name of one character", name: "Q", letters: "Q" },
  { title: "an empty name", name: "", letters: "?" },
  { title: "a name of spaces only", name: "   ", letters: "?" },
  { title: "a name with leading and doubled spaces", name: "  Blue   Harbor", letters: "BH" },
  { title: "a Hebrew name of two words", name: "בנק הנמל", letters: "בה" },
  { title: "a Hebrew name of one word", name: "מאגר", letters: "מא" },
  { title: "a lower case name", name: "atlas cloud", letters: "AC" },
  { title: "a letter with a combining mark", name: "e\u0301toile", letters: "E\u0301T" },
  { title: "a known brand without a bundled icon", name: "Amazon Prime", letters: "AP" },
  { title: "a chosen logo that is not bundled", logo: "invented-harbor", name: "Blue Harbor", letters: "BH" },
  { title: "a right-to-left mark before each word", name: "\u200FBlue \u200FHarbor", letters: "BH" },
  { title: "a word without a letter or digit is skipped", name: "Acme - Work", letters: "AW" },
  { title: "a sign before the letter of a word is skipped", name: "(Acme) Work", letters: "AW" },
  { title: "signs before Hebrew letters are skipped", name: "מפעל - (הים)", letters: "מה" },
  { title: "a digit counts as a letter", name: "#1 Bank", letters: "1B" },
  { title: "one word in brackets gives its first two letters", name: "(Acme)", letters: "AC" },
  { title: "one word with a sign inside gives its first two letters or digits", name: "A-1", letters: "A1" },
  { title: "one word beside a separator gives its first two letters", name: "- Acme", letters: "AC" },
  { title: "a name of signs only gives a question mark", name: "*** -:", letters: "?" },
  { title: "a name of emoji only gives a question mark", name: "\u{1F680} \u{1F512}", letters: "?" },
  { title: "an emoji before the name is skipped", name: "\u{1F680} Acme Work", letters: "AW" },
  { title: "a joined emoji is skipped as a whole", name: `${FAMILY} Club`, letters: "CL" },
  { title: "a letter outside the basic plane is not cut in half", name: "\u{10400}ship", letters: "\u{10400}S" },
];
const TILE_BRANDS = [
  { title: "a chosen bundled logo", logo: "github", name: "Atlas Cloud", icon: "assets/brands/github.svg" },
  { title: "a name that matches a brand", logo: "generic", name: "GitHub", icon: "assets/brands/github.svg" },
];

const GOOGLE_COLOURS = ["rgb(66, 133, 244)", "rgb(52, 168, 83)", "rgb(251, 188, 5)", "rgb(234, 67, 53)"];
const MICROSOFT_COLOURS = ["rgb(242, 80, 34)", "rgb(127, 186, 0)", "rgb(0, 161, 241)", "rgb(255, 185, 0)"];
const LOGOS = [
  { id: "strong-colour", label: "Dropbox", stem: "dropbox" },
  { id: "text-colour-on-dark", label: "GitHub", stem: "github", textColourOn: "dark" },
  { id: "text-colour-on-light", label: "Atlas Cloud", logo: "snapchat", stem: "snapchat", textColourOn: "light" },
  { id: "google", label: "Google", stem: "google", ownColours: GOOGLE_COLOURS },
  { id: "microsoft-by-name", label: "Microsoft 365", stem: "microsoft", ownColours: MICROSOFT_COLOURS },
  { id: "microsoft-chosen", label: "Blue Harbor", logo: "microsoft", stem: "microsoft", ownColours: MICROSOFT_COLOURS },
];
const CODES_WITH_LOGOS = {
  list_data: {
    ...LIST_DATA,
    credentials: LOGOS.map(({ id, label, logo = "generic" }) => ({ ...LOCAL, id, server_id: id, label, logo, account: "dana@example.com" })),
  },
  codes_now: codesNow(21).map((code, i) => ({ ...code, id: LOGOS[i].id })),
};
const NUMBERS = { c1: 1, c2: 12, c3: 128, c4: 999, c5: null };
const NUMBERED_CODES = { list_data: { ...LIST_DATA, credentials: CREDENTIALS.map((c) => ({ ...c, position: NUMBERS[c.id] })) } };
const LOGO_SHARE_OF_SLOT = 0.75;
const LEAST_SHARE_OF_A_PAINTED_COLOUR = 0.05;
const WIDE_WINDOW = { width: 900, height: 680 };
const PICKER_CELLS = LOGOS.slice(0, 5);

function answersFor(vault, changed) {
  const lastSeen = new Date((CLOCK_START_SECONDS - 60) * 1000).toISOString();
  return {
    vault_status: { portable: false, data_dir: "C:\\demo", ...vault },
    install_id: "demo-install-id",
    policy_status: { locked: false, managed: false, update_required: false, codes_locked: false },
    autolock_get: { minutes: 5 },
    codes_now: codesNow(21),
    list_data: LIST_DATA,
    link_status: linkedAccount(),
    analytics_carry_over: true,
    analytics_enabled: false,
    app_runtime_info: { app_version: "0.3.1", os_version: "Windows 11" },
    autostart_status: { supported: true, enabled: true },
    autotype_target: { available: false, label: "" },
    phones_list: [
      { id: "p1", phone_e164: "+1 202 555 0142", is_disabled: false, is_primary: true, is_verified: true, has_pin: true, totp_credential_ids: null },
      { id: "p2", phone_e164: "+1 202 555 0178", is_disabled: false, is_primary: false, is_verified: true, has_pin: true, totp_credential_ids: "s1,s3" },
    ],
    account_info: { email: "dana@example.com", plan: "premium", plan_display_name: "Premium", plan_icon: "Crown", plan_max_credentials: 50, plan_max_phones: null },
    devices_list: [
      { id: "d1", name: "DANA-LAPTOP", app_version: "0.3.1", last_seen_at: lastSeen, is_this_device: true },
      { id: "d2", name: "Office desktop", app_version: "0.3.0", last_seen_at: lastSeen, is_this_device: false },
    ],
    ...changed,
  };
}

const TAB_BAR_LINE = { selector: ".bottom-nav", title: "the tab bar's top hairline (.bottom-nav)" };
const SELECTION_BAR_LINE = { selector: ".bulk-bar", title: "the selection bar's top hairline (.bulk-bar)" };

const SCREENS = [
  {
    name: "lock",
    vault: { exists: true, unlocked: false },
    ready: "#unlock-submit",
    surfaces: { "#unlock-pw": "surface" },
    verify: verifyUnlockLabel,
  },
  { name: "first run", vault: { exists: false, unlocked: false }, ready: "#firstrun-account" },
  { name: "create vault", open: () => openCreate(false), ready: "#create-submit" },
  { name: "connect", answers: WITHOUT_ACCOUNT, open: () => openConnect("main"), ready: "#connect-idle" },
  {
    name: "codes",
    ready: ".code-card [data-code]",
    surfaces: { ".code-card": "surface" },
    drawnLine: TAB_BAR_LINE,
    verify: verifyCodes,
  },
  {
    name: "codes without an account",
    answers: WITHOUT_ACCOUNT,
    ready: "#header-connect",
    surfaces: { ".code-card": "surface" },
    drawnLine: TAB_BAR_LINE,
    verify: verifyConnectButton,
  },
  {
    name: "codes without an account on a narrow page",
    answers: WITHOUT_ACCOUNT,
    viewport: NARROW_PAGE,
    ready: "#header-connect",
    drawnLine: TAB_BAR_LINE,
    verify: verifyNarrowHeaderWithoutAccount,
  },
  {
    name: "codes without a server connection on a narrow page",
    answers: { link_status: linkedAccount({ offline: true }) },
    viewport: NARROW_PAGE,
    ready: ".code-card [data-code]",
    drawnLine: TAB_BAR_LINE,
    verify: verifyNarrowHeaderWithAccount,
  },
  {
    name: "codes when the account must reconnect",
    answers: { link_status: linkedAccount({ needs_reauth: true }) },
    ready: ".code-card [data-code]",
    drawnLine: TAB_BAR_LINE,
    verify: verifyReconnect,
  },
  {
    name: "selection",
    open: () => window.__csInternals.enterSelectMode("c2"),
    ready: "#bulk-bar",
    surfaces: { ".code-card:not(.selected)": "surface" },
    drawnLine: SELECTION_BAR_LINE,
    verify: async (page, context) =>
      checkHairline(await readHairline(page, ".code-card", "::after"), context, "selectable code rows", 102),
  },
  {
    name: "settings root",
    open: () => openSettings(),
    ready: "#settings-topics",
    surfaces: { "#settings-topics": "surface" },
    drawnLine: TAB_BAR_LINE,
    verify: (page, context) => verifyRowHairline(page, context, "#settings-topics .row:nth-of-type(2)", 60),
  },
  {
    name: "settings security page",
    open: () => {
      openSettings();
      openSettingsPage("security");
    },
    ready: "#change-pw-open",
    surfaces: { '[data-page="security"] .group': "surface" },
    drawnLine: TAB_BAR_LINE,
    verify: (page, context) => verifyRowHairline(page, context, "#change-pw-open ~ .row", 16),
  },
  {
    name: "edit form",
    open: () => openEdit("c1"),
    ready: "#edit-form",
    surfaces: { "#edit-form .group": "surface" },
  },
  {
    name: "phones",
    open: () => openPhones(),
    ready: "#phones-list > *",
    surfaces: { "#phones-list .group": "surface" },
    drawnLine: TAB_BAR_LINE,
  },
  {
    name: "account",
    open: () => openAccount(),
    ready: "#screen-account",
    surfaces: { "#screen-account .group": "surface" },
    drawnLine: TAB_BAR_LINE,
  },
  {
    name: "add sheet",
    open: () => openAddChooser(),
    ready: "#choose-scan",
    surfaces: { "#add-choose-modal .sheet": "sheet", "#add-choose-modal .group": "sheetGroup" },
    drawnLine: TAB_BAR_LINE,
    verify: verifyAddSheet,
  },
  {
    name: "confirmation",
    open: () => confirmDeleteFolder(folders[0]),
    ready: "#confirm-yes",
    surfaces: { "#confirm-modal .dialog": "sheet" },
    drawnLine: TAB_BAR_LINE,
    verify: verifyNoTabBarUnderDialog,
  },
  {
    name: "delete question for synced, local and organization codes",
    answers: SYNCED_LOCAL_AND_ORGANIZATION_CODES,
    viewport: SMALLEST_WINDOW,
    open: () => {
      window.__csInternals.enterSelectMode("c2");
      ["c4", "c5", "c6"].forEach((id) => window.__csInternals.toggleSelection(id));
      confirmBulkDelete();
    },
    ready: "#confirm-yes",
    surfaces: { "#confirm-modal .dialog": "sheet" },
    drawnLine: SELECTION_BAR_LINE,
    verify: verifyDeleteQuestion,
  },
  {
    name: "quick search",
    file: "palette.html",
    viewport: { width: 500, height: 372 },
    ready: ".pal-row [data-code]",
    surfaces: { ".palette": "surface" },
    verify: verifyQuickSearch,
  },
  {
    name: "codes with numbers",
    answers: NUMBERED_CODES,
    ready: ".code-card [data-code]",
    drawnLine: TAB_BAR_LINE,
    verify: verifyNumbers,
  },
  {
    name: "codes without a logo",
    answers: CODES_WITHOUT_A_LOGO,
    ready: ".code-card [data-code]",
    drawnLine: TAB_BAR_LINE,
    verify: verifyListAndPreviewTiles,
  },
  {
    name: "quick search for codes without a logo",
    file: "palette.html",
    answers: CODES_WITHOUT_A_LOGO,
    viewport: { width: 500, height: 372 },
    ready: ".pal-row [data-code]",
    verify: verifyQuickSearchTiles,
  },
  {
    name: "codes with logos",
    answers: CODES_WITH_LOGOS,
    ready: ".code-card [data-code]",
    drawnLine: TAB_BAR_LINE,
    verify: verifyListPreviewAndPickerLogos,
  },
  {
    name: "quick search for codes with logos",
    file: "palette.html",
    answers: CODES_WITH_LOGOS,
    viewport: { width: 500, height: 372 },
    ready: ".pal-row [data-code]",
    verify: verifyQuickSearchLogos,
  },
];

let pixelReader;

const failures = [];
function check(ok, label, detail) {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : "  " + JSON.stringify(detail)}`);
  if (!ok) failures.push(label);
}

function waitUntilShown(page, selector) {
  return page.waitForFunction(
    (sel) => {
      const el = document.querySelector(sel);
      return !!el && el.checkVisibility() && !/^-+$/.test(el.textContent);
    },
    { timeout: WAIT_MS },
    selector
  );
}

function waitUntilStill(page) {
  return page.waitForFunction(
    () =>
      document.fonts.status === "loaded" &&
      document
        .getAnimations()
        .every((a) => a.playState !== "running" || a.effect.getComputedTiming().iterations === Infinity),
    { timeout: WAIT_MS }
  );
}

async function openScreen(page, port, screen, combo) {
  await page.setViewport(screen.viewport || { width: 420, height: 680 });
  await page.evaluateOnNewDocument(
    (lang, theme, answers, startSeconds) => {
      window.__violations = [];
      document.addEventListener("securitypolicyviolation", (e) =>
        window.__violations.push({ directive: e.violatedDirective, blocked: e.blockedURI, source: e.sourceFile, line: e.lineNumber })
      );
      window.__now = startSeconds * 1000;
      Date.now = () => window.__now;
      localStorage.setItem("cs_lang", lang);
      localStorage.setItem("cs_theme", theme);
      window.__answers = answers;
      window.__calls = [];
      window.__windowThemes = [];
      window.__TAURI__ = {
        core: {
          invoke: async (cmd) => {
            window.__calls.push(cmd);
            return cmd in window.__answers ? window.__answers[cmd] : null;
          },
        },
        window: {
          getCurrentWindow: () => ({
            setTitle: async () => {},
            onFocusChanged: async () => () => {},
            setTheme: async (theme) => {
              window.__windowThemes.push(theme);
            },
          }),
        },
        event: { listen: async () => () => {} },
      };
    },
    combo.lang,
    combo.theme,
    answersFor(screen.vault || { exists: true, unlocked: true }, screen.answers),
    CLOCK_START_SECONDS
  );
  const response = await page.goto(`http://127.0.0.1:${port}/${screen.file || "index.html"}`, { waitUntil: "load" });
  await page.bringToFront();
  if (screen.open) {
    await waitUntilShown(page, ".code-card [data-code]");
    await page.evaluate(screen.open);
  }
  await waitUntilShown(page, screen.ready);
  await waitUntilStill(page);
  return !!response.headers()["content-security-policy"];
}

function findDrawnLines(page, allowed) {
  return page.evaluate(
    (allowedSelector, allowedColor) => {
      if (document.activeElement) document.activeElement.blur();
      const found = [];
      for (const el of [document.body, ...document.body.querySelectorAll("*")]) {
        const box = el.getBoundingClientRect();
        const insideDrawing = el instanceof SVGElement && el.ownerSVGElement;
        if (insideDrawing || !el.checkVisibility() || !box.width || !box.height) continue;
        const style = getComputedStyle(el);
        const lines = ["top", "right", "bottom", "left"]
          .map((side) => ({
            side,
            width: style.getPropertyValue(`border-${side}-width`),
            style: style.getPropertyValue(`border-${side}-style`),
            color: style.getPropertyValue(`border-${side}-color`),
          }))
          .filter((b) => parseFloat(b.width) > 0 && b.style !== "none")
          .filter(
            (b) =>
              !(allowedSelector && el.matches(allowedSelector) && b.side === "top" && b.width === "1px" && b.color === allowedColor)
          )
          .map((b) => `border-${b.side}: ${b.width} ${b.style} ${b.color}`);
        if (style.outlineStyle !== "none") lines.push(`outline: ${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor}`);
        if (lines.length) {
          const id = el.id ? `#${el.id}` : "";
          found.push(`${el.tagName.toLowerCase()}${id}${[...el.classList].map((c) => `.${c}`).join("")} { ${lines.join("; ")} }`);
        }
      }
      return [...new Set(found)];
    },
    allowed.selector,
    allowed.color
  );
}

function backgroundOf(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    return el ? getComputedStyle(el).backgroundColor : null;
  }, selector);
}

function readHairline(page, selector, pseudo) {
  return page.evaluate(
    (sel, part) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const style = getComputedStyle(el, part);
      return { content: style.content, height: style.height, color: style.backgroundColor, left: style.left, right: style.right };
    },
    selector,
    pseudo
  );
}

function checkHairline(line, { label, lang, theme }, what, inset) {
  const [leading, trailing] = lang === "he" ? ["right", "left"] : ["left", "right"];
  check(
    !!line &&
      line.content === '""' &&
      line.height === "1px" &&
      line.color === TOKENS[theme].line &&
      line[leading] === `${inset}px` &&
      line[trailing] === "0px",
    `${label}: the hairline between ${what} is inset ${inset}px on the ${leading} only`,
    line
  );
}

async function verifyRowHairline(page, context, selector, inset) {
  checkHairline(await readHairline(page, selector, "::before"), context, "rows", inset);
}

async function verifyUnlockLabel(page, { label, lang }) {
  const text = await page.$eval("#unlock-submit", (b) => b.textContent.trim());
  check(text === UNLOCK_LABEL[lang], `${label}: the button reads "${UNLOCK_LABEL[lang]}"`, text);
}

async function checkDigits(page, { label, theme }, selector, rowCount) {
  const digits = await page.$$eval(selector, (els) =>
    els.map((el) => {
      const style = getComputedStyle(el);
      return { color: style.color, family: style.fontFamily, numeric: style.fontVariantNumeric };
    })
  );
  check(
    digits.length === rowCount && digits.every((d) => d.color === TOKENS[theme].ink),
    `${label}: the digits use the text colour`,
    digits
  );
  check(
    digits.length === rowCount && digits.every((d) => /^"?Heebo"?,/.test(d.family) && d.numeric === "tabular-nums"),
    `${label}: the digits use Heebo with tabular figures`,
    digits
  );
}

function readRings(page, rowSelector) {
  return page.$$eval(rowSelector, (rows) =>
    rows.map((row) => {
      const ring = row.querySelector(".code-ring");
      if (!ring || !ring.checkVisibility()) return null;
      const box = ring.getBoundingClientRect();
      return {
        share: Number(getComputedStyle(ring).getPropertyValue("--p")),
        seconds: ring.textContent.trim(),
        round: box.width > 0 && box.width === box.height,
        drawing: getComputedStyle(ring, "::before").backgroundImage,
      };
    })
  );
}

function ringsShow(rings, expected) {
  return (
    rings.length === expected.length &&
    rings.every(
      (ring, i) =>
        !!ring &&
        ring.round &&
        /conic-gradient/.test(ring.drawing) &&
        ring.seconds === String(expected[i].seconds) &&
        Math.abs(ring.share - (expected[i].seconds / expected[i].period) * 100) < 0.01
    )
  );
}

function ringsRedrawn(before, after) {
  return after.every((ring, i) => !!ring && !!before[i] && ring.drawing !== before[i].drawing);
}

function remainingAt(clockSeconds) {
  return CREDENTIALS.map(({ period }) => ({ period, seconds: period - (clockSeconds % period) }));
}

async function checkInlineStart(page, { label, lang }, selector, what) {
  const side = await page.evaluate((s) => {
    const box = document.querySelector(s).getBoundingClientRect();
    return { centre: Math.round(box.left + box.width / 2), middle: window.innerWidth / 2 };
  }, selector);
  const atStart = lang === "he" ? side.centre > side.middle : side.centre < side.middle;
  check(atStart, `${label}: ${what} sits at the edge where reading starts`, side);
}

async function verifyAddSheet(page, context) {
  await verifyRowHairline(page, context, "#choose-upload", 70);
  await checkInlineStart(page, context, "#choose-cancel", "the sheet's Cancel");
}

async function checkToastAboveTabBar(page, label) {
  const edges = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const toast = document.getElementById("toast");
        toast.textContent = "0";
        toast.classList.add("show");
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const toastBottom = toast.getBoundingClientRect().bottom;
            toast.classList.remove("show");
            resolve({ toastBottom, barTop: document.getElementById("bottom-nav").getBoundingClientRect().top });
          })
        );
      })
  );
  check(edges.barTop > 0 && edges.toastBottom <= edges.barTop, `${label}: a message at the bottom shows above the tab bar`, edges);
}

async function verifyCodes(page, context) {
  const { label, lang, theme } = context;
  const header = await readHeader(page);
  HEADERS_WITH_ACCOUNT.set(`${lang} ${theme}`, header);
  check(
    !header.connectShown && header.iconButtons === 0 && header.afterBrand.length === 0,
    `${label}: with an account the header ends after the name and status, with no connect button and no icon button`,
    header
  );
  await checkInlineStart(page, context, "#fab-add", "the add button");
  await checkToastAboveTabBar(page, label);
  checkHairline(await readHairline(page, ".code-card", "::after"), context, "code rows", 68);
  await checkDigits(page, context, ".code-card [data-code]", CREDENTIALS.length);

  const before = await readRings(page, ".code-card");
  check(ringsShow(before, remainingAt(CLOCK_START_SECONDS)), `${label}: every code row has a ring with its seconds`, before);

  const later = CLOCK_START_SECONDS + CLOCK_STEP_SECONDS;
  await page.evaluate(
    (now) =>
      new Promise((resolve) => {
        window.__now = now;
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
    later * 1000
  );
  const after = await readRings(page, ".code-card");
  check(
    ringsShow(after, remainingAt(later)) && ringsRedrawn(before, after),
    `${label}: the rings follow the clock`,
    after
  );

  const syncsBefore = await page.evaluate(() => window.__calls.filter((cmd) => cmd === "sync_now").length);
  await page.click("#sync-chip");
  const synced = await page
    .waitForFunction((n) => window.__calls.filter((cmd) => cmd === "sync_now").length > n, { timeout: WAIT_MS }, syncsBefore)
    .then(() => true, () => false);
  check(synced, `${label}: the status line in the header starts a sync`, syncsBefore);
}

function readNumbers(page) {
  return page.$$eval(".code-card", (cards) => {
    const box = (el) => {
      const { left, right, top, bottom, width, height } = el.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    return cards.map((card) => {
      const number = card.querySelector(".code-number");
      const text = number && document.createRange();
      if (text) text.selectNodeContents(number);
      return {
        id: card.dataset.id,
        number: number && number.textContent,
        colours: number && [getComputedStyle(number).backgroundColor, getComputedStyle(number).color],
        badge: number && box(number),
        digits: text && box(text),
        card: box(card),
        logo: box(card.querySelector(".code-logo")),
        name: box(card.querySelector(".code-label")),
      };
    });
  });
}

function onLogoCorner({ badge, digits, card, logo, name }, lang) {
  const towardsName = lang === "he" ? logo.left - badge.left : badge.right - logo.right;
  const roomBeforeName = lang === "he" ? badge.left - name.right : name.left - badge.right;
  return (
    towardsName > 0 &&
    roomBeforeName > 0 &&
    badge.top < logo.top &&
    badge.bottom > logo.top &&
    badge.top > card.top &&
    digits.left > badge.left &&
    digits.right < badge.right &&
    badge.width >= badge.height
  );
}

async function verifyNumbers(page, { label, lang, theme }) {
  const shown = (rows) => rows.map(({ id, number }) => [id, number]);
  const expected = (ids) => ids.map((id) => [id, NUMBERS[id] ? String(NUMBERS[id]) : null]);
  const matches = (rows, ids) => JSON.stringify(shown(rows)) === JSON.stringify(expected(ids));

  const all = await readNumbers(page);
  check(matches(all, CREDENTIALS.map((c) => c.id)), `${label}: each code shows its number, and a code without one shows none`, shown(all));
  const numbered = all.filter((row) => row.number);
  check(
    numbered.length > 0 && numbered.every((row) => onLogoCorner(row, lang)),
    `${label}: a number of one, two or three digits sits on the corner of the logo, clear of the name`,
    numbered
  );
  check(
    numbered.length > 0 && numbered.every(({ colours }) => colours.join() === [TOKENS[theme].accent, "rgb(255, 255, 255)"].join()),
    `${label}: the numbers are white on the accent colour`,
    numbered.map(({ colours }) => colours)
  );

  await page.type("#search-input", "google");
  const found = await readNumbers(page);
  await page.evaluate(() => {
    const input = document.getElementById("search-input");
    input.value = "";
    input.dispatchEvent(new Event("input"));
    document.querySelector('[data-folder-id="f1"]').click();
  });
  const inFolder = await readNumbers(page);
  check(matches(found, ["c3"]) && matches(inFolder, ["c1"]), `${label}: a code keeps its number in a search and in a folder`, {
    found: shown(found),
    inFolder: shown(inFolder),
  });
}

async function verifyReconnect(page, { label }) {
  await page.click("#sync-chip");
  const opened = await page
    .waitForFunction(() => window.currentScreen === "connect", { timeout: WAIT_MS })
    .then(() => true, () => false);
  const server = await page.evaluate(() => document.getElementById("connect-server").value);
  check(
    opened && server === SERVER_URL,
    `${label}: the status line in the header starts the reconnect to the account's server`,
    { opened, server }
  );
}

async function verifyNoTabBarUnderDialog(page, { label }) {
  const bar = await page.evaluate(() => {
    const nav = document.getElementById("bottom-nav");
    return { present: !nav.classList.contains("hidden"), drawn: nav.checkVisibility({ visibilityProperty: true }) };
  });
  check(bar.present && !bar.drawn, `${label}: the tab bar is not drawn under the dialog`, bar);
}

function readHeader(page) {
  return page.evaluate(() => {
    const edges = (el) => {
      const { left, right, top, bottom, height } = el.getBoundingClientRect();
      return { left, right, top, bottom, height };
    };
    const shown = (selector) => [...document.querySelectorAll(selector)].filter((el) => el.checkVisibility());
    const inlineStart = (box) => (getComputedStyle(document.documentElement).direction === "rtl" ? box.right : box.left);
    const logo = edges(document.querySelector(".topbar-logo"));
    const nameElement = document.querySelector(".topbar-name");
    const name = edges(nameElement);
    const status = edges(shown(".topbar .sync-line")[0]);
    const topbar = document.querySelector(".topbar");
    const box = edges(topbar);
    const padding = getComputedStyle(topbar);
    return {
      height: box.height,
      box,
      band: { top: box.top + parseFloat(padding.paddingTop), bottom: box.bottom - parseFloat(padding.paddingBottom) },
      logo,
      nameCutWithEllipsis:
        nameElement.scrollWidth > nameElement.clientWidth && getComputedStyle(nameElement).textOverflow === "ellipsis",
      insideHeader: shown(".topbar *").every((el) => {
        const part = el.getBoundingClientRect();
        return part.left >= box.left && part.right <= box.right && part.top >= box.top && part.bottom <= box.bottom;
      }),
      iconButtons: shown(".topbar .icon-btn").length,
      afterBrand: shown(".topbar > :not(.topbar-brand)").map((el) => el.id || el.className),
      brandBlock: [
        logo.left, logo.right, logo.top, logo.bottom,
        inlineStart(name), name.top, name.bottom,
        inlineStart(status), status.top, status.bottom,
      ],
      nameAndStatus: edges(document.querySelector(".topbar-id")),
      connectShown: document.getElementById("header-connect").checkVisibility(),
    };
  });
}

function readConnectButton(page) {
  return page.evaluate(() => {
    const button = document.getElementById("header-connect");
    const style = getComputedStyle(button);
    const { left, right, top, bottom, height, width } = button.getBoundingClientRect();
    const header = document.querySelector(".topbar").getBoundingClientRect();
    const rtl = getComputedStyle(document.documentElement).direction === "rtl";
    return {
      box: { left, right, top, bottom, height, width },
      toHeaderEnd: rtl ? left - header.left : header.right - right,
      insideStatusLine: !!button.closest(".sync-line"),
      label: button.textContent,
      catalogLabel: t("sync.connect"),
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      padding: [style.paddingInlineStart, style.paddingInlineEnd],
      background: style.backgroundColor,
    };
  });
}

function readFocusRing(page) {
  return page.evaluate(() => {
    const button = document.getElementById("header-connect");
    const style = getComputedStyle(button);
    const reach = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
    const box = button.getBoundingClientRect();
    const ring = { left: box.left - reach, right: box.right + reach, top: box.top - reach, bottom: box.bottom + reach };
    const cutBy = [];
    for (let el = button.parentElement; el; el = el.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(el);
      const area = el.getBoundingClientRect();
      const holds = ring.left >= area.left && ring.right <= area.right && ring.top >= area.top && ring.bottom <= area.bottom;
      if ((overflowX !== "visible" || overflowY !== "visible") && !holds) cutBy.push(el.id || el.className || el.tagName);
    }
    return {
      focused: document.activeElement === button && button.matches(":focus-visible"),
      outline: `${style.outlineWidth} ${style.outlineStyle}`,
      reach,
      cutBy,
    };
  });
}

async function verifyConnectButton(page, context) {
  const { label, lang, theme } = context;
  const one = await readConnectButton(page);
  check(
    one.box.height === 32 && one.fontSize === "14px" && one.fontWeight === "600" && one.padding.join() === "16px,16px",
    `${label}: the connect button is 32px high with a 14px semibold label and 16px at each side`,
    one
  );
  check(one.background === TOKENS[theme].accent, `${label}: the connect button is filled with the accent colour`, one.background);
  check(one.label !== "" && one.label === one.catalogLabel, `${label}: the connect button carries its catalog text`, one);
  await checkToastAboveTabBar(page, label);

  const header = await readHeader(page);
  HEADERS_WITHOUT_ACCOUNT.set(`${lang} ${theme}`, { height: header.height, connectWidth: one.box.width });
  const middle = (box) => (box.top + box.bottom) / 2;
  const apart = (a, b) => Math.max(a.left - b.right, b.left - a.right);
  check(
    Math.abs(middle(header.band) - middle(one.box)) < HALF_A_PIXEL && Math.abs(middle(header.logo) - middle(one.box)) < HALF_A_PIXEL,
    `${label}: the connect button is centred between the header's top and bottom insets and on the logo`,
    { button: one.box, band: header.band, logo: header.logo }
  );
  const place = { toBrand: apart(one.box, header.nameAndStatus), toHeaderEnd: one.toHeaderEnd, afterBrand: header.afterBrand };
  check(
    !one.insideStatusLine &&
      header.iconButtons === 0 &&
      place.afterBrand.join() === "header-connect" &&
      Math.abs(place.toHeaderEnd - HEADER_SIDE_PADDING) < HALF_A_PIXEL &&
      place.toBrand >= LEAST_AIR_BESIDE_CONNECT,
    `${label}: the connect button sits alone at the end of the header line, with no icon button beside it`,
    place
  );
  const withAccount = HEADERS_WITH_ACCOUNT.get(`${lang} ${theme}`);
  check(
    !!withAccount && withAccount.height === header.height && withAccount.brandBlock.join() === header.brandBlock.join(),
    `${label}: the logo, the name, the status and the header height are where they are with an account`,
    { withAccount, withoutAccount: header }
  );

  let reached = false;
  for (let i = 0; i < MAX_TAB_STOPS && !reached; i++) {
    await page.keyboard.press("Tab");
    reached = await page.evaluate(() => document.activeElement.id === "header-connect");
  }
  const ring = await readFocusRing(page);
  check(
    reached && ring.focused && ring.outline === "2px solid" && ring.reach > 0 && ring.cutBy.length === 0,
    `${label}: the keyboard reaches the connect button and its focus ring shows whole`,
    ring
  );
}

async function verifyNarrowHeaderWithoutAccount(page, { label, lang, theme }) {
  const header = await readHeader(page);
  const button = await readConnectButton(page);
  const atFullWidth = HEADERS_WITHOUT_ACCOUNT.get(`${lang} ${theme}`);
  check(
    !!atFullWidth && header.height === atFullWidth.height && header.insideHeader,
    `${label}: the header stays one line and nothing leaves it`,
    { header, atFullWidth }
  );
  check(
    !!atFullWidth && button.box.width === atFullWidth.connectWidth && button.box.height === 32 && button.label === button.catalogLabel,
    `${label}: the connect button keeps its size and its whole text`,
    { button, atFullWidth }
  );
  check(header.nameCutWithEllipsis, `${label}: the app name gives way with an ellipsis`, header);
}

async function verifyNarrowHeaderWithAccount(page, { label, lang, theme }) {
  const header = await readHeader(page);
  const atFullWidth = HEADERS_WITH_ACCOUNT.get(`${lang} ${theme}`);
  const status = await page.evaluate(() => ({
    state: document.getElementById("sync-chip").getAttribute("data-state"),
    text: document.getElementById("sync-chip-label").textContent,
    expected: t("sync.offline"),
  }));
  check(
    status.state === "offline" && status.text === status.expected,
    `${label}: the status line carries its longest text`,
    status
  );
  check(
    !!atFullWidth && header.height === atFullWidth.height && header.insideHeader && header.afterBrand.length === 0,
    `${label}: the header stays one line and nothing leaves it`,
    { header, atFullWidth }
  );
}

async function verifyDeleteQuestion(page, { label }) {
  const fit = await page.evaluate(() => {
    const within = (el) => {
      const box = el.getBoundingClientRect();
      return box.width > 0 && box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
    };
    const reachable = (el) => {
      const box = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
    };
    const dialog = document.querySelector("#confirm-modal .dialog");
    const message = document.getElementById("confirm-text");
    const cancel = document.getElementById("confirm-no");
    const confirm = document.getElementById("confirm-yes");
    return {
      text: message.textContent,
      expected: tCount("codes.bulk.deleteConfirmMixed", 2) + " " + tCount("codes.bulk.deleteOrgKept", 2),
      window: [innerWidth, innerHeight],
      dialog: within(dialog),
      buttons: [cancel, confirm].every((b) => within(b) && reachable(b)),
      cut: [dialog, message].filter((el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1).length,
      messageAboveButtons: message.getBoundingClientRect().bottom <= cancel.getBoundingClientRect().top,
    };
  });
  check(fit.text === fit.expected, `${label}: the question has the four sentences for synced and other codes and the organization sentence`, fit);
  check(
    fit.dialog && fit.buttons && fit.cut === 0 && fit.messageAboveButtons,
    `${label}: the whole question and both buttons fit in the smallest window`,
    fit
  );
}

async function verifyQuickSearch(page, context) {
  const { label } = context;
  await checkDigits(page, context, ".pal-row [data-code]", CREDENTIALS.length);

  const at = (seconds) => CREDENTIALS.map(() => ({ period: 30, seconds }));
  const before = await readRings(page, ".pal-row");
  check(ringsShow(before, at(21)), `${label}: every code row has a ring with its seconds`, before);

  await page.evaluate((codes) => {
    window.__answers.codes_now = codes;
  }, codesNow(11));
  await page
    .waitForFunction(
      () => [...document.querySelectorAll(".pal-row .code-ring")].every((r) => r.textContent.trim() === "11"),
      { timeout: WAIT_MS }
    )
    .catch(() => {});
  const after = await readRings(page, ".pal-row");
  check(ringsShow(after, at(11)) && ringsRedrawn(before, after), `${label}: the rings follow the seconds`, after);
}

function waitTwoFrames(page) {
  return page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

function readTile(page, selector) {
  return page.evaluate((sel) => {
    const edges = (measured) => {
      const { left, right, top, bottom } = measured.getBoundingClientRect();
      return { left, right, top, bottom };
    };
    const tile = document.querySelector(sel);
    const span = tile.querySelector(".brand-initial");
    const style = getComputedStyle(span);
    const graphemes = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(span.textContent)];
    return {
      letters: span.textContent,
      background: getComputedStyle(tile).backgroundColor,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      tile: edges(tile),
      span: edges(span),
      drawn: graphemes.map(({ segment, index }) => {
        const range = document.createRange();
        range.setStart(span.firstChild, index);
        range.setEnd(span.firstChild, index + segment.length);
        return edges(range);
      }),
    };
  }, selector);
}

function lettersInsideTile({ tile, span }) {
  return span.left >= tile.left && span.right <= tile.right && span.top >= tile.top && span.bottom <= tile.bottom;
}

function lettersOnOneCentredLine({ tile, span, drawn }) {
  const middle = (box) => (box.left + box.right) / 2;
  return (
    drawn.length === 2 && drawn[0].top === drawn[1].top && Math.abs(middle(span) - middle(tile)) <= MOST_OFF_CENTRE
  );
}

function checkTiles({ label, theme }, { title, fontSize }, tiles) {
  check(
    TILES.every(({ id, letters }) => tiles[id].letters === letters),
    `${label}: ${title} without a logo shows two letters of the name`,
    TILES.map(({ id, letters }) => ({ expected: letters, shown: tiles[id].letters }))
  );
  check(
    Object.values(tiles).every((tile) => tile.background === TOKENS[theme].tile),
    `${label}: the letters in ${title} sit on the tile colour`,
    tiles
  );
  check(
    Object.values(tiles).every((tile) => tile.fontSize === fontSize && tile.fontWeight === "700"),
    `${label}: the letters in ${title} are ${fontSize} bold`,
    tiles
  );
  check(lettersInsideTile(tiles["wide-letters"]), `${label}: the letters WM stay inside ${title}`, tiles["wide-letters"]);
  check(
    lettersOnOneCentredLine(tiles["wide-letters"]),
    `${label}: the letters WM are on one line in the middle of ${title}`,
    tiles["wide-letters"]
  );
  const [hebrewLetter, latinLetter] = tiles["hebrew-and-latin"].drawn;
  check(
    !!latinLetter && hebrewLetter.left >= latinLetter.right - HALF_A_PIXEL,
    `${label}: in ${title} a Hebrew letter is drawn to the right of the Latin letter that follows it`,
    { hebrewLetter, latinLetter }
  );
  const [digit, letterAfterDigit] = tiles["flag-before-digit"].drawn;
  check(
    !!letterAfterDigit && digit.left >= letterAfterDigit.right - HALF_A_PIXEL,
    `${label}: in ${title} the direction comes from the letters shown, not from the flag before them`,
    { digit, letterAfterDigit }
  );
}

async function readRowTiles(page, rowSelector) {
  const tiles = {};
  for (const { id } of TILES) tiles[id] = await readTile(page, `${rowSelector}[data-id="${id}"] .code-logo`);
  return tiles;
}

async function verifyListAndPreviewTiles(page, context) {
  checkTiles(context, LIST_TILE, await readRowTiles(page, ".code-card"));

  const previews = {};
  for (const { id } of TILES) {
    await page.evaluate((code) => openEdit(code), id);
    await waitTwoFrames(page);
    previews[id] = await readTile(page, "#logo-preview");
  }
  checkTiles(context, PREVIEW_TILE, previews);
}

async function verifyQuickSearchTiles(page, context) {
  checkTiles(context, QUICK_SEARCH_TILE, await readRowTiles(page, ".pal-row"));
}

function waitUntilLogoFilesShown(page) {
  return page.waitForFunction(
    () =>
      [...document.querySelectorAll("img.brand-img")]
        .filter((img) => img.checkVisibility())
        .every((img) => img.complete && img.naturalWidth > 0),
    { timeout: WAIT_MS }
  );
}

async function readPaintedColours(page, selector) {
  const box = await page.$eval(selector, (el) => {
    el.scrollIntoView({ block: "nearest" });
    const { x, y, width, height } = el.getBoundingClientRect();
    return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
  });
  await waitTwoFrames(page);
  const picture = await page.screenshot({ clip: box, encoding: "base64", captureBeyondViewport: false });
  return pixelReader.evaluate(
    async (encoded, leastShare) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${encoded}`)).blob());
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d");
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      const colourAt = (offset) => `rgb(${data[offset]}, ${data[offset + 1]}, ${data[offset + 2]})`;
      const behind = colourAt(0);
      const counts = new Map();
      let paintedPixels = 0;
      for (let offset = 0; offset < data.length; offset += 4) {
        const colour = colourAt(offset);
        if (colour === behind) continue;
        counts.set(colour, (counts.get(colour) || 0) + 1);
        paintedPixels += 1;
      }
      const colourAtShare = (across, down) =>
        colourAt((Math.floor(bitmap.height * down) * bitmap.width + Math.floor(bitmap.width * across)) * 4);
      return {
        colours: [...counts]
          .filter(([, count]) => count >= paintedPixels * leastShare)
          .sort((one, other) => other[1] - one[1])
          .map(([colour]) => colour),
        quarters: [colourAtShare(0.32, 0.32), colourAtShare(0.68, 0.32), colourAtShare(0.32, 0.68), colourAtShare(0.68, 0.68)],
      };
    },
    picture,
    LEAST_SHARE_OF_A_PAINTED_COLOUR
  );
}

async function readLogo(page, selector) {
  const drawn = await page.$eval(selector, (slot) => {
    const size = (el) => {
      const { width, height } = el.getBoundingClientRect();
      return { width, height };
    };
    const mark = slot.firstElementChild;
    const style = getComputedStyle(slot);
    return {
      marks: slot.childElementCount,
      kind: mark && mark.localName,
      file: mark && mark.getAttribute("src"),
      lazy: mark && mark.getAttribute("loading") === "lazy",
      styleAttributes: slot.querySelectorAll("svg[style], svg [style]").length,
      slot: size(slot),
      mark: mark && size(mark),
      background: style.backgroundColor,
      padding: style.padding,
    };
  });
  const { colours, quarters } = await readPaintedColours(page, selector);
  return { ...drawn, painted: colours, quarters };
}

function rgbOfTableColour(paint) {
  const [red, green, blue] = [0, 2, 4].map((at) => parseInt(String(paint).slice(at, at + 2), 16));
  return `rgb(${red}, ${green}, ${blue})`;
}

function checkLogo({ label, theme }, where, { id, stem, textColourOn, ownColours }, drawn, tableColours) {
  const what = `${where} for ${id}`;
  const share = (side) => drawn.mark && drawn.mark[side] / drawn.slot[side];
  check(drawn.marks === 1 && drawn.background === CLEAR, `${label}: ${what} holds one logo and no tile`, drawn);
  check(
    Math.abs(share("width") - LOGO_SHARE_OF_SLOT) < 0.01 && Math.abs(share("height") - LOGO_SHARE_OF_SLOT) < 0.01,
    `${label}: the logo in ${what} is three quarters of its slot`,
    drawn
  );
  if (ownColours) {
    check(
      drawn.kind === "svg" &&
        drawn.styleAttributes === 0 &&
        drawn.painted.length === ownColours.length &&
        ownColours.every((colour) => drawn.painted.includes(colour)),
      `${label}: ${what} is the drawing in the brand's own four colours`,
      drawn
    );
    if (ownColours === MICROSOFT_COLOURS) {
      check(
        MICROSOFT_COLOURS.every((colour, quarter) => drawn.quarters[quarter] === colour),
        `${label}: ${what} has each Microsoft colour in its own quarter`,
        drawn
      );
    }
    return;
  }
  const expected = textColourOn === theme ? TOKENS[theme].ink : rgbOfTableColour(tableColours[stem]);
  check(
    drawn.kind === "img" && drawn.file === `assets/brands/${stem}.svg` && drawn.painted[0] === expected,
    `${label}: ${what} is painted ${textColourOn === theme ? "the text colour" : "the brand's colour from the table"}`,
    { expected, ...drawn }
  );
}

function readTableColours(page) {
  return page.evaluate((stems) => Object.fromEntries(stems.map((stem) => [stem, window.BRAND_COLOURS?.[stem]])), LOGOS.map(({ stem }) => stem));
}

async function checkLogoRows(page, context, where, rowSelector) {
  await waitUntilLogoFilesShown(page);
  const tableColours = await readTableColours(page);
  for (const logo of LOGOS) {
    checkLogo(context, where, logo, await readLogo(page, `${rowSelector}[data-id="${logo.id}"] .code-logo`), tableColours);
  }
}

async function verifyThemeSwitchRepaintsLogos(page, { label, theme }) {
  const other = theme === "dark" ? "light" : "dark";
  const tableColours = await readTableColours(page);
  const switchTo = async (setting) => {
    await page.evaluate((to) => setThemeSetting(to), setting);
    await page.waitForFunction(() => !document.documentElement.classList.contains("theme-switching"), { timeout: WAIT_MS });
  };
  await page.evaluate(() => {
    window.__logosBeforeSwitch = [...document.querySelectorAll(".code-card .code-logo > *")];
  });
  await switchTo(other);
  const sameNodes = await page.evaluate(() =>
    [...document.querySelectorAll(".code-card .code-logo > *")].every((mark, i) => mark === window.__logosBeforeSwitch[i])
  );
  check(sameNodes, `${label}: a switch to the ${other} theme redraws no logo`, sameNodes);
  for (const logo of LOGOS.filter(({ ownColours }) => !ownColours)) {
    checkLogo(
      { label: `${label}, after a switch to the ${other} theme`, theme: other },
      "a codes list row",
      logo,
      await readLogo(page, `.code-card[data-id="${logo.id}"] .code-logo`),
      tableColours
    );
  }
  await switchTo(theme);
}

function typeName(page, name) {
  return page.evaluate((text) => {
    const input = document.getElementById("f-label");
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, name);
}

async function verifyPreviewLogos(page, context) {
  const { label, theme } = context;
  const tableColours = await readTableColours(page);
  for (const logo of LOGOS) {
    await page.evaluate((code) => openEdit(code), logo.id);
    await waitUntilStill(page);
    await waitUntilLogoFilesShown(page);
    checkLogo(context, "the edit form preview", logo, await readLogo(page, "#logo-preview"), tableColours);
  }

  await page.evaluate((code) => openEdit(code), LOGOS[0].id);
  await typeName(page, "Northwind Mail");
  const letters = await readTile(page, "#logo-preview");
  check(
    letters.letters === "NM" && letters.background === TOKENS[theme].tile,
    `${label}: typing a name without a logo turns the preview into two letters on a tile`,
    letters
  );
  await typeName(page, LOGOS[0].label);
  await waitUntilLogoFilesShown(page);
  checkLogo(
    { ...context, label: `${label}, after the name is typed again` },
    "the edit form preview",
    LOGOS[0],
    await readLogo(page, "#logo-preview"),
    tableColours
  );
}

function searchLogos(page, text) {
  return page.evaluate((typed) => {
    const input = document.getElementById("logo-search");
    input.value = typed;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return [...document.querySelectorAll("#logo-grid .logo-tile")].map((cell) => cell.dataset.slug);
  }, text);
}

async function checkPickerCells(page, context, where, tableColours) {
  for (const logo of PICKER_CELLS) {
    const selector = `#logo-grid .logo-tile[data-slug="${logo.stem}"]`;
    await page.$eval(selector, (cell) => cell.scrollIntoView({ block: "center" }));
    await waitUntilLogoFilesShown(page);
    const drawn = await readLogo(page, selector);
    checkLogo(context, `${where} of the logo picker`, { ...logo, id: logo.stem }, drawn, tableColours);
    check(
      drawn.padding === "0px" && (drawn.kind !== "img" || drawn.lazy),
      `${context.label}: ${where} of the logo picker for ${logo.stem} has no padding and loads its file when it comes into view`,
      drawn
    );
  }
}

async function verifyPickerLogos(page, context) {
  const { label, theme } = context;
  const tableColours = await readTableColours(page);
  const chosenLogo = LOGOS.find(({ logo }) => logo === "snapchat");
  await page.evaluate((code) => openEdit(code), chosenLogo.id);
  await waitUntilShown(page, "#logo-grid .logo-tile");
  await checkPickerCells(page, context, "a cell", tableColours);

  const automatic = await page.$eval("#logo-grid .logo-tile.auto", (cell) => {
    const style = getComputedStyle(cell);
    return { background: style.backgroundColor, padding: style.padding };
  });
  check(
    automatic.background === TOKENS[theme].tile && automatic.padding === "9px",
    `${label}: the automatic cell of the logo picker keeps its tile`,
    automatic
  );

  const chosen = await page.$$eval("#logo-grid .logo-tile.selected", (cells) =>
    cells.map((cell) => ({ slug: cell.dataset.slug, ring: getComputedStyle(cell).boxShadow }))
  );
  check(
    chosen.length === 1 &&
      chosen[0].slug === chosenLogo.stem &&
      chosen[0].ring.includes(TOKENS[theme].accent) &&
      chosen[0].ring.includes("2px inset"),
    `${label}: the chosen cell of the logo picker has the accent ring`,
    chosen
  );

  const names = {};
  for (const { stem } of PICKER_CELLS) {
    const cell = await page.$(`#logo-grid .logo-tile[data-slug="${stem}"]`);
    names[stem] = (await page.accessibility.snapshot({ root: cell })).name;
  }
  check(
    PICKER_CELLS.every(({ stem }) => names[stem] === stem),
    `${label}: every cell of the logo picker is named after its brand`,
    names
  );

  await page.setViewport(WIDE_WINDOW);
  await checkPickerCells(page, context, "a wide window's cell", tableColours);
  await page.setViewport({ width: 420, height: 680 });

  const found = await searchLogos(page, "micro");
  check(
    found.includes("microsoft") && found.includes("microbit") && found.every((slug) => slug.includes("micro")),
    `${label}: a search in the logo picker finds Microsoft beside the bundled icons`,
    found
  );
  await waitUntilLogoFilesShown(page);
  const searched = await readLogo(page, '#logo-grid .logo-tile[data-slug="microsoft"]');
  checkLogo(context, "a search result of the logo picker", { ...LOGOS[4], id: "microsoft" }, searched, tableColours);
  await searchLogos(page, "");
}

async function verifyListPreviewAndPickerLogos(page, context) {
  await checkLogoRows(page, context, "a codes list row", ".code-card");
  await verifyThemeSwitchRepaintsLogos(page, context);
  await verifyPreviewLogos(page, context);
  await verifyPickerLogos(page, context);
}

async function verifyQuickSearchLogos(page, context) {
  await checkLogoRows(page, context, "a quick search row", ".pal-row");
}

function drawTile(page, logo, name) {
  return page.evaluate(
    (chosen, label) => {
      const holder = document.createElement("div");
      window.Brands.drawBrandLogo(holder, chosen, label);
      const span = holder.querySelector("span.brand-initial");
      const image = holder.querySelector("img.brand-img");
      return {
        letters: span && span.textContent,
        icon: image && image.getAttribute("src"),
        bundled: window.Brands.BUNDLED_BRANDS.includes(chosen),
      };
    },
    logo,
    name
  );
}

async function checkTileNames(browser, port) {
  const page = await browser.newPage();
  try {
    await openScreen(page, port, SCREENS.find((screen) => screen.name === "codes"), COMBOS[0]);
    for (const { title, logo = "generic", name, letters } of TILE_NAMES) {
      const drawn = await drawTile(page, logo, name);
      check(drawn.letters === letters && !drawn.icon && !drawn.bundled, `tile letters: ${title} shows "${letters}"`, drawn);
    }
    for (const { title, logo, name, icon } of TILE_BRANDS) {
      const drawn = await drawTile(page, logo, name);
      check(drawn.icon === icon && drawn.letters === null, `tile icon: ${title} shows the brand's icon`, drawn);
    }
  } finally {
    await page.close();
  }
}

function readScreenTop(page) {
  return page.evaluate(() => {
    const drawsItself = (el) =>
      el.matches("img, svg, button, input, select") ||
      [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim() !== "");
    return [...document.querySelectorAll(".screen.active *")]
      .filter((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && drawsItself(el))
      .map((el) => ({ what: el.id || String(el.className.baseVal ?? el.className) || el.tagName, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 1 && box.height > 1)
      .map(({ what, box }) => ({ what, top: box.top }))
      .reduce((first, one) => (one.top < first.top ? one : first));
  });
}

async function verifyTopInset(page, { label }) {
  const first = await readScreenTop(page);
  check(first.top >= TOP_INSET, `${label}: the first element of the screen starts ${TOP_INSET}px or more under the top edge`, first);
}

async function verifySelectionKeepsHeaderHeight(page, { label }) {
  const height = () => page.$eval(".head-stack", (el) => el.getBoundingClientRect().height);
  const searchTop = () => page.$eval("#screen-main .search-field", (el) => el.getBoundingClientRect().top);
  const before = { height: await height(), searchTop: await searchTop() };
  await page.evaluate(() => window.__csInternals.enterSelectMode("c2"));
  await waitUntilShown(page, "#bulk-bar");
  const selecting = { height: await height(), searchTop: await searchTop(), first: await readScreenTop(page) };
  check(
    selecting.height === before.height && selecting.searchTop === before.searchTop && selecting.first.top >= TOP_INSET,
    `${label}: starting a selection keeps the header's height and its ${TOP_INSET}px top inset`,
    { before, selecting }
  );
}

const windowThemes = (page) => page.evaluate(() => window.__windowThemes);

async function checkWindowTheme(browser, port) {
  const codes = SCREENS.find((screen) => screen.name === "codes");
  const firstRun = SCREENS.find((screen) => screen.name === "first run");
  for (const [setting, theme] of Object.entries(WINDOW_THEME)) {
    const page = await browser.newPage();
    try {
      await openScreen(page, port, codes, { lang: "en", theme: setting });
      const atStart = await windowThemes(page);
      check(
        atStart.length === 1 && atStart[0] === theme,
        `window theme: the ${setting} setting gives the window ${JSON.stringify(theme)} at start`,
        atStart
      );
    } finally {
      await page.close();
    }
  }

  const page = await browser.newPage();
  try {
    await openScreen(page, port, firstRun, { lang: "en", theme: "system" });
    await page.click('#screen-firstrun .theme-toggle [data-theme-set="light"]');
    await page.click('#screen-firstrun .theme-toggle [data-theme-set="dark"]');
    const fromToggle = await windowThemes(page);
    check(
      JSON.stringify(fromToggle) === JSON.stringify([null, "light", "dark"]),
      "window theme: the theme switch of the first run screen sets the window to light and to dark",
      fromToggle
    );
  } finally {
    await page.close();
  }

  const settings = await browser.newPage();
  try {
    await openScreen(settings, port, codes, { lang: "en", theme: "dark" });
    await settings.evaluate(() => {
      openSettings();
      openSettingsPage("display");
    });
    await waitUntilShown(settings, "#theme-select");
    for (const setting of ["light", "system", "dark"]) await settings.select("#theme-select", setting);
    const fromSelect = await windowThemes(settings);
    check(
      JSON.stringify(fromSelect) === JSON.stringify(["dark", "light", null, "dark"]),
      "window theme: the theme setting sets the window to light, to the system's theme and to dark",
      fromSelect
    );
  } finally {
    await settings.close();
  }
}

function readScrollArea(page, selector) {
  return page.$eval(selector, (area) => {
    const box = area.getBoundingClientRect();
    return {
      marked: area.classList.contains("is-scrolling"),
      thumb: getComputedStyle(area, "::-webkit-scrollbar-thumb").backgroundColor,
      overflow: area.scrollHeight - area.clientHeight,
      contentWidth: area.clientWidth,
      scrolled: area.scrollTop,
      middle: { x: box.left + box.width / 2, y: box.top + Math.min(box.height, innerHeight - box.top) / 2 },
      othersMarked: [...document.querySelectorAll(".is-scrolling")].filter((el) => el !== area).length,
    };
  }, selector);
}

async function wheelOver(page, selector) {
  const { middle } = await readScrollArea(page, selector);
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.wheel({ deltaY: 40 });
}

async function verifyScrollbarShowsOnlyWhileScrolling(page, label, selector) {
  const rest = await readScrollArea(page, selector);
  check(
    rest.overflow > 0 && !rest.marked && rest.thumb === CLEAR,
    `${label}: the scrollbar of an area that can scroll is not drawn at rest`,
    rest
  );

  await wheelOver(page, selector);
  const shown = await page
    .waitForFunction(
      (target, clear) => {
        const area = document.querySelector(target);
        return area.scrollTop > 0 && area.classList.contains("is-scrolling") &&
          getComputedStyle(area, "::-webkit-scrollbar-thumb").backgroundColor !== clear;
      },
      { timeout: WAIT_MS },
      selector,
      CLEAR
    )
    .then(() => true, () => false);
  const scrolling = await readScrollArea(page, selector);
  check(
    shown && scrolling.othersMarked === 0 && scrolling.contentWidth === rest.contentWidth,
    `${label}: scrolling draws the thumb of that area only, and the content keeps its width`,
    { rest, scrolling }
  );

  const gone = await page
    .waitForFunction(
      (target, clear) => {
        const area = document.querySelector(target);
        return !area.classList.contains("is-scrolling") &&
          getComputedStyle(area, "::-webkit-scrollbar-thumb").backgroundColor === clear;
      },
      { timeout: WAIT_MS },
      selector,
      CLEAR
    )
    .then(() => true, () => false);
  check(gone, `${label}: the thumb is gone shortly after the scrolling stops`, await readScrollArea(page, selector));
}

async function verifyNoScrollbarWithoutOverflow(page, label, selector) {
  const rest = await readScrollArea(page, selector);
  await wheelOver(page, selector);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const after = await readScrollArea(page, selector);
  check(
    rest.overflow === 0 && !after.marked && after.thumb === CLEAR,
    `${label}: an area with nothing to scroll draws no scrollbar when the wheel turns`,
    { rest, after }
  );
}

async function checkScrollbars(port) {
  const browser = await puppeteer.launch({
    executablePath: findChrome(),
    headless: true,
    args: ["--no-first-run"],
    ignoreDefaultArgs: ["--hide-scrollbars"],
  });
  const named = (name) => SCREENS.find((screen) => screen.name === name);
  const areas = [
    { screen: named("codes"), selector: "#codes-list", verify: verifyScrollbarShowsOnlyWhileScrolling },
    { screen: named("settings root"), selector: "#settings-scroll", verify: verifyScrollbarShowsOnlyWhileScrolling },
    { screen: named("quick search"), selector: "#pal-results", verify: verifyScrollbarShowsOnlyWhileScrolling },
    { screen: named("settings security page"), selector: "#settings-scroll", verify: verifyNoScrollbarWithoutOverflow },
  ];
  try {
    for (const combo of SCROLL_LOOKS) {
      for (const { screen, selector, verify } of areas) {
        const page = await browser.newPage();
        try {
          await openScreen(page, port, screen, combo);
          await verify(page, `${combo.lang} ${combo.theme}, ${screen.name}`, selector);
        } catch (e) {
          check(false, `${combo.lang} ${combo.theme}, ${screen.name}: the scrollbar can be checked`, e.message);
        } finally {
          await page.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
}

const LONGER_THAN_THE_PAINT_WAIT_MS = 600;
const readyReports = (page) => page.evaluate(() => window.__readyReports);

const PAINT_WAIT_BOUND_MS = 300;
const twoAnimationFrames = (page) =>
  page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

async function openForReadyReport(browser, port, vault, { heldWindowCall, failAtStart, paintRecordedBeforeStart, heldPaint }) {
  const page = await browser.newPage();
  await page.setViewport({ width: 420, height: 680 });
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);
  if (heldPaint) {
    await page.evaluateOnNewDocument(
      (boundMs, recorded) => {
        const listOf = (names) => ({ getEntriesByName: (name) => (names.includes(name) ? [{ name }] : []) });
        const watchers = [];
        window.__recordPaint = (names) => watchers.slice().forEach((watcher) => watcher(listOf(names)));
        window.PerformanceObserver = class {
          constructor(callback) {
            this.deliver = (entries) => callback(entries, this);
          }
          observe(options) {
            if (options.type !== "paint") return;
            watchers.push(this.deliver);
            if (options.buffered && recorded.length) Promise.resolve().then(() => this.deliver(listOf(recorded)));
          }
          disconnect() {
            watchers.splice(watchers.indexOf(this.deliver), 1);
          }
        };
        const realSetTimeout = window.setTimeout.bind(window);
        const heldBounds = [];
        window.__passPaintBound = () => heldBounds.splice(0).map((run) => run()).length;
        window.setTimeout = (run, ms, ...rest) => (ms === boundMs ? heldBounds.push(run) : realSetTimeout(run, ms, ...rest));
      },
      PAINT_WAIT_BOUND_MS,
      paintRecordedBeforeStart || []
    );
  } else {
    await page.evaluateOnNewDocument(() => {
      new MutationObserver((changes, observer) => {
        if (!document.querySelector(".screen.active")) return;
        window.__firstScreenActiveAt = performance.now();
        observer.disconnect();
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ["class"] });
    });
  }
  await page.evaluateOnNewDocument(
    (answers, held, fail) => {
      localStorage.setItem("cs_lang", "he");
      localStorage.setItem("cs_theme", "light");
      window.__readyReports = [];
      window.__answered = [];
      const waiting = [];
      window.__answerHeldWindowCall = () => waiting.forEach((answer) => answer());
      const windowCall = (name) =>
        new Promise((resolve) => {
          const answer = () => {
            if (!window.__answered.includes(name)) window.__answered.push(name);
            resolve(true);
          };
          if (name === held) waiting.push(answer);
          else answer();
        });
      window.__TAURI__ = {
        core: {
          invoke: (cmd) => {
            if (fail && cmd === "set_close_to_tray") throw new Error("demo failure at start");
            if (cmd === "set_titlebar_rtl") return windowCall("direction");
            if (cmd === "main_window_ready") {
              const active = [...document.querySelectorAll(".screen.active")];
              window.__readyReports.push({
                answered: [...window.__answered].sort(),
                activeScreens: active.map((screen) => screen.id),
                stillFading: active.flatMap((screen) => screen.getAnimations()).filter((fade) => fade.playState === "running").length,
              });
            }
            return Promise.resolve(cmd in answers ? answers[cmd] : null);
          },
        },
        window: {
          getCurrentWindow: () => ({
            setTitle: () => windowCall("title"),
            onFocusChanged: async () => () => {},
            setTheme: () => windowCall("theme"),
          }),
        },
        event: { listen: async () => () => {} },
      };
    },
    answersFor(vault),
    heldWindowCall || "",
    !!failAtStart
  );
  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: "load" });
  await page.bringToFront();
  return page;
}

async function checkReadyReport(browser, port) {
  const lockedVault = { exists: true, unlocked: false };
  const allAnswered = JSON.stringify(["direction", "theme", "title"]);

  for (const heldWindowCall of ["title", "theme", "direction"]) {
    const page = await openForReadyReport(browser, port, lockedVault, { heldWindowCall });
    try {
      await waitUntilShown(page, "#screen-unlock");
      await new Promise((resolve) => setTimeout(resolve, LONGER_THAN_THE_PAINT_WAIT_MS));
      const early = await readyReports(page);
      check(early.length === 0, `ready report: nothing is reported while the window ${heldWindowCall} call is unanswered`, early);
      await page.evaluate(() => window.__answerHeldWindowCall());
      await page.waitForFunction(() => window.__readyReports.length > 0, { timeout: WAIT_MS });
      await new Promise((resolve) => setTimeout(resolve, LONGER_THAN_THE_PAINT_WAIT_MS));
      const reports = await readyReports(page);
      check(
        reports.length === 1 &&
          JSON.stringify(reports[0].answered) === allAnswered &&
          JSON.stringify(reports[0].activeScreens) === JSON.stringify(["screen-unlock"]),
        `ready report: the page reports ready one time, with the lock screen shown, once the window ${heldWindowCall} call is answered`,
        reports
      );
    } catch (e) {
      check(false, `ready report: the start with the window ${heldWindowCall} call held can be read`, e.message);
    } finally {
      await page.close();
    }
  }

  for (const [name, vault, screenId] of [["lock screen", lockedVault, "screen-unlock"], ["first run screen", { exists: false, unlocked: false }, "screen-firstrun"]]) {
    const page = await openForReadyReport(browser, port, vault, {});
    try {
      await page.waitForFunction(() => window.__readyReports.length > 0, { timeout: WAIT_MS });
      const reports = await readyReports(page);
      check(
        JSON.stringify(reports[0].activeScreens) === JSON.stringify([screenId]) && reports[0].stillFading === 0,
        `ready report: the ${name} is shown and no longer fades in when the page reports ready`,
        reports
      );
      await page.waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length > 0, { timeout: WAIT_MS });
      const painted = await page.evaluate(() => ({
        firstContentAt: performance.getEntriesByName("first-contentful-paint")[0].startTime,
        firstScreenActiveAt: window.__firstScreenActiveAt,
      }));
      check(
        painted.firstScreenActiveAt > 0 && painted.firstContentAt >= painted.firstScreenActiveAt,
        `ready report: the browser paints no content before the ${name} is active`,
        painted
      );
    } catch (e) {
      check(false, `ready report: the ${name} start can be read`, e.message);
    } finally {
      await page.close();
    }
  }

  const held = await openForReadyReport(browser, port, lockedVault, { heldPaint: true });
  try {
    await waitUntilShown(held, "#screen-unlock");
    await twoAnimationFrames(held);
    const beforeAnyPaint = await readyReports(held);
    check(
      beforeAnyPaint.length === 0,
      "ready report: nothing is reported after two animation frames while the browser has painted no content",
      beforeAnyPaint
    );
    await held.evaluate(() => window.__recordPaint(["first-paint"]));
    await twoAnimationFrames(held);
    const afterBackground = await readyReports(held);
    check(afterBackground.length === 0, "ready report: a painted background alone does not report ready", afterBackground);
    await held.evaluate(() => window.__recordPaint(["first-paint", "first-contentful-paint"]));
    await held.waitForFunction(() => window.__readyReports.length > 0, { timeout: WAIT_MS });
    await held.evaluate(() => {
      window.__recordPaint(["first-contentful-paint"]);
      window.__passPaintBound();
    });
    await twoAnimationFrames(held);
    const afterContent = await readyReports(held);
    check(
      afterContent.length === 1 && JSON.stringify(afterContent[0].activeScreens) === JSON.stringify(["screen-unlock"]),
      "ready report: the page reports ready one time once the browser has painted the first content",
      afterContent
    );
  } catch (e) {
    check(false, "ready report: the start with the paint held back can be read", e.message);
  } finally {
    await held.close();
  }

  const paintedEarly = await openForReadyReport(browser, port, lockedVault, {
    heldPaint: true,
    paintRecordedBeforeStart: ["first-paint", "first-contentful-paint"],
  });
  try {
    await paintedEarly.waitForFunction(() => window.__readyReports.length > 0, { timeout: WAIT_MS });
    const reports = await readyReports(paintedEarly);
    check(
      reports.length === 1,
      "ready report: content that the browser painted before the start code ended reports ready without a further wait",
      reports
    );
  } catch (e) {
    check(false, "ready report: the start with content painted early can be read", e.message);
  } finally {
    await paintedEarly.close();
  }

  const neverPainted = await openForReadyReport(browser, port, lockedVault, { heldPaint: true });
  try {
    await waitUntilShown(neverPainted, "#screen-unlock");
    await twoAnimationFrames(neverPainted);
    const beforeBound = await readyReports(neverPainted);
    const boundsPassed = await neverPainted.evaluate(() => window.__passPaintBound());
    await neverPainted.waitForFunction(() => window.__readyReports.length > 0, { timeout: WAIT_MS });
    const afterBound = await readyReports(neverPainted);
    check(
      beforeBound.length === 0 && boundsPassed === 1 && afterBound.length === 1,
      "ready report: a browser that never reports a paint still reports ready when the bound passes",
      { beforeBound, boundsPassed, afterBound }
    );
  } catch (e) {
    check(false, "ready report: the start without a paint can be read", e.message);
  } finally {
    await neverPainted.close();
  }

  const failing = await openForReadyReport(browser, port, lockedVault, { failAtStart: true, heldPaint: true });
  try {
    await failing.waitForFunction(() => window.__readyReports.length > 0, { timeout: WAIT_MS });
    await new Promise((resolve) => setTimeout(resolve, LONGER_THAN_THE_PAINT_WAIT_MS));
    const reports = await readyReports(failing);
    check(
      reports.length === 1 && reports[0].activeScreens.length === 0,
      "ready report: a start that throws before a screen is shown still reports ready one time",
      reports
    );
  } catch (e) {
    check(false, "ready report: the failing start can be read", e.message);
  } finally {
    await failing.close();
  }
}

async function checkScreen(browser, port, screen, combo, visits) {
  const label = `${combo.lang} ${combo.theme}, ${screen.name}`;
  const context = { ...combo, label };
  const tokens = TOKENS[combo.theme];
  const visit = { label, policySent: false, violations: [] };
  visits.push(visit);

  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("  pageerror:", e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && /content security policy/i.test(m.text())) visit.violations.push(m.text());
  });

  try {
    visit.policySent = await openScreen(page, port, screen, combo);

    const line = screen.drawnLine;
    const drawn = await findDrawnLines(page, line ? { selector: line.selector, color: tokens.line } : {});
    check(
      drawn.length === 0,
      `${label}: no element has a border or an outline${line ? `, except ${line.title}` : ""}`,
      drawn
    );

    if (!screen.file) {
      const pageColor = await backgroundOf(page, "body");
      check(pageColor === tokens.page, `${label}: the page has the approved colour`, pageColor);
    }
    for (const [selector, token] of Object.entries(screen.surfaces || {})) {
      const color = await backgroundOf(page, selector);
      check(color === tokens[token], `${label}: ${selector} has the approved ${token} colour`, color);
    }

    if (!screen.file) await verifyTopInset(page, context);
    if (screen.verify) await screen.verify(page, context);
    if (screen.name === "codes") await verifySelectionKeepsHeaderHeight(page, context);
  } catch (e) {
    check(false, `${label}: the screen opens and can be read`, e.message);
  } finally {
    visit.violations.push(...(await page.evaluate(() => window.__violations)));
    await page.close();
  }
}

async function run() {
  const server = await serveUi();
  let browser;
  const visits = [];
  try {
    browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: ["--no-first-run"] });
    pixelReader = await browser.newPage();
    for (const combo of COMBOS) {
      for (const screen of SCREENS) {
        await checkScreen(browser, server.address().port, screen, combo, visits);
      }
    }
    await checkTileNames(browser, server.address().port);
    await checkWindowTheme(browser, server.address().port);
    await checkReadyReport(browser, server.address().port);
    await browser.close();
    browser = null;
    await checkScrollbars(server.address().port);
  } finally {
    if (browser) await browser.close();
    server.close();
  }

  const withoutPolicy = visits.filter((v) => !v.policySent).map((v) => v.label);
  check(withoutPolicy.length === 0, "every screen is served with the app's content security policy", withoutPolicy);
  const violating = visits.filter((v) => v.violations.length);
  check(violating.length === 0, "no screen reports a content security policy violation", violating);

  if (failures.length) {
    console.log(`\n${failures.length} failed`);
    process.exit(1);
  }
  console.log("\nall passed");
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});

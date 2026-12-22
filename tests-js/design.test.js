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
    ink: "rgb(244, 245, 247)",
    line: "rgba(255, 255, 255, 0.12)",
    sheet: "rgb(27, 29, 35)",
    sheetGroup: "rgb(40, 43, 51)",
  },
  light: {
    page: "rgb(242, 242, 246)",
    surface: "rgb(255, 255, 255)",
    ink: "rgb(11, 13, 18)",
    line: "rgba(12, 18, 34, 0.1)",
    sheet: "rgb(242, 242, 246)",
    sheetGroup: "rgb(255, 255, 255)",
  },
};

const UNLOCK_LABEL = { he: "כניסה", en: "Unlock" };

const LOCAL = { folder_ids: [], collection_ids: [], is_shared: false, logo: "generic", period: 30, digits: 6, algorithm: "SHA1" };
const CREDENTIALS = [
  { ...LOCAL, id: "c1", server_id: "s1", label: "GitHub", account: "dana-dev", logo: "github", folder_ids: ["f1"] },
  { ...LOCAL, id: "c2", server_id: "s2", label: "Northwind Mail", account: "dana@example.com" },
  { ...LOCAL, id: "c3", server_id: "s3", label: "Google", account: "dana@example.com", logo: "google" },
  { ...LOCAL, id: "c4", server_id: "s4", label: "Blue Harbor Bank", account: "dana.levi@example.com", period: 17 },
  { ...LOCAL, id: "c5", server_id: "s5", label: "Dropbox", account: "dana@example.com", logo: "dropbox" },
  { ...LOCAL, id: "c6", server_id: "s6", label: "Atlas Cloud", account: "ops-team", is_shared: true, shared_by: "Acme", collection_ids: ["k1"] },
];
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

function answersFor(vault) {
  const lastSeen = new Date((CLOCK_START_SECONDS - 60) * 1000).toISOString();
  return {
    vault_status: { portable: false, data_dir: "C:\\demo", ...vault },
    install_id: "demo-install-id",
    policy_status: { locked: false, managed: false, update_required: false, codes_locked: false },
    autolock_get: { minutes: 5 },
    codes_now: codesNow(21),
    list_data: {
      credentials: CREDENTIALS,
      folders: [{ id: "f1", name: "Work" }],
      collections: [{ id: "k1", name: "Marketing" }],
      organization_name: "Acme",
    },
    link_status: {
      linked: true,
      email: "dana@example.com",
      language: null,
      server_url: "https://account.example.test",
      last_sync_at: CLOCK_START_SECONDS - 70,
      needs_reauth: false,
    },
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
  {
    name: "codes",
    ready: ".code-card [data-code]",
    surfaces: { ".code-card": "surface" },
    drawnLine: TAB_BAR_LINE,
    verify: verifyCodes,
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
  },
  {
    name: "quick search",
    file: "palette.html",
    viewport: { width: 500, height: 372 },
    ready: ".pal-row [data-code]",
    surfaces: { ".palette": "surface" },
    verify: verifyQuickSearch,
  },
];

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
      window.__TAURI__ = {
        core: { invoke: async (cmd) => (cmd in window.__answers ? window.__answers[cmd] : null) },
        window: {},
        event: { listen: async () => () => {} },
      };
    },
    combo.lang,
    combo.theme,
    answersFor(screen.vault || { exists: true, unlocked: true }),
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

async function verifyCodes(page, context) {
  const { label } = context;
  await checkInlineStart(page, context, "#fab-add", "the add button");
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

    if (screen.verify) await screen.verify(page, context);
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
    for (const combo of COMBOS) {
      for (const screen of SCREENS) {
        await checkScreen(browser, server.address().port, screen, combo, visits);
      }
    }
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

"use strict";

const fs = require("fs");
const path = require("path");

const { puppeteer, serveUi, findChrome } = require("./ui-harness");

const SHOTS_DIR = path.resolve(__dirname, "render-shots");
const WAIT_MS = 15000;
const CLOCK_SECONDS = 1798000000 - (1798000000 % 30) + 9;
const MUTED_TEXT_COLOR = "rgb(148, 153, 166)";

const GROUP_NAMES = {
  he: { folder: "עבודה", collections: ["שיווק", "שרתים"] },
  en: { folder: "Work", collections: ["Marketing", "Servers"] },
};

const LOCAL = { folder_ids: [], collection_ids: [], is_shared: false, logo: "generic", period: 30, digits: 6, algorithm: "SHA1" };
const CREDENTIALS = [
  { ...LOCAL, id: "c1", server_id: "s1", label: "GitHub", account: "dana-dev", logo: "github", folder_ids: ["f1"] },
  { ...LOCAL, id: "c2", server_id: "s2", label: "Northwind Mail", account: "dana@example.com" },
  { ...LOCAL, id: "c3", server_id: "s3", label: "Google", account: "dana@example.com", logo: "google" },
  { ...LOCAL, id: "c4", server_id: "s4", label: "Blue Harbor Bank", account: "dana.levi@example.com" },
  { ...LOCAL, id: "c5", server_id: "s5", label: "Dropbox", account: "dana@example.com", logo: "dropbox" },
  { ...LOCAL, id: "c6", server_id: "s6", label: "Atlas Cloud", account: "ops-team", is_shared: true, shared_by: "Acme", collection_ids: ["k1", "k2"] },
];
const DEMO_CODES = ["811943", "834882", "281069", "223321", "833221", "927719"];
const DEMO_NEXT_CODES = ["267394", "777836", "993679", "745588", "992624", "939760"];

function answersFor(lang) {
  const names = GROUP_NAMES[lang];
  return {
    vault_status: { exists: true, unlocked: true, portable: false, data_dir: "C:\\demo" },
    install_id: "demo-install-id",
    policy_status: { locked: false, managed: false, update_required: false, codes_locked: false },
    autolock_get: { minutes: 0 },
    codes_now: CREDENTIALS.map((c, i) => ({ id: c.id, code: DEMO_CODES[i], next_code: DEMO_NEXT_CODES[i] })),
    list_data: {
      credentials: CREDENTIALS,
      folders: [{ id: "f1", name: names.folder }],
      collections: names.collections.map((name, i) => ({ id: `k${i + 1}`, name })),
      organization_name: "Acme",
    },
    link_status: {
      linked: true,
      email: "dana@example.com",
      language: null,
      server_url: "https://account.example.test",
      last_sync_at: CLOCK_SECONDS - 70,
      needs_reauth: false,
    },
    analytics_carry_over: true,
    analytics_enabled: false,
  };
}

const failures = [];
function check(ok, label, detail) {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : "  " + JSON.stringify(detail)}`);
  if (!ok) failures.push(label);
}

async function openCodes(page, port, lang) {
  await page.setViewport({ width: 420, height: 680, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(
    (uiLang, answers, nowMs) => {
      Date.now = () => nowMs;
      localStorage.setItem("cs_lang", uiLang);
      localStorage.setItem("cs_theme", "light");
      window.__TAURI__ = {
        core: { invoke: async (cmd) => (cmd in answers ? answers[cmd] : null) },
        window: {},
        event: { listen: async () => () => {} },
      };
    },
    lang,
    answersFor(lang),
    CLOCK_SECONDS * 1000
  );
  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: "load" });
  await page.bringToFront();
  await page.waitForFunction(
    (count) =>
      document.querySelectorAll(".code-card .next-digits").length === count &&
      document.fonts.status === "loaded" &&
      [...document.images].every((img) => img.complete) &&
      document.getAnimations().every((a) => a.playState !== "running"),
    { timeout: WAIT_MS },
    CREDENTIALS.length
  );
}

function readCodes(page) {
  return page.evaluate(() => {
    const digits = document.querySelector(".code-digits");
    const next = document.querySelector(".code-next");
    const eye = document.getElementById("btn-org-collections");
    const digitStyle = getComputedStyle(digits);
    const nextStyle = getComputedStyle(next);
    return {
      bodyFont: getComputedStyle(document.body).fontFamily,
      heeboLoaded: [...document.fonts].some((f) => f.family.replace(/"/g, "") === "Heebo" && f.status === "loaded"),
      nextLabelText: document.querySelector(".next-label").textContent,
      digitFont: digitStyle.fontFamily,
      digitNumeric: digitStyle.fontVariantNumeric,
      digitWeight: digitStyle.fontWeight,
      digitSize: parseFloat(digitStyle.fontSize),
      nextSize: parseFloat(nextStyle.fontSize),
      nextColor: nextStyle.color,
      nextBelowDigits: next.getBoundingClientRect().top >= digits.getBoundingClientRect().bottom - 1,
      orgPills: [...document.querySelectorAll(".folder-pill.org")].map((pill) => pill.textContent),
      eyeShown: eye.checkVisibility() && !!eye.querySelector("svg"),
      eyeText: eye.textContent.trim(),
      eyeName: eye.getAttribute("aria-label"),
    };
  });
}

async function renderedFonts(page, selector) {
  const cdp = await page.createCDPSession();
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const { root } = await cdp.send("DOM.getDocument", { depth: -1 });
  const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector });
  const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
  return fonts.map((font) => font.familyName);
}

async function switchTheme(page) {
  const during = await page.evaluate(() => {
    const root = document.documentElement;
    const target = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.querySelector(`[data-theme-set="${target}"]`).click();
    return {
      target,
      theme: root.getAttribute("data-theme"),
      guarded: root.classList.contains("theme-switching"),
      transitionDuration: getComputedStyle(document.querySelector(".folder-pill")).transitionDuration,
    };
  });
  const guardRemoved = await page
    .waitForFunction(() => !document.documentElement.classList.contains("theme-switching"), { timeout: WAIT_MS })
    .then(() => true, () => false);
  const restored = await page.$eval(".folder-pill", (pill) => getComputedStyle(pill).transitionDuration);
  return { during, guardRemoved, restored };
}

async function checkLanguage(browser, port, lang) {
  console.log(`\n=== ${lang.toUpperCase()} ===`);
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("  pageerror:", e.message));
  await openCodes(page, port, lang);

  const file = `desktop-codes-${lang}.png`;
  await page.screenshot({ path: path.join(SHOTS_DIR, file) });
  console.log("  captured", file);

  const codes = await readCodes(page);
  const nextLabelFonts = await renderedFonts(page, ".next-label");
  const theme = await switchTheme(page);

  check(/^"?Heebo\b/.test(codes.bodyFont), "desktop body names bundled Heebo first", codes.bodyFont);
  check(codes.heeboLoaded, "desktop loads its bundled Heebo font", codes.heeboLoaded);
  check(
    nextLabelFonts.length === 1 && /^Heebo\b/.test(nextLabelFonts[0]),
    `the rendered ${codes.nextLabelText} glyphs come from Heebo`,
    nextLabelFonts
  );
  check(theme.during.theme === theme.during.target, "theme changes synchronously", theme);
  check(theme.during.guarded, "theme change enables the transition guard", theme);
  check(/^0s(, 0s)*$/.test(theme.during.transitionDuration), "theme colors cannot animate", theme);
  check(theme.guardRemoved, "theme transition guard is temporary", theme);
  check(!/^0s(, 0s)*$/.test(theme.restored), "ordinary interaction transitions return after the theme switch", theme);
  check(
    /^"?Heebo\b/.test(codes.digitFont) && codes.digitNumeric === "tabular-nums",
    "desktop digits use Heebo with tabular figures",
    { font: codes.digitFont, numeric: codes.digitNumeric }
  );
  check(codes.digitWeight === "600", "desktop digits are weight 600", codes.digitWeight);
  check(codes.digitSize / codes.nextSize >= 2, "the code is at least twice the size of the next-code line", {
    digits: codes.digitSize,
    next: codes.nextSize,
  });
  check(codes.nextColor === MUTED_TEXT_COLOR, "the next-code line uses the muted text colour", codes.nextColor);
  check(codes.nextBelowDigits, "the next code sits beneath the code", codes.nextBelowDigits);
  check(
    codes.orgPills.join() === GROUP_NAMES[lang].collections.join(),
    "the organization's collections render as pills",
    codes.orgPills
  );
  check(codes.eyeShown && codes.eyeText === "", "the org show/hide control is an icon with no text", codes);
  check(!!codes.eyeName, "the eye has an accessible name", codes.eyeName);
  await page.close();
}

async function run() {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  const server = await serveUi();
  let browser;
  try {
    browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: ["--no-first-run", "--hide-scrollbars"] });
    for (const lang of ["he", "en"]) await checkLanguage(browser, server.address().port, lang);
  } finally {
    if (browser) await browser.close();
    server.close();
  }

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

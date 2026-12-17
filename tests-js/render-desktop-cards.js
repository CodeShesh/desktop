const fs = require("fs");
const path = require("path");
const os = require("os");
const http = require("http");

const puppeteer = require("puppeteer-core");

const UI_DIR = path.resolve(__dirname, "../ui");
const SHOTS_DIR = path.resolve(__dirname, "render-shots");
const PORT = 8801;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

function serveUi() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, `http://x`).pathname);
    const file = path.join(UI_DIR, rel === "/" ? "index.html" : rel);
    if (!file.startsWith(UI_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
    res.end(fs.readFileSync(file));
  });
  return new Promise((r) => server.listen(PORT, "127.0.0.1", () => r(server)));
}

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const base = path.join(os.homedir(), ".cache", "puppeteer", "chrome");
  for (const b of fs.readdirSync(base).sort().reverse()) {
    for (const rel of [
      "chrome-win64/chrome.exe",
      "chrome-linux64/chrome",
      "chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    ]) {
      const p = path.join(base, b, rel);
      if (fs.existsSync(p)) return p;
    }
  }
  throw new Error("Chrome for Testing not found. Set CHROME_PATH.");
}

const CREDS = [
  { id: "a1", label: "Google", account: "demo@example.com", logo: "google", folder_ids: [], collection_ids: [], is_shared: false, secret_present: true },
  { id: "a2", label: "GitHub", account: "demo-user", logo: "github", folder_ids: ["f1"], collection_ids: [], is_shared: false },
  { id: "a3", label: "Slack", account: "demo-team", logo: "slack", folder_ids: [], collection_ids: ["00000000-0000-4000-8000-0000000000c1"], is_shared: true, shared_by: "Acme" },
  { id: "a4", label: "AWS", account: "demo-root", logo: "aws", folder_ids: [], collection_ids: ["00000000-0000-4000-8000-0000000000c2"], is_shared: true, shared_by: "Acme" },
];

const failures = [];
function check(ok, label) {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) failures.push(label);
}

async function run() {
  const server = await serveUi();
  const browser = await puppeteer.launch({
    executablePath: findChrome(),
    headless: !process.env.HEADFUL,
    args: ["--no-first-run", "--force-device-scale-factor=1", "--hide-scrollbars"],
  });

  for (const lang of ["he", "en"]) {
    console.log(`\n=== ${lang.toUpperCase()} ===`);
    const page = await browser.newPage();
    await page.setViewport({ width: 900, height: 720, deviceScaleFactor: 2 });

    await page.evaluateOnNewDocument((uiLang) => {
      localStorage.setItem("cs_lang", uiLang);
      const answers = {
        install_id: "demo-install-id",
        policy_status: null,
        autolock_get: { minutes: 0 },
        codes_now: [],
        list_data: { credentials: [], folders: [], collections: [], organization_name: null },
        link_status: { linked: false },
      };
      window.__TAURI__ = {
        core: { invoke: async (cmd) => (cmd in answers ? answers[cmd] : null) },
        window: {},
        event: { listen: async () => () => {} },
      };
    }, lang);

    await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: "networkidle0" });
    await page.waitForFunction(() => !!window.__csInternals, { timeout: 15000 });

    await page.evaluate((creds) => {
      const I = window.__csInternals;
      I.setState({
        vaultUnlocked: true,
        credentials: creds,
        folders: [{ id: "f1", name: "Work", position: 0 }],
        orgCollections: [
          { id: "00000000-0000-4000-8000-0000000000c1", name: "Marketing", permission: "view", entry_count: 1 },
          { id: "00000000-0000-4000-8000-0000000000c2", name: "Servers", permission: "view", entry_count: 1 },
        ],
        orgName: "Acme",
        activeFolder: "all",
        activeCollection: null,
        orgCollectionsHidden: false,
      });
      I.render();
      document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
      const main = document.getElementById("screen-main");
      if (main) main.classList.add("active");
    }, CREDS);
    await new Promise((r) => setTimeout(r, 700));

    await page.evaluate((nextLabel) => {
      const codes = ["418 205", "704 913", "285 034", "530 178"];
      const nexts = ["930 472", "265 108", "617 259", "904 365"];
      document.querySelectorAll(".code-card").forEach((card, i) => {
        const d = card.querySelector("[data-code]");
        const n = card.querySelector("[data-next]");
        const s = card.querySelector("[data-secs]");
        if (d) d.textContent = codes[i % codes.length];
        if (s) s.textContent = "20s";
        if (n) {
          n.innerHTML = "";
          const lab = document.createElement("span");
          lab.className = "code-next-label";
          lab.textContent = nextLabel;
          const val = document.createElement("span");
          val.className = "code-next-val";
          val.dir = "ltr";
          val.textContent = nexts[i % nexts.length];
          n.append(lab, document.createTextNode(" "), val);
        }
      });
    }, lang === "he" ? "הבא:" : "Next:");
    await new Promise((r) => setTimeout(r, 400));

    const probe = await page.evaluate(() => {
      const digits = document.querySelector(".code-digits");
      const next = document.querySelector(".code-next");
      const nextLabel = document.querySelector(".code-next-label");
      const orgPills = document.querySelectorAll(".folder-pill.org").length;
      const eye = document.querySelector(".org-toggle-btn") || document.getElementById("btn-org-collections");
      const ds = digits ? getComputedStyle(digits) : null;
      const ns = next ? getComputedStyle(next) : null;
      return {
        bodyFont: getComputedStyle(document.body).fontFamily,
        heeboLoaded: document.fonts.check("700 13px Heebo"),
        nextLabelText: nextLabel && nextLabel.textContent,
        digitFont: ds && ds.fontFamily,
        digitWeight: ds && ds.fontWeight,
        digitSize: ds && ds.fontSize,
        digitTracking: ds && ds.letterSpacing,
        nextSize: ns && ns.fontSize,
        nextOpacity: ns && ns.opacity,
        nextBelowDigits:
          digits && next
            ? next.getBoundingClientRect().top >= digits.getBoundingClientRect().bottom - 1
            : null,
        orgPills,
        eyeText: eye ? eye.textContent.trim().length : null,
        eyeAria: !!(eye && eye.getAttribute("aria-label")),
      };
    });

    const cdp = await page.target().createCDPSession();
    await cdp.send("DOM.enable");
    await cdp.send("CSS.enable");
    const documentNode = await cdp.send("DOM.getDocument", { depth: -1 });
    const labelNode = await cdp.send("DOM.querySelector", {
      nodeId: documentNode.root.nodeId,
      selector: ".code-next-label",
    });
    const platformFonts = await cdp.send("CSS.getPlatformFontsForNode", {
      nodeId: labelNode.nodeId,
    });
    probe.nextLabelFonts = platformFonts.fonts.map((font) => font.familyName);

    const themeProbe = await page.evaluate(async () => {
      const root = document.documentElement;
      const sample = document.querySelector(".folder-pill");
      const beforeTheme = root.getAttribute("data-theme");
      const targetTheme = beforeTheme === "dark" ? "light" : "dark";
      const button = document.querySelector(`[data-theme-set="${targetTheme}"]`);
      button.click();

      const during = {
        theme: root.getAttribute("data-theme"),
        guarded: root.classList.contains("theme-switching"),
        transitionDuration: getComputedStyle(sample).transitionDuration,
      };

      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      );

      return {
        targetTheme,
        during,
        guardRemoved: !root.classList.contains("theme-switching"),
        restoredTransitionDuration: getComputedStyle(sample).transitionDuration,
      };
    });
    console.log(" ", JSON.stringify(probe));
    console.log(" ", JSON.stringify(themeProbe));

    check(/^Heebo\b/.test(probe.bodyFont || ""), "desktop body names bundled Heebo first");
    check(probe.heeboLoaded === true, "desktop loads its bundled Heebo font");
    check(
      probe.nextLabelFonts.length === 1 && /^Heebo\b/.test(probe.nextLabelFonts[0]),
      `the rendered ${probe.nextLabelText || "UI label"} glyphs come from Heebo`
    );
    check(themeProbe.during.theme === themeProbe.targetTheme, "theme changes synchronously");
    check(themeProbe.during.guarded === true, "theme change enables the transition guard");
    check(themeProbe.during.transitionDuration === "0s", "theme colors cannot animate");
    check(themeProbe.guardRemoved === true, "theme transition guard is temporary");
    check(
      themeProbe.restoredTransitionDuration !== "0s",
      "ordinary interaction transitions return after the theme switch"
    );
    check(/ui-monospace/.test(probe.digitFont || ""), "desktop digits use the website's monospace stack");
    check(probe.digitWeight === "900", "desktop digits are weight 900, like the website");
    check(
      probe.nextSize && probe.digitSize && parseFloat(probe.digitSize) / parseFloat(probe.nextSize) >= 2,
      "the code is at least twice the size of the next-code line"
    );
    check(Number(probe.nextOpacity) < 1, "the next-code line is dimmed, not full strength");
    check(probe.nextBelowDigits === true, "the next code sits beneath the code");
    check(probe.orgPills === 2, "the organization's collections render as pills");
    check(probe.eyeText === 0, "the org show/hide control is an icon with no text");
    check(probe.eyeAria === true, "the eye has an accessible name");

    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS_DIR, `desktop-codes-${lang}.png`) });
    console.log("    captured", `desktop-codes-${lang}.png`);
    await page.close();
  }

  await browser.close();
  server.close();

  console.log("\n================ RESULT ================");
  if (failures.length) {
    failures.forEach((f) => console.log("  - " + f));
    process.exit(1);
  }
  console.log("All checks passed. Shots in", SHOTS_DIR);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});

"use strict";

const crypto = require("crypto");
const path = require("path");
const { puppeteer, serveUi, findChrome } = require("./ui-harness");

const CATALOGS = {
  he: require(path.resolve(__dirname, "../ui/i18n/he.json")),
  en: require(path.resolve(__dirname, "../ui/i18n/en.json")),
};
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

const failures = [];
let checks = 0;
function check(ok, label, detail) {
  checks += 1;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : "  " + JSON.stringify(detail)}`);
  if (!ok) failures.push(label);
}

function text(lang, key, values) {
  const template = CATALOGS[lang].exportImport[key];
  if (template === undefined) return undefined;
  return Object.entries(values || {}).reduce((out, [name, value]) => out.split(`{${name}}`).join(String(value)), template);
}

function randomSecret() {
  return Array.from({ length: 16 }, () => BASE32[crypto.randomInt(BASE32.length)]).join("");
}

async function openApp(context, port, lang) {
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.setViewport({ width: 420, height: 680 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.evaluateOnNewDocument((language, items) => {
    localStorage.setItem("cs_lang", language);
    window.__answers = {
      vault_status: { exists: true, unlocked: true, portable: false, data_dir: "C:\\demo" },
      install_id: "demo-install-id",
      policy_status: { locked: false, managed: false, update_required: false, codes_locked: false },
      autolock_get: { minutes: 0 },
      codes_now: [],
      list_data: { credentials: [], folders: [], collections: [], organization_name: null },
      link_status: { linked: true, email: "dana@example.com", language: null, server_url: "https://account.example.test", last_sync_at: 1798000000, needs_reauth: false },
      sync_now: { pulled: 0, pushed: 0, deleted: 0, errors: [] },
      analytics_carry_over: true,
      analytics_enabled: false,
      import_parse_file: { items, skipped: 0 },
    };
    window.__shown = (selector) => {
      const el = document.querySelector(selector);
      return !!el && el.getClientRects().length > 0;
    };
    window.__TAURI__ = {
      core: { invoke: async (cmd) => (cmd in window.__answers ? window.__answers[cmd] : null) },
      dialog: {
        open: async () => "C:\\demo\\aegis-backup.json",
        save: async () => "C:\\demo\\shesh-backup.csv",
      },
      window: {},
      event: { listen: async () => () => {} },
    };
  }, lang, ["GitHub", "Northwind Mail", "Dropbox"].map((label) => ({
    label, account: "dana@example.com", secret_base32: randomSecret(), tags: [],
  })));

  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => !!window.__csInternals && window.currentScreen === "main");
  return { page, errors };
}

async function press(page, selector) {
  await page.waitForFunction((s) => window.__shown(s), {}, selector);
  await page.evaluate((s) => document.querySelector(s).click(), selector);
}

async function importMessage(page, result) {
  await page.evaluate((answer) => {
    window.__answers.vault_import = answer;
    document.getElementById("confirm-text").textContent = "";
    document.getElementById("toast").textContent = "";
    openImport();
    selectImportSource("aegis");
  }, result);
  await press(page, "#import-pane-doc");
  await press(page, "#import-confirm");
  await page.waitForFunction(
    (nothingImported) => nothingImported
      ? window.__shown("#confirm-modal")
      : document.getElementById("toast").textContent !== "",
    {},
    result.imported === 0
  );
  const message = await page.evaluate((nothingImported) => {
    const el = document.getElementById(nothingImported ? "confirm-text" : "toast");
    return el.textContent;
  }, result.imported === 0);
  if (result.imported === 0) await press(page, "#confirm-yes");
  return message;
}

async function checkImports(page, lang) {
  for (const count of [1, 3]) {
    const one = count === 1 ? "One" : "";
    for (const max of [null, 0, 10]) {
      const key = (max === null ? "importLimitSkippedNoMax" : "importLimitSkipped") + one;
      const limitText = text(lang, key, { count, max });
      const limit = max === null ? "no limit number" : `a limit of ${max}`;
      const result = { skipped: 0, folders_created: 0, limit_skipped: count, limit_max: max };

      const alert = await importMessage(page, Object.assign({ imported: 0 }, result));
      check(!!limitText && alert === limitText, `${lang}: ${count} left out with ${limit}, nothing imported`, { alert, limitText });

      const toast = await importMessage(page, Object.assign({ imported: 2 }, result));
      const expected = `${text(lang, "importSuccess", { imported: 2 })} · ${limitText}`;
      check(!!limitText && toast === expected, `${lang}: ${count} left out with ${limit}, the rest imported`, { toast, expected });

      const messages = [alert, toast];
      if (max === null) {
        check(
          messages.every((m) => !/[(){}]|undefined|null/.test(m)),
          `${lang}: ${count} left out with ${limit} shows no bracket and no "undefined"`,
          messages
        );
      } else {
        check(messages.every((m) => m.includes(`(${max})`)), `${lang}: ${count} left out with ${limit} shows it in the bracket`, messages);
      }
    }
  }
}

async function exportMessage(page, count) {
  await page.evaluate((exported) => {
    window.__answers.vault_export = exported;
    openExport();
    document.querySelector('input[name="export-format"][value="csv"]').click();
    document.getElementById("export-ack").click();
  }, count);
  await page.type("#export-pw", crypto.randomBytes(12).toString("base64url"));
  await page.evaluate(() => document.getElementById("export-submit").click());
  await page.waitForFunction(() => window.__shown("#export-success"));
  const message = await page.evaluate(() => document.getElementById("export-success").textContent);
  await page.waitForFunction(() => !window.__shown("#export-modal"));
  return message;
}

async function checkExports(page, lang) {
  const oneText = text(lang, "exportSuccessOne");
  const one = await exportMessage(page, 1);
  check(!!oneText && one === oneText, `${lang}: one exported code reads the one-item text`, { one, oneText });
  for (const count of [0, 4]) {
    const expected = text(lang, "exportSuccess", { count });
    const message = await exportMessage(page, count);
    check(!!expected && message === expected && message.includes(String(count)), `${lang}: ${count} exported codes read the counted text`, { message, expected });
  }
}

async function run() {
  const server = await serveUi();
  let browser;
  try {
    browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: ["--no-first-run"] });
    for (const lang of ["he", "en"]) {
      const context = await browser.createBrowserContext();
      try {
        const { page, errors } = await openApp(context, server.address().port, lang);
        await checkImports(page, lang);
        await checkExports(page, lang);
        check(errors.length === 0, `${lang}: no page errors`, errors);
      } catch (e) {
        check(false, `${lang}: ran to its end`, e.message);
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

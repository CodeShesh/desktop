"use strict";

const { puppeteer, serveUi, findChrome } = require("./ui-harness");

const SECRET = Array.from(require("crypto").randomBytes(16), (b) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[b % 32]).join("");
const LINK = `otpauth://totp/Acme:me@example.com?secret=${SECRET}`;
const LINK_WITHOUT_SECRET = "otpauth://totp/Broken:me@example.com?issuer=Broken";
const PARSED = {
  label: "Acme",
  account: "me@example.com",
  secret_base32: SECRET,
  algorithm: "SHA1",
  digits: 6,
  period: 30,
};

const failures = [];
function check(ok, label, detail) {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : "  " + JSON.stringify(detail)}`);
  if (!ok) failures.push(label);
}

async function run() {
  const server = await serveUi();
  const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: ["--no-first-run"] });
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("  pageerror:", e.message));

  await page.evaluateOnNewDocument((parsed, link) => {
    localStorage.setItem("cs_lang", "en");
    window.__calls = [];
    window.__held = new Set();
    window.__pending = [];
    const answers = {
      install_id: "demo-install-id",
      policy_status: null,
      autolock_get: { minutes: 0 },
      codes_now: [],
      list_data: { credentials: [], folders: [], collections: [], organization_name: null },
      link_status: { linked: false },
      credential_update: null,
      clipboard_read_text: link,
    };
    const answer = (cmd, args) => {
      if (cmd === "otpauth_link_fields") return args.text.includes("secret=") ? parsed : null;
      if (cmd === "import_parse_text") {
        return args.text.includes("secret=") ? [{ ...parsed, algorithm: null, digits: null, period: null }] : [];
      }
      return cmd in answers ? answers[cmd] : null;
    };
    window.__hold = (...cmds) => cmds.forEach((c) => window.__held.add(c));
    window.__release = () => {
      window.__held.clear();
      window.__pending.splice(0).forEach((resolve) => resolve());
    };
    window.__deferred = (value) => new Promise((resolve) => window.__pending.push(() => resolve(value)));
    window.__TAURI__ = {
      core: {
        invoke: (cmd, args) => {
          window.__calls.push({ cmd, args });
          if (window.__held.has(cmd)) return window.__deferred(answer(cmd, args));
          return Promise.resolve(answer(cmd, args));
        },
      },
      window: {},
      event: { listen: async () => () => {} },
    };
  }, PARSED, LINK);

  await page.goto(`http://127.0.0.1:${server.address().port}/index.html`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => !!window.__csInternals, { timeout: 15000 });

  await page.evaluate(() => {
    const code = (id, label, logo = null) => ({
      id, label, account: "", algorithm: "SHA1", digits: 6, period: 30,
      folder_ids: [], collection_ids: [], is_shared: false, logo,
    });
    window.__csInternals.setState({
      vaultUnlocked: true,
      credentials: [code("code-a", "First"), code("code-b", "Second"), code("code-c", "Third", "invented-harbor")],
      linkState: { linked: false },
    });
    window.__formOf = () => ({
      editing: editingId,
      label: $("f-label").value,
      account: $("f-account").value,
      secret: $("f-secret").value,
    });
    window.__previewLetters = () => $("logo-preview").querySelector(".brand-initial")?.textContent ?? null;
    window.__settle = () => new Promise((r) => setTimeout(r, 20));
  });

  const linkRead = await page.evaluate(async (link) => {
    openEdit("code-a");
    window.__hold("otpauth_link_fields", "import_parse_text");
    const scanning = runQrAction($("qr-scan"), async () => [link], "credential.qrNoneScreen");
    await window.__settle();
    openEdit("code-b");
    window.__release();
    await scanning;
    return window.__formOf();
  }, LINK);
  check(
    linkRead.label === "Second" && linkRead.secret === "" && linkRead.account === "",
    "a scan whose link is read after another code was opened leaves that code's form alone",
    linkRead
  );

  const scanWait = await page.evaluate(async (link) => {
    openEdit("code-a");
    const scanning = runQrAction($("qr-scan"), () => window.__deferred([link]), "credential.qrNoneScreen");
    await window.__settle();
    openEdit("code-b");
    window.__release();
    await scanning;
    return window.__formOf();
  }, LINK);
  check(
    scanWait.label === "Second" && scanWait.secret === "" && scanWait.account === "",
    "a scan that returns after another code was opened leaves that code's form alone",
    scanWait
  );

  const pasted = await page.evaluate(async () => {
    openEdit("code-a");
    window.__hold("clipboard_read_text");
    $("f-paste").click();
    await window.__settle();
    openEdit("code-b");
    window.__release();
    await window.__settle();
    return window.__formOf();
  });
  check(
    pasted.label === "Second" && pasted.secret === "" && pasted.account === "",
    "a paste that returns after another code was opened leaves that code's form alone",
    pasted
  );

  const chosen = await page.evaluate(async (link) => {
    const choosing = chooseQrSource("choose-scan", {
      noneKey: "credential.qrNoneScreen",
      run: () => window.__deferred([link]),
    });
    await window.__settle();
    openEdit("code-b");
    window.__release();
    await choosing;
    return window.__formOf();
  }, LINK);
  check(
    chosen.editing === "code-b" && chosen.label === "Second" && chosen.secret === "",
    "a chooser scan that returns after a code was opened leaves that code open and untouched",
    chosen
  );

  const firstReadable = await page.evaluate(async (broken, link) => {
    openAddForm();
    await runQrAction($("qr-scan"), async () => [broken, link], "credential.qrNoneScreen");
    return window.__formOf();
  }, LINK_WITHOUT_SECRET, LINK);
  check(
    firstReadable.secret === SECRET && firstReadable.label === "Acme",
    "a scan uses the first link that can be read",
    firstReadable
  );

  const saved = await page.evaluate(async (link) => {
    window.__calls = [];
    openEdit("code-a");
    $("f-secret").value = link;
    window.__hold("otpauth_link_fields", "import_parse_text");
    const saving = saveCredential({ preventDefault() {} });
    await window.__settle();
    openEdit("code-b");
    window.__release();
    await saving;
    return {
      updates: window.__calls.filter((c) => c.cmd === "credential_update" || c.cmd === "credential_add"),
      saveEnabled: !$("edit-save").disabled,
    };
  }, LINK);
  check(
    saved.updates.length === 0 && saved.saveEnabled,
    "a save whose link finishes reading after another code was opened saves nothing",
    saved
  );

  const linkPreview = await page.evaluate(async (link) => {
    openAddForm();
    const empty = window.__previewLetters();
    $("f-secret").focus();
    $("f-secret").value = link;
    $("f-secret").blur();
    await window.__settle();
    return { empty, filled: window.__previewLetters(), label: $("f-label").value };
  }, LINK);
  check(
    linkPreview.empty === "?" && linkPreview.label === "Acme" && linkPreview.filled === "AC",
    "the logo preview shows the letters of the name that a pasted setup link fills in",
    linkPreview
  );

  const typedPreview = await page.evaluate(() => {
    openEdit("code-c");
    const shown = [window.__previewLetters()];
    for (const name of ["B", "Blue", "Blue Harbor"]) {
      $("f-label").value = name;
      $("f-label").dispatchEvent(new Event("input", { bubbles: true }));
      shown.push(window.__previewLetters());
    }
    return { shown, bundled: window.Brands.BUNDLED_BRANDS.includes("invented-harbor") };
  });
  check(
    !typedPreview.bundled && typedPreview.shown.join() === "TH,B,BL,BH",
    "the logo preview of a code whose chosen logo is not bundled follows the name on every input",
    typedPreview
  );

  await browser.close();
  server.close();
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nall passed");
  process.exit(failures.length ? 1 : 0);
}

run().catch((e) => {
  console.error(e);
  process.exit(2);
});

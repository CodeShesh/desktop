"use strict";

const crypto = require("crypto");
const { puppeteer, serveUi, findChrome } = require("./ui-harness");

const PHONE_ID = "7d1e4c2a-9b3f-4e6d-8a0c-2f5b7d9e1a3c";
const OTHER_PHONE_ID = "70a1b2c3-d4e5-4f60-9a7b-8c9d0e1f2a3b";
const CODE_ID = "6f1c2a9e-3b4d-4c5e-8f70-1a2b3c4d5e6f";
const ACCOUNT_PASSWORD = crypto.randomBytes(16).toString("hex");
const REVEALED_PIN = String(crypto.randomInt(1000, 10000));
const NEW_PIN = String(crypto.randomInt(1000, 10000));

const failures = [];
function check(ok, label, detail) {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : "  " + JSON.stringify(detail)}`);
  if (!ok) failures.push(label);
}

function callsOf(page, cmd) {
  return page.evaluate((c) => window.__calls.filter((x) => x.cmd === c).map((x) => x.args), cmd);
}

function idsOf(page, phoneId) {
  return page.evaluate((id) => currentPhones.find((p) => p.id === id).totp_credential_ids, phoneId);
}

async function run() {
  const server = await serveUi();
  const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: ["--no-first-run"] });
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("  pageerror:", e.message));

  await page.evaluateOnNewDocument((phoneId, otherPhoneId, revealedPin) => {
    localStorage.setItem("cs_lang", "en");
    window.__calls = [];
    const answers = {
      install_id: "demo-install-id",
      policy_status: null,
      autolock_get: { minutes: 0 },
      codes_now: [],
      list_data: { credentials: [], folders: [], collections: [], organization_name: null },
      link_status: { linked: false },
      phones_list: [
        { id: otherPhoneId, phone_e164: "+972501111111", is_primary: false, is_verified: true, has_pin: true, totp_credential_ids: "" },
        { id: phoneId, phone_e164: "+972502222222", is_primary: true, is_verified: true, has_pin: true, totp_credential_ids: "" },
      ],
      phone_reveal_pin: { pin: revealedPin },
      phone_update_pin: { ok: true },
      phone_set_credentials: { ok: true },
    };
    window.__TAURI__ = {
      core: {
        invoke: async (cmd, args) => {
          window.__calls.push({ cmd, args });
          return cmd in answers ? answers[cmd] : null;
        },
      },
      window: {},
      event: { listen: async () => () => {} },
    };
  }, PHONE_ID, OTHER_PHONE_ID, REVEALED_PIN);

  await page.goto(`http://127.0.0.1:${server.address().port}/index.html`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => !!window.__csInternals, { timeout: 15000 });

  await page.evaluate(async (codeId) => {
    window.__csInternals.setState({
      vaultUnlocked: true,
      credentials: [{ id: "local-1", label: "GitHub", account: "demo", server_id: codeId, folder_ids: [], collection_ids: [], is_shared: false }],
      linkState: { linked: true },
    });
    document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
    document.getElementById("screen-phones").classList.add("active");
    await loadPhones();
  }, CODE_ID);

  check(!!(await page.$(`[data-toggle-dropdown="${PHONE_ID}"]`)), "the phone card carries the public id");

  await page.evaluate((id) => document.querySelector(`[data-toggle-dropdown="${id}"]`).click(), PHONE_ID);
  const dropdown = await page.evaluate(() => ({
    active: activePhoneDropdownId,
    open: [...document.querySelectorAll(".code-dropdown:not(.hidden) [data-search-phone-id]")].map((e) => e.dataset.searchPhoneId),
  }));
  check(
    dropdown.active === PHONE_ID && dropdown.open.length === 1 && dropdown.open[0] === PHONE_ID,
    "+ add code opens the dropdown of that phone only",
    dropdown
  );

  await page.evaluate((phoneId, codeId) => {
    const add = document.querySelector(`[data-add-cred="${codeId}"][data-phone-id="${phoneId}"]`);
    if (add) add.click();
  }, PHONE_ID, CODE_ID);
  const added = await idsOf(page, PHONE_ID);
  const untouched = await idsOf(page, OTHER_PHONE_ID);
  check(
    Array.isArray(added) && added.join(",") === CODE_ID && untouched.length === 0,
    "adding a code changes that phone and no other",
    { added, untouched }
  );

  await page.evaluate((id) => {
    const btn = document.querySelector(`[data-save-credentials="${id}"]`);
    if (btn) btn.click();
  }, PHONE_ID);
  await new Promise((r) => setTimeout(r, 200));
  const saved = await callsOf(page, "phone_set_credentials");
  check(saved.length === 1 && saved[0].id === PHONE_ID && saved[0].csv === CODE_ID, "saving sends the public id", saved);

  await page.evaluate((phoneId, codeId) => {
    const btn = document.querySelector(`[data-remove-cred="${codeId}"][data-phone-id="${phoneId}"]`);
    if (btn) btn.click();
  }, PHONE_ID, CODE_ID);
  const removed = await idsOf(page, PHONE_ID);
  check(
    Array.isArray(added) && added.includes(CODE_ID) && Array.isArray(removed) && removed.length === 0,
    "removing a code changes that phone",
    { before: added, after: removed }
  );

  await page.evaluate((id) => {
    const cb = document.querySelector(`[data-toggle-all="${id}"]`);
    cb.checked = true;
    cb.dispatchEvent(new Event("change"));
  }, PHONE_ID);
  const all = await idsOf(page, PHONE_ID);
  check(all === null, "the all-codes switch changes that phone", all);

  await page.evaluate((id) => document.querySelector(`[data-reveal-pin="${id}"]`).click(), PHONE_ID);
  await page.evaluate(async (password) => {
    document.getElementById("phone-reveal-pw").value = password;
    await doPhoneReveal();
  }, ACCOUNT_PASSWORD);
  const reveal = await callsOf(page, "phone_reveal_pin");
  check(reveal.length === 1 && reveal[0].id === PHONE_ID, "reveal sends the public id", reveal);

  await page.evaluate((id) => document.querySelector(`[data-set-pin="${id}"]`).click(), PHONE_ID);
  await page.evaluate(async (newPin, password) => {
    document.getElementById("phone-pin-new").value = newPin;
    document.getElementById("phone-pin-pw").value = password;
    await doPhonePin();
  }, NEW_PIN, ACCOUNT_PASSWORD);
  const pin = await callsOf(page, "phone_update_pin");
  check(pin.length === 1 && pin[0].id === PHONE_ID, "set PIN sends the public id", pin);

  await browser.close();
  server.close();
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nall passed");
  process.exit(failures.length ? 1 : 0);
}

run().catch((e) => {
  console.error(e);
  process.exit(2);
});

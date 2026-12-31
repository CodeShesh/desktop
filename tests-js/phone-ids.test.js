"use strict";

const crypto = require("crypto");
const { puppeteer, serveUi, findChrome } = require("./ui-harness");

const PHONE_ID = "7d1e4c2a-9b3f-4e6d-8a0c-2f5b7d9e1a3c";
const OTHER_PHONE_ID = "70a1b2c3-d4e5-4f60-9a7b-8c9d0e1f2a3b";
const CODE_ID = "6f1c2a9e-3b4d-4c5e-8f70-1a2b3c4d5e6f";
const MAIL_ID = "0b7c5d1e-2a3f-4b6c-9d8e-7f6a5b4c3d2e";
const BANK_ID = "4e2d8c6b-1f0a-4d3e-b5c7-9a8b7c6d5e4f";
const CODE_FROM_ANOTHER_DEVICE_ID = "c9a8b7d6-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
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

function assignedCodes(page, phoneId) {
  return page.evaluate((id) => {
    const card = document.querySelector(`[data-toggle-all="${id}"]`).closest(".group");
    return {
      codes: [...card.querySelectorAll(".assoc-tag")].map((chip) => ({
        number: chip.querySelector(".tag-position").textContent,
        id: chip.querySelector("[data-remove-cred]").dataset.removeCred,
        label: chip.querySelector(".assoc-tag-label").textContent,
      })),
      saveOffered: !!card.querySelector("[data-save-credentials]"),
    };
  }, phoneId);
}

function offeredCodes(page, phoneId) {
  return page.evaluate(
    (id) => [...document.querySelectorAll(`[data-add-cred][data-phone-id="${id}"]`)].map((option) => option.textContent),
    phoneId
  );
}

function clickOn(page, selector) {
  return page.evaluate((sel) => document.querySelector(sel).click(), selector);
}

function searchOffered(page, phoneId, text) {
  return page.evaluate(
    (id, typed) => {
      const input = document.querySelector(`[data-search-phone-id="${id}"]`);
      input.value = typed;
      input.dispatchEvent(new Event("input"));
    },
    phoneId,
    text
  );
}

const removeCode = (page, codeId) => clickOn(page, `[data-remove-cred="${codeId}"][data-phone-id="${PHONE_ID}"]`);
const addCode = async (page, codeId) => {
  await clickOn(page, `[data-toggle-dropdown="${PHONE_ID}"]`);
  await clickOn(page, `[data-add-cred="${codeId}"][data-phone-id="${PHONE_ID}"]`);
};
const shows = (shown, ids, saveOffered) =>
  shown.saveOffered === saveOffered &&
  JSON.stringify(shown.codes.map(({ number, id }) => [number, id])) === JSON.stringify(ids.map((id, i) => [String(i + 1), id]));

async function verifyPhoneNumbers(page) {
  const stored = [BANK_ID, CODE_FROM_ANOTHER_DEVICE_ID, CODE_ID];
  await page.evaluate(
    async (phoneId, csv, codes) => {
      const code = ([server_id, label, account], i) => ({
        id: `local-${i}`, label, account, server_id, position: i + 1, folder_ids: [], collection_ids: [], is_shared: false,
      });
      window.__csInternals.setState({ credentials: codes.map(code) });
      window.__answers.phones_list = [
        { id: phoneId, phone_e164: "+972502222222", is_primary: true, is_verified: true, has_pin: true, totp_credential_ids: csv },
      ];
      window.__calls = [];
      await loadPhones();
    },
    PHONE_ID,
    stored.join(","),
    [
      [CODE_ID, "GitHub", "demo"],
      [MAIL_ID, "Northwind Mail", "dana@example.com"],
      [BANK_ID, "Blue Harbor Bank", ""],
    ]
  );

  const loaded = await assignedCodes(page, PHONE_ID);
  check(shows(loaded, stored, false), "the codes of a phone are numbered by their places in its own list", loaded);
  const unnamed = await page.evaluate(() => t("phones.unnamedCode"));
  check(loaded.codes[1].label === unnamed, "a code that this device does not have keeps its place, without a name", loaded);

  await removeCode(page, CODE_ID);
  await addCode(page, CODE_ID);
  const sameOrder = await assignedCodes(page, PHONE_ID);
  check(shows(sameOrder, stored, false), "the last code taken off and put back changes nothing to save", sameOrder);

  await removeCode(page, BANK_ID);
  await addCode(page, BANK_ID);
  const moved = [CODE_FROM_ANOTHER_DEVICE_ID, CODE_ID, BANK_ID];
  const reordered = await assignedCodes(page, PHONE_ID);
  check(shows(reordered, moved, true), "a code taken off and put back moves to the end, and Save is offered", reordered);

  await clickOn(page, `[data-toggle-dropdown="${PHONE_ID}"]`);
  const offered = await offeredCodes(page, PHONE_ID);
  check(offered.join() === "Northwind Maildana@example.com", "a code that can be assigned shows its name and account, and no number", offered);
  await searchOffered(page, PHONE_ID, "1");
  const byPlace = await offeredCodes(page, PHONE_ID);
  await searchOffered(page, PHONE_ID, "2");
  const byNumber = await offeredCodes(page, PHONE_ID);
  await searchOffered(page, PHONE_ID, "north");
  const byName = await offeredCodes(page, PHONE_ID);
  check(
    byPlace.length === 0 && byNumber.length === 0 && byName.length === 1,
    "the codes to assign are found by name, not by their number or their place in the list",
    { byPlace, byNumber, byName }
  );

  await clickOn(page, `[data-add-cred="${MAIL_ID}"][data-phone-id="${PHONE_ID}"]`);
  const joined = await assignedCodes(page, PHONE_ID);
  check(shows(joined, [...moved, MAIL_ID], true), "a code that is added joins at the end", joined);

  await clickOn(page, `[data-save-credentials="${PHONE_ID}"]`);
  await page.waitForFunction((id) => !document.querySelector(`[data-save-credentials="${id}"]`), { timeout: 4000 }, PHONE_ID);
  const sent = await callsOf(page, "phone_set_credentials");
  check(sent.length === 1 && sent[0].csv === [...moved, MAIL_ID].join(","), "Save sends every code in the order shown", sent);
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
    window.__answers = answers;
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

  await verifyPhoneNumbers(page);

  await browser.close();
  server.close();
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nall passed");
  process.exit(failures.length ? 1 : 0);
}

run().catch((e) => {
  console.error(e);
  process.exit(2);
});

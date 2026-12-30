"use strict";

const crypto = require("crypto");
const { puppeteer, serveUi, findChrome } = require("./ui-harness");

const WAIT_MS = 10000;
const EXPORT_CLOSES_ITSELF_AFTER_MS = 2500;
const OUTLIVE_A_LOCK = ["forced-modal", "unlinked-modal"];

const random = (label) => `${label}-${crypto.randomBytes(12).toString("hex")}`;
const randomBase32 = () => [...crypto.randomBytes(32)].map((b) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[b % 32]).join("");

const failures = [];
function check(ok, label, detail) {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : "  " + JSON.stringify(detail)}`);
  if (!ok) failures.push(label);
}

function stubApp(lang) {
  localStorage.setItem("cs_lang", lang);
  window.__calls = [];
  window.__held = {};
  window.__refusals = {};
  window.__listeners = {};
  window.__pageHidden = false;
  Object.defineProperty(document, "hidden", { get: () => window.__pageHidden });
  document.hasFocus = () => true;

  const code = (id, label) => ({
    id, label, account: `${id}@example.com`, server_id: `server-${id}`, folder_ids: [], collection_ids: [],
    is_shared: false, algorithm: "SHA1", digits: 6, period: 30, logo: null,
  });
  window.__answers = {
    vault_status: { exists: true, unlocked: true, portable: false, data_dir: "" },
    install_id: "demo-install-id",
    policy_status: { locked: false, managed: false, update_required: false, codes_locked: false },
    autolock_get: { minutes: 0 },
    codes_now: [],
    list_data: {
      credentials: [code("first", "First"), code("second", "Second")],
      folders: [{ id: "work", name: "Work" }],
      collections: [],
      organization_name: null,
    },
    link_status: { linked: true, email: "dana@example.com", server_url: "https://account.example.test" },
    sync_now: { pulled: 0, pushed: 0, deleted: 0, errors: [] },
    analytics_carry_over: true,
    analytics_enabled: false,
    phones_list: ["phone-one", "phone-two"].map((id, i) => ({
      id, phone_e164: `+1202555010${i}`, is_disabled: false, is_primary: i === 0, is_verified: true, has_pin: true, totp_credential_ids: "",
    })),
  };

  window.__hold = (name) => {
    window.__held[name] = {};
    window.__held[name].answer = new Promise((resolve, reject) => {
      Object.assign(window.__held[name], { resolve, reject });
    });
  };
  window.__release = async (name, how, value) => {
    const held = window.__held[name];
    delete window.__held[name];
    held[how](value);
    await new Promise((r) => setTimeout(r, 60));
  };
  const answer = async (name) => {
    if (window.__held[name]) {
      window.__held[name].asked = true;
      return window.__held[name].answer;
    }
    if (window.__refusals[name]) throw window.__refusals[name];
    return name in window.__answers ? structuredClone(window.__answers[name]) : null;
  };
  window.__TAURI__ = {
    core: {
      invoke: (cmd, args) => {
        window.__calls.push({ cmd, args });
        return answer(cmd);
      },
    },
    dialog: { open: () => answer("dialog_open"), save: () => answer("dialog_save") },
    window: {},
    event: {
      listen: async (name, handler) => {
        window.__listeners[name] = handler;
        return () => {};
      },
    },
  };

  window.__countCalls = (cmd) => window.__calls.filter((c) => c.cmd === cmd).length;
  window.__openWindows = () =>
    [...document.querySelectorAll(".modal-overlay, #ctx-menu")].filter((w) => !w.classList.contains("hidden")).map((w) => w.id);
  window.__documentHolds = (text) =>
    document.documentElement.outerHTML.includes(text) ||
    [...document.querySelectorAll("input, textarea")].some((field) => field.value.includes(text));
  window.__unlock = async (password) => {
    document.getElementById("unlock-pw").value = password;
    document.getElementById("unlock-form").requestSubmit();
    const deadline = Date.now() + 5000;
    while (window.currentScreen !== "main" && Date.now() < deadline) await new Promise((r) => setTimeout(r, 20));
    await new Promise((r) => setTimeout(r, 60));
  };
}

async function openApp(browser, origin, lang) {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("  pageerror:", e.message));
  await page.evaluateOnNewDocument(stubApp, lang);
  await page.goto(`${origin}/index.html`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => window.currentScreen === "main" && !!window.__listeners["vault-locked"], { timeout: WAIT_MS, polling: 50 });
  return page;
}

const LOCKS = {
  "the settings button": { vaultLocks: 1, lock: () => document.getElementById("lock-now-btn").click() },
  "the idle timer": {
    vaultLocks: 1,
    lock: () => {
      autoLockMinutes = 0.002;
      resetAutoLock();
    },
  },
  "coming back after a long time": {
    vaultLocks: 1,
    lock: () => {
      autoLockMinutes = 1;
      window.__pageHidden = true;
      document.dispatchEvent(new Event("visibilitychange"));
      hiddenAt = Date.now() - 2 * 60 * 1000;
      window.__pageHidden = false;
      document.dispatchEvent(new Event("visibilitychange"));
    },
  },
  "the tray": { vaultLocks: 1, lock: () => window.__listeners["tray-action"]({ payload: "lock" }) },
  "the app's own idle lock": { vaultLocks: 0, lock: () => window.__listeners["vault-locked"]({}) },
};

function lockPage(page) {
  return page.evaluate(LOCKS["the tray"].lock);
}

async function everyWindowIsClosedAndEmptied(app) {
  const page = await app("en");
  const typed = random("typed");
  const shown = random("shown");
  const found = await page.evaluate((typedText, shownText) => {
    const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog')];
    const windows = [...document.querySelectorAll(".modal-overlay")];
    openContextMenu(5, 5, [{ label: shownText, onClick: () => {} }]);
    windows.forEach((w) => {
      w.classList.remove("hidden");
      w.querySelectorAll(".reveal-toggle").forEach((toggle) => toggle.click());
      w.querySelectorAll("*").forEach((el) => {
        if (el.matches("input, textarea")) {
          if (!["checkbox", "radio"].includes(el.type)) el.value = typedText;
        } else if (!el.children.length && !el.closest("svg") && !el.matches("img, [data-i18n]")) {
          el.textContent = shownText;
        }
      });
    });
    document.querySelectorAll("#edit-form input").forEach((field) => { field.value = typedText; });
    return {
      outsideWindows: dialogs.filter((d) => !d.closest(".modal-overlay[id]")).map((d) => d.id || d.className),
      windows: windows.map((w) => w.id),
      open: window.__openWindows(),
      shownPasswords: windows.flatMap((w) => [...w.querySelectorAll(".reveal-toggle.revealed")]).length,
    };
  }, typed, shown);
  check(
    found.outsideWindows.length === 0 && found.windows.length > OUTLIVE_A_LOCK.length &&
      found.open.length === found.windows.length + 1 && found.shownPasswords > 0,
    "every dialog of the page is a window that the test opened",
    found
  );

  await lockPage(page);
  const locked = await page.evaluate((typedText, shownText, outlive) => {
    const holders = [...document.querySelectorAll(".modal-overlay, #ctx-menu")].filter((w) => !outlive.includes(w.id));
    return {
      screen: window.currentScreen,
      open: window.__openWindows(),
      showing: holders.filter((w) => w.textContent.includes(shownText)).map((w) => w.id),
      typed: [...document.querySelectorAll("input")].filter((f) => f.value.includes(typedText)).map((f) => f.id),
      shownPasswords: holders.flatMap((w) => [...w.querySelectorAll(".reveal-toggle")])
        .filter((toggle) => toggle.classList.contains("revealed") || toggle.parentElement.querySelector("input").type !== "password")
        .map((toggle) => toggle.id),
    };
  }, typed, shown, OUTLIVE_A_LOCK);
  check(
    locked.screen === "unlock" && JSON.stringify(locked.open) === JSON.stringify(OUTLIVE_A_LOCK),
    "a lock closes every window except the ones that must outlive it",
    locked
  );
  check(
    locked.showing.length === 0 && locked.typed.length === 0 && locked.shownPasswords.length === 0,
    "a lock empties every window and the code form, and hides shown passwords",
    locked
  );
}

async function everyLockClosesAnOpenWindow(app) {
  for (const [name, way] of Object.entries(LOCKS)) {
    const page = await app("en");
    const secret = randomBase32();
    const before = await page.evaluate(async (answer, password) => {
      window.__answers.credential_reveal = answer;
      openEdit("first");
      openReveal();
      document.getElementById("reveal-pw").value = password;
      await doReveal();
      return { open: window.__openWindows(), shown: window.__documentHolds(answer) };
    }, secret, random("password"));
    await page.evaluate(way.lock);
    const closed = await page.waitForFunction(() => window.currentScreen === "unlock", { timeout: WAIT_MS }).then(() => true, () => false);
    const after = await page.evaluate((text) => ({
      open: window.__openWindows(),
      shown: window.__documentHolds(text),
      vaultLocks: window.__countCalls("vault_lock"),
      focused: document.activeElement.id,
    }), secret);
    check(
      before.open.includes("reveal-modal") && before.shown && closed && after.open.length === 0 && !after.shown &&
        after.vaultLocks === way.vaultLocks && after.focused === "unlock-pw",
      `a lock from ${name} closes an open window and clears it`,
      { before, closed, after }
    );
    await page.close();
  }
}

async function theUnlockScreenDoesNotWait(app) {
  const page = await app("en");
  const locked = await page.evaluate(async () => {
    openExport();
    window.__hold("vault_lock");
    lockNow();
    await new Promise((r) => setTimeout(r, 30));
    return { screen: window.currentScreen, open: window.__openWindows() };
  });
  check(locked.screen === "unlock" && locked.open.length === 0, "the unlock screen shows while the vault is still being locked", locked);
}

function lateAnswers() {
  const revealed = randomBase32();
  const personalCode = String(crypto.randomInt(10 ** 11, 10 ** 12));
  const imported = randomBase32();
  const importedName = random("Imported");
  const file = `C:\\demo\\${random("file")}.json`;
  return [
    {
      name: "a revealed key",
      window: "reveal-modal",
      held: "credential_reveal",
      start: (password) => {
        openEdit("first");
        openReveal();
        document.getElementById("reveal-pw").value = password;
        doReveal();
      },
      reopen: () => {
        openEdit("second");
        openReveal();
      },
      answers: [["resolve", revealed], ["reject", "wrong_password"]],
      absent: [revealed],
      errors: ["reveal-error"],
    },
    {
      name: "a revealed personal code",
      window: "phone-reveal-modal",
      held: "phone_reveal_pin",
      start: (password) => {
        openPhoneReveal("phone-one");
        document.getElementById("phone-reveal-pw").value = password;
        doPhoneReveal();
      },
      reopen: () => openPhoneReveal("phone-two"),
      answers: [["resolve", { pin: personalCode }], ["reject", "wrong_password"]],
      absent: [personalCode],
      errors: ["phone-reveal-error"],
    },
    {
      name: "a parsed import file",
      window: "import-modal",
      held: "import_parse_file",
      start: () => {
        window.__answers.dialog_open = "C:\\demo\\codes.json";
        openImport();
        selectImportSource("aegis");
        importPickFile("doc");
      },
      reopen: () => {
        openImport();
        selectImportSource("ente");
      },
      answers: [
        ["resolve", { items: [{ label: importedName, account: "", secret_base32: imported }], skipped: 0 }],
        ["reject", "import_password_required"],
        ["reject", "import_no_data"],
      ],
      absent: [importedName, imported.slice(0, 4) + "******"],
      errors: ["import-error"],
      closedParts: ["import-step-preview", "import-enc-wrap"],
    },
    {
      name: "an import file picked late",
      window: "import-modal",
      held: "dialog_open",
      start: () => {
        openImport();
        selectImportSource("aegis");
        importPickFile("doc");
      },
      reopen: () => {
        openImport();
        selectImportSource("ente");
      },
      answers: [["resolve", file]],
      absent: [file],
      errors: ["import-error"],
      closedParts: ["import-step-preview", "import-enc-wrap"],
      neverCalled: "import_parse_file",
    },
    {
      name: "a decrypted import file",
      window: "import-modal",
      held: "import_parse_encrypted_file",
      start: (password) => {
        openImport();
        selectImportSource("aegis");
        showImportEncryptedPane("C:\\demo\\codes.json");
        document.getElementById("import-enc-pw").value = password;
        submitImportEncrypted();
      },
      reopen: () => {
        openImport();
        selectImportSource("ente");
      },
      answers: [
        ["resolve", { items: [{ label: importedName, account: "", secret_base32: imported }], skipped: 0 }],
        ["reject", "import_wrong_password"],
      ],
      absent: [importedName, imported.slice(0, 4) + "******"],
      errors: ["import-error"],
      closedParts: ["import-step-preview", "import-enc-wrap"],
    },
    {
      name: "an export file chosen late",
      window: "export-modal",
      held: "dialog_save",
      start: (password) => {
        openExport();
        ["export-pw", "export-enc-pw", "export-enc-pw2"].forEach((id) => { document.getElementById(id).value = password; });
        document.getElementById("export-ack").checked = true;
        updateExportSubmitState();
        doExport();
      },
      reopen: () => openExport(),
      answers: [["resolve", file]],
      absent: [file],
      errors: ["export-error", "export-success"],
      neverCalled: "vault_export",
    },
    {
      name: "a finished export",
      window: "export-modal",
      held: "vault_export",
      start: (password) => {
        window.__answers.dialog_save = "C:\\demo\\backup.json";
        openExport();
        ["export-pw", "export-enc-pw", "export-enc-pw2"].forEach((id) => { document.getElementById(id).value = password; });
        document.getElementById("export-ack").checked = true;
        updateExportSubmitState();
        doExport();
      },
      reopen: () => openExport(),
      answers: [["resolve", 2], ["reject", "wrong_password"]],
      absent: [],
      errors: ["export-error", "export-success"],
    },
  ];
}

function seenAfterTheAnswer(texts, errors, closedParts, neverCalled) {
  const visible = (id) => document.getElementById(id).getClientRects().length > 0;
  return {
    screen: window.currentScreen,
    open: window.__openWindows(),
    holds: texts.filter((text) => window.__documentHolds(text)),
    messages: errors.filter(visible),
    parts: closedParts.filter(visible),
    called: neverCalled ? window.__countCalls(neverCalled) : 0,
  };
}

async function anOldAnswerShowsNothing(app) {
  await Promise.all(lateAnswers().map(async (late) => {
    for (const [how, value] of late.answers) {
      const outcome = how === "resolve" ? "answered" : `refused with ${value}`;
      for (const unlockFirst of [false, true]) {
        const page = await app("en");
        const password = random("password");
        await page.evaluate((name) => window.__hold(name), late.held);
        await page.evaluate(late.start, password);
        await page.waitForFunction((name) => window.__held[name].asked, { timeout: WAIT_MS, polling: 50 }, late.held);
        await lockPage(page);
        if (unlockFirst) {
          await page.evaluate((pw) => window.__unlock(pw), random("unlock"));
          await page.evaluate(late.reopen);
        }
        await page.evaluate((name, h, v) => window.__release(name, h, v), late.held, how, value);
        const seen = await page.evaluate(seenAfterTheAnswer, [...late.absent, password], late.errors, late.closedParts || [], late.neverCalled);
        check(
          seen.holds.length === 0 && seen.messages.length === 0 && seen.parts.length === 0 && seen.called === 0 &&
            JSON.stringify(seen.open) === JSON.stringify(unlockFirst ? [late.window] : []) &&
            (unlockFirst || seen.screen === "unlock"),
          `${late.name}, ${outcome} ${unlockFirst ? "after an unlock, leaves the new window as it is" : "after a lock, shows nothing"}`,
          seen
        );
        await page.close();
      }
    }
  }));
}

async function nothingOpensWhileLocked(app) {
  const limited = await app("en");
  const alert = await limited.evaluate(async () => {
    window.__hold("sync_now");
    triggerSync(false);
    await lockNow();
    await window.__release("sync_now", "resolve", { pulled: 0, pushed: 0, deleted: 0, errors: ["credential_limit_reached"] });
    return { screen: window.currentScreen, open: window.__openWindows() };
  });
  check(alert.screen === "unlock" && alert.open.length === 0, "a sync that ends after a lock opens no message", alert);

  const scanning = await app("en");
  const secret = randomBase32();
  const scan = await scanning.evaluate(async (scanned) => {
    window.__hold("qr_scan_screens");
    openAddChooser();
    document.getElementById("choose-scan").click();
    await new Promise((r) => setTimeout(r, 80));
    await lockNow();
    await window.__release("qr_scan_screens", "resolve", [scanned]);
    return { screen: window.currentScreen, open: window.__openWindows(), holds: window.__documentHolds(scanned) };
  }, secret);
  check(scan.screen === "unlock" && scan.open.length === 0 && !scan.holds, "a scan that ends after a lock opens no form", scan);

  const linking = await app("en");
  const link = await linking.evaluate(async () => {
    window.__hold("link_cancel");
    openConnect("settings");
    cancelConnect();
    await lockNow();
    await window.__release("link_cancel", "resolve", null);
    return { screen: window.currentScreen };
  });
  check(link.screen === "unlock", "a cancelled link that ends after a lock leaves the unlock screen", link);
}

async function windowsOpenAgainAsBefore(app) {
  const openers = {
    "add-choose-modal": () => openAddChooser(),
    "folders-modal": () => openFoldersModal(),
    "phone-reveal-modal": () => openPhoneReveal("phone-one"),
    "phone-pin-modal": () => openPhonePin("phone-one"),
    "reveal-modal": () => {
      openEdit("first");
      openReveal();
    },
    "export-modal": () => openExport(),
    "import-modal": () => openImport(),
    "confirm-modal": () => confirmDeleteFolder(folders[0]),
    "disconnect-modal": () => openDisconnect(),
    "bulk-sheet": () => {
      enterSelectMode("first");
      openBulkFolderSheet();
    },
  };
  for (const lang of ["he", "en"]) {
    const page = await app(lang);
    await page.evaluate(() => {
      window.__answers.disconnect_preview = {
        deleted: [{ label: "First", account: "" }], kept: [], deleted_count: 1, kept_count: 0, pending_changes: 0, local_changes: 0,
      };
    });
    const read = async (id, open) => {
      await page.evaluate(open);
      await page.waitForFunction((w) => window.__openWindows().includes(w), { timeout: WAIT_MS }, id);
      return page.$eval(`#${id}`, (w) => w.innerText);
    };
    const changed = [];
    for (const [id, open] of Object.entries(openers)) {
      const before = await read(id, open);
      await lockPage(page);
      await page.evaluate((pw) => window.__unlock(pw), random("unlock"));
      const after = await read(id, open);
      if (!before || before !== after) changed.push({ id, before, after });
      const blocked = await page.evaluate(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
        return { open: window.__openWindows(), inert: document.getElementById("screen-main").inert };
      });
      if (blocked.open.length || blocked.inert) changed.push({ id, blocked });
      await page.evaluate(() => {
        if (selectMode) exitSelectMode();
        showScreen("main");
      });
    }
    check(changed.length === 0, `every window opens after an unlock as it did before the lock (${lang})`, changed);
    await page.close();
  }
}

async function aConfirmedActionStillRuns(app) {
  const page = await app("en");
  const deleted = await page.evaluate(async () => {
    confirmDeleteFolder(folders[0]);
    document.getElementById("confirm-yes").click();
    await new Promise((r) => setTimeout(r, 50));
    const once = window.__countCalls("folder_delete");
    confirmDeleteFolder(folders[0]);
    await lockNow();
    document.getElementById("confirm-yes").click();
    return { once, afterLock: window.__countCalls("folder_delete") };
  });
  check(deleted.once === 1 && deleted.afterLock === 1, "a confirmed action runs, and a lock drops one that waits for an answer", deleted);
}

async function aNewExportStaysOpen(app) {
  const page = await app("en");
  const password = random("password");
  await page.evaluate(async (pw) => {
    window.__answers.dialog_save = "C:\\demo\\backup.json";
    window.__answers.vault_export = 2;
    openExport();
    ["export-pw", "export-enc-pw", "export-enc-pw2"].forEach((id) => { document.getElementById(id).value = pw; });
    document.getElementById("export-ack").checked = true;
    updateExportSubmitState();
    await doExport();
    closeExport();
    openExport();
  }, password);
  await new Promise((r) => setTimeout(r, EXPORT_CLOSES_ITSELF_AFTER_MS + 300));
  const open = await page.evaluate(() => window.__openWindows());
  check(open.includes("export-modal"), "a finished export does not close the next export window", open);
}

async function theRetryButtonIsFreedByALock(app) {
  const page = await app("en");
  const unhandled = [];
  page.on("pageerror", (e) => unhandled.push(String(e)));
  const disabled = await page.evaluate(async () => {
    window.__hold("sync_now");
    document.getElementById("server-check-retry").click();
    await lockNow();
    window.__refusals.list_data = "locked";
    await window.__release("sync_now", "resolve", {});
    return document.getElementById("server-check-retry").disabled;
  });
  check(disabled === false && unhandled.length === 0, "a lock during a server check ends cleanly and leaves its button usable", { disabled, unhandled });
}

async function theQuickSearchWindowIsCleared(browser, origin) {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("  pageerror:", e.message));
  await page.evaluateOnNewDocument(stubApp, "en");
  const account = random("account");
  const codeText = String(crypto.randomInt(10 ** 5, 10 ** 6));
  const password = random("password");
  await page.evaluateOnNewDocument((name, code) => {
    window.__answers.list_data.credentials[0].account = name;
    window.__answers.codes_now = window.__answers.list_data.credentials.map((c) => ({ id: c.id, code, seconds_remaining: 20, period: 30 }));
  }, account, codeText);
  await page.goto(`${origin}/palette.html`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.querySelectorAll(".pal-row").length === 2, { timeout: WAIT_MS });
  await page.waitForFunction(() => !document.querySelector(".pal-digits").textContent.includes("-"), { timeout: WAIT_MS });

  const cleared = await page.evaluate(async (name, code, pw) => {
    document.getElementById("pal-search").value = "First";
    document.getElementById("pal-unlock-pw").value = pw;
    const before = window.__documentHolds(name);
    window.__answers.vault_status.unlocked = false;
    window.__refusals.list_data = "locked";
    window.__refusals.codes_now = "locked";
    window.__hold("list_data");
    window.__listeners["account-state"]({});
    if (window.__listeners["vault-locked"]) window.__listeners["vault-locked"]({});
    await window.__release("list_data", "resolve", window.__answers.list_data);
    await new Promise((r) => setTimeout(r, 1200));
    const shown = (id) => !document.getElementById(id).classList.contains("hidden");
    return {
      before,
      after: [name, code, code.slice(0, 3) + " " + code.slice(3), pw].filter((text) => window.__documentHolds(text)),
      rows: document.querySelectorAll(".pal-row").length,
      search: document.getElementById("pal-search").value,
      hides: window.__countCalls("palette_hide"),
      lockedView: shown("pal-locked") && !shown("pal-search-wrap"),
    };
  }, account, codeText, password);
  check(
    cleared.before && cleared.after.length === 0 && cleared.rows === 0 && cleared.search === "" && cleared.hides > 0 && cleared.lockedView,
    "a lock clears and hides the quick search window",
    cleared
  );

  const again = await page.evaluate(async () => {
    window.__answers.vault_status.unlocked = true;
    window.__refusals = {};
    await window.__listeners["palette-open"]();
    await new Promise((r) => setTimeout(r, 100));
    return { rows: document.querySelectorAll(".pal-row").length, wrap: !document.getElementById("pal-search-wrap").classList.contains("hidden") };
  });
  check(again.rows === 2 && again.wrap, "the quick search window shows the codes again after an unlock", again);
}

async function run() {
  const server = await serveUi();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: ["--no-first-run"] });
  const app = (lang) => openApp(browser, origin, lang);
  try {
    await everyWindowIsClosedAndEmptied(app);
    await everyLockClosesAnOpenWindow(app);
    await theUnlockScreenDoesNotWait(app);
    await anOldAnswerShowsNothing(app);
    await nothingOpensWhileLocked(app);
    await windowsOpenAgainAsBefore(app);
    await aConfirmedActionStillRuns(app);
    await aNewExportStaysOpen(app);
    await theRetryButtonIsFreedByALock(app);
    await theQuickSearchWindowIsCleared(browser, origin);
  } finally {
    await browser.close();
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

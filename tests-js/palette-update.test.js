"use strict";

const { puppeteer, serveUi, findChrome } = require("./ui-harness");

const CODE_ID = "0b6f7c1e-2d3a-4b5c-9e8f-7a6b5c4d3e2f";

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

  await page.evaluateOnNewDocument((codeId) => {
    localStorage.setItem("cs_lang", "en");
    document.hasFocus = () => true;
    window.__calls = [];
    window.__hold = {};
    window.__refusals = {};
    window.__listeners = {};
    window.__answers = {
      vault_status: { unlocked: true },
      autotype_target: { available: true, label: "Browser" },
      list_data: {
        credentials: [{ id: codeId, label: "GitHub", account: "demo", logo: null, is_shared: false }],
        folders: [],
      },
      codes_now: [{ id: codeId, code: "123456", seconds_remaining: 20, period: 30 }],
    };
    window.__TAURI__ = {
      core: {
        invoke: async (cmd, args) => {
          window.__calls.push({ cmd, args });
          if (window.__hold[cmd]) return window.__hold[cmd];
          if (window.__refusals[cmd]) throw window.__refusals[cmd];
          return cmd in window.__answers ? window.__answers[cmd] : null;
        },
      },
      window: {},
      event: {
        listen: async (name, cb) => {
          window.__listeners[name] = cb;
          return () => {};
        },
      },
    };
  }, CODE_ID);

  await page.goto(`http://127.0.0.1:${server.address().port}/palette.html`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => !locked && document.querySelectorAll(".pal-row").length === 1, { timeout: 15000 });

  const view = () =>
    page.evaluate(() => {
      const empty = document.getElementById("pal-empty");
      const digits = document.querySelector(".pal-row [data-code]");
      return {
        rows: document.querySelectorAll(".pal-row").length,
        digits: digits ? digits.textContent : null,
        message: empty.classList.contains("hidden") ? null : empty.textContent,
        expected: t("errors.app_update_required"),
        cached: Object.keys(codeMap).length,
      };
    });

  const pressEnter = () =>
    page.evaluate(async () => {
      const before = window.__calls.length;
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
      await new Promise((r) => setTimeout(r, 150));
      const after = window.__calls.slice(before).map((x) => x.cmd);
      return {
        typedOrCopied: after.filter((c) => c === "auto_type" || c === "clipboard_write_text"),
        confirmation: !document.getElementById("pal-toast").classList.contains("hidden"),
      };
    });

  await page.evaluate(async () => {
    stopPolling();
    await pollCodes();
  });
  const normal = await view();
  check(normal.rows === 1 && normal.digits === "123 456", "an open window shows the code", normal);

  await page.evaluate(async () => {
    window.__refusals.codes_now = "app_update_required";
    await pollCodes();
  });
  const blocked = await view();
  check(
    blocked.rows === 0 && blocked.cached === 0 && blocked.message === blocked.expected,
    "an update requirement clears the open window's codes and says why",
    blocked
  );

  const searched = await page.evaluate(async () => {
    const input = document.getElementById("pal-search");
    input.value = "Git";
    input.dispatchEvent(new Event("input"));
    await window.__listeners["account-state"]();
    await new Promise((r) => setTimeout(r, 50));
    return document.querySelectorAll(".pal-row").length;
  });
  check(searched === 0, "searching or reloading the list keeps the window empty", searched);

  const blockedEnter = await pressEnter();
  check(
    blockedEnter.typedOrCopied.length === 0 && !blockedEnter.confirmation,
    "enter types and copies nothing while an update is required",
    blockedEnter
  );

  await page.evaluate(async () => {
    delete window.__refusals.codes_now;
    document.getElementById("pal-search").value = "";
    await pollCodes();
  });
  const back = await view();
  check(back.rows === 1 && back.digits === "123 456" && back.message === null, "the codes come back once the update is no longer required", back);

  const synced = await page.evaluate(async () => {
    window.__refusals.codes_now = "app_update_required";
    await window.__listeners["account-state"]();
    const out = { rows: document.querySelectorAll(".pal-row").length, cached: Object.keys(codeMap).length };
    delete window.__refusals.codes_now;
    await pollCodes();
    return out;
  });
  check(synced.rows === 0 && synced.cached === 0, "a sync that brings an update requirement clears the open window at once", synced);

  const hidden = await page.evaluate(() => {
    hidePalette();
    const digits = document.querySelector(".pal-row [data-code]");
    return { cached: Object.keys(codeMap).length, digits: digits ? digits.textContent : null };
  });
  check(hidden.cached === 0 && hidden.digits !== "123 456", "hiding the window clears its codes", hidden);

  await page.evaluate(async () => {
    await pollCodes();
  });
  const opening = await page.evaluate(async () => {
    let refuse;
    window.__hold.codes_now = new Promise((_, reject) => { refuse = reject; });
    window.__refuseHeld = refuse;
    const opened = onPaletteOpen();
    const digits = document.querySelector(".pal-row [data-code]");
    const first = { cached: Object.keys(codeMap).length, digits: digits ? digits.textContent : null };
    await opened;
    stopPolling();
    return first;
  });
  check(opening.cached === 0 && opening.digits !== "123 456", "a window that opens shows no code from before at once", opening);
  const reopened = await view();
  check(reopened.cached === 0 && reopened.digits !== "123 456", "a reopened window shows no code from before it was hidden", reopened);

  const reopenedEnter = await pressEnter();
  check(
    reopenedEnter.typedOrCopied.length === 0 && !reopenedEnter.confirmation,
    "enter does nothing in a reopened window until a fresh code arrives",
    reopenedEnter
  );

  await page.evaluate(async () => {
    window.__refuseHeld("app_update_required");
    await new Promise((r) => setTimeout(r, 50));
    delete window.__hold.codes_now;
  });
  const reopenedBlocked = await view();
  check(
    reopenedBlocked.rows === 0 && reopenedBlocked.message === reopenedBlocked.expected,
    "a reopened window learns of the update requirement on its first poll",
    reopenedBlocked
  );

  await browser.close();
  server.close();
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

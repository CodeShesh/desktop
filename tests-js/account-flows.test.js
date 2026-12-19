"use strict";

const { puppeteer, serveUi, findChrome } = require("./ui-harness");

const PHONE_ID = "7d1e4c2a-9b3f-4e6d-8a0c-2f5b7d9e1a3c";
const SERVER_CODE_ID = "6f1c2a9e-3b4d-4c5e-8f70-1a2b3c4d5e6f";
const LOCAL_CODE_ID = "0b6f7c1e-2d3a-4b5c-9e8f-7a6b5c4d3e2f";

const failures = [];
function check(ok, label, detail) {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : "  " + JSON.stringify(detail)}`);
  if (!ok) failures.push(label);
}

function callsOf(page, cmd) {
  return page.evaluate((c) => window.__calls.filter((x) => x.cmd === c).map((x) => x.args), cmd);
}

async function run() {
  const server = await serveUi();
  const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: ["--no-first-run"] });
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("  pageerror:", e.message));

  await page.evaluateOnNewDocument((phoneId) => {
    localStorage.setItem("cs_lang", "en");
    window.__calls = [];
    window.__hold = {};
    const answers = {
      install_id: "demo-install-id",
      policy_status: null,
      autolock_get: { minutes: 0 },
      codes_now: [],
      list_data: { credentials: [], folders: [], collections: [], organization_name: null },
      link_status: { linked: false },
      analytics_carry_over: true,
      analytics_enabled: false,
      phone_assign: { id: phoneId, phone_e164: "+972502222222", totp_credential_ids: "" },
    };
    const refusals = {
      analytics_set_enabled: (args) => (args.enabled ? null : "analytics_save_failed"),
      link_cancel: () => "locked",
      pending_link: () => "locked",
    };
    window.__TAURI__ = {
      core: {
        invoke: async (cmd, args) => {
          window.__calls.push({ cmd, args });
          if (window.__hold[cmd]) return window.__hold[cmd];
          const refuse = refusals[cmd] && refusals[cmd](args || {});
          if (refuse) throw refuse;
          if (cmd === "analytics_set_enabled") return args.enabled;
          return cmd in answers ? answers[cmd] : null;
        },
      },
      window: {},
      event: { listen: async () => () => {} },
    };
  }, PHONE_ID);

  await page.goto(`http://127.0.0.1:${server.address().port}/index.html`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => !!window.__csInternals, { timeout: 15000 });

  const analytics = await page.evaluate(async () => {
    const toggle = document.getElementById("analytics-toggle");
    toggle.checked = false;
    await saveAnalyticsChoice(false);
    const afterFailure = toggle.checked;
    document.getElementById("analytics-save-retry").click();
    await new Promise((r) => setTimeout(r, 100));
    return { afterFailure };
  });
  const sent = (await callsOf(page, "analytics_set_enabled")).map((a) => a.enabled);
  check(analytics.afterFailure === false, "a turn-off that was not saved still shows off", analytics);
  check(sent.length === 2 && sent.every((v) => v === false), "retrying a turn-off sends off again", sent);

  await page.evaluate(async (phoneId, serverId, localId) => {
    window.__csInternals.setState({
      vaultUnlocked: true,
      credentials: [{ id: localId, label: "GitHub", account: "demo", server_id: serverId, folder_ids: [], collection_ids: [], is_shared: false }],
      linkState: { linked: true },
    });
    bulkPhones = [{ id: phoneId, phone: "+972502222222", ids: null }];
    selectedIds = [localId];
    await applyBulkPhone(phoneId, "remove");
  }, PHONE_ID, SERVER_CODE_ID, LOCAL_CODE_ID);
  const assigned = await callsOf(page, "phone_assign");
  const replaced = await callsOf(page, "phone_set_credentials");
  check(
    assigned.length === 1 &&
      assigned[0].id === PHONE_ID &&
      assigned[0].add.length === 0 &&
      assigned[0].remove.join(",") === LOCAL_CODE_ID &&
      replaced.length === 0,
    "removing codes from an all-codes phone goes through phone_assign with local ids",
    { assigned, replaced }
  );

  const cancel = await page.evaluate(async () => {
    openConnect("main");
    showConnectWaiting(true);
    await cancelConnect();
    return {
      screen: currentScreen,
      waiting: !document.getElementById("connect-waiting").classList.contains("hidden"),
    };
  });
  check(
    cancel.screen === "connect" && cancel.waiting,
    "a cancel that failed while the pending link cannot be read keeps the waiting screen",
    cancel
  );

  const disconnect = await page.evaluate(async () => {
    disconnectPreview = { deleted: [], kept: [], deleted_count: 0, kept_count: 0, pending_changes: 0, local_changes: 0 };
    document.getElementById("disconnect-modal").classList.remove("hidden");
    window.__hold.disconnect = new Promise(() => {});
    confirmDisconnect();
    await new Promise((r) => setTimeout(r, 50));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    return {
      cancelDisabled: document.getElementById("disconnect-cancel").disabled,
      stillOpen: !document.getElementById("disconnect-modal").classList.contains("hidden"),
    };
  });
  check(
    disconnect.cancelDisabled && disconnect.stillOpen,
    "a running disconnect cannot be cancelled or dismissed",
    disconnect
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

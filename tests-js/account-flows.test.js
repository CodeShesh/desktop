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
      policy_status: { locked: false, managed: false, update_required: false, codes_locked: false },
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
    window.__answers = answers;
    window.__refusals = refusals;
    window.__TAURI__ = {
      core: {
        invoke: async (cmd, args) => {
          window.__calls.push({ cmd, args });
          if (window.__hold[cmd]) return window.__hold[cmd];
          const refuse = window.__refusals[cmd] && window.__refusals[cmd](args || {});
          if (refuse) throw refuse;
          if (cmd === "analytics_set_enabled") return args.enabled;
          return cmd in window.__answers ? window.__answers[cmd] : null;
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

  await page.evaluate(async (phoneId, serverId, localId) => {
    window.__csInternals.setState({
      credentials: [{ id: localId, label: "GitHub", account: "demo", server_id: serverId, folder_ids: [], collection_ids: [], is_shared: false }],
    });
    bulkPhones = [{ id: phoneId, phone: "+972502222222", ids: null }];
    selectedIds = [localId];
    await applyBulkPhone(phoneId, "add");
  }, PHONE_ID, SERVER_CODE_ID, LOCAL_CODE_ID);
  const addCalls = (await callsOf(page, "phone_assign")).slice(1);
  check(
    addCalls.length === 1 && addCalls[0].add.join(",") === LOCAL_CODE_ID,
    "adding codes to a phone the app last saw as all-codes still asks the core",
    addCalls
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

  const retry = await page.evaluate(async () => {
    delete window.__refusals.pending_link;
    window.__answers.pending_link = null;
    window.__refusals.link_start = () => "network_error";
    window.__csInternals.setState({ linkState: { linked: true, server_url: "https://account.example.test" } });
    await startReauth();
    await startConnect();
    return window.__calls.filter((x) => x.cmd === "link_start").map((x) => x.args.serverUrl);
  });
  check(
    retry.length === 2 && retry.every((s) => s === "https://account.example.test"),
    "retrying a reconnect stays on the connected server",
    retry
  );

  const unknown = await page.evaluate(async () => {
    window.__refusals.link_start = () => "link_account_unknown";
    window.__answers.link_status = { linked: false };
    window.__csInternals.setState({ linkState: { linked: true, server_url: "https://account.example.test" } });
    openConnect("main");
    await startConnect();
    return { screen: currentScreen, offered: confirmCb !== null, text: document.getElementById("confirm-text").textContent };
  });
  check(
    unknown.screen === "connect" && !unknown.offered && unknown.text === "",
    "an account the core already disconnected is not offered a disconnect",
    unknown
  );

  const locked = await page.evaluate(async () => {
    window.__refusals.pending_link = () => "locked";
    window.__answers.link_status = { linked: false };
    window.__csInternals.setState({ vaultUnlocked: true, linkState: { linked: false } });
    let refuseStart;
    window.__hold.link_start = new Promise((_, reject) => { refuseStart = reject; });
    openConnect("main");
    const started = startConnect();
    await lockNow();
    refuseStart("locked");
    await started;
    const before = window.__calls.filter((x) => x.cmd === "link_poll").length;
    await new Promise((r) => setTimeout(r, CONNECT_POLL_MS + 800));
    delete window.__hold.link_start;
    return { screen: currentScreen, polls: window.__calls.filter((x) => x.cmd === "link_poll").length - before };
  });
  check(locked.screen === "unlock" && locked.polls === 0, "a lock while a link starts leaves nothing polling", locked);

  const approved = await page.evaluate(async () => {
    delete window.__refusals.link_start;
    window.__answers.link_finalize = { linked: true, server_url: "https://account.example.test" };
    window.__hold.sync_now = new Promise(() => {});
    window.__csInternals.setState({ vaultUnlocked: true, linkState: { linked: false } });
    openConnect("main");
    onConnectApproved({});
    await new Promise((r) => setTimeout(r, 200));
    return { screen: currentScreen };
  });
  check(approved.screen === "main", "an approved link goes to the main screen before the first sync ends", approved);

  const lockedWait = await page.evaluate(async () => {
    window.__refusals.link_start = () => "network_error";
    window.__csInternals.setState({ vaultUnlocked: true, linkState: { linked: false } });
    let answerPending;
    window.__hold.pending_link = new Promise((_, reject) => { answerPending = reject; });
    window.__hold.vault_lock = new Promise(() => {});
    openConnect("main");
    const started = startConnect();
    await new Promise((r) => setTimeout(r, 50));
    lockNow();
    answerPending("locked");
    await started;
    const before = window.__calls.filter((x) => x.cmd === "link_poll").length;
    await new Promise((r) => setTimeout(r, CONNECT_POLL_MS + 800));
    delete window.__hold.pending_link;
    delete window.__hold.vault_lock;
    return { polls: window.__calls.filter((x) => x.cmd === "link_poll").length - before };
  });
  check(lockedWait.polls === 0, "a lock while a failed link start is checked leaves nothing polling", lockedWait);

  const relink = await page.evaluate(async () => {
    delete window.__refusals.link_start;
    delete window.__hold.disconnect;
    window.__answers.disconnect_preview = { deleted: [], kept: [], deleted_count: 0, kept_count: 0, pending_changes: 0, local_changes: 0 };
    window.__answers.disconnect = { outcome: "disconnected" };
    window.__answers.link_status = { linked: false };
    window.__csInternals.setState({ vaultUnlocked: true, linkState: { linked: true, server_url: "https://account.example.test" } });
    await openDisconnect({ thenConnect: true });
    await confirmDisconnect();
    window.__csInternals.setState({ linkState: { linked: false } });
    const screen = currentScreen;
    await startConnect();
    connectPoller.stop();
    const starts = window.__calls.filter((x) => x.cmd === "link_start");
    return { screen, server: starts[starts.length - 1].args.serverUrl };
  });
  check(
    relink.screen === "connect" && relink.server === "https://account.example.test",
    "connecting again after a disconnect for an unknown account stays on its server",
    relink
  );

  const suspended = await page.evaluate(() => {
    orgPolicy = { ...orgPolicy, managed: false, codes_locked: true };
    window.__csInternals.setState({ credentials: [] });
    showScreen("main");
    renderCodes();
    const visible = (id) => !document.getElementById(id).classList.contains("hidden");
    return { wall: visible("server-check-wall"), empty: visible("codes-empty") };
  });
  check(
    suspended.wall && !suspended.empty,
    "a locked personal account shows only the lock notice, not an empty vault",
    suspended
  );

  const managedDisconnect = await page.evaluate(() => {
    orgPolicy = { locked: false, managed: true, update_required: false, codes_locked: false, require_account_link: true, org_name: "Example" };
    applyOrgPolicy();
    const shown = (id) => !document.getElementById(id).classList.contains("hidden");
    const note = document.getElementById("account-link-policy-note");
    return {
      buttons: shown("disconnect-btn") && shown("account-disconnect-btn"),
      note: note !== null && shown("account-link-policy-note"),
    };
  });
  check(
    managedDisconnect.buttons && !managedDisconnect.note,
    "an organization policy does not hide the disconnect buttons",
    managedDisconnect
  );

  const managedRelink = await page.evaluate(() => {
    orgPolicy = { locked: false, managed: true, update_required: false, codes_locked: false, require_account_link: true, org_name: "Example" };
    offerRelinkByDisconnect();
    const offered = confirmCb !== null;
    const text = document.getElementById("confirm-text").textContent;
    return { offered, text, expected: t("sync.relinkUnknownAccount") };
  });
  check(
    managedRelink.offered && managedRelink.text === managedRelink.expected,
    "an unknown account in a managed vault is offered disconnect and connect",
    managedRelink
  );

  const UPDATE_REQUIRED = { locked: false, managed: false, update_required: true, codes_locked: false, min_app_version: "9.0.0", current_version: "0.2.0" };
  const NO_UPDATE = { locked: false, managed: false, update_required: false, codes_locked: false };

  const wall = await page.evaluate(async (required, localId) => {
    const shown = (id) => !document.getElementById(id).classList.contains("hidden");
    const locks = () => window.__calls.filter((x) => x.cmd === "vault_lock").length;
    closeDisconnect();
    window.__answers.link_status = { linked: true, server_url: "https://account.example.test" };
    window.__answers.policy_status = required;
    window.__csInternals.setState({
      vaultUnlocked: true,
      linkState: { linked: true, server_url: "https://account.example.test" },
      credentials: [{ id: localId, label: "GitHub", account: "demo", folder_ids: [], collection_ids: [], is_shared: false }],
    });
    showScreen("phones");
    const locksBefore = locks();
    await refreshOrgPolicy();
    const out = { wall: policyWallOpen(), locked: locks() > locksBefore, screen: currentScreen };

    showError("policy-update-error", "install failed");
    await refreshOrgPolicy();
    out.errorKept = shown("policy-update-error");

    document.getElementById("policy-update-disconnect").click();
    await new Promise((r) => setTimeout(r, 50));
    out.confirmOpen = shown("disconnect-modal");
    out.confirmAbove =
      Number(getComputedStyle(document.getElementById("disconnect-modal")).zIndex) >
      Number(getComputedStyle(document.getElementById("policy-update-modal")).zIndex);

    document.getElementById("search-input").value = "git";
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    out.escapeClosed = !shown("disconnect-modal") && policyWallOpen();
    out.searchKept = document.getElementById("search-input").value === "git";
    document.getElementById("search-input").value = "";
    return out;
  }, UPDATE_REQUIRED, LOCAL_CODE_ID);
  check(wall.wall && !wall.locked, "an update requirement shows the wall without locking the vault", wall);
  check(wall.errorKept, "a policy refresh keeps an error shown on the update wall", wall);
  check(wall.confirmOpen && wall.confirmAbove, "the update wall's disconnect opens the confirmation above it", wall);
  check(wall.escapeClosed && wall.searchKept, "escape closes the disconnect confirmation and leaves the wall", wall);

  const wallCheck = await page.evaluate(async () => {
    const button = document.getElementById("policy-update-disconnect");
    let answer;
    window.__hold.check_for_update = new Promise((r) => { answer = r; });
    const checking = updateFromPolicyWall();
    await new Promise((r) => setTimeout(r, 50));
    const during = button.disabled;
    answer({ available: false });
    await checking;
    delete window.__hold.check_for_update;
    return { during, after: button.disabled };
  });
  check(wallCheck.during && !wallCheck.after, "the update wall's disconnect waits while an update check runs", wallCheck);

  const wallDisconnect = await page.evaluate(async (noUpdate) => {
    document.getElementById("policy-update-disconnect").click();
    await new Promise((r) => setTimeout(r, 50));
    window.__answers.disconnect = { outcome: "disconnected", server_unreachable: false };
    window.__answers.link_status = { linked: false };
    let answerPolicy;
    window.__hold.policy_status = new Promise((r) => { answerPolicy = r; });
    const confirming = confirmDisconnect();
    await new Promise((r) => setTimeout(r, 50));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    delete window.__hold.policy_status;
    window.__answers.policy_status = noUpdate;
    answerPolicy(noUpdate);
    await confirming;
    return {
      wall: policyWallOpen(),
      confirmOpen: !document.getElementById("disconnect-modal").classList.contains("hidden"),
      screen: currentScreen,
    };
  }, NO_UPDATE);
  check(
    !wallDisconnect.wall && !wallDisconnect.confirmOpen && wallDisconnect.screen === "main",
    "a disconnect from the update wall closes it and lands on the main screen, even after an escape while it finishes",
    wallDisconnect
  );

  const failedSave = await page.evaluate(async (required, noUpdate) => {
    window.__answers.policy_status = required;
    window.__answers.link_status = { linked: true, server_url: "https://account.example.test" };
    window.__csInternals.setState({ vaultUnlocked: true, linkState: { linked: true, server_url: "https://account.example.test" } });
    await refreshOrgPolicy();
    showScreen("phones");
    document.getElementById("policy-update-disconnect").click();
    await new Promise((r) => setTimeout(r, 50));
    window.__refusals.disconnect = () => "io_error";
    window.__answers.link_status = { linked: false };
    window.__answers.policy_status = noUpdate;
    await confirmDisconnect();
    delete window.__refusals.disconnect;
    const out = {
      wall: policyWallOpen(),
      screen: currentScreen,
      error: !document.getElementById("disconnect-error").classList.contains("hidden"),
    };
    closeDisconnect();
    return out;
  }, UPDATE_REQUIRED, NO_UPDATE);
  check(
    !failedSave.wall && failedSave.screen === "main" && failedSave.error,
    "a disconnect that fails to save after unlinking leaves the app on the main screen with the error",
    failedSave
  );

  const wallLock = await page.evaluate(async (required) => {
    window.__answers.policy_status = required;
    window.__csInternals.setState({ vaultUnlocked: true, linkState: { linked: false } });
    await refreshOrgPolicy();
    const before = policyWallOpen();
    await lockNow();
    const whileLocked = { wall: policyWallOpen(), screen: currentScreen };
    await afterUnlock();
    return { before, whileLocked, after: policyWallOpen() };
  }, UPDATE_REQUIRED);
  check(
    wallLock.before && !wallLock.whileLocked.wall && wallLock.whileLocked.screen === "unlock" && wallLock.after,
    "a lock under the update wall shows the unlock screen and the wall returns after unlocking",
    wallLock
  );

  const wallCodes = await page.evaluate(async (noUpdate, required, localId) => {
    window.__answers.policy_status = noUpdate;
    await refreshOrgPolicy();
    window.__csInternals.setState({
      vaultUnlocked: true,
      credentials: [{ id: localId, label: "GitHub", account: "demo", folder_ids: [], collection_ids: [], is_shared: false }],
    });
    showScreen("main");
    renderCodes();
    codeMap = { [localId]: { id: localId, code: "123456", seconds_remaining: 20, period: 30 } };
    const before = !document.getElementById("codes-list").classList.contains("hidden") && Object.keys(codeMap).length === 1;
    window.__answers.policy_status = required;
    window.__refusals.codes_now = () => "app_update_required";
    await pollCodes();
    stopPolling();
    delete window.__refusals.codes_now;
    return {
      before,
      after: !document.getElementById("codes-list").classList.contains("hidden"),
      cached: Object.keys(codeMap).length,
      wall: policyWallOpen(),
    };
  }, NO_UPDATE, UPDATE_REQUIRED, LOCAL_CODE_ID);
  check(
    wallCodes.before && !wallCodes.after && wallCodes.cached === 0 && wallCodes.wall,
    "codes refused for an update hide the code list and bring up the wall",
    wallCodes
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

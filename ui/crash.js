"use strict";

(function () {
  const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);
  const ENABLED_KEY = "cs_crash_enabled";
  const SERVER_KEY = "cs_server_url";

  function isEnabled() {
    return (localStorage.getItem(ENABLED_KEY) ?? "1") === "1";
  }
  function setEnabled(on) {
    localStorage.setItem(ENABLED_KEY, on ? "1" : "0");
  }

  async function uploadPending() {
    if (!isEnabled()) return;
    let reports = [];
    try {
      reports = await invoke("pending_crash_reports");
    } catch (e) {
      return;
    }
    if (!reports || reports.length === 0) return;

    for (const r of reports) {
      try {
        await invoke("submit_crash_report", {
          serverUrl: localStorage.getItem(SERVER_KEY),
          installId: window.CS_INSTALL_ID,
          log: String(r.content),
        });
        await invoke("discard_crash_report", { name: r.name });
      } catch (e) {
      }
    }
  }

  window.CrashReporter = { uploadPending, isEnabled, setEnabled };
})();

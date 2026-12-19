"use strict";

(function () {
  const OLD_ENABLED_KEY = "cs_analytics_enabled";
  const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);

  let enabled = true;

  function screen() {
    return (typeof window.currentScreen === "string" && window.currentScreen) || "";
  }

  function track(event, data) {
    invoke("analytics_track", { name: event, data: data || null, screen: screen() }).catch(() => {});
  }

  function flush() {
    return invoke("analytics_flush").catch(() => {});
  }

  function oldSetting() {
    try {
      return localStorage.getItem(OLD_ENABLED_KEY);
    } catch (e) {
      return null;
    }
  }

  async function carryOver() {
    enabled = await invoke("analytics_carry_over", { oldEnabled: oldSetting() });
    return enabled;
  }

  async function refresh() {
    enabled = await invoke("analytics_enabled");
    return enabled;
  }

  async function setEnabled(on) {
    enabled = await invoke("analytics_set_enabled", { enabled: !!on });
    return enabled;
  }

  function isEnabled() {
    return enabled;
  }

  window.addEventListener("online", flush);

  window.Analytics = { track, flush, carryOver, refresh, isEnabled, setEnabled };
})();

"use strict";

(function () {
  const QUEUE_KEY = "cs_umami_queue";
  const QUEUE_CAP = 200;
  const ENABLED_KEY = "cs_analytics_enabled";
  const CFG_URL_KEY = "cs_umami_url";
  const CFG_SITE_KEY = "cs_umami_website_id";

  function read(key) {
    try {
      return (localStorage.getItem(key) || "").trim();
    } catch (e) {
      return "";
    }
  }

  function config() {
    return {
      base: read(CFG_URL_KEY),
      website: read(CFG_SITE_KEY),
    };
  }

  function setConfig(umamiUrl, websiteId) {
    const before = JSON.stringify(config());
    try {
      localStorage.setItem(CFG_URL_KEY, (umamiUrl || "").trim());
      localStorage.setItem(CFG_SITE_KEY, (websiteId || "").trim());
    } catch (e) {
      return false;
    }
    const changed = JSON.stringify(config()) !== before;
    if (changed) flush();
    return changed;
  }

  function installId() {
    return window.CS_INSTALL_ID || "";
  }

  function isEnabled() {
    return (localStorage.getItem(ENABLED_KEY) ?? "1") === "1";
  }

  function setEnabled(on) {
    localStorage.setItem(ENABLED_KEY, on ? "1" : "0");
    if (on) flush();
  }

  function isConfigured() {
    const cfg = config();
    return !!(cfg.base && cfg.website);
  }

  function readQueue() {
    try {
      const raw = localStorage.getItem(QUEUE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function writeQueue(arr) {
    const capped = arr.slice(-QUEUE_CAP);
    localStorage.setItem(QUEUE_KEY, JSON.stringify(capped));
  }

  function buildPayload(event, data, screen) {
    return {
      type: "event",
      payload: {
        website: config().website,
        name: event,
        data: Object.assign({}, data || {}, { install_id: installId() }),
        hostname: "desktop",
        url: "/" + (screen || ""),
      },
    };
  }

  async function send(body) {
    await window.__TAURI__.core.invoke("submit_analytics_event", {
      baseUrl: config().base,
      event: body,
    });
  }

  let flushing = false;
  async function flush() {
    if (flushing || !isConfigured() || !isEnabled()) return;
    if (!navigator.onLine) return;
    flushing = true;
    try {
      let queue = readQueue();
      while (queue.length) {
        const next = queue[0];
        if (next && next.payload) next.payload.website = config().website;
        try {
          await send(next);
        } catch (e) {
          break;
        }
        queue = queue.slice(1);
        writeQueue(queue);
      }
    } finally {
      flushing = false;
    }
  }

  function track(event, data) {
    if (!isConfigured() || !isEnabled()) return;
    const screen = (typeof window.currentScreen === "string" && window.currentScreen) || "";
    const body = buildPayload(event, data, screen);
    const queue = readQueue();
    queue.push(body);
    writeQueue(queue);
    flush();
  }

  window.addEventListener("online", flush);

  window.Analytics = {
    track,
    flush,
    isEnabled,
    setEnabled,
    isConfigured,
    installId,
    config,
    setConfig,
  };
})();

"use strict";

function applySavedTheme() {
  try {
    const setting = localStorage.getItem("cs_theme") || "system";
    const dark =
      setting === "dark" ||
      (setting === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  } catch (e) {
    document.documentElement.setAttribute("data-theme", "dark");
  }
}

applySavedTheme();

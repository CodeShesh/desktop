"use strict";

const fs = require("fs");
const path = require("path");
const os = require("os");
const http = require("http");

const puppeteer = require("puppeteer-core");

const UI_DIR = path.resolve(__dirname, "../ui");
const TAURI_CONF = path.resolve(__dirname, "../src-tauri/tauri.conf.json");

function appContentSecurityPolicy() {
  const csp = JSON.parse(fs.readFileSync(TAURI_CONF, "utf8")).app.security.csp;
  return Object.entries(csp)
    .map(([directive, sources]) => `${directive} ${sources}`)
    .join("; ");
}
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

function serveUi() {
  const CSP = appContentSecurityPolicy();
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const file = path.join(UI_DIR, rel === "/" ? "index.html" : rel);
    if (!file.startsWith(UI_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(file)] || "application/octet-stream",
      "Content-Security-Policy": CSP,
    });
    res.end(fs.readFileSync(file));
  });
  return new Promise((r) => server.listen(0, "127.0.0.1", () => r(server)));
}

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const base = path.join(os.homedir(), ".cache", "puppeteer", "chrome");
  if (fs.existsSync(base)) {
    for (const b of fs.readdirSync(base).sort().reverse()) {
      for (const rel of ["chrome-win64/chrome.exe", "chrome-linux64/chrome"]) {
        const p = path.join(base, b, rel);
        if (fs.existsSync(p)) return p;
      }
    }
  }
  throw new Error("Chrome not found. Set CHROME_PATH.");
}

module.exports = { puppeteer, serveUi, findChrome };

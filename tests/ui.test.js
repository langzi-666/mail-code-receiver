"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const html = fs.readFileSync("index.html", "utf8");
const script = fs.readFileSync("app.js", "utf8");
const markup = html;

test("all app.js DOM references exist exactly once in index.html", () => {
  const ids = [...markup.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  const references = [...script.matchAll(/getElementById\("([^"]+)"\)/g)].map(match => match[1]);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  const missing = references.filter(id => !ids.includes(id));
  assert.deepEqual(duplicates, []);
  assert.deepEqual(missing, []);
});

test("new interface script is the only active script", () => {
  assert.doesNotMatch(html, /application\/x-legacy-disabled/);
  assert.match(html, /<script src="app\.js"><\/script>/);
  assert.doesNotThrow(() => new Function(script));
});

test("mailbox history controls are present", () => {
  for (const id of ["queue-body", "mail-list", "detail-content", "detail-body", "refresh-mailbox", "otp-display"]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
});

test("OAuth and direct URL input modes are present", () => {
  for (const id of ["mode-oauth", "mode-url", "direct-url", "oauth-api-field", "oauth-client-field", "oauth-token-field"]) {
    assert.match(markup, new RegExp(`id="${id}"`));
  }
  assert.match(script, /const directMatch = value\.match/);
  assert.match(script, /method: isDirect \? "GET" : "POST"/);
});

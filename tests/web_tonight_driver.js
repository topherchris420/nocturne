// Runs calls against tonight/engine.js for tests/test_web_tonight.py.
// stdin: [[name, ...args], ...]   stdout: [{"ok": value} | {"error": message}, ...]
"use strict";
const engine = require("../tonight/engine.js");
const calls = JSON.parse(require("fs").readFileSync(0, "utf8"));
process.stdout.write(JSON.stringify(calls.map(([name, ...args]) => {
  try {
    const member = engine[name];
    if (member === undefined) return { error: "engine has no " + name };
    const value = typeof member === "function" ? member(...args) : member;
    return { ok: value === undefined ? null : value };
  } catch (e) {
    return { error: e.message };
  }
})));

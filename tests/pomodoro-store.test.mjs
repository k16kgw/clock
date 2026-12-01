// Unit tests for Pomodoro persistence. Run: node --test
import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_POMO_SETTINGS, initialState, start } from "../js/pomodoro-core.js";
import {
  POMO_SETTINGS_KEY, POMO_RUN_KEY, loadPomoSettings, savePomoSettings, loadPomoState, savePomoState,
  parsePomoState,
} from "../js/pomodoro-store.js";

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

const throwing = {
  getItem() { throw new Error("blocked"); },
  setItem() { throw new Error("blocked"); },
};

test("settings round trip", () => {
  const st = memoryStorage();
  const s = { ...DEFAULT_POMO_SETTINGS, work: 3000, longEvery: 3, notify: true };
  savePomoSettings(s, st);
  assert.deepEqual(loadPomoSettings(st), s);
});

test("missing, corrupt or invalid settings fall back to a fresh copy of the defaults", () => {
  const st = memoryStorage();
  const fresh = loadPomoSettings(st);
  assert.deepEqual(fresh, { ...DEFAULT_POMO_SETTINGS });
  assert.notEqual(fresh, DEFAULT_POMO_SETTINGS);
  assert.equal(Object.isFrozen(fresh), false);
  for (const raw of [
    "{not json",
    JSON.stringify({ ...DEFAULT_POMO_SETTINGS, longEvery: 20 }),
    JSON.stringify({ ...DEFAULT_POMO_SETTINGS, autoWork: "yes" }),
    JSON.stringify({ work: 1500 }),
  ]) {
    st.setItem(POMO_SETTINGS_KEY, raw);
    assert.deepEqual(loadPomoSettings(st), { ...DEFAULT_POMO_SETTINGS }, raw);
  }
});

test("run state round trip", () => {
  const st = memoryStorage();
  const state = start(initialState(1000), 2000);
  savePomoState(state, st);
  assert.deepEqual(loadPomoState(st), state);
});

test("invalid run state is ignored", () => {
  const st = memoryStorage();
  assert.equal(loadPomoState(st), null);
  const good = initialState(1000);
  for (const bad of [
    { ...good, status: "sleeping" },
    { ...good, base: null },
    { ...good, phase: { kind: "nap", n: 1 } },
    { ...good, phase: { kind: "work", n: 0 } },
  ]) {
    st.setItem(POMO_RUN_KEY, JSON.stringify(bad));
    assert.equal(loadPomoState(st), null);
  }
});

test("parsePomoState reads a storage event's raw value (oldValue / newValue)", () => {
  const state = start(initialState(1000), 2000);
  assert.deepEqual(parsePomoState(JSON.stringify(state)), state);
  assert.equal(parsePomoState(null), null);
  assert.equal(parsePomoState("{oops"), null);
  assert.equal(parsePomoState(JSON.stringify({ ...state, status: "nap" })), null);
});

test("unavailable storage: defaults and null, no exception", () => {
  assert.deepEqual(loadPomoSettings(throwing), { ...DEFAULT_POMO_SETTINGS });
  assert.equal(loadPomoState(throwing), null);
  assert.doesNotThrow(() => savePomoSettings({ ...DEFAULT_POMO_SETTINGS }, throwing));
  assert.doesNotThrow(() => savePomoState(initialState(0), throwing));
});

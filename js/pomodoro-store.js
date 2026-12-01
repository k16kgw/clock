// Pomodoro persistence: settings and run state in localStorage, validated on load.

import { DEFAULT_POMO_SETTINGS, validatePomoSettings } from "./pomodoro-core.js";

export const POMO_SETTINGS_KEY = "clock.pomodoro.v1";
export const POMO_RUN_KEY = "clock.pomodoro.run.v1";

const STATUSES = ["idle", "running", "paused", "waiting"];
const KINDS = ["work", "short", "long"];
const BOOL_KEYS = ["longOn", "autoBreak", "autoWork", "notify"];
const NUM_KEYS = ["base", "startedAt", "waitingSince", "lastAction", "signaledUpTo"];

const defaults = () => ({ ...DEFAULT_POMO_SETTINGS });

function read(storage, key) {
  try {
    return JSON.parse(storage.getItem(key) || "null");
  } catch {
    return null; // corrupt JSON or storage unavailable
  }
}

function write(storage, key, value) {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch { /* storage unavailable (private mode etc.) - just not persisted */ }
}

function isValidSettings(s) {
  return Boolean(s) && typeof s === "object" &&
    BOOL_KEYS.every((k) => typeof s[k] === "boolean") &&
    Number.isFinite(s.volume) && s.volume >= 0 && s.volume <= 1 &&
    validatePomoSettings(s) === "";
}

export function loadPomoSettings(storage = globalThis.localStorage) {
  const s = read(storage, POMO_SETTINGS_KEY);
  if (!isValidSettings(s)) return defaults();
  return Object.fromEntries(Object.keys(DEFAULT_POMO_SETTINGS).map((k) => [k, s[k]]));
}

export function savePomoSettings(settings, storage = globalThis.localStorage) {
  write(storage, POMO_SETTINGS_KEY, settings);
}

function isValidState(st) {
  return Boolean(st) && typeof st === "object" &&
    STATUSES.includes(st.status) &&
    Boolean(st.phase) && KINDS.includes(st.phase.kind) &&
    Number.isInteger(st.phase.n) && st.phase.n >= 1 &&
    NUM_KEYS.every((k) => Number.isFinite(st[k]));
}

/** @returns the saved run state, or null when missing or invalid. */
export function loadPomoState(storage = globalThis.localStorage) {
  const st = read(storage, POMO_RUN_KEY);
  return isValidState(st) ? st : null;
}

/** Run state from a raw stored string (e.g. a storage event's oldValue / newValue), or null. */
export function parsePomoState(raw) {
  try {
    const st = JSON.parse(raw || "null");
    return isValidState(st) ? st : null;
  } catch {
    return null;
  }
}

export function savePomoState(state, storage = globalThis.localStorage) {
  write(storage, POMO_RUN_KEY, state);
}

// Pomodoro state machine: pure functions, no DOM, no storage.
//
// Times called `now`, `*At`, `*Since` and `lastAction` are Date.now() milliseconds;
// durations (settings, `base`, elapsed) are seconds. Every function returns new
// objects and never mutates its inputs.
//
// Phase: { kind: "work" | "short" | "long", n }  (n = number of the 作業 it belongs to)
// State: { phase, status: "idle" | "running" | "paused" | "waiting",
//          base, startedAt, waitingSince, lastAction, signaledUpTo }

export const DEFAULT_POMO_SETTINGS = Object.freeze({
  work: 1500,
  short: 300,
  long: 900,
  longEvery: 4,
  longOn: true,
  autoBreak: true,
  autoWork: false,
  notify: false,
  volume: 0.8,
});

export const STALE_MS = 12 * 3600 * 1000; // forget a session untouched for this long
export const LATE_MS = 15000; // a signal missed by more than this is dropped
const MAX_STEPS = 1000; // safety cap for loops over phases

const LABELS = { short: "短い休憩", long: "長い休憩" };

export function initialState(now) {
  return {
    phase: { kind: "work", n: 1 },
    status: "idle",
    base: 0,
    startedAt: 0,
    waitingSince: 0,
    lastAction: now,
    signaledUpTo: 0,
  };
}

export const phaseLength = (phase, s) => s[phase.kind];

export function nextPhase(phase, s) {
  if (phase.kind !== "work") {
    const n = phase.kind === "long" ? 1 : phase.n + 1;
    return { kind: "work", n };
  }
  const long = s.longOn && phase.n >= s.longEvery;
  return { kind: long ? "long" : "short", n: phase.n };
}

export const autoStarts = (phase, s) => (phase.kind === "work" ? s.autoWork : s.autoBreak);

export function phaseLabel(phase, s) {
  if (phase.kind !== "work") return LABELS[phase.kind];
  return s.longOn ? `作業 ${phase.n}/${s.longEvery}` : `作業 ${phase.n}`;
}

export function phaseElapsed(state, now) {
  return state.status === "running" ? state.base + (now - state.startedAt) / 1000 : state.base;
}

export function remaining(state, s, now) {
  return Math.max(0, phaseLength(state.phase, s) - phaseElapsed(state, now));
}

/** Epoch ms at which the running phase ends (never before it was (re)started). */
function endOf(state, s) {
  const end = state.startedAt + (phaseLength(state.phase, s) - state.base) * 1000;
  return Math.max(end, state.startedAt);
}

/** State after the running phase ended at `endAt`. */
function afterEnd(state, s, endAt) {
  const phase = nextPhase(state.phase, s);
  if (autoStarts(phase, s)) {
    return { ...state, phase, status: "running", base: 0, startedAt: endAt };
  }
  return { ...state, phase, status: "waiting", base: 0, waitingSince: endAt };
}

/** Move a running session forward to `now`, reporting every phase that ended. */
export function advance(state, s, now) {
  if (now - state.lastAction > STALE_MS) return { state: reset(now), ended: [] };
  const ended = [];
  let st = state;
  for (let i = 0; i < MAX_STEPS && st.status === "running"; i += 1) {
    const endAt = endOf(st, s);
    if (endAt > now) break;
    ended.push({ phase: st.phase, endAt });
    st = afterEnd(st, s, endAt);
  }
  return { state: st, ended };
}

export function start(state, now) {
  if (state.status === "running") return state;
  const base = state.status === "waiting" ? 0 : state.base;
  return { ...state, status: "running", base, startedAt: now, lastAction: now };
}

export function pause(state, now) {
  if (state.status !== "running") return state;
  return { ...state, status: "paused", base: phaseElapsed(state, now), lastAction: now };
}

export function skip(state, s, now) {
  const phase = nextPhase(state.phase, s);
  const common = { ...state, phase, base: 0, signaledUpTo: now, lastAction: now };
  if (state.status !== "running") return { ...common, status: "idle" };
  if (autoStarts(phase, s)) return { ...common, status: "running", startedAt: now };
  return { ...common, status: "waiting", waitingSince: now };
}

export const reset = (now) => initialState(now);

export const touch = (state, now) => ({ ...state, lastAction: now });

/** Phase ends still to come while the session keeps running on its own. */
export function upcomingEnds(state, s, now, limit = 50) {
  const ends = [];
  const horizon = state.lastAction + STALE_MS;
  let st = state;
  while (st.status === "running" && ends.length < limit) {
    const endAt = endOf(st, s);
    if (endAt > horizon) break;
    if (endAt >= now - LATE_MS) ends.push({ phase: st.phase, endAt });
    st = afterEnd(st, s, endAt);
  }
  return ends;
}

export function validatePomoSettings(s) {
  const durationOk = (v) => Number.isFinite(v) && v > 0;
  if (![s.work, s.short, s.long].every(durationOk)) {
    return "時間は「分:秒」で入力してください（例 25:00）";
  }
  if (!Number.isInteger(s.longEvery) || s.longEvery < 2 || s.longEvery > 12) {
    return "長い休憩までの回数は 2〜12 にしてください";
  }
  return "";
}

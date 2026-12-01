// Unit tests for the Pomodoro state machine. Run: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_POMO_SETTINGS, STALE_MS, initialState, nextPhase, phaseLabel, phaseElapsed,
  advance, start, pause, skip, upcomingEnds, validatePomoSettings,
} from "../js/pomodoro-core.js";

const S = { ...DEFAULT_POMO_SETTINGS };
const T0 = 1_700_000_000_000;
const min = 60_000;

test("cycle: work1→short1→work2 … work4→long4→work1", () => {
  assert.deepEqual(nextPhase({ kind: "work", n: 1 }, S), { kind: "short", n: 1 });
  assert.deepEqual(nextPhase({ kind: "short", n: 1 }, S), { kind: "work", n: 2 });
  assert.deepEqual(nextPhase({ kind: "work", n: 4 }, S), { kind: "long", n: 4 });
  assert.deepEqual(nextPhase({ kind: "long", n: 4 }, S), { kind: "work", n: 1 });
});

test("long break off: always short, work number keeps counting", () => {
  const s = { ...S, longOn: false };
  assert.deepEqual(nextPhase({ kind: "work", n: 4 }, s), { kind: "short", n: 4 });
  assert.deepEqual(nextPhase({ kind: "short", n: 4 }, s), { kind: "work", n: 5 });
});

test("labels", () => {
  assert.equal(phaseLabel({ kind: "work", n: 2 }, S), "作業 2/4");
  assert.equal(phaseLabel({ kind: "work", n: 5 }, { ...S, longOn: false }), "作業 5");
  assert.equal(phaseLabel({ kind: "short", n: 2 }, S), "短い休憩");
  assert.equal(phaseLabel({ kind: "long", n: 4 }, S), "長い休憩");
});

test("work end auto-starts the break at the exact end time", () => {
  const st = start(initialState(T0), T0);
  const r = advance(st, S, T0 + 25 * min + 1000);
  assert.deepEqual(r.ended, [{ phase: { kind: "work", n: 1 }, endAt: T0 + 25 * min }]);
  assert.equal(r.state.status, "running");
  assert.deepEqual(r.state.phase, { kind: "short", n: 1 });
  assert.equal(r.state.startedAt, T0 + 25 * min);
  assert.equal(phaseElapsed(r.state, T0 + 25 * min + 1000), 1);
});

test("break end waits when 作業を自動で開始 is off", () => {
  const st = start(initialState(T0), T0);
  const r = advance(st, S, T0 + 31 * min);
  assert.equal(r.ended.length, 2);
  assert.equal(r.state.status, "waiting");
  assert.deepEqual(r.state.phase, { kind: "work", n: 2 });
  assert.equal(r.state.waitingSince, T0 + 30 * min);
});

test("sleep across many phases with both auto-starts on", () => {
  const s = { ...S, autoWork: true };
  const r = advance(start(initialState(T0), T0), s, T0 + 62 * min);
  // w1 0–25, s1 25–30, w2 30–55, s2 55–60, w3 from 60 → 4 ends
  assert.deepEqual(r.state.phase, { kind: "work", n: 3 });
  assert.equal(r.state.startedAt, T0 + 60 * min);
  assert.equal(r.ended.length, 4);
});

test("paused and waiting states do not advance", () => {
  const p = pause(start(initialState(T0), T0), T0 + 10 * min);
  assert.deepEqual(advance(p, S, T0 + 99 * min).state, p);
  const w = advance(start(initialState(T0), T0), S, T0 + 31 * min).state;
  assert.equal(w.status, "waiting");
  assert.deepEqual(advance(w, S, T0 + 99 * min).state, w);
});

test("shortened phase ends immediately on resume, once", () => {
  const p = pause(start(initialState(T0), T0), T0 + 10 * min); // 10 min into work
  const s = { ...S, work: 300 }; // work shortened to 5 min
  const r = advance(start(p, T0 + 20 * min), s, T0 + 20 * min);
  assert.equal(r.ended.length, 1);
  assert.equal(r.ended[0].endAt, T0 + 20 * min); // signalled at resume, not in the past
  assert.equal(advance(r.state, s, T0 + 20 * min).ended.length, 0);
});

test("skip: running work → running break, no end reported, signaledUpTo = now", () => {
  const st = skip(start(initialState(T0), T0), S, T0 + 3 * min);
  assert.deepEqual(st.phase, { kind: "short", n: 1 });
  assert.equal(st.status, "running");
  assert.equal(st.signaledUpTo, T0 + 3 * min);
  const idle = skip(initialState(T0), S, T0);
  assert.equal(idle.status, "idle");
});

test("stale after 12 h since last action → fresh state", () => {
  const st = start(initialState(T0), T0);
  const r = advance(st, { ...S, autoWork: true }, T0 + STALE_MS + 1);
  assert.deepEqual(r.state.phase, { kind: "work", n: 1 });
  assert.equal(r.state.status, "idle");
  assert.equal(r.ended.length, 0);
});

test("upcomingEnds stops at the first waiting point", () => {
  const ends = upcomingEnds(start(initialState(T0), T0), S, T0);
  assert.deepEqual(ends.map((e) => e.endAt), [T0 + 25 * min, T0 + 30 * min]);
  assert.deepEqual(upcomingEnds(initialState(T0), S, T0), []);
});

test("validation", () => {
  assert.equal(validatePomoSettings(S), "");
  assert.notEqual(validatePomoSettings({ ...S, longEvery: 1 }), "");
  assert.notEqual(validatePomoSettings({ ...S, longEvery: 13 }), "");
  assert.notEqual(validatePomoSettings({ ...S, work: 0 }), "");
});

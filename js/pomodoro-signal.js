// Pomodoro phase-end signals: bell sound, OS notification, one signalling tab.
//
// Only one tab of the site (the "leader", chosen with the Web Locks API) plays
// sounds and calls onEnd, so a phase end is never signalled twice. When the
// leader tab closes, the lock passes to another tab, which takes over.

import { BellPlayer } from "./bell.js";
import { LATE_MS } from "./pomodoro-core.js";

const LOCK_NAME = "clock-pomodoro-signal";
const FALLBACK_SLACK_MS = 1000; // page-timer backup fires a little after the marker

/**
 * @param {{ volume: number, onEnd: (endAt: number, phase: object) => void, onAudioChange?: () => void }} opts
 */
export function createSignaler({ volume, onEnd, onAudioChange = () => {} }) {
  const bell = new BellPlayer(volume);
  let leader = !(navigator.locks && navigator.locks.request);
  let ends = [];
  let signaledUpTo = 0;
  const sounds = new Set(); // endAt of the bells currently scheduled
  const timers = new Map(); // endAt -> fallback timer id

  /**
   * Cancel what is no longer wanted. An end whose time has already come is
   * kept: its bell is about to sound (or sounding) even though the page has
   * moved on to the next phase.
   */
  function cancelExcept(wanted) {
    const now = Date.now();
    const keep = (endAt) => wanted.has(endAt) || (endAt <= now && endAt > now - LATE_MS);
    bell.cancelScheduled((endAt) => !keep(endAt));
    for (const endAt of [...sounds]) if (!keep(endAt)) sounds.delete(endAt);
    for (const [endAt, id] of timers) {
      if (!keep(endAt)) { clearTimeout(id); timers.delete(endAt); }
    }
  }

  function schedule() {
    const now = Date.now();
    const wanted = new Map();
    if (leader) {
      for (const e of ends) {
        if (e.endAt > signaledUpTo && e.endAt >= now - LATE_MS) wanted.set(e.endAt, e.phase);
      }
    }
    cancelExcept(wanted);
    for (const [endAt, phase] of wanted) {
      const strikes = phase.kind === "work" ? 2 : 1;
      // The audio clock only advances while the context runs; a suspended
      // context is scheduled from onStateChange once it resumes.
      if (bell.state === "running" && !sounds.has(endAt)) {
        bell.schedule(strikes, Math.max(0, (endAt - now) / 1000), endAt, () => onEnd(endAt, phase));
        sounds.add(endAt);
      }
      if (!timers.has(endAt)) {
        timers.set(endAt, setTimeout(() => onEnd(endAt, phase), endAt - now + FALLBACK_SLACK_MS));
      }
    }
  }

  bell.onStateChange = () => {
    schedule();
    onAudioChange();
  };

  if (!leader) {
    navigator.locks.request(LOCK_NAME, () => {
      leader = true;
      schedule();
      onAudioChange();
      return new Promise(() => {}); // hold the lock for the life of the page
    }).catch(() => { leader = true; schedule(); });
  }

  return {
    /** Replace the schedule with these upcoming ends (from upcomingEnds()). */
    setEnds(nextEnds, upTo) {
      ends = nextEnds;
      signaledUpTo = upTo;
      schedule();
    },
    /** Drop every upcoming end (a bell whose time has come still sounds). */
    clear() {
      ends = [];
      cancelExcept(new Map());
    },
    setVolume(v) { bell.setVolume(v); },
    /** Create or resume audio; call from a user gesture. */
    ensureAudio() {
      const wasRunning = bell.state === "running";
      bell.ensure();
      if (!wasRunning && bell.state === "running") schedule();
    },
    get audioState() { return bell.state; },
    isLeader: () => leader,
    test() { bell.ring(1); },
    notify(title, body) {
      if (!("Notification" in window) || Notification.permission !== "granted") return;
      try {
        const n = new Notification(title, { body, tag: "clock-pomodoro" });
        n.onclick = () => { window.focus(); n.close(); };
      } catch { /* notification blocked by the browser - sound still plays */ }
    },
    /** Ask for notification permission (call from the 通知 checkbox). */
    async requestPermission() {
      if (!("Notification" in window)) return false;
      if (Notification.permission === "granted") return true;
      try {
        return (await Notification.requestPermission()) === "granted";
      } catch {
        return false;
      }
    },
  };
}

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
 * @param {{ volume: number, onEnd: (endAt: number) => void, onAudioChange?: () => void }} opts
 */
export function createSignaler({ volume, onEnd, onAudioChange = () => {} }) {
  const bell = new BellPlayer(volume);
  let leader = !(navigator.locks && navigator.locks.request);
  let ends = [];
  let signaledUpTo = 0;
  let timers = [];

  function cancelAll() {
    bell.cancelScheduled();
    for (const t of timers) clearTimeout(t);
    timers = [];
  }

  function schedule() {
    cancelAll();
    if (!leader) return;
    const now = Date.now();
    for (const { phase, endAt } of ends) {
      if (endAt <= signaledUpTo || endAt < now - LATE_MS) continue;
      const strikes = phase.kind === "work" ? 2 : 1;
      const delay = Math.max(0, (endAt - now) / 1000);
      // The audio clock only advances while the context runs; a suspended
      // context is rescheduled from onStateChange once it resumes.
      if (bell.state === "running") bell.schedule(strikes, delay, endAt, () => onEnd(endAt));
      timers.push(setTimeout(() => onEnd(endAt), endAt - now + FALLBACK_SLACK_MS));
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
    clear() {
      ends = [];
      cancelAll();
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

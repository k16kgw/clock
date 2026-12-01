// Pomodoro phase-end signals: bell sound, OS notification, one signalling tab.
//
// Only one tab of the site (the "leader", chosen with the Web Locks API) plays
// sounds and calls onEnd, so a phase end is never signalled twice. When the
// leader tab closes, the lock passes to another tab. A tab whose audio works
// takes the lock over when the leader's audio is locked and the owner clicks
// in it, so the tab being looked at can always bring the sound back.

import { BellPlayer } from "./bell.js";
import { LATE_MS } from "./pomodoro-core.js";

const LOCK_NAME = "clock-pomodoro-signal";
export const AUDIO_KEY = "clock.pomodoro.audio.v1"; // leader's audio state, read by the other tabs
const SOUNDED_KEY = "clock.pomodoro.sounded.v1"; // latest end whose bell has sounded (any tab)
const FALLBACK_SLACK_MS = 1000; // page-timer backup fires a little after the marker
const MAX_DRIFT_S = 0.5; // audio clock vs wall clock before the bells are rebuilt

/**
 * @param {{ volume: number, onEnd: (endAt: number, phase: object) => void, onAudioChange?: () => void }} opts
 */
export function createSignaler({ volume, onEnd, onAudioChange = () => {} }) {
  const bell = new BellPlayer(volume);
  const hasLocks = Boolean(navigator.locks && navigator.locks.request);
  let leader = !hasLocks;
  let requesting = false; // a normal (queued) lock request is pending
  let stealing = false; // a takeover request is pending
  let requestSeq = 0;
  let holdingRequest = 0; // id of the request whose lock this tab holds (0 = none)
  let wantTakeover = false; // the owner clicked here while the leader's audio was locked
  let ends = []; // recently passed and upcoming ends
  // Sound is tracked apart from the notification: an end counts as sounded
  // only when its bell has actually started, so a page that noticed the end
  // a few milliseconds before the bell never cancels it.
  let soundedUpTo = 0;
  const sounds = new Set(); // endAt of the bells currently scheduled
  const timers = new Map(); // endAt -> fallback timer id
  let audioOffset = null; // ctx.currentTime - Date.now()/1000 when the bells were scheduled

  const clockOffset = () => bell.ctx.currentTime - Date.now() / 1000;

  function publishAudio() {
    if (!leader) return;
    try { localStorage.setItem(AUDIO_KEY, bell.state); } catch { /* storage unavailable */ }
  }

  function leaderAudio() {
    try { return localStorage.getItem(AUDIO_KEY) || "none"; } catch { return "none"; }
  }

  function storedSounded() {
    try { return Number(localStorage.getItem(SOUNDED_KEY)) || 0; } catch { return 0; }
  }

  function markSounded(endAt) {
    soundedUpTo = Math.max(soundedUpTo, endAt);
    try { localStorage.setItem(SOUNDED_KEY, String(soundedUpTo)); } catch { /* storage unavailable */ }
  }

  function cancelSounds() {
    bell.cancelScheduled(); // a bell that has already started keeps sounding
    sounds.clear();
    audioOffset = null;
  }

  function schedule() {
    const now = Date.now();
    const wanted = new Map();
    if (leader) {
      soundedUpTo = Math.max(soundedUpTo, storedSounded()); // another tab may have rung it
      for (const e of ends) {
        if (e.endAt > soundedUpTo && e.endAt >= now - LATE_MS) wanted.set(e.endAt, e.phase);
      }
    }
    // Cancel what is no longer wanted (paused, skipped, reset, already sounded).
    bell.cancelScheduled((endAt) => !wanted.has(endAt));
    for (const endAt of [...sounds]) if (!wanted.has(endAt)) sounds.delete(endAt);
    for (const [endAt, id] of timers) {
      if (!wanted.has(endAt)) { clearTimeout(id); timers.delete(endAt); }
    }
    if (sounds.size === 0) audioOffset = null;

    for (const [endAt, phase] of wanted) {
      const strikes = phase.kind === "work" ? 2 : 1;
      // The audio clock only advances while the context runs; a suspended
      // context is scheduled from onStateChange once it resumes.
      if (bell.state === "running" && !sounds.has(endAt)) {
        if (audioOffset === null) audioOffset = clockOffset();
        bell.schedule(strikes, Math.max(0, (endAt - now) / 1000), endAt, () => {
          markSounded(endAt);
          onEnd(endAt, phase);
        });
        sounds.add(endAt);
      }
      if (!timers.has(endAt)) {
        timers.set(endAt, setTimeout(() => onEnd(endAt, phase), endAt - now + FALLBACK_SLACK_MS));
      }
    }
  }

  /**
   * The audio clock stops while the computer sleeps or the context is
   * suspended; bells scheduled on it would then ring late. Rebuild them
   * from the wall clock when the two clocks have drifted apart.
   */
  function resync() {
    if (audioOffset === null || bell.state !== "running") return;
    if (Math.abs(clockOffset() - audioOffset) <= MAX_DRIFT_S) return;
    cancelSounds();
    schedule();
  }

  function becomeLeader() {
    leader = true;
    if (ends.length && bell.state !== "running") bell.ensure(); // resumes only if this tab was interacted with
    publishAudio();
    schedule();
    onAudioChange();
  }

  function requestLock(steal = false) {
    if (!hasLocks || leader) return;
    if (steal ? stealing : requesting) return; // one request of each kind at a time
    if (steal) stealing = true;
    else requesting = true;
    const id = ++requestSeq;
    navigator.locks.request(LOCK_NAME, steal ? { steal: true } : {}, () => {
      if (steal) stealing = false;
      else requesting = false;
      holdingRequest = id;
      if (!leader) becomeLeader();
      return new Promise(() => {}); // hold the lock for the life of the page
    }).catch((err) => {
      if (steal) stealing = false;
      else requesting = false;
      if (!err || err.name !== "AbortError") {
        if (!leader) becomeLeader(); // locks unusable here: signal from this tab
        return;
      }
      if (holdingRequest !== id) return; // a request that never held the lock
      // Another tab took the signalling over: stop and queue up again.
      holdingRequest = 0;
      leader = false;
      cancelSounds();
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
      onAudioChange();
      requestLock();
    });
  }

  bell.onStateChange = (state) => {
    resync();
    schedule();
    publishAudio();
    // Audio works here but not in the leader tab: take the signalling over.
    if (!leader && state === "running" && wantTakeover && leaderAudio() !== "running") requestLock(true);
    wantTakeover = false;
    onAudioChange();
  };

  requestLock();

  return {
    /**
     * Recently passed (within LATE_MS) and upcoming ends. Bells ring for those
     * not sounded yet; onEnd fires for all of them (the caller de-duplicates
     * the notification).
     */
    setEnds(nextEnds) {
      ends = nextEnds;
      schedule();
    },
    /** Call regularly (each render, on visibility change) to catch a stalled audio clock. */
    resync,
    setVolume(v) { bell.setVolume(v); },
    /**
     * Create or resume audio; call from a user gesture while a session is on.
     * If the signalling tab's audio is locked, this tab takes over once its
     * own audio runs.
     */
    ensureAudio() {
      wantTakeover = !leader && leaderAudio() !== "running";
      bell.ensure();
      if (wantTakeover && bell.state === "running") {
        wantTakeover = false;
        requestLock(true);
      }
    },
    get audioState() { return bell.state; },
    /** Audio state of the signalling tab (this one, or the leader seen through storage). */
    get signallingAudioState() { return leader ? bell.state : leaderAudio(); },
    isLeader: () => leader,
    test() { bell.ring(1); },
    notify(title, body) {
      if (!("Notification" in window) || Notification.permission !== "granted") return;
      try {
        // renotify: show a banner again even though the tag replaces the previous one.
        const n = new Notification(title, { body, tag: "clock-pomodoro", renotify: true });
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

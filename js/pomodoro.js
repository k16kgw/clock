// Pomodoro view: work / break cycles with signals that work in a background tab.

import * as core from "./pomodoro-core.js";
import {
  POMO_SETTINGS_KEY, POMO_RUN_KEY, loadPomoSettings, savePomoSettings, loadPomoState, savePomoState,
  parsePomoState,
} from "./pomodoro-store.js";
import { createSignaler, AUDIO_KEY } from "./pomodoro-signal.js";
import { createWakeLock } from "./wakelock.js";
import { formatJapanTime } from "./clock.js";
import { parseTime, formatTime } from "./settings.js";

const $ = (sel) => document.querySelector(sel);
const TICK_MS = 200;
const TIME_KINDS = ["work", "short", "long"];

/**
 * @param {{ isActive: () => boolean, mayTitle: () => boolean }} opts
 *   isActive: the Pomodoro view is shown; mayTitle: this module may set document.title
 */
export function createPomodoro({ isActive, mayTitle }) {
  const els = {
    phase: $("#pomo-phase"),
    main: $("#pomo-main"),
    sub: $("#pomo-sub"),
    now: $("#pomo-now"),
    dots: $("#pomo-dots"),
    warn: $("#pomo-audio-warn"),
    start: $("#pomo-start"),
    skip: $("#pomo-skip"),
    reset: $("#pomo-reset"),
    settingsBtn: $("#pomo-settings-btn"),
    form: $("#pomo-settings"),
    longOn: $("#pomo-long-on"),
    longEvery: $("#pomo-long-every"),
    autoBreak: $("#pomo-auto-break"),
    autoWork: $("#pomo-auto-work"),
    notify: $("#pomo-notify"),
    notifyMsg: $("#pomo-notify-msg"),
    volume: $("#pomo-volume"),
    test: $("#pomo-test"),
    error: $("#pomo-error"),
  };

  let settings = loadPomoSettings();
  let state = loadPomoState() || core.initialState(Date.now());
  let tickTimer = 0;
  // Phase ends passed within LATE_MS. Their bell may be about to sound, or must
  // sound late once audio works again; the signaler skips those already sounded.
  let recent = [];

  const signaler = createSignaler({ volume: settings.volume, onEnd, onAudioChange: () => render() });
  const wakeLock = createWakeLock(() => state.status === "running");

  const persist = () => savePomoState(state);
  const wantsTitle = () => state.status === "running" || state.status === "waiting";

  function reschedule() {
    const now = Date.now();
    recent = recent.filter((e) => e.endAt >= now - core.LATE_MS);
    const upcoming = state.status === "running" ? core.upcomingEnds(state, settings, now) : [];
    signaler.setEnds([...recent, ...upcoming]);
  }

  /** Apply a new state from an owner action. */
  function commit(next) {
    state = next;
    persist();
    reschedule();
    if (state.status === "running") wakeLock.acquire();
    else wakeLock.release();
    kick();
  }

  // ---------- Phase-end signal (sound is pre-scheduled by the signaler) ----------
  function onEnd(endAt, phase, fromRender = false) {
    if (!signaler.isLeader()) return;
    if (endAt <= state.signaledUpTo || Date.now() - endAt > core.LATE_MS) return;
    state = { ...state, signaledUpTo: endAt };
    persist();
    if (settings.notify) {
      const next = core.nextPhase(phase, settings);
      const nextText = `${core.phaseLabel(next, settings)} ${formatTime(core.phaseLength(next, settings))}`;
      const manual = core.autoStarts(next, settings) ? "" : " — 開始を押してください";
      if (phase.kind === "work") signaler.notify("作業終了", `次: ${nextText}${manual}`);
      else signaler.notify("休憩終了", core.autoStarts(next, settings) ? `${nextText} を開始しました` : "作業を始めましょう");
    }
    if (!fromRender) render();
  }

  // ---------- Controls ----------
  const settingsValid = () =>
    !els.form.querySelector('[aria-invalid="true"]') && !core.validatePomoSettings(settings);

  function start() {
    if (state.status === "running" || !settingsValid()) return;
    signaler.ensureAudio(); // unlock audio inside the user gesture
    setSettingsOpen(false);
    commit(core.start(state, Date.now()));
  }

  function toggle() {
    if (state.status === "running") commit(core.pause(state, Date.now()));
    else start();
  }

  function skip() {
    if (state.status === "running") signaler.ensureAudio();
    recent = []; // skipping means the owner has noticed: no late bell
    commit(core.skip(state, settings, Date.now()));
  }

  function reset() {
    const pristine = state.status === "idle" && state.base === 0 &&
      state.phase.kind === "work" && state.phase.n === 1;
    if (!pristine && !window.confirm("ポモドーロをリセットしますか？")) return;
    recent = [];
    commit(core.reset(Date.now()));
  }

  // ---------- Rendering ----------
  function finishedInCycle() {
    const { kind, n } = state.phase;
    return kind === "work" ? n - 1 : n;
  }

  function renderDots() {
    els.dots.hidden = !settings.longOn;
    if (!settings.longOn) return;
    if (els.dots.childElementCount !== settings.longEvery) {
      els.dots.replaceChildren(...Array.from({ length: settings.longEvery }, () => document.createElement("i")));
    }
    const done = finishedInCycle();
    [...els.dots.children].forEach((dot, i) => dot.classList.toggle("done", i < done));
  }

  function audioWarning() {
    if (settings.volume === 0) return "🔇 音量が 0 です";
    if (state.status !== "running") return "";
    if (!(window.AudioContext || window.webkitAudioContext)) return "🔇 このブラウザでは音が鳴りません";
    if (signaler.signallingAudioState !== "running") return "🔇 音が止まっています — タップして有効化";
    return signaler.isLeader() ? "" : "🔔 音と通知は別のタブから出ます";
  }

  function titleText(mainText) {
    const isWork = state.phase.kind === "work";
    if (state.status === "waiting") return isWork ? "✅ 休憩終了" : "✅ 作業終了";
    if (state.status !== "running") return `⏸ ${mainText} ポモドーロ`;
    const muted = settings.volume > 0 && signaler.signallingAudioState !== "running";
    return `${muted ? "🔇 " : ""}${isWork ? "🍅" : "☕"} ${mainText} ${isWork ? "作業" : "休憩"}`;
  }

  function render() {
    const now = Date.now();
    signaler.resync();
    const r = core.advance(state, settings, now);
    if (r.state !== state) {
      state = r.state;
      recent.push(...r.ended);
      persist();
      reschedule();
      if (state.status !== "running") wakeLock.release();
    }
    for (const e of r.ended) onEnd(e.endAt, e.phase, true);

    const { phase, status } = state;
    const mainText = formatTime(Math.ceil(core.remaining(state, settings, now) - 1e-6));
    els.phase.textContent = core.phaseLabel(phase, settings);
    els.main.textContent = mainText;
    els.main.classList.toggle("waiting", status === "waiting");
    if (status === "waiting") {
      const prev = phase.kind === "work" ? "休憩" : "作業";
      els.sub.textContent = `${prev}終了から +${formatTime((now - state.waitingSince) / 1000)}`;
    } else {
      const next = core.nextPhase(phase, settings);
      els.sub.textContent = `次: ${core.phaseLabel(next, settings)} ${formatTime(core.phaseLength(next, settings))}`;
    }
    els.now.textContent = `現在 ${formatJapanTime(new Date(now))}`;
    renderDots();

    const warning = audioWarning();
    els.warn.textContent = warning;
    els.warn.hidden = !warning;

    els.start.textContent = {
      running: "一時停止",
      paused: "再開",
      waiting: `${core.phaseLabel(phase, settings).replace(/ .*/, "")}を開始`,
      idle: "開始",
    }[status];
    els.start.disabled = status !== "running" && !settingsValid();
    els.settingsBtn.disabled = status === "running";

    if (isActive()) {
      document.body.dataset.phase = phase.kind;
      document.body.classList.toggle("running", status === "running");
    }
    if (mayTitle()) document.title = titleText(mainText);
  }

  function loop() {
    render();
    clearTimeout(tickTimer);
    if (isActive() || wantsTitle()) tickTimer = setTimeout(loop, TICK_MS);
  }
  const kick = () => loop();

  // ---------- Settings form ----------
  function setSettingsOpen(open) {
    els.form.hidden = !open;
    els.settingsBtn.setAttribute("aria-expanded", String(open));
  }

  function fillForm() {
    for (const kind of TIME_KINDS) {
      const input = els.form.querySelector(`[data-pomo-time="${kind}"]`);
      input.value = formatTime(settings[kind]);
      input.setAttribute("aria-invalid", "false");
    }
    els.longOn.checked = settings.longOn;
    els.longEvery.value = String(settings.longEvery);
    els.longEvery.disabled = !settings.longOn;
    els.autoBreak.checked = settings.autoBreak;
    els.autoWork.checked = settings.autoWork;
    els.notify.checked = settings.notify;
    els.volume.value = String(settings.volume);
    showError();
  }

  function showError() {
    const err = els.form.querySelector('[aria-invalid="true"]')
      ? "時間は「分:秒」で入力してください（例 25:00）"
      : core.validatePomoSettings(settings);
    els.error.textContent = err;
    els.error.hidden = !err;
  }

  function settingsChanged() {
    showError();
    savePomoSettings(settings);
    state = core.touch(state, Date.now());
    persist();
    reschedule();
    kick();
  }

  async function onNotifyToggle() {
    els.notifyMsg.hidden = true;
    if (!els.notify.checked) {
      settings = { ...settings, notify: false };
      settingsChanged();
      return;
    }
    const granted = await signaler.requestPermission();
    els.notify.checked = granted;
    settings = { ...settings, notify: granted };
    if (!granted) {
      els.notifyMsg.textContent = "通知が許可されていません（Chrome とシステム設定の通知を確認してください）";
      els.notifyMsg.hidden = false;
    }
    settingsChanged();
  }

  function onFormInput(ev) {
    const t = ev.target;
    if (t === els.notify) {
      if (ev.type === "change") onNotifyToggle();
      return;
    }
    if (t.dataset.pomoTime) {
      const sec = parseTime(t.value);
      t.setAttribute("aria-invalid", String(sec === null));
      if (sec === null) { showError(); kick(); return; }
      settings = { ...settings, [t.dataset.pomoTime]: sec };
      if (ev.type === "change") t.value = formatTime(sec); // "25" -> "25:00" on blur
    } else if (t === els.longOn) {
      settings = { ...settings, longOn: t.checked };
      els.longEvery.disabled = !t.checked;
    } else if (t === els.longEvery) {
      settings = { ...settings, longEvery: Number(t.value) };
    } else if (t === els.autoBreak) {
      settings = { ...settings, autoBreak: t.checked };
    } else if (t === els.autoWork) {
      settings = { ...settings, autoWork: t.checked };
    } else if (t === els.volume) {
      settings = { ...settings, volume: Number(t.value) };
      signaler.setVolume(settings.volume);
    } else {
      return;
    }
    settingsChanged();
  }

  // ---------- Wiring ----------
  const click = (el, fn) => el.addEventListener("click", (ev) => {
    ev.currentTarget.blur(); // keep Space/N/R shortcuts from re-triggering the button
    fn();
  });
  click(els.start, toggle);
  click(els.skip, skip);
  click(els.reset, reset);
  click(els.settingsBtn, () => setSettingsOpen(els.form.hidden));
  click(els.test, () => {
    signaler.ensureAudio();
    signaler.setVolume(settings.volume);
    signaler.test();
  });
  click(els.warn, () => {
    if (settings.volume === 0 && state.status !== "running") setSettingsOpen(true);
    else signaler.ensureAudio();
  });
  els.form.addEventListener("input", onFormInput);
  els.form.addEventListener("change", onFormInput);
  els.form.addEventListener("submit", (ev) => ev.preventDefault());

  // Any click or key on the page unlocks audio after a reload (autoplay policy).
  // Done in every tab: a tab with working audio takes the signalling over.
  const unlock = () => {
    if (wantsTitle() && signaler.audioState !== "running") signaler.ensureAudio();
  };
  document.addEventListener("pointerdown", unlock, true);
  document.addEventListener("keydown", unlock, true);

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    if (state.status === "running") wakeLock.acquire(); // the lock is dropped while hidden
    signaler.resync(); // the audio clock may have stalled while the computer slept
    kick();
  });

  // Keep several open tabs in step; the leader tab does the signalling.
  window.addEventListener("storage", (ev) => {
    if (ev.key === AUDIO_KEY) {
      kick(); // the signalling tab's audio changed: update the 🔇 warning
      return;
    }
    if (ev.key === POMO_SETTINGS_KEY) {
      settings = loadPomoSettings();
      signaler.setVolume(settings.volume);
      fillForm();
    } else if (ev.key === POMO_RUN_KEY) {
      // Use the event's own values: another tab may save twice in one go
      // (resume, then the phase it ended at once), and both must be seen.
      const incoming = parsePomoState(ev.newValue);
      if (!incoming) return;
      const before = parsePomoState(ev.oldValue);
      const isReset = incoming.status === "idle" && incoming.base === 0 &&
        incoming.phase.kind === "work" && incoming.phase.n === 1;
      if (isReset) recent = [];
      else if (before) recent.push(...core.advance(before, settings, Date.now()).ended);
      // Never move signaledUpTo backwards: another tab may have saved an older copy.
      state = { ...incoming, signaledUpTo: Math.max(incoming.signaledUpTo, state.signaledUpTo) };
    } else {
      return;
    }
    reschedule();
    if (state.status === "running") wakeLock.acquire();
    else wakeLock.release();
    kick();
  });

  // ---------- Start-up (restores a session after a reload) ----------
  fillForm();
  reschedule();
  if (state.status === "running") wakeLock.acquire();
  kick();

  return {
    toggle,
    skip,
    reset,
    render: kick,
    isSettingsOpen: () => !els.form.hidden,
    wantsTitle,
  };
}

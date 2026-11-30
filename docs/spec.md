# Spec: Clock page + conference timekeeper + Pomodoro

- **URL:** https://seminar.k16kgw.com/clock/ (clock), https://seminar.k16kgw.com/clock/#timer (timekeeper), https://seminar.k16kgw.com/clock/#pomodoro (Pomodoro)
- **Repo:** `k16kgw/clock` (public), local `localdoc/github/Hobby/clock/`

## 1. Clock (approved 2026-11-08)

### Purpose

Open quickly on a projector or phone during a seminar and read the current time at a glance.

### Display

- Large `HH:MM:SS`, 24-hour, updated every second without drift (re-synced to each second boundary rather than a plain `setInterval(1000)`).
- Date below in Japanese, e.g. `2026年11月8日（日）`.
- Always Japan time (`Asia/Tokyo`), regardless of the device timezone.
- Dark background, high-contrast digits, tabular (fixed-width) numerals so the layout does not jitter.
- Text scales to fill the screen in landscape and portrait, phone to projector.

### Interaction

- Click / tap on the clock or `F` toggles fullscreen. A small hint is shown on load and fades after a few seconds.

## 2. Conference timekeeper (approved 2026-11-08)

### Purpose

Run a talk's timing from a laptop at the side of the room: bells (1鈴/2鈴/3鈴) ring automatically at the set times, and the time is readable from the podium.

### Placement

- Same page as the clock, switched with a 時計 / タイマー tab. Direct link: `/clock/#timer`.

### Bells

- Three bells, each set in minutes:seconds (`10`, `10:00`, `0:45` accepted). Defaults: 1鈴 10:00, 2鈴 12:00, 3鈴 15:00 *(builder's call: typical 12 + 3 slot)*.
- 1鈴 rings once, 2鈴 twice, 3鈴 three times. Any bell can be switched off.
- Enabled bells must be in increasing order; otherwise an error is shown and Start is disabled.
- Sound is a synthesized desk-bell tone (Web Audio), no audio files *(builder's call)*.
- **Bells ring on time even when the tab is in the background (desktop browsers)**: at start/resume all remaining bells are pre-scheduled on the audio clock; pause/reset cancel bells that have not started (a bell already sounding finishes all its strikes). On phones (iOS Safari, Android Chrome) the page must stay in front.
- If the audio clock is suspended or interrupted (output device change, phone call, sleep), the schedule is rebuilt when audio resumes; a bell missed by up to 15 s rings immediately. While running without working audio, a visible "🔇 … タップして有効化" warning is shown.
- iPhone: requests the `playback` audio session (Safari 17+) so bells sound even with the silent switch on.
- Time is entered as `分:秒`; full-width input (`１５：００`) is accepted. Invalid fields block Start.
- Test button in settings, and manual "ring once" (`B` / 🔔 button).
- Volume slider.

### Display

- Count-up (elapsed) or count-down, selectable in settings.
  - Count-up: big elapsed time; sub-line shows the next bell and time left to it, then overtime after the last bell.
  - Count-down *(builder's call)*: 1鈴 is a warning only, so the countdown targets 2鈴 then 3鈴 (or 1鈴 when it is the only bell on). After the last target it shows `+M:SS` overtime. Sub-line shows elapsed.
- Bell indicator `● ● ○` (off bells struck through).
- Background colour by stage: normal → amber after 1鈴 → red after 2鈴 → dark red after 3鈴.

### Controls

- Start/Pause `Space`, Reset `R` (confirmation whenever elapsed > 0), ring `B`, fullscreen `F`. Key auto-repeat is ignored. Space works even when a settings checkbox has focus.
- Settings editable only while not running; saved in the browser (`localStorage`).
- Elapsed time is anchored to the wall clock and the run state is saved, so an accidental reload mid-talk resumes where it was (already-rung bells are not repeated).
- While running and idle, the first tap on faded controls only reveals them (it does not press 一時停止).
- Screen kept awake while running (Wake Lock API, where supported).
- While running, the top bar, buttons and cursor fade after 3 s without mouse movement (still clickable).

## 3. Offline (approved 2026-11-09)

- After the first visit, the page works with no network: it opens, reloads, and runs the clock, timer and bells offline.
- Covers the Pomodoro tab as well (its modules are in the cached set).
- A service worker (`sw.js`, scope `/clock/`) pre-caches all files as one versioned set and serves them cache-first, so files from two deployments are never mixed.
- Updating: bump `VERSION` in `sw.js` on every change. The new version is picked up in the background and shown from the next load; the page never reloads by itself (a talk may be running).

## 4. Pomodoro (approved 2026-11-30)

Full design: [superpowers/specs/2026-11-30-pomodoro-design.md](superpowers/specs/2026-11-30-pomodoro-design.md).

### Purpose

The owner's desk work on a PC (target: Chrome on macOS): either in the background while working in other apps, or on screen (fullscreen) during analog work, with the current time visible.

### Behaviour

- Third tab ポモドーロ (`/clock/#pomodoro`). Phases 作業 → 短い休憩 → 作業 …; every *N*-th 作業 is followed by a 長い休憩 (can be switched off).
- All lengths free (`25`, `25:00`, `0:45`, full-width accepted). Defaults *(builder's call)*: 作業 25:00, 短い休憩 5:00, 長い休憩 15:00, *N* = 4 (2–12), 休憩を自動で開始 on, 作業を自動で開始 off, 通知 off.
- Display: phase label (`作業 2/4`), big remaining time, cycle dots, `次: …`, current Japan time `現在 HH:MM:SS`; background normal / green / blue for 作業 / 短い休憩 / 長い休憩. Without auto-start the timer waits at the next phase (`作業を開始`, `休憩終了から +M:SS`).
- Signals: bell at each phase end (作業 end 2 strikes, 休憩 end 1 strike) pre-scheduled on the audio clock, so it is on time in a background Chrome tab; optional OS notification fired from the same audio-clock event (permission asked only when switched on); tab title `🍅 M:SS 作業` / `☕ M:SS 休憩` / `✅ 作業終了` (also while the clock view is shown; the timekeeper view keeps its own title).
- Controls: Space start/pause, N skip (counts as done, no sound), R reset (with confirmation), F fullscreen; settings editable while not running and applied to the current phase at once.
- Robustness: wall-clock anchored; reload resumes (title `🔇` until a click unlocks audio; notifications still work); signals missed by more than 15 s are dropped; state untouched for 12 h is discarded; several tabs share the state and exactly one (Web Locks) signals; screen kept awake while running.
- Independent of the timekeeper (separate settings, state and audio); both can run at once.

## Tech

- Static `index.html`, `css/style.css`, `js/*.js` (ES modules). No libraries, no build step.
- Unit tests for the Pomodoro logic: `node --test` (Node's built-in runner, no dependencies).
- GitHub Pages from `main` branch root, HTTPS enforced.
- **No `CNAME` file** in this repo: the custom domain `seminar.k16kgw.com` is inherited from the user site `k16kgw.github.io`.

## Non-goals

Installable app (PWA manifest), Pomodoro task lists / statistics, server-time correction (the device clock is trusted), multiple timezones, analog face, speaker lists / multi-talk sessions, syncing between devices, custom sound files.

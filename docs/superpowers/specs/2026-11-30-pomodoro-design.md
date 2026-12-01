# Design: Pomodoro timer tab

- **Status:** approved by the owner, 2026-11-30
- **Site:** https://seminar.k16kgw.com/clock/#pomodoro (new third tab)
- **Repo:** `k16kgw/clock`, local `localdoc/github/Hobby/clock/`
- Builds on [docs/spec.md](../../spec.md) (clock, conference timekeeper, offline).

## 1. Intent

A Pomodoro timer (work / break cycles) for the owner's own desk work, alongside the existing clock and
conference timekeeper. Two ways it will be used (owner's words):

1. **Background on the PC:** working in other apps while the timer runs in a background browser tab.
   The owner must notice each phase change without looking at the tab.
2. **Foreground on the PC:** the page stays on screen (possibly fullscreen) while the owner does analog
   work (paper etc.) at the desk, reading the remaining time from a distance.

In both cases the owner also wants to **see the current time** while working.

All durations must be freely settable (owner's requirement).

## 2. Goals

- Third tab **ポモドーロ** next to 時計 / タイマー; direct link `/clock/#pomodoro`.
- Phases: **作業** → **短い休憩** → 作業 → … ; after every *N*-th 作業 a **長い休憩** replaces the short
  break, then the cycle starts again at 作業 1/N.
- Settings (all free values):
  - 作業, 短い休憩, 長い休憩 durations, entered like the timekeeper (`25`, `25:00`, `0:45`, full-width
    accepted; same `parseTime`).
  - 長い休憩までの作業回数 *N* (integer 2–12). 長い休憩 can be switched off (then every break is short).
  - 休憩を自動で開始 / 作業を自動で開始 (two checkboxes).
  - デスクトップ通知 on/off.
  - Volume slider + テスト button.
- Defaults *(builder's call — owner may change)*: 作業 25:00, 短い休憩 5:00, 長い休憩 15:00, N = 4,
  休憩を自動で開始 **on**, 作業を自動で開始 **off**, 通知 **off**, volume 0.8.
- **Display (foreground use):**
  - Phase label with position, e.g. `作業 2/4`, `短い休憩`, `長い休憩`.
  - Big remaining time (count-down, `M:SS`, `H:MM:SS` when ≥ 1 h).
  - Cycle dots `●●○○` (作業 finished in this cycle).
  - Sub-line: next phase and its length, e.g. `次: 短い休憩 5:00`.
  - **Current time** (Japan time, `HH:MM:SS`), medium size, always visible on this view.
  - Background colour by phase: 作業 = normal dark, 短い休憩 = green, 長い休憩 = blue *(exact colours:
    builder's call)*.
  - Fullscreen (`F` / ⛶) and idle fading of bar/buttons while running, as in the timekeeper.
  - Screen kept awake while running (Wake Lock, where supported). It has no effect while the tab is
    hidden, which is fine for background use.
- **Phase-end signals (background use):**
  - Sound at each phase end, pre-scheduled on the Web Audio clock so it rings on time in a background
    tab (same technique as the timekeeper bells). 作業 end = 2 strikes, 休憩 end = 1 strike
    *(builder's call)*.
  - When auto-start continues into the next phase, the following phase ends are pre-scheduled too, so
    a chain of phases rings correctly while the tab stays in the background.
  - Optional OS notification (`作業終了 — 短い休憩 5:00` / `休憩終了 — 作業を始めましょう`). Permission is
    requested **only** when the owner turns the setting on, never on page load. If permission is denied,
    the setting turns itself off and a message explains why. Clicking a notification brings the tab to
    the front.
  - Notifications and the phase change are driven by the scheduled sound itself (audio-clock events),
    so they are on time even in a long-hidden tab *(builder's call)*. Only when no sound is scheduled
    (volume 0 or audio locked) do they fall back to page timers, which browsers may delay by up to about
    1 minute in a tab hidden for 5 minutes or more.
  - Browser power-saving features (e.g. Chrome's memory saver) can discard a background tab; a
    discarded tab signals nothing. The README tells the owner how to exempt the site
    (Chrome: 設定 → パフォーマンス → 「常にアクティブにしておくサイト」 に `seminar.k16kgw.com`) and that
    macOS must allow notifications from Google Chrome (システム設定 → 通知).
- **Target browser (owner's answer):** desktop **Chrome on macOS**. Background behaviour is designed and
  verified for Chrome; other browsers get the same features on a best-effort basis.
  - **Tab title** shows the Pomodoro state while it is running or waiting, e.g. `🍅 18:42 作業`,
    `☕ 4:12 休憩`, `✅ 作業終了`. Exception: while the タイマー view is shown, the title stays the
    timekeeper's. (Browsers may update a background tab's title only about once a minute; acceptable.)
- **Waiting state** (auto-start off for the next phase): at phase end the sound/notification fire and
  the timer stops at the start of the next phase. The view shows the next phase's full length, the start
  button reads e.g. `休憩を開始`, and the sub-line shows how long ago the phase ended (`作業終了から +1:23`).
- **Controls:** 開始 / 一時停止 / 再開 (`Space`), スキップ (`N`, ends the current phase now without a sound
  and moves on as if it had ended), リセット (`R`, confirmation when anything is in progress; back to
  作業 1/N at full length), 設定, fullscreen `F`. Shortcuts act only while this view is shown, ignore
  key repeat and text inputs, as in the timekeeper.
- A skipped 作業 still counts toward the cycle *(builder's call)*, so the long break comes when planned.
- **Settings** can be edited while not running (stopped, paused or waiting). A new length for the
  current phase applies at once, keeping the time already spent in it; if that time already exceeds the
  new length, the phase ends on resume.
- **Robustness (same guarantees as the timekeeper):**
  - Time is anchored to the wall clock (`Date.now()`), so it is right after device sleep.
  - Run state is saved; a reload resumes the same phase, position and time. With auto-start chains the
    state is advanced through every phase that ended meanwhile, stopping at the first waiting point.
  - Sounds and notifications missed by more than 15 s (sleep, audio interruption) are not played late;
    the display simply shows the correct current phase.
  - Restored state is discarded (back to 作業 1/N) when the owner's **last action** (start, resume,
    skip, reset, settings change) was more than 12 h ago *(builder's call)*. A pause or wait from
    earlier the same day survives; yesterday's session does not, and an auto-start chain stops
    after 12 h without any action.
  - **Audio locked after a reload / browser restart** *(builder's call)*: the session keeps running
    (progress is not lost). Until audio is unlocked by any click or key on the page, the tab title starts
    with `🔇` and the view shows the existing "🔇 … タップして有効化" warning. Notifications, if on,
    still fire because they need no user gesture.
  - **Several tabs open** *(builder's call)*: the run state is shared between tabs of the site and kept in
    sync (`storage` events); exactly one tab plays the sounds and shows the notifications (chosen with the
    Web Locks API; when that tab is closed another takes over). No phase end is signalled twice.
  - Works offline after the first visit (new files added to the service-worker set, `VERSION` bumped).
- **Independence:** the Pomodoro and the timekeeper have separate settings, run state and audio; both
  may run at the same time. Switching views never pauses either.

## 3. Non-goals

Task names or to-do lists, statistics / history (e.g. 今日の完了数), syncing between devices, choosing
sound files, phone use in the background (browser limitation: phones must keep the page in front),
installable app (PWA manifest).

## 4. Anti-goals (failure even if it "works")

- Any change in how the conference timekeeper looks or behaves.
- A permission prompt the owner did not ask for.
- A sound or notification at the wrong time, twice for the same phase end, or for a phase end that
  happened long ago (e.g. after waking the PC).
- Losing progress on reload, sleep or a settings change while paused.

## 5. Constraints

- Static site, no libraries, no build step, ES modules; GitHub Pages from `main`; no `CNAME` file.
- Reuse `bell.js` (`BellPlayer`), `parseTime` / `formatTime` from `settings.js`, the clock's Japan-time
  formatting; keep files small (new Pomodoro code in its own modules).
- Bump `VERSION` in `sw.js` and add every new file to `ASSETS`.
- Update `README.md` and `docs/spec.md` (new section 4) when implemented.

## 6. Approaches considered

| | Approach | Trade-off | Decision |
|---|---|---|---|
| A | New third tab ポモドーロ: remaining time large, current time medium below | Current time is smaller than on the clock tab; existing views untouched; own URL | **Chosen by the owner** |
| B | Pomodoro strip overlaid on the clock tab | Current time stays large, but remaining time is small and hard to read from a distance; crowds the clock and clashes with click-to-fullscreen | Rejected |
| C | Pomodoro as a mode inside the timekeeper | Mixes bell settings with work/break settings; risk of mis-operation during a conference | Rejected |

## 7. Left to the builder

Exact colours and layout, module split, how the auto-start chain is scheduled internally, how the tab
title is refreshed while hidden, notification API details (`registration.showNotification` vs
`new Notification`), storage keys, wording of messages.

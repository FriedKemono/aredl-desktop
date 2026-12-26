# Performance

The app is an Electron page, so most slowness comes from the page: too much painting, too much layout work, or too much work at start-up. These rules keep new code from adding to it. Measure with DevTools (Performance for scrolling and animation, Layers / Paint flashing for repaints) before and after a change that is meant to speed something up.

## What already exists (use it, do not duplicate it)

- **Lists with many rows are virtualised** (`listV`): only the visible rows exist.
- **Lite mode** (`body.lite`) turns off blur and shadows; **Reduce motion** (`body.no-motion`) turns off animations. Every new animation or blur must be stopped by both (`07-follow-existing.md`).
- **The Shader backdrop pauses when the window is hidden** (`shaderSync` on `visibilitychange`), and videos pause when the page is hidden (`pauseAllVideos`). Anything new that animates or plays continuously does the same.
- **Saved level data** is shown first and refreshed in the background, so pages open without waiting (`04-data.md`).
- **A spare player window** is kept ready (`pPrewarm()`), so a video does not wait for a window.
- **The corner player window** is the only one with `backgroundThrottling: false`.

## Rules for new code

1. **Painting.**
   - Do not add `backdrop-filter` or large `filter: blur()` outside the existing glass rules (`02-design-system.md`). Every blurred layer over a moving backdrop is redrawn each frame. Prefer a plain semi-transparent background.
   - Animate only `transform` and `opacity`. Animating width, height, margin or top forces layout on every frame.
   - Use `will-change` only on an element that really animates, and only while it does. Too many layers cost memory.
   - Large pictures that are blurred (profile thumbnails, banners) are blurred once (a small canvas or a pre-sized image), not by a CSS blur on the full-size picture.
2. **Layout.** Do not read a size (`offsetHeight`, `getBoundingClientRect`, `scrollHeight`) and then write a style inside a loop. Read everything first, then write. The level panel transitions already follow this: all sizes are measured before animating (`03-patterns.md`, “Level page transitions”).
3. **Lists.** A list that can have more than a few dozen rows is virtualised or paged (`listV`). Do not render thousands of nodes.
4. **Events.** Handlers that run on scroll, pointer move, resize or key press are throttled with `requestAnimationFrame` or debounced. Search boxes debounce. Never start a request from code that runs on every keystroke or scroll (`03-patterns.md`, “A request”).
5. **Start-up.** Work that is not needed for the first screen waits until after the first paint: load a tab’s data the first time the tab is opened (`03-patterns.md`, “A tab”), and run background jobs (rank history, search preparation) a few seconds after start, as they already do. A new renderer script is a plain script loaded in the order in `01-project.md`; do not add heavy work at load time.
6. **Heavy computation** (parsing a large file, building an index, computing ranks over thousands of rows) is done in the main process or in chunks that yield to the page, not in one long synchronous block that freezes scrolling.
7. **Timers.** Every `setInterval` is stopped when what it serves is closed or hidden (the song menu’s 2-second check is the model: skipped while hidden, stopped when the window is gone).
8. **Memory.** Caches have a cap or an expiry (`CappedMap` exists for this). A new in-memory list that grows with use needs one.
9. **IPC.** Use `invoke` / `handle`. Do not use synchronous IPC (`sendSync`): it blocks the page. Send large data once, not repeatedly.

## Checklist for a change that could affect speed

- [ ] No new `backdrop-filter` / blur outside the glass rules; Lite mode and Reduce motion still stop it.
- [ ] Animations use only `transform` and `opacity`.
- [ ] No size reads mixed with style writes in a loop.
- [ ] Long lists are virtualised; scroll and input handlers are throttled or debounced.
- [ ] Nothing heavy runs at start-up before the first paint.
- [ ] Intervals and listeners are stopped when their window or tab is gone; caches are capped.

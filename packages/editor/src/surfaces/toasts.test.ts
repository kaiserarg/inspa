// SF-4 (#585): three at most, 5 s each (6 s with Undo), every timer paused while the pointer is on the stack, Undo runs once, no full stop.
import { describe, expect, it, vi } from "vitest";
import { createToastQueue, MAX_TOASTS, TOAST_ACTION_MS, TOAST_AFTER_PAUSE_MS, TOAST_MS, toastText, type ToastClock } from "./toasts.js";

function fakeClock() {
  let now = 0;
  let seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const clock: ToastClock = {
    now: () => now,
    setTimeout: (fn, ms) => {
      const id = ++seq;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout: (t) => void timers.delete(t as number),
  };
  const advance = (ms: number) => {
    now += ms;
    for (const [id, t] of [...timers].sort((a, b) => a[1].at - b[1].at)) {
      if (t.at > now) continue;
      timers.delete(id);
      t.fn();
    }
  };
  return { clock, advance };
}

describe("SF-4 toasts", () => {
  it("stacks three at most: a fourth pushes out the oldest", () => {
    const q = createToastQueue(fakeClock().clock);
    for (const t of ["One moved", "Two moved", "Three moved", "Four moved"]) q.toast(t);
    expect(MAX_TOASTS).toBe(3);
    expect(q.list().map((t) => t.text)).toEqual(["Two moved", "Three moved", "Four moved"]);
  });

  it("keeps a toast as long as it asks (DX-6: a throw-away's Undo stays 10 s)", () => {
    const { clock, advance } = fakeClock();
    const q = createToastQueue(clock);
    q.toast("Deleted plans-c", { undo: () => undefined, ms: 10_000 });
    advance(TOAST_ACTION_MS);
    expect(q.list()).toHaveLength(1);
    advance(10_000 - TOAST_ACTION_MS);
    expect(q.list()).toHaveLength(0);
  });

  it("expires each toast after 5 s", () => {
    const { clock, advance } = fakeClock();
    const q = createToastQueue(clock);
    q.toast("Option B picked");
    advance(TOAST_MS - 1);
    expect(q.list()).toHaveLength(1);
    advance(1);
    expect(TOAST_MS).toBe(5000);
    expect(q.list()).toHaveLength(0);
  });

  it("pauses every timer while the pointer is on the stack and keeps the time left", () => {
    const { clock, advance } = fakeClock();
    const q = createToastQueue(clock);
    q.toast("Option B picked");
    advance(3000);
    q.pause();
    advance(60_000);
    expect(q.list()).toHaveLength(1);
    q.resume();
    advance(1999);
    expect(q.list()).toHaveLength(1);
    advance(1);
    expect(q.list()).toHaveLength(0);
  });

  it("leaves none the moment the pointer goes, and starts afresh once the last one was undone under the pointer", () => {
    const { clock, advance } = fakeClock();
    const q = createToastQueue(clock);
    const first = q.toast("Deleted Home", { undo: () => undefined });
    advance(TOAST_ACTION_MS - 10);
    q.pause();
    q.resume();
    advance(TOAST_AFTER_PAUSE_MS - 1);
    expect(q.list()).toHaveLength(1);
    q.pause();
    q.undo(first);
    q.toast("Deleted Team", { undo: () => undefined });
    advance(TOAST_ACTION_MS);
    expect(q.list()).toHaveLength(0);
  });

  it("runs Undo once and closes the toast; the text drops its full stop", () => {
    const q = createToastQueue(fakeClock().clock);
    const undo = vi.fn();
    const id = q.toast("Arranged by flow.", { undo });
    expect(q.list()[0]?.text).toBe("Arranged by flow");
    q.undo(id);
    q.undo(id);
    expect(undo).toHaveBeenCalledTimes(1);
    expect(q.list()).toHaveLength(0);
    expect(toastText("Loading...")).toBe("Loading...");
  });
});

describe("T-SF-03 (V3-11 SF-4): a toast with an action lives longer", () => {
  it("5 s plain, 6 s with Undo or an action", () => {
    expect(TOAST_MS).toBe(5000);
    expect(TOAST_ACTION_MS).toBe(6000);
    const { clock, advance } = fakeClock();
    const q = createToastQueue(clock);
    q.toast("Link copied");
    q.toast("Done: Overdue rows louder", { undo: () => {} });
    q.toast("Checks found 2 issues", { action: { label: "Show", run: () => {} } });
    advance(5000);
    expect(q.list().map((t) => t.text)).toEqual(["Done: Overdue rows louder", "Checks found 2 issues"]);
    advance(1000);
    expect(q.list()).toHaveLength(0);
  });
});

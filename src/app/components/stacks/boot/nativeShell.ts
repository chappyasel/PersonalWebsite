// The iOS app (`ios/`) shows the homepage in a WKWebView that adds
// `ChappyApp/<n>` to its user agent. The app holds a native cover over the web
// view until the room tells it the boot has settled, through the `chappyRoom`
// script message handler (`ios/Chappy/SiteWebView.swift`).

import type { WorldBootFailure, WorldBootWaitStage } from "./worldBootMachine";

const NATIVE_SHELL_AGENT = /\bChappyApp\/\d+/;

export function isNativeShell(userAgent: string): boolean {
  return NATIVE_SHELL_AGENT.test(userAgent);
}

/** `starting` comes from the page's inline script, so the app knows this page
 * will report and keeps its cover up past the load event. The boot then sends
 * `live` with the room on screen, or `fallback` for a page the visitor can
 * read without it (no WebGL, a held drawing, a failed boot). */
export type NativeShellBoot = "starting" | "live" | "fallback";

/** Why a `fallback` boot has no room: the machine's failure, or null when the
 * room was never going to run (no WebGL, reduced motion, a held drawing). The
 * app reloads Home after a failure and leaves the others alone, since a reload
 * can't change them. */
export type NativeShellFailure = WorldBootFailure | null;

/** Inline, during parse. A page without it, or a site from before it, gets its
 * cover lifted when it finishes loading. */
export const nativeShellAnnounceScript = `try{if(${NATIVE_SHELL_AGENT}.test(navigator.userAgent))window.webkit.messageHandlers.chappyRoom.postMessage({boot:"starting",epoch:0})}catch(e){}`;

type MessageHandlers = {
  chappyRoom?: { postMessage(message: unknown): void };
};

/** Waits two frames, so React has revealed the canvas and WebKit has painted
 * it before the app snapshots the room and lifts its cover. */
export function tellNativeShell(
  boot: NativeShellBoot,
  epoch: number,
  failure: NativeShellFailure = null,
): void {
  const frame = window.requestAnimationFrame?.bind(window);
  if (!frame) return post(boot, epoch, failure);
  frame(() => frame(() => post(boot, epoch, failure)));
}

function post(
  boot: NativeShellBoot,
  epoch: number,
  failure: NativeShellFailure,
): void {
  send(failure ? { boot, epoch, failure } : { boot, epoch });
}

function send(message: unknown): void {
  const handlers = (
    window as Window & { webkit?: { messageHandlers?: MessageHandlers } }
  ).webkit?.messageHandlers;
  try {
    handlers?.chappyRoom?.postMessage(message);
  } catch {
    // The app lifts its cover on a timer when no message arrives.
  }
}

/** How far the room's boot has come: its gate and the share of its assets that
 * has loaded. The app's cover draws the loading number from it
 * (`CoverNumber.swift`), on the scale `numberClimb.ts` uses here. */
export type NativeShellLoading = { loading: WorldBootWaitStage; loaded: number };

/** Posts each change until `read` has nothing left to say. The key isn't
 * `boot`, so an app from before the number ignores it. */
export function reportNativeShellLoading(
  read: () => NativeShellLoading | null,
): void {
  let sent = "";
  const step = () => {
    const now = read();
    if (!now) return;
    const loaded = Math.round(now.loaded * 50) / 50;
    const next = `${now.loading} ${loaded}`;
    if (next !== sent) {
      sent = next;
      send({ loading: now.loading, loaded });
    }
    window.requestAnimationFrame?.(step);
  };
  step();
}

const noop = () => undefined;

type HomeTravelWindow = Window & { chappyRoomHome?: () => boolean };

/** The app's Home tab, tapped while it already shows, calls
 * `window.chappyRoomHome()` to bring the room back to its first shelf
 * (`SiteBrowser.returnToTop`). It returns false when the room can't travel,
 * and the app falls back to its own history. Installed only in the app. */
export function installNativeHomeTravel(travel: () => boolean): () => void {
  if (!isNativeShell(navigator.userAgent)) return noop;
  const target = window as HomeTravelWindow;
  target.chappyRoomHome = travel;
  return () => {
    if (target.chappyRoomHome === travel) delete target.chappyRoomHome;
  };
}

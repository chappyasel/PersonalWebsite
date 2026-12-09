// The iOS app (`ios/`) shows the homepage in a WKWebView that adds
// `ChappyApp/<n>` to its user agent. The app holds a native cover over the web
// view until the room tells it the boot has settled, through the `chappyRoom`
// script message handler (`ios/Chappy/SiteWebView.swift`).

import type { WorldBootFailure } from "./worldBootMachine";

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
  const handlers = (
    window as Window & { webkit?: { messageHandlers?: MessageHandlers } }
  ).webkit?.messageHandlers;
  try {
    handlers?.chappyRoom?.postMessage(
      failure ? { boot, epoch, failure } : { boot, epoch },
    );
  } catch {
    // The app lifts its cover on a timer when no message arrives.
  }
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

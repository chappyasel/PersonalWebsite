"use client";

import { useEffect } from "react";

import { startNativeGlass } from "~/lib/ios/nativeGlass";

/** Hands the page's glass controls to the iOS app, which draws them in
 * Liquid Glass (src/lib/ios/nativeGlass.ts). Renders nothing, and does
 * nothing outside the app. */
export function NativeGlassBridge() {
  useEffect(() => startNativeGlass(), []);
  return null;
}

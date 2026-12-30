import "server-only";

import { loadPublicImage } from "./publicImage";

/**
 * The portrait as a data URI: the iOS app icon's square crop, also shown by
 * the About card and the booking pages. The room's framed stage photo is
 * `profile.jpg`, a different picture.
 */
export function loadProfilePhoto(): Promise<string> {
  return loadPublicImage("/images/about/portrait.jpg");
}

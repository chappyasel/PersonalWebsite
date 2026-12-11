// The Projects phone's approach, on the shared prop-approach controller
// (propApproachState.ts), the way the Apple mark beside it comes up. A tap
// brings the phone to the camera face up, showing Chappy, the iPhone app of
// this site; the App Store link is the button under it while it is up (the
// controller's `link`). A drag on the near phone turns it by hand through
// `phoneTurn`; a drag from the shelf still carries it.
import { createPropApproach, createPropTurn } from "./propApproachState";

export const PHONE_APP_STORE_URL = "https://apps.apple.com/us/app/id6845703706";

export const phoneApproach = createPropApproach("grab:phone:projects", {
  link: { href: PHONE_APP_STORE_URL, label: "App Store" },
});
export const phoneTurn = createPropTurn();

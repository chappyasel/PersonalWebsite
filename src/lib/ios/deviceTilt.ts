// The phone's tilt, sent by the iOS app (`ios/Chappy/DeviceTilt.swift`).
//
// The app reads the gyroscope and calls `window.__chappyTilt(x, y)` on the
// page that shows, about 60 times a second, while "Tilt to Look" is on and
// iOS's Reduce Motion is off. Both values run from -1 to 1 in the pointer's
// own space: x is positive with the phone's right edge turned away (the view
// turns right, as a mouse at the right edge turns it), y is positive with its
// top edge tipped toward the viewer (the eye rises and looks down, as a mouse
// at the top does). The app recentres on however the phone is held over a few
// seconds, so a still phone always reads near zero.
//
// When the app stops (the tab hides, the setting goes off), it sends a last
// (0, 0); a reading older than `DEVICE_TILT_STALE_MS` counts as zero too, so a
// page the app left never holds a tilt.

export type DeviceTilt = Readonly<{ x: number; y: number }>;

/** Past this the app has stopped sending: the tilt reads as rest. */
export const DEVICE_TILT_STALE_MS = 400;

type TiltWindow = Window & {
  __chappyTilt?: (x: number, y: number) => void;
};

type Listener = (tilt: DeviceTilt) => void;

const REST: DeviceTilt = Object.freeze({ x: 0, y: 0 });

export function createDeviceTiltReceiver(
  now: () => number = () => performance.now(),
) {
  let latest: DeviceTilt = REST;
  let at = -Infinity;
  let heard = false;
  const listeners = new Set<Listener>();

  const clamp = (value: number) =>
    Number.isFinite(value) ? Math.min(1, Math.max(-1, value)) : 0;

  return {
    /** What the app calls. */
    receive(x: number, y: number) {
      latest = Object.freeze({ x: clamp(x), y: clamp(y) });
      at = now();
      heard = true;
      for (const listener of listeners) listener(latest);
    },

    /** The current tilt, or rest once the app has gone quiet. */
    read(): DeviceTilt {
      return now() - at > DEVICE_TILT_STALE_MS ? REST : latest;
    },

    /** The app has sent a tilt at least once on this page. */
    heard: () => heard,

    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type DeviceTiltReceiver = ReturnType<typeof createDeviceTiltReceiver>;

export const deviceTilt = createDeviceTiltReceiver();

/** Lets the app reach `deviceTilt`. Only the app's web view sends anything,
 * so installing it in a browser costs one unused global. */
export function installDeviceTilt(
  target: TiltWindow | undefined = typeof window === "undefined"
    ? undefined
    : window,
  receiver: DeviceTiltReceiver = deviceTilt,
): void {
  if (!target || target.__chappyTilt) return;
  target.__chappyTilt = (x, y) => receiver.receive(x, y);
}

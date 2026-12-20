import { MathUtils } from "three";

// One pass per hover. Leave a beat before the shelf reacts at two seconds.
export const advanceSweep = (progress: number, seconds: number) =>
  Math.min(1, progress + seconds / 1.8);

export class GlassHover {
  amount = 0;
  sweep = 0;
  pitch = 0;
  yaw = 0;
  roll = 0;

  update(engaged: boolean, still: boolean, dt: number) {
    const target = engaged ? 1 : 0;
    this.amount = still
      ? target
      : MathUtils.damp(this.amount, target, 10, dt);
    // Hold the last pose as it fades out. Brushing the edge of the hit
    // target should not teleport a bright glint back to the amber ring.
    if (still || this.amount < 0.002) this.sweep = 0;
    else if (engaged) this.sweep = advanceSweep(this.sweep, dt);
    const phase = MathUtils.smoothstep(this.sweep, 0, 1);
    const lean = still ? 0 : this.amount;
    this.pitch = 0.1 * lean;
    this.yaw = (0.28 * phase - 0.15) * lean;
    this.roll = 0.066 * Math.sin(2 * Math.PI * phase) * lean;
  }
}

const SETTLE = "room-first-paint-settle";

const settleOf = (element: Element | null) =>
  element
    ?.getAnimations?.()
    .find(
      (animation) =>
        "animationName" in animation && animation.animationName === SETTLE,
    );

/** The first paint's shelf clears out of a blur. Hydration often lands partway
 * through and dissolves the shell over a room that is already sharp, which cut
 * the blur short in one frame. This runs the rest of it on the hydrated shelf,
 * from the same moment. */
export function continueOpeningSettle(root: ParentNode) {
  const pairs = [
    [
      ".room-first-paint-unit > .room-illustration-stage",
      "[data-illustration-selected] > .room-illustration-stage",
    ],
    [
      ".room-first-paint-unit > .room-loading-number",
      ".stacks-world-shell .room-loading-number",
    ],
  ] as const;
  const running: Animation[] = [];
  for (const [shell, hydrated] of pairs) {
    const source = [...document.querySelectorAll(shell)]
      .map(settleOf)
      .find((animation) => animation?.playState === "running");
    const effect = source?.effect as KeyframeEffect | null | undefined;
    const target = root.querySelector(hydrated);
    if (!target || !effect) continue;
    const copy = target.animate(effect.getKeyframes(), effect.getTiming());
    copy.currentTime = source!.currentTime;
    running.push(copy);
  }
  return () => running.forEach((animation) => animation.cancel());
}

const SETTLE = "room-first-paint-settle";

const settleOf = (element: Element | null) =>
  element
    ?.getAnimations?.()
    .find(
      (animation) =>
        "animationName" in animation && animation.animationName === SETTLE,
    );

/** The shell's settles as the page opened, one per pair. Its animations start
 * over whenever a return to 2D displays the shell again, so a later one is a
 * replay and never the opening. */
let opening: (Animation | undefined)[] | undefined;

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
  opening ??= pairs.map(([shell]) =>
    [...document.querySelectorAll(shell)]
      .map(settleOf)
      .find((animation) => animation?.playState === "running"),
  );
  const running: Animation[] = [];
  pairs.forEach(([, hydrated], index) => {
    const source = opening![index];
    const effect = source?.effect as KeyframeEffect | null | undefined;
    const target = root.querySelector(hydrated);
    if (!target || !effect || source?.playState !== "running") return;
    const copy = target.animate(effect.getKeyframes(), effect.getTiming());
    copy.currentTime = source.currentTime;
    running.push(copy);
  });
  return () => running.forEach((animation) => animation.cancel());
}

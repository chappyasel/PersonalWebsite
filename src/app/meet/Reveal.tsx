"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { type ReactNode, useRef } from "react";

import { cn } from "~/lib/utils";

/** A touch of overshoot, as the grid's blocks slide. */
const WIDTH = { type: "spring" as const, duration: 0.4, bounce: 0.18 };
/** Even fades, slow enough to read as one: a steep ease-out lost most of
 * its opacity in the first frames and looked like a cut. */
const FADE_IN = { duration: 0.28, ease: [0.25, 0.1, 0.25, 1] as const };
const FADE_OUT = { duration: 0.24, ease: [0.4, 0, 0.7, 1] as const };

/**
 * Inline text that comes and goes, such as "(in 10 hours)" beside a time.
 * It fades and sharpens in as it opens to its width, and on the way out
 * fades and blurs as it closes, so the text after it slides over instead
 * of jumping. Its last words stay while it leaves.
 */
export function Reveal({
  show,
  className,
  children,
}: {
  show: boolean;
  className?: string;
  children: ReactNode;
}) {
  const reducedMotion = useReducedMotion();
  const hidden = reducedMotion
    ? { opacity: 0 }
    : { opacity: 0, width: 0, filter: "blur(3px)" };
  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.span
          // Clipped to its width as it opens, by clip-path rather than
          // overflow: Safari sits a clipped inline-block on its bottom edge
          // instead of the line's baseline, so it rode high on a phone.
          className={cn(
            "inline-block whitespace-pre align-baseline [clip-path:inset(-0.5em_0)]",
            className,
          )}
          initial={hidden}
          animate={{ opacity: 1, width: "auto", filter: "blur(0px)" }}
          // On the way out the words start fading before their room closes.
          exit={{
            ...hidden,
            transition: {
              width: { ...WIDTH, delay: 0.08 },
              opacity: FADE_OUT,
              filter: FADE_OUT,
            },
          }}
          transition={{ width: WIDTH, opacity: FADE_IN, filter: FADE_IN }}
        >
          {children}
        </motion.span>
      )}
    </AnimatePresence>
  );
}

/** A block's height opening: the same small overshoot as `WIDTH`. */
const HEIGHT = { type: "spring" as const, duration: 0.42, bounce: 0.14 };

/**
 * A block that comes and goes, as `Reveal` does for a few words: it opens
 * to its height as it fades and sharpens in, and on the way out fades and
 * blurs before its room closes, so what's below slides rather than jumps.
 * Give the space above it as its own padding, inside what opens, and not
 * as a margin, which would jump. Clipped by clip-path just past its edges,
 * so a field's focus ring inside isn't cut.
 */
export function Collapse({
  show,
  className,
  children,
}: {
  show: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <AnimatePresence initial={false}>
      {show && <Opens className={className}>{children}</Opens>}
    </AnimatePresence>
  );
}

/** One of a list's blocks that come and go, under the list's own
 * AnimatePresence: Collapse's opening and closing, for each. It carries
 * `data-easing` while it moves, so the phone's card grows with it. */
export function Opens({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const reducedMotion = useReducedMotion();
  const block = useRef<HTMLDivElement>(null);
  const hidden = reducedMotion
    ? { opacity: 0 }
    : { opacity: 0, height: 0, filter: "blur(3px)" };
  return (
    <motion.div
      ref={block}
      onAnimationStart={() => block.current?.setAttribute("data-easing", "")}
      onAnimationComplete={() => block.current?.removeAttribute("data-easing")}
      className={cn("[clip-path:inset(-6px)]", className)}
      initial={hidden}
      animate={{ opacity: 1, height: "auto", filter: "blur(0px)" }}
      exit={{
        ...hidden,
        transition: {
          height: { ...HEIGHT, bounce: 0, delay: 0.06 },
          opacity: FADE_OUT,
          filter: FADE_OUT,
        },
      }}
      transition={{ height: HEIGHT, opacity: FADE_IN, filter: FADE_IN }}
    >
      {children}
    </motion.div>
  );
}

/**
 * Collapse's opening and closing for a block that stays in the page while
 * it's closed, such as a field the browser's autofill should still reach.
 * Chrome fills a field that's laid out, however small, and skips one under
 * `display: none`, `hidden`, or `inert`, so closed is no height and no
 * opacity. Closed, it's out of reach of the pointer and of a screen
 * reader; the fields inside take themselves out of the tab order.
 *
 * At rest it carries no filter, only while it moves. A blur left on it
 * inside the booking sheet is the likeliest reason Safari drew the sheet's
 * glass out of place.
 */
export function Stowed({
  show,
  className,
  children,
}: {
  show: boolean;
  className?: string;
  children: ReactNode;
}) {
  const reducedMotion = useReducedMotion();
  const still = { duration: 0 };
  return (
    <motion.div
      aria-hidden={!show || undefined}
      className={cn(
        "[clip-path:inset(-6px)]",
        !show && "pointer-events-none",
        className,
      )}
      initial={false}
      animate={
        show
          ? {
              opacity: 1,
              height: "auto",
              filter: "blur(0px)",
              transitionEnd: { filter: "none" },
            }
          : {
              opacity: 0,
              height: 0,
              filter: "blur(3px)",
              transitionEnd: { filter: "none" },
            }
      }
      transition={
        reducedMotion
          ? still
          : show
            ? { height: HEIGHT, opacity: FADE_IN, filter: FADE_IN }
            : {
                height: { ...HEIGHT, bounce: 0, delay: 0.06 },
                opacity: FADE_OUT,
                filter: FADE_OUT,
              }
      }
    >
      {children}
    </motion.div>
  );
}

/** The Best badge, which pops in with a slight spring and shrinks away. */
export function Pop({
  show,
  className,
  children,
}: {
  show: boolean;
  className?: string;
  children: ReactNode;
}) {
  const reducedMotion = useReducedMotion();
  const hidden = reducedMotion
    ? { opacity: 0 }
    : { opacity: 0, scale: 0.6, filter: "blur(2px)" };
  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.span
          className={className}
          initial={hidden}
          // No filter once it's in.
          animate={{
            opacity: 1,
            scale: 1,
            filter: "blur(0px)",
            transitionEnd: { filter: "none" },
          }}
          exit={hidden}
          transition={{
            scale: { type: "spring", duration: 0.3, bounce: 0.3 },
            opacity: FADE_IN,
            filter: FADE_IN,
          }}
        >
          {children}
        </motion.span>
      )}
    </AnimatePresence>
  );
}

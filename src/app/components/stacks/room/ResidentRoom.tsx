"use client";

import { worldBoot } from "../boot/worldBootSession";
import { sceneHash } from "../data";
import { useStacks } from "../store";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

import { roomResidency } from "./roomResidency";

/** Keeps the server's document on screen until the room attaches, without
 * hydrating it. React leaves the children of an element with
 * `dangerouslySetInnerHTML` alone, and the first layout effect removes them, so
 * hydrating a few thousand elements here would only delay the boot. A client
 * navigation has no server markup and renders this empty. */
function ServerDocument({ children }: { children: ReactNode }) {
  if (typeof window === "undefined")
    return <div className="contents">{children}</div>;
  return (
    <div
      className="contents"
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: "" }}
    />
  );
}

/** The route leases the shared room. Its server-rendered illustrated document stays
 * crawlable; hydration hands presentation to the persistent layout host. */
export function ResidentRoom({
  children,
  fallback,
}: {
  children: ReactNode;
  fallback: ReactNode;
}) {
  const [attached, setAttached] = useState(false);
  const content = useRef(children);
  content.current = children;
  const owner = useRef(Symbol("homepage room"));
  useLayoutEffect(() => {
    const token = owner.current;
    roomResidency.enter(token, content.current);
    setAttached(true);
    return () => {
      const state = useStacks.getState();
      const hash = sceneHash(state.activeUnit, state.golfStop);
      const scope = worldBoot.scope();
      roomResidency.leave(token, worldBoot.getView().revealed, hash, () =>
        scope.send({ type: "exit" }),
      );
    };
  }, []);
  useLayoutEffect(() => {
    roomResidency.update(owner.current, children);
  }, [children]);
  return attached ? null : <ServerDocument>{fallback}</ServerDocument>;
}

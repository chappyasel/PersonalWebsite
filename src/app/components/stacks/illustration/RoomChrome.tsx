import ChromeLayer, { ChromeSceneControls } from "../dom/ChromeLayer";
import { ChromeSearchButton } from "../dom/ChromeSearchButton";
import { RoomHomeButton, roomHomeClassName } from "../dom/RoomHomeButton";
import { useSceneControlTooltipAlign } from "../dom/useSceneControlTooltipAlign";

import { useTapFirstCapability } from "~/lib/useTapFirstCapability";

import { ThemeToggle } from "~/components/ui/theme-toggle";

/** Reading and theme selection remain available before scene controls can work. */
export function RoomChrome({
  illustrated,
  live,
  keepControls = false,
  children,
}: {
  illustrated: boolean;
  live: boolean;
  /** Manual 2D keeps help, Field Notes, and diagnostics reachable. */
  keepControls?: boolean;
  children?: React.ReactNode;
}) {
  const tapFirst = useTapFirstCapability();
  const tooltipAlign = useSceneControlTooltipAlign();
  const sceneControlsVisible = !illustrated || live || keepControls;
  return (
    <>
      <div
        data-room-scene-chrome=""
        className={sceneControlsVisible ? "contents" : "hidden"}
        hidden={!sceneControlsVisible}
        inert={!sceneControlsVisible}
        aria-hidden={!sceneControlsVisible}
      >
        <ChromeLayer />
      </div>
      {!sceneControlsVisible && (
        <div className="room-illustrated-chrome contents">
          <div
            data-tap-first={tapFirst || undefined}
            className="stacks-wordmark pointer-events-none absolute z-20"
          >
            <div className="pointer-events-auto grid grid-cols-[auto_auto] items-center gap-x-0.5">
              <RoomHomeButton className={roomHomeClassName} />
              {/* The iOS app has a Search tab (`data-app-chrome`). */}
              <span data-app-chrome="" className="contents">
                <ChromeSearchButton />
              </span>
            </div>
          </div>
        </div>
      )}
      {children}
      <div
        data-room-scene-chrome=""
        className={sceneControlsVisible ? "contents" : "hidden"}
        hidden={!sceneControlsVisible}
        inert={!sceneControlsVisible}
        aria-hidden={!sceneControlsVisible}
      >
        <ChromeSceneControls />
      </div>
      {!sceneControlsVisible && (
        <div className="room-illustrated-chrome contents">
          <div
            data-tap-first={tapFirst || undefined}
            data-app-chrome=""
            className="stacks-theme-toggle pointer-events-auto absolute z-30"
          >
            <ThemeToggle
              tooltipAlign={tooltipAlign}
              className="stacks-on-background-text stacks-mobile-secondary-chrome !rounded-full hover:!bg-foreground/[0.09] active:!bg-foreground/[0.14]"
            />
          </div>
        </div>
      )}
    </>
  );
}

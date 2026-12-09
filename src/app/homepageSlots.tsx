import { type ComponentProps } from "react";

import AboutMe, { AboutIntro } from "./components/About";
import BlogPosts from "./components/BlogPosts";
import BookNotes from "./components/BookNotes";
import ContactButtons from "./components/ContactButtons";
import PersonalSystems from "./components/PersonalSystems";
import Projects from "./components/Projects";
import Quotes from "./components/Quotes";
import Talks from "./components/Talks";
import Weightlifting from "./components/Weightlifting";
import { type StacksSlots } from "./components/stacks/data";

type BookNotesProps = ComponentProps<typeof BookNotes>;
type WeightliftingProps = ComponentProps<typeof Weightlifting>;

/** The site sections each room unit shows, for the room (`RoomHomePage`) and
 * the iOS app's native card (`app/card`). */
export function homepageSlots({
  bookCovers,
  bookStats,
  activity,
  liftingPlacard,
  github,
}: {
  bookCovers: BookNotesProps["books"];
  bookStats: BookNotesProps["stats"];
  activity: WeightliftingProps["activity"];
  liftingPlacard: WeightliftingProps["data"];
  github: ComponentProps<typeof Projects>["github"];
}): StacksSlots {
  return {
    about: <AboutMe />,
    aboutIntro: <AboutIntro />,
    contact: <ContactButtons />,
    books: <BookNotes books={bookCovers} stats={bookStats} />,
    training: <Weightlifting activity={activity} data={liftingPlacard} />,
    systems: <PersonalSystems />,
    talks: <Talks />,
    blog: <BlogPosts />,
    projects: <Projects github={github} />,
    quotes: <Quotes />,
  };
}

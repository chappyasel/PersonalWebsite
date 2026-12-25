import { z } from "zod";

/**
 * A Booking link's page as Daybreak's `GET /book/<slug>` answers it: the
 * link's words, the host's Home time zone, the Days a booking can fall on,
 * each Day's open stretches in milliseconds since epoch, and the starts
 * Daybreak thinks suit the host best at the link's default length.
 */
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const span = z.object({ start: z.number(), end: z.number() });

export const bookingPageSchema = z.object({
  link: z.object({
    slug: z.string(),
    title: z.string(),
    host: z.string(),
    lengths: z.array(z.number().positive()).min(1),
    defaultLength: z.number().positive(),
    call: z.object({
      kind: z.enum(["meet", "link", "place"]),
      location: z.string().optional(),
    }),
  }),
  timeZone: z.string().min(1),
  firstDay: day,
  lastDay: day,
  days: z.array(z.object({ day, open: z.array(span) })),
  suggested: z.array(z.number()),
});

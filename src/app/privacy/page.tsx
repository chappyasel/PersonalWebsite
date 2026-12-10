import { type Metadata } from "next";

// The privacy policy for the site and the Chappy iOS app. App Store Connect
// and the app's Settings link here. ios/Chappy/PrivacyInfo.xcprivacy declares
// the same data to App Review, so change both together.

export const metadata: Metadata = {
  title: "Chappy's Privacy Policy",
  description:
    "What chappyasel.com and the Chappy iPhone app collect, and what they don't.",
  alternates: { canonical: "https://www.chappyasel.com/privacy" },
};

const UPDATED = "December 10, 2026";
const EMAIL = "chappyasel@gmail.com";

export default function PrivacyPage() {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-8 px-6 py-16 font-serif text-foreground sm:py-24">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold">Chappy&apos;s Privacy Policy</h1>
        <p className="text-sm text-muted-foreground">Updated {UPDATED}</p>
      </header>

      <Section>
        <p>
          This covers chappyasel.com, its subdomains (books, manual, routine and
          weightlifting), and Chappy, the iPhone app that shows the same site.
          There are no visitor accounts, no ads, and I don&apos;t sell or share
          anything about you with advertisers or data brokers.
        </p>
      </Section>

      <Section title="Analytics">
        <p>
          The site and the app count visits with PostHog: which sections you
          open, which search results you pick, and which links you follow. What
          you type into search goes to the site&apos;s server to find results,
          and never to PostHog. Each browser or app install gets a random ID so
          repeat visits count once. PostHog estimates a rough location, such as
          a city, from your IP address. The site removes query strings from the
          addresses it reports, and it records no sessions, keystrokes or screen
          recordings.
        </p>
      </Section>

      <Section title="Error reports">
        <p>
          When a page fails, the site sends the error and the page&apos;s
          address to PostHog so I can fix it.
        </p>
      </Section>

      <Section title="Booking a meeting">
        <p>
          If you book a time at /meet, you give your name and email, and
          optionally a phone number, LinkedIn profile, a note and guests. I use
          them to put the meeting on my calendar and send the invite. Cloudflare
          Turnstile checks that a person is booking.
        </p>
      </Section>

      <Section title="Hosting">
        <p>
          Vercel hosts the site and keeps standard request logs, such as IP
          address and browser, for a short time.
        </p>
      </Section>

      <Section title="How long I keep it">
        <p>
          PostHog keeps analytics and error reports until they age out of its
          retention period, and I delete them sooner when asked. Booking details
          stay with the meeting on my calendar until I delete the event.
        </p>
      </Section>

      <Section title="The iPhone app">
        <p>
          The Share Analytics switch in the app&apos;s Settings turns analytics
          off: the app and the pages it shows then send no analytics events or
          error reports.
          Your theme, font and Tilt to Look settings stay on your phone. Tilt to
          Look reads the motion sensor on the phone and never sends it anywhere.
          The widgets and Spotlight results use the site&apos;s public pages.
          Links to other sites open in Safari, under those sites&apos; own
          policies.
        </p>
      </Section>

      <Section title="Children">
        <p>
          The site and the app aren&apos;t meant for children under 13, and I
          don&apos;t knowingly collect anything from them.
        </p>
      </Section>

      <Section title="Questions or deletion">
        <p>
          Email{" "}
          <a className="underline underline-offset-2" href={`mailto:${EMAIL}`}>
            {EMAIL}
          </a>{" "}
          to ask what I hold about you or to have it deleted. When this policy
          changes, the date at the top changes with it.
        </p>
      </Section>
    </main>
  );
}

function Section({
  title,
  children,
}: {
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2 leading-relaxed">
      {title ? <h2 className="text-lg font-semibold">{title}</h2> : null}
      {children}
    </section>
  );
}

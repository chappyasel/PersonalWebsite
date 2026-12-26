# Stacks scene sound pack

These locally hosted Ogg/Opus files are edited from the recordings and licenses
listed below. Mixkit recordings may be used in commercial and non-commercial
projects under the [Mixkit Sound Effects Free License](https://mixkit.co/license/).
The source files are incorporated here as part of the Stacks web experience,
not redistributed as a standalone sound library.

## Sources

| Local file                                                                       | Source                                                                                                                                                                                |        Source ID |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------: |
| `wind-meadow-a.ogg`                                                              | [Wind blowing ambience](https://mixkit.co/free-sound-effects/wind/)                                                                                                                   |             2658 |
| `wind-meadow-b.ogg`                                                              | [Wind in the top of the mountain](https://mixkit.co/free-sound-effects/wind/)                                                                                                         |             1267 |
| `spring-birds-meadow.ogg`                                                        | [Spring Birds Loop with Low-Cut (New Jersey)](https://freesound.org/people/hargissssound/sounds/345852/) by hargissssound ([CC0](https://creativecommons.org/publicdomain/zero/1.0/)) | Freesound 345852 |
| `coordination-boom.ogg`                                                          | [BASS_BOOM_002.wav](https://freesound.org/people/JoelAudio/sounds/86264/) by JoelAudio ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/))                                    |  Freesound 86264 |
| `golf-strike.ogg`, `golf-strike-b.ogg`, `golf-strike-c.ogg`, `golf-strike-d.ogg` | [Golf.wav](https://freesound.org/people/CGEffex/sounds/98334/) by CGEffex ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/))                                                 |  Freesound 98334 |
| `golf-turf.ogg`                                                                  | [Golf ball bouncing](https://mixkit.co/free-sound-effects/golf/) (single first impact only)                                                                                           |             2075 |
| `golf-cup.ogg`                                                                   | [Golf putting](https://freesound.org/people/inbeeld/sounds/21878/) by inbeeld ([CC0](https://creativecommons.org/publicdomain/zero/1.0/))                                             |  Freesound 21878 |
| `golf-win.ogg`                                                                   | [woo.wav](https://freesound.org/people/Reitanna/sounds/215341/) by Reitanna ([CC0](https://creativecommons.org/publicdomain/zero/1.0/))                                               | Freesound 215341 |
| `flagstick.ogg`                                                                  | [Golf metal shot](https://mixkit.co/free-sound-effects/golf/)                                                                                                                         |             2123 |

The turf effect contains only the first restrained impact from its source. The
cup effect contains one scoring transient, with the repeated bounce sequence
removed. The spring-bird recording replaces the former city bed and randomized
bird one-shots; it is normalized as a continuous 42-second loop with a circular
three-second crossfade, while the two wind loops remain tied to only the
strongest grass gusts. The woo
is peak-limited in the asset and played quietly through the scene limiter.
One-shots are trimmed,
normalized, high-pass filtered, and encoded at 48–56 kbps mono. The Coordination
boom is a mono Opus adaptation of Freesound's high-quality MP3 preview. The four
6-iron strikes are separate edits of the supplied Freesound recording. Both CC-BY
sources are credited above and in `/audio/LICENSES.json`. This base pack is about
390 KB.

## Object and interface sounds (`fx/`)

The files in `fx/` were generated with ElevenLabs Sound Effects on 2026-12-26,
then trimmed, high-pass filtered, loudness-matched and encoded to mono Ogg/Opus.
Because they are loudness-matched, the mix lives in one place:
`src/app/components/stacks/audio/roomSounds.ts` holds each sound's level, the
material of each prop, and which files are fetched ahead. A `-b` file is a second
take of the same sound. `roomSounds.test.ts` fails when a file and the catalogue
disagree. To replace a sound, keep its name and match the loudness of its
neighbors.

`fx/` is about 940 KB, and with the base pack must stay below the homepage's
1.5 MB audio budget. The browser downloads no audio until the first pointer or
keyboard gesture unlocks Web Audio. The base pack comes first, then the common
effects, and the rest when they first play.

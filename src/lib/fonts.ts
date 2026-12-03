import "@fontsource/bangers/latin-400.css";
import "@fontsource/caveat/latin-400.css";
import "@fontsource/caveat/latin-700.css";
import "@fontsource/comic-neue/latin-400.css";
import "@fontsource/comic-neue/latin-700.css";
import "@fontsource/creepster/latin-400.css";
import "@fontsource/gloria-hallelujah/latin-400.css";
import "@fontsource/kalam/latin-400.css";
import "@fontsource/kalam/latin-700.css";
import "@fontsource/luckiest-guy/latin-400.css";
import "@fontsource/nosifer/latin-400.css";
import "@fontsource/orbitron/latin-400.css";
import "@fontsource/orbitron/latin-700.css";
import "@fontsource/pacifico/latin-400.css";
import "@fontsource/patrick-hand/latin-400.css";
import "@fontsource/permanent-marker/latin-400.css";
import "@fontsource/schoolbell/latin-400.css";
import "@fontsource/shadows-into-light/latin-400.css";
import "@fontsource/space-grotesk/latin-400.css";
import "@fontsource/space-grotesk/latin-700.css";
import "@fontsource/special-elite/latin-400.css";

export interface FontDef { label: string; family: string; weight: number }

/** One font per mood. The key is what the emotion guesser returns. */
export const FONTS: Record<string, FontDef> = {
  neutral: { label: "Neutral — Comic Neue", family: "Comic Neue", weight: 700 },
  angry: { label: "Angry / Shout — Bangers", family: "Bangers", weight: 400 },
  excited: { label: "Excited — Luckiest Guy", family: "Luckiest Guy", weight: 400 },
  happy: { label: "Happy — Kalam", family: "Kalam", weight: 700 },
  calm: { label: "Calm — Patrick Hand", family: "Patrick Hand", weight: 400 },
  sad: { label: "Sad / Whisper — Caveat", family: "Caveat", weight: 700 },
  scared: { label: "Scared / Spooky — Creepster", family: "Creepster", weight: 400 },
  love: { label: "Love / Romantic — Pacifico", family: "Pacifico", weight: 400 },
  sarcastic: { label: "Sarcastic / Silly — Gloria Hallelujah", family: "Gloria Hallelujah", weight: 400 },
  determined: { label: "Determined / Bold — Permanent Marker", family: "Permanent Marker", weight: 400 },
  robotic: { label: "Robotic / Tech — Orbitron", family: "Orbitron", weight: 700 },
  serious: { label: "Serious / Narration — Special Elite", family: "Special Elite", weight: 400 },
  dreamy: { label: "Dreamy / Thought — Shadows Into Light", family: "Shadows Into Light", weight: 400 },
  shy: { label: "Shy / Nervous — Schoolbell", family: "Schoolbell", weight: 400 },
  horror: { label: "Horror / Scream — Nosifer", family: "Nosifer", weight: 400 },
};

/** Canvas can only draw a font that is already loaded, so load them all up front. */
export async function ensureFonts(): Promise<void> {
  await Promise.all(
    Object.values(FONTS).flatMap((f) => [
      document.fonts.load(`${f.weight} 20px "${f.family}"`),
      document.fonts.load(`700 20px "${f.family}"`),
    ]),
  );
  await document.fonts.ready;
}

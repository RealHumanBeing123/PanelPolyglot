// Picks a font "mood" from punctuation, wording and how large the original lettering was.
export function guessEmotion(original: string, english: string, relSize = 1): string {
  const t = `${original} ${english}`;
  const letters = english.replace(/[^A-Za-z]/g, "");
  const shouting = letters.length > 3 && english === english.toUpperCase();
  if (/[♥❤♡💕]|\blove\b|darling|sweetheart/i.test(t)) return "love";
  if (/\b(ha){2,}\b|hehe|lol|tee-?hee|giggle/i.test(english)) return "sarcastic";
  if (/(\bdie\b|\bkill\b|blood|curse|\bscream|monster|ghost|demon|\bdeath\b|\bdead\b)/i.test(english) && /[!！]/.test(t)) return "horror";
  if (/[!！]\s*[?？]|[?？]\s*[!！]/.test(t)) return "scared";
  if (/[!！]{2,}/.test(t) || shouting || relSize > 1.6) return "angry";
  if (/\b(sorry|please|um+|uh+|well\.\.\.|i-i)\b/i.test(english) && /(\.\.\.|…)/.test(t)) return "shy";
  if (/[!！]/.test(t)) return "excited";
  if (/(\.\.\.|…|・・・)/.test(t)) return "sad";
  if (/^\(.*\)$/.test(english.trim())) return "dreamy";
  return "neutral";
}

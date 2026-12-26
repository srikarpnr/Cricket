// The last line of defence against invented stats: every number an AI writes must already
// appear in the data we gave it. Spelled-out numbers ("third", "fifty") count as numbers too.
const WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, dozen: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  hundred: 100, century: 100, thousand: 1000,
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
};
const DIGITS = /\d+(?:\.\d+)?/g;
const WORD_RE = new RegExp(`\\b(${Object.keys(WORDS).join('|')})\\b`, 'gi');

const normalise = (n) => String(Number(n));

function numbersInText(text) {
  const digits = String(text).match(DIGITS) ?? [];
  const words = (String(text).match(WORD_RE) ?? []).map((w) => WORDS[w.toLowerCase()]);
  return [...digits, ...words].map(normalise);
}

function collect(value, into) {
  if (value === null || value === undefined) return;
  if (typeof value === 'number') {
    into.add(normalise(value));
    return;
  }
  if (typeof value === 'string') {
    // Decimals stay whole: "9.3" overs must not ground a stray 3. Over and ball numbers are
    // passed as their own fields when a caller wants them usable.
    for (const n of value.match(DIGITS) ?? []) into.add(normalise(n));
    return;
  }
  if (Array.isArray(value)) value.forEach((v) => collect(v, into));
  else if (typeof value === 'object') Object.values(value).forEach((v) => collect(v, into));
}

export function ungroundedNumbers(text, ...sources) {
  const allowed = new Set();
  for (const source of sources) collect(source, allowed);
  return numbersInText(text).filter((n) => !allowed.has(n));
}

/**
 * Words that say nothing about what a topic is: grammar, and the phrasing people
 * wrap a research request in ("find the best way to reduce ...").
 */
const STOPWORDS = new Set(
  `a about above after again against all also am an and any are aren as at be because been before
  being below between both but by can could did do does doing down during each either else even
  ever every few for from further get gets had has have having he her here hers him his how i if in
  into is isn it its itself just let many may me might more most much must my need needs neither no
  nor not now of off on once one only onto or other our ours out over own per please same she should
  so some such than that the their theirs them then there these they this those through to too under
  until up upon us use used using versus very via vs was we were what when where whether which while
  who whom whose why will with within without would you your yours
  best better compare comparison explain explore find good guide help idea ideas investigate
  know learn look looking make overview question questions recommend recommendation recommendations
  research researching study tell think understand want way ways work works
  choose cut decide decrease improve increase lower pick reduce start
  choice choices choosing deciding decision option options picking select selecting selection`
    .split(/\s+/)
    .filter(Boolean),
);

/** Longer queries are cut here; it is far more than any research question needs. */
const MAX_TERMS = 24;

/** Distinct lowercase words, split the way FTS5's unicode61 tokenizer splits them. */
export function words(text: string): string[] {
  const all = text.toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u);
  return [...new Set(all.filter(Boolean))];
}

/** Left over from "A/B", "e.g." and the like. */
const isLetter = (word: string) => /^\p{Script=Latin}$/u.test(word);

/** The words of a query that carry meaning; all of them if none do. */
export function searchTerms(query: string): string[] {
  const all = words(query);
  const meaningful = all.filter((word) => !STOPWORDS.has(word) && !isLetter(word));
  return (meaningful.length > 0 ? meaningful : all).slice(0, MAX_TERMS);
}

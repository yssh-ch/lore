import { describe, expect, it } from 'vitest';
import { DARK, LIGHT, type Palette, STYLE } from '../../src/web/style.js';

/** WCAG 2 relative luminance and contrast. */
function luminance(hex: string): number {
  const channel = (at: number) => {
    const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: string, b: string): number {
  const [light = 0, dark = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

type Color = keyof Palette;
const PAGE: Color[] = ['bg', 'surface', 'sunken'];

/** Text and what it is written on. AA needs 4.5. */
const TEXT: [Color, Color[]][] = [
  ['text', PAGE],
  ['muted', PAGE],
  ['accent', PAGE],
  ['accentStrong', PAGE],
  ['green', PAGE],
  ['amber', PAGE],
  ['gray', PAGE],
  ['red', PAGE],
  ['onAccent', ['accent', 'accentStrong']],
];

/** Outlines of controls, and the focus ring. AA needs 3. */
const OUTLINES: [Color, Color[]][] = [
  ['control', ['bg', 'surface']],
  ['accent', PAGE],
];

describe.each([
  ['light', LIGHT],
  ['dark', DARK],
])('the %s theme', (_, palette) => {
  const pairs = (list: [Color, Color[]][]) =>
    list.flatMap(([front, backs]) => backs.map((back) => [front, back] as const));

  it.each(pairs(TEXT))('%s text can be read on %s', (front, back) => {
    expect(contrast(palette[front], palette[back])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(pairs(OUTLINES))('%s outlines can be seen on %s', (front, back) => {
    expect(contrast(palette[front], palette[back])).toBeGreaterThanOrEqual(3);
  });
});

describe('the style', () => {
  it('measures contrast right', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });

  it('uses no color that is not a token, so that all of them are checked', () => {
    const rules = STYLE.replace(/^ *--[a-z-]+: #[0-9a-f]{6};$/gm, '');
    expect(rules).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    const named = [...rules.matchAll(/\b(?:rgb|hsl|oklch|color)\([^)]*\)/g)].map(([text]) => text);
    expect(named).toEqual(['rgb(0 0 0 / 35%)']); // what is behind the open menu
  });

  it('defines every token it uses, in both themes', () => {
    const used = new Set([...STYLE.matchAll(/var\(--([a-z-]+)\)/g)].map((match) => match[1]));
    const defined = [...STYLE.matchAll(/^ *--([a-z-]+):/gm)].map((match) => match[1]);
    for (const name of used) expect(defined).toContain(name);
    const colors = Object.keys(LIGHT).length;
    expect(defined.length).toBe(2 * colors + 3); // and three fonts
    expect(Object.keys(DARK)).toEqual(Object.keys(LIGHT));
  });

  it('follows the system theme, and moves nothing for those who ask for that', () => {
    expect(STYLE).toContain('@media (prefers-color-scheme: dark)');
    const still = STYLE.replace(
      /@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}/,
      '',
    );
    expect(still).not.toMatch(/transition|animation/);
  });

  it('shows where the focus is', () => {
    expect(STYLE).toMatch(/:focus-visible \{ outline: 2px solid var\(--accent\)/);
    expect(STYLE.match(/outline: none/g)).toHaveLength(1); // the content, which is only skipped to
  });

  it('loads nothing from anywhere', () => {
    expect(STYLE).not.toMatch(/url\(|@import|@font-face|https?:/);
  });

  it('is balanced', () => {
    expect(STYLE.split('{').length).toBe(STYLE.split('}').length);
  });
});

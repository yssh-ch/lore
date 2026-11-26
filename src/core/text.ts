/** "@user-a", or "no one" for a missing owner. */
export const at = (handle: string) => (handle ? `@${handle}` : 'no one');

export function plural(count: number, noun: string, ending = 's'): string {
  return `${count} ${noun}${count === 1 ? '' : ending}`;
}

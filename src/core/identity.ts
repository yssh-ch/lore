import type { Member } from '../schemas/config.js';
import { LoreError } from '../schemas/errors.js';
import { gitConfigValue } from '../store/git.js';
import { setting, type Workspace } from '../store/workspace.js';
import { at } from './text.js';

/**
 * Who is calling: LORE_USER, else git's user.name (then user.email) matched
 * against the members list. Cooperative, not a security boundary (spec 6.1).
 */
export function currentMember(ws: Workspace): Member {
  const { members } = ws.config;
  const known = members.map(({ handle }) => handle).join(', ') || 'none yet';

  const requested = setting(ws.env.LORE_USER)?.replace(/^@/, '');
  if (requested) {
    const member = members.find(({ handle }) => same(handle, requested));
    if (member) return member;
    throw new LoreError(
      'INVALID_INPUT',
      `LORE_USER is "${requested}", which is not a member in lore.config.yaml (members: ${known}).`,
    );
  }

  const name = gitConfigValue(ws.root, ws.env, 'user.name');
  const byName =
    name && members.find((member) => same(member.name, name) || same(member.handle, name));
  if (byName) return byName;

  const email = gitConfigValue(ws.root, ws.env, 'user.email');
  const byEmail = email && members.find((member) => member.email && same(member.email, email));
  if (byEmail) return byEmail;

  throw new LoreError(
    'INVALID_INPUT',
    `Lore does not know who you are. Set LORE_USER to your handle, or add yourself to members in lore.config.yaml (members: ${known}).`,
  );
}

export interface WhoAmIResult {
  message: string;
  handle: string;
  name: string;
  email: string | null;
}

export function whoAmI(ws: Workspace): WhoAmIResult {
  const { handle, name, email } = currentMember(ws);
  return { message: `You are ${at(handle)} (${name}).`, handle, name, email: email ?? null };
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

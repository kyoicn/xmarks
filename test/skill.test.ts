import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const skill = new URL('../skills/xmarks/SKILL.md', import.meta.url);

describe('skill file', () => {
  it('SKILL.md has the frontmatter npx-skills requires (name + description)', () => {
    const fm = readFileSync(skill, 'utf8').match(/^---\n([\s\S]*?)\n---/);
    expect(fm).not.toBeNull();
    expect(fm![1]).toMatch(/^name:\s*\S+/m);
    expect(fm![1]).toMatch(/^description:\s*\S+/m);
  });
});

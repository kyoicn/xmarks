import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const canonical = new URL('../skills/xmarks/SKILL.md', import.meta.url);
const claudeCopy = new URL('../.claude/skills/xmarks/SKILL.md', import.meta.url);

describe('skill files', () => {
  it('canonical skills/ and .claude/skills/ copies stay identical', () => {
    // skills/xmarks is the source; .claude/skills/xmarks lets Claude Code
    // auto-load it when a session opens in the repo. Keep them in sync.
    expect(readFileSync(claudeCopy, 'utf8')).toBe(readFileSync(canonical, 'utf8'));
  });

  it('SKILL.md has the frontmatter npx-skills requires (name + description)', () => {
    const fm = readFileSync(canonical, 'utf8').match(/^---\n([\s\S]*?)\n---/);
    expect(fm).not.toBeNull();
    expect(fm![1]).toMatch(/^name:\s*\S+/m);
    expect(fm![1]).toMatch(/^description:\s*\S+/m);
  });
});

// #11953: the global reset zeroes list padding, and a list marker sits outside
// its item. A list in a WM Analyst answer therefore needs its own inline-start
// padding, or the marker falls out of the bubble and the scroll container
// clips it.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(resolve(root, 'src/styles/main.css'), 'utf-8');

function declarationsOf(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rule = css.match(new RegExp(`(?:^|\\n|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`));
  assert.ok(rule, `${selector} rule exists`);
  return rule[1];
}

describe('lists in a WM Analyst answer', () => {
  it('the reset that makes list padding necessary is still in place', () => {
    assert.match(declarationsOf('*'), /padding:\s*0\s*;/);
  });

  for (const list of ['ul', 'ol']) {
    it(`${list} leaves room for its markers inside the bubble`, () => {
      const declarations = declarationsOf(`.chat-msg-body ${list}`);
      const padding = declarations.match(/padding-(?:left|inline-start):\s*([\d.]+)(px|em)\s*;/);
      assert.ok(padding, `.chat-msg-body ${list} sets a left or inline-start padding`);
      assert.ok(Number(padding[1]) > 0, `.chat-msg-body ${list} padding must not be zero`);
      assert.doesNotMatch(declarations, /list-style(?:-type)?:\s*none/);
    });
  }

  it('ol padding fits a two-digit marker at any panel text scale', () => {
    // "10." is about 1.8em wide in the system UI fonts; a px value would stop
    // fitting once the panel text scale grows.
    const padding = declarationsOf('.chat-msg-body ol').match(/padding-(?:left|inline-start):\s*([\d.]+)em\s*;/);
    assert.ok(padding, '.chat-msg-body ol padding is in em');
    assert.ok(Number(padding[1]) >= 2, `ol padding ${padding[1]}em must be at least 2em`);
  });
});

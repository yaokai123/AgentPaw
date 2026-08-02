import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import type { Message } from '../src/types';
import { resolveOpenItemStates, selectCurrentOpenItem } from '../src/core/task-state-resolver';

describe('task state resolver', () => {
  test('keeps an item active when later completion text is unrelated', () => {
    const messages: Message[] = [
      { role: 'user', content: 'NEXT verify tenant isolation before release.' },
      { role: 'assistant', content: 'Documentation build completed successfully.' },
    ];
    const items = resolveOpenItemStates(messages);
    assert.equal(items.length, 1);
    assert.equal(items[0].status, 'active');
    assert.equal(selectCurrentOpenItem(items)?.id, items[0].id);
  });

  test('marks a linked item completed and retains terminal evidence', () => {
    const messages: Message[] = [
      { role: 'user', content: 'NEXT run tenant isolation tests before release.' },
      { role: 'assistant', content: 'Tenant isolation tests completed and passed.' },
    ];
    const items = resolveOpenItemStates(messages);
    assert.equal(items[0].status, 'completed');
    assert.match(items[0].terminalEvidence || '', /completed and passed/);
    assert.equal(selectCurrentOpenItem(items), null);
  });

  test('marks an old item replaced and selects the new active item', () => {
    const messages: Message[] = [
      { role: 'user', content: 'NEXT run the legacy auth test suite.' },
      { role: 'assistant', content: 'Investigation found the legacy suite is not tenant-aware.' },
      { role: 'user', content: 'Replace the legacy auth test plan; NEXT run the tenant isolation suite instead.' },
      { role: 'assistant', content: 'The replacement suite is prepared but still pending.' },
    ];
    const items = resolveOpenItemStates(messages);
    assert.equal(items.length, 3);
    assert.equal(items[0].status, 'replaced');
    assert.ok(items[0].replacedById);
    const current = selectCurrentOpenItem(items);
    assert.ok(current);
    assert.match(current!.value, /pending/i);
  });
});

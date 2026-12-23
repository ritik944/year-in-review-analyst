import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatToMarkdown, isChat } from '../../public/js/connectors/whatsapp.js';
import { ingestSource } from '../../src/ingest.js';

const android = [
  '13/03/2026, 09:00 - Messages and calls are end-to-end encrypted. No one outside of this chat can read them.',
  '13/03/2026, 09:01 - Ana created group "Trip: June"',
  '13/03/2026, 09:05 - Ana: we ship on 2026-04-01',
  'second line of the same message',
  '13/03/2026, 09:06 - Ben: <Media omitted>',
  '14/03/2026, 18:30 - Ben: I added the tests',
  '14/03/2026, 18:31 - Ben changed the subject to "plan: B"',
].join('\n');

test('Android, 24h, day first: days, multi-line messages, no system or media lines', () => {
  const chat = chatToMarkdown(android);
  assert.equal(chat.days, 2);
  assert.equal(chat.messages, 2);
  assert.match(
    chat.text,
    /## 2026-03-13\nAna: we ship on 2026-04-01\nsecond line of the same message\n\n## 2026-03-14\nBen: I added the tests/,
  );
  assert.doesNotMatch(chat.text, /encrypted|created group|Media|subject/);
  const items = ingestSource({ id: 'S1', name: 'chat.txt', text: chat.text });
  assert.deepEqual(
    items.map((i) => i.date),
    ['2026-03-13', '2026-03-14'],
  );
});

test('iPhone, 12h, month first, direction marks', () => {
  const text = [
    '\ufeff[3/13/26, 9:00:12\u202fPM] Family: \u200eMessages and calls are end-to-end encrypted.',
    '\u200e[3/13/26, 9:01:00\u202fPM] Ana: \u200eimage omitted',
    '[3/13/26, 9:02:00\u202fPM] Ana: \u200ehello there',
    '[3/14/26, 10:00:00\u202fAM] Ana: \u200eAna added Ben',
    '[3/14/26, 10:01:00\u202fAM] Ben: thanks',
  ].join('\r\n');
  const chat = chatToMarkdown(text);
  assert.equal(chat.messages, 2);
  assert.match(chat.text, /## 2026-03-13\nAna: hello there\n\n## 2026-03-14\nBen: thanks/);
});

test('an ambiguous order is not guessed until the user answers', () => {
  const text = '03/04/2026, 09:05 - Ana: hi\n05/04/2026, 09:06 - Ben: yo';
  assert.equal(isChat(text), true);
  assert.equal(chatToMarkdown(text), null);
  assert.match(chatToMarkdown(text, 'dmy').text, /## 2026-04-03\nAna: hi/);
  assert.match(chatToMarkdown(text, 'mdy').text, /## 2026-03-04\nAna: hi/);
});

test('ordinary text is not a chat', () => {
  assert.equal(chatToMarkdown('## 2026-01-01\nhello'), null);
  assert.equal(isChat('Notes\n13/03/2026, 09:05 - Ana: hi\n13/03/2026, 09:06 - Ben: yo'), false);
  assert.equal(chatToMarkdown(''), null);
});

test('a diary stamped with times is not a chat; year-first chats are read', () => {
  assert.equal(isChat('13/03/2026, 09:05 - went for a run\n14/03/2026, 09:06 - rested\n15/03/2026, 09:06 - note: ok'), false);
  assert.match(chatToMarkdown('2026-03-13, 09:05 - Ana: hi\n2026-03-14, 09:05 - Ben: yo').text, /## 2026-03-14\nBen: yo/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAmounts, currencyKey, headerCurrency } from '../../src/amounts.js';
import { ingestSource } from '../../src/ingest.js';

/** 'x' for a cell that was there but could not be read. */
const values = (...cells) => readAmounts(cells).map((r) => (r === null ? null : r.unread ? 'x' : r.amount));

test('thousands separators, Indian grouping, spaces and apostrophes', () => {
  assert.deepEqual(
    values('1,200', '1,20,000', '1,200.50', '12,34,567.89', '1 200', "1'200.50", '1\u202f200'),
    [1200, 120000, 1200.5, 1234567.89, 1200, 1200.5, 1200],
  );
});

test('currency signs and codes, before or after, and minus signs or brackets', () => {
  const cells = [
    '$12',
    '₹ 1,20,000',
    'Rs. 500',
    'Rs.500/-',
    '12 EUR',
    'USD 40',
    'US$5',
    '-$5',
    '$-5',
    '5-',
    '\u22125',
    '(12.50)',
    '($3)',
    '$(3)',
    '+7',
  ];
  assert.deepEqual(values(...cells), [12, 120000, 500, 500, 12, 40, 5, -5, -5, -5, -5, -12.5, -3, -3, 7]);
  assert.deepEqual(
    readAmounts(['$12', '12 EUR', 'Rs. 5', '5']).map((r) => r.currency),
    ['$', 'EUR', 'Rs', ''],
  );
});

test('decimal commas only when the column shows them', () => {
  assert.deepEqual(values('12,50', '8,99', '1.200'), [12.5, 8.99, 1200], 'two of them settle it');
  assert.deepEqual(values('1.234,56', '12,50', '5'), [1234.56, 12.5, 5], 'one with both marks settles it');
  assert.deepEqual(values('12,50', '7'), ['x', 7], 'one alone could be a slip');
  assert.deepEqual(values('12,50', '8,99', '3.25'), ['x', 'x', 3.25], 'the column contradicts itself');
});

test('a stray version number or date does not decide for the column', () => {
  assert.deepEqual(values('1.2.3', '1.200'), ['x', 'x']);
  assert.deepEqual(values('12,3,4', '12.5', '8,99'), ['x', 12.5, 'x']);
});

test('a point before three digits is read only when the column shows what it means', () => {
  assert.deepEqual(values('1.200', '3.000'), ['x', 'x']);
  assert.deepEqual(values('1.200', '3.25'), [1.2, 3.25]);
  assert.deepEqual(values('1.200.000', '1.200'), [1200000, 1200]);
  assert.deepEqual(values('0.5', '.5', '1234.567'), [0.5, 0.5, 1234.567]);
});

test('anything else is unreadable, and an empty cell is not an amount', () => {
  assert.deepEqual(values('', '-', 'n/a', 'about 5', '5 kg', '500 CR', '1,2,3', '12 34', '--5', '-(5)', '1,200,50'), [
    null,
    null,
    'x',
    'x',
    'x',
    'x',
    'x',
    'x',
    'x',
    'x',
    'x',
  ]);
});

test('ways of writing one currency count as one; the header can name it', () => {
  assert.equal(currencyKey('₹'), currencyKey('INR'));
  assert.equal(currencyKey('Rs'), currencyKey('₹'));
  assert.notEqual(currencyKey('$'), currencyKey('€'));
  assert.equal(headerCurrency('amount (₹)'), '₹');
  assert.equal(headerCurrency('Amount EUR'), 'EUR');
  assert.equal(headerCurrency('Total cost for all'), '');
});

test('a CSV row takes its currency from the cell, a currency column or the header; other words in that column are ignored', () => {
  const rows = (text) => ingestSource({ id: 'S1', name: 'spend.csv', text }).map((i) => [i.amount, i.currency]);
  assert.deepEqual(rows('date,amount,currency\n2026-01-01,5,EUR\n2026-01-02,$6,EUR\n2026-01-03,7,my secret'), [
    [5, 'EUR'],
    [6, '$'],
    [7, undefined],
  ]);
  assert.deepEqual(rows('date,Amount (₹)\n2026-01-01,"1,20,000"'), [[120000, '₹']]);
});

test('a CSV with semicolons and decimal commas is read; unreadable amounts and a missing column are marked', () => {
  const rows = (text) => ingestSource({ id: 'S1', name: 'spend.csv', text });
  assert.deepEqual(
    rows('Datum/date;amount;category\n12.03.2026;1.234,56;Rent\n25.03.2026;12,50;Food').map((i) => [i.date, i.amount, i.category]),
    [
      ['2026-03-12', 1234.56, 'Rent'],
      ['2026-03-25', 12.5, 'Food'],
    ],
  );
  assert.equal(rows('date,amount\n2026-01-01,twelve')[0].unread, 'amount');
  assert.equal(rows('date,paid\n2026-01-01,12')[0].unread, 'column');
});

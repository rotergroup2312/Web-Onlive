import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCurrencyAZN, formatDateAz, getInitials } from './format';

test('formatCurrencyAZN appends AZN symbol and handles decimals', () => {
  const whole = formatCurrencyAZN(1450);
  assert.ok(whole.endsWith('₼'));
  assert.ok(whole.includes('1') && whole.includes('450'));

  const dec = formatCurrencyAZN(84920.5, true);
  assert.ok(dec.endsWith('₼'));
  assert.ok(dec.includes('50'));

  assert.equal(formatCurrencyAZN(Number.NaN), '0 ₼');
});

test('formatDateAz formats ISO timestamps cleanly', () => {
  const out = formatDateAz('2025-05-24T14:22:00.000Z', 'dd.MM.yyyy');
  assert.equal(out, '24.05.2025');
});

test('getInitials handles Azerbaijani full names', () => {
  assert.equal(getInitials('Aysel Kərimova'), 'AK');
  assert.equal(getInitials('Rauf Əliyev'), 'RƏ');
  assert.equal(getInitials('Elvin'), 'EL');
  assert.equal(getInitials(''), 'WO');
});

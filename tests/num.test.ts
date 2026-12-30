import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Num, num, pow10 } from '../src/core/num.ts';

function near(a: number, b: number, rel = 1e-12): void {
  const ok = a === b || Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b));
  assert.ok(ok, `${a} ≉ ${b}`);
}

test('нормализация: мантисса в [1, 10)', () => {
  for (const x of [1, 9.999999, 10, 12345, 0.00123, 1e300, 5e-320, -42]) {
    const n = num(x);
    assert.ok(Math.abs(n.m) >= 1 && Math.abs(n.m) < 10, `${x}: m=${n.m}`);
    near(n.toNumber(), x, 1e-9);
  }
  assert.ok(num(0).isZero());
  assert.equal(num(0).e, 0);
  assert.throws(() => num(Number.NaN));
});

test('pow10 точнее Math.pow', () => {
  assert.equal(pow10(23), 1e23);
  assert.equal(pow10(-7), 1e-7);
  assert.equal(pow10(400), Infinity);
});

test('сложение и вычитание', () => {
  near(num(1500).add(2500).toNumber(), 4000);
  near(num('1e20').add(num('3e19')).toNumber(), 1.3e20);
  assert.ok(num('1e40').add(1).eq('1e40'), 'малое слагаемое теряется');
  near(num(10).sub(3).toNumber(), 7);
  assert.ok(num(5).sub(5).isZero());
  near(num(3).sub(10).toNumber(), -7);
});

test('умножение, деление, степень, логарифм', () => {
  near(num(1.5e200).mul(4e200).log10(), Math.log10(6) + 400);
  near(num(1e10).div(4).toNumber(), 2.5e9);
  assert.throws(() => num(1).div(0));
  near(num(2).pow(10).toNumber(), 1024, 1e-12);
  near(num(1.15).pow(1000).log10(), 1000 * Math.log10(1.15));
  near(num(-2).pow(3).toNumber(), -8, 1e-12);
  assert.throws(() => num(-2).pow(0.5));
  assert.ok(num(0).pow(2).isZero());
  assert.equal(num(0).log10(), -Infinity);
  near(num(16).sqrt().toNumber(), 4, 1e-12);
});

test('сравнение', () => {
  assert.ok(num('1e100').gt('9e99'));
  assert.ok(num(-5).lt(2));
  assert.ok(num(-5).lt(-2));
  assert.ok(num(0).lt(1));
  assert.ok(num(0).gt(-1));
  assert.ok(num(7).eq(7));
  assert.ok(num(3).gte(3) && num(3).lte(3));
  assert.ok(num(2).max(9).eq(9) && num(2).min(9).eq(2));
});

test('floor', () => {
  assert.ok(num(12.7).floor().eq(12));
  assert.ok(num(0.3).floor().isZero());
  assert.ok(num(-0.3).floor().eq(-1));
  assert.ok(num('1.234e50').floor().eq('1.234e50'));
});

test('строка туда и обратно', () => {
  for (const s of ['0', '42', '123456789', '1.5e300', '-2.25e-7', '9.87654321e1234567']) {
    const n = Num.parse(s);
    assert.ok(Num.parse(n.toString()).eq(n), `${s} → ${n.toString()}`);
  }
  assert.equal(num(1000).toString(), '1000');
  assert.equal(JSON.stringify({ x: num('3e45') }), '{"x":"3e45"}');
  assert.throws(() => Num.parse('abc'));
});

test('порядки далеко за пределами number', () => {
  const huge = num(10).pow(1e6);
  assert.equal(huge.e, 1e6);
  assert.equal(huge.toNumber(), Infinity);
  assert.ok(huge.mul(huge).eq(Num.fromLog10(2e6)));
});

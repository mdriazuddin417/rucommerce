import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCostComparison,
  calculateOrderTotals,
  decrementStockSafe,
  isInsideDhakaAddress,
  isValidBdPhone,
  generateOrderNumber,
} from './commerce';

test('calculateCostComparison computes moderator vs AiPraktor savings accurately', () => {
  const res = calculateCostComparison({
    monthlyReplies: 12000,
    moderatorSalary: 15000,
    moderatorsNeeded: 2,
    aiCostPerReply: 1.5,
  });
  assert.equal(res.humanMonthlyCost, 30000);
  assert.equal(res.humanCostPerReply, 2.5);
  assert.equal(res.aiMonthlyCost, 18000);
  assert.equal(res.monthlySavings, 12000);
  assert.equal(res.savingsPercent, 40);
});

test('isInsideDhakaAddress recognizes Bangla and English Dhaka neighborhoods', () => {
  assert.equal(isInsideDhakaAddress('House 12, Mirpur 10, Dhaka'), true);
  assert.equal(isInsideDhakaAddress('ধানমন্ডি ২৭, ঢাকা'), true);
  assert.equal(isInsideDhakaAddress('Agrabad, Chattogram'), false);
  assert.equal(isInsideDhakaAddress('জিন্দাবাজার, সিলেট'), false);
});

test('calculateOrderTotals applies correct delivery charge and subtotal', () => {
  const dhaka = calculateOrderTotals(1450, 2, 'Uttara Sector 7, Dhaka', 70, 130);
  assert.equal(dhaka.subtotal, 2900);
  assert.equal(dhaka.deliveryCharge, 70);
  assert.equal(dhaka.totalAmount, 2970);
  assert.equal(dhaka.isDhaka, true);

  const outside = calculateOrderTotals(1450, 1, 'Rajshahi Sadar', 70, 130);
  assert.equal(outside.deliveryCharge, 130);
  assert.equal(outside.totalAmount, 1580);
  assert.equal(outside.isDhaka, false);
});

test('isValidBdPhone accepts standard Bangladeshi mobile formats and rejects invalid input', () => {
  assert.equal(isValidBdPhone('01712345678'), true);
  assert.equal(isValidBdPhone('+8801812-345678'), true);
  assert.equal(isValidBdPhone('01112345678'), false);
  assert.equal(isValidBdPhone('12345'), false);
});

test('decrementStockSafe never goes below zero', () => {
  assert.equal(decrementStockSafe(10, 3), 7);
  assert.equal(decrementStockSafe(2, 5), 0);
});

test('generateOrderNumber formats sequential AiPraktor order numbers', () => {
  assert.equal(generateOrderNumber(0), 'AP-1041');
  assert.equal(generateOrderNumber(4), 'AP-1045');
});

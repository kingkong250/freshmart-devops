const {
  roundMoney,
  calculateTier,
  calculatePointsEarned,
  calculateSaleTotals,
  isLowStock,
} = require('../../src/utils/calculations');

describe('FreshMart business calculations (Unit Tests)', () => {
  test('roundMoney rounds cleanly to 2 decimal places', () => {
    expect(roundMoney(100.005)).toBe(100.01);
    expect(roundMoney(2450.494)).toBe(2450.49);
  });

  test('calculateTier assigns BRONZE, SILVER, and GOLD thresholds correctly', () => {
    expect(calculateTier(0)).toBe('BRONZE');
    expect(calculateTier(199)).toBe('BRONZE');
    expect(calculateTier(200)).toBe('SILVER');
    expect(calculateTier(499)).toBe('SILVER');
    expect(calculateTier(500)).toBe('GOLD');
    expect(calculateTier(1200)).toBe('GOLD');
  });

  test('calculateTier rejects negative points', () => {
    expect(() => calculateTier(-5)).toThrow('non-negative');
  });

  test('calculatePointsEarned awards 1 point per 1,000 RWF', () => {
    expect(calculatePointsEarned(999)).toBe(0);
    expect(calculatePointsEarned(1000)).toBe(1);
    expect(calculatePointsEarned(11800)).toBe(11);
  });

  test('calculateSaleTotals computes subtotal, 18% VAT, total, and points earned', () => {
    const totals = calculateSaleTotals([
      { quantity: 2, unit_price: 1200 },
      { quantity: 1, unit_price: 4800 },
    ]);
    expect(totals.subtotal).toBe(7200);
    expect(totals.discountAmount).toBe(0);
    expect(totals.taxAmount).toBe(1296);
    expect(totals.totalAmount).toBe(8496);
    expect(totals.pointsEarned).toBe(7);
    expect(totals.pointsRedeemed).toBe(0);
  });

  test('calculateSaleTotals applies loyalty point redemption and caps at 50% of subtotal', () => {
    const totals = calculateSaleTotals([{ quantity: 1, unit_price: 4000 }], {
      pointsToRedeem: 200, // 200 * 50 = 10,000 RWF, capped to 2,000 RWF (50%)
      availablePoints: 200,
    });
    expect(totals.discountAmount).toBe(2000);
    expect(totals.taxAmount).toBe(360);
    expect(totals.totalAmount).toBe(2360);
    expect(totals.pointsRedeemed).toBe(40);
    expect(totals.pointsEarned).toBe(2);
  });

  test('calculateSaleTotals rejects empty items and invalid quantities', () => {
    expect(() => calculateSaleTotals([])).toThrow('at least one item');
    expect(() => calculateSaleTotals([{ quantity: 0, unit_price: 500 }])).toThrow('positive integer');
    expect(() => calculateSaleTotals([{ quantity: 1, unit_price: -100 }])).toThrow('non-negative');
  });

  test('isLowStock triggers at or below reorder level', () => {
    expect(isLowStock(8, 12)).toBe(true);
    expect(isLowStock(12, 12)).toBe(true);
    expect(isLowStock(13, 12)).toBe(false);
  });
});

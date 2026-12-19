const VAT_RATE = 0.18; // Rwanda standard VAT (18%)
const POINT_EARN_UNIT = 1000; // 1 loyalty point per 1,000 RWF spent
const POINT_VALUE_RWF = 50; // 1 loyalty point redeemable for 50 RWF discount

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function calculateTier(points) {
  const numericPoints = Number(points);
  if (!Number.isFinite(numericPoints) || numericPoints < 0) {
    throw new Error('Loyalty points must be a non-negative number');
  }
  if (numericPoints >= 500) return 'GOLD';
  if (numericPoints >= 200) return 'SILVER';
  return 'BRONZE';
}

function calculatePointsEarned(subtotal) {
  const numericSubtotal = Number(subtotal);
  if (!Number.isFinite(numericSubtotal) || numericSubtotal < 0) {
    throw new Error('Subtotal must be a non-negative number');
  }
  return Math.floor(numericSubtotal / POINT_EARN_UNIT);
}

function calculateSaleTotals(items, options = {}) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Sale must contain at least one item');
  }

  let subtotal = 0;
  for (const item of items) {
    const qty = Number(item.quantity);
    const price = Number(item.unit_price);
    if (!Number.isInteger(qty) || qty <= 0) {
      throw new Error('Item quantity must be a positive integer');
    }
    if (!Number.isFinite(price) || price < 0) {
      throw new Error('Item unit price must be non-negative');
    }
    subtotal += qty * price;
  }

  subtotal = roundMoney(subtotal);

  const requestedRedeem = Math.max(0, Math.floor(Number(options.pointsToRedeem || 0)));
  const availablePoints = Math.max(0, Math.floor(Number(options.availablePoints || 0)));
  const pointsRedeemed = Math.min(requestedRedeem, availablePoints);

  const maxDiscount = roundMoney(subtotal * 0.5); // Cap discount at 50% of subtotal
  const rawDiscount = roundMoney(pointsRedeemed * POINT_VALUE_RWF);
  const discountAmount = Math.min(rawDiscount, maxDiscount);
  const effectivePointsRedeemed = Math.ceil(discountAmount / POINT_VALUE_RWF);

  const taxableAmount = roundMoney(Math.max(0, subtotal - discountAmount));
  const taxAmount = roundMoney(taxableAmount * VAT_RATE);
  const totalAmount = roundMoney(taxableAmount + taxAmount);
  const pointsEarned = calculatePointsEarned(taxableAmount);

  return {
    subtotal,
    discountAmount,
    taxAmount,
    totalAmount,
    pointsEarned,
    pointsRedeemed: Math.min(effectivePointsRedeemed, pointsRedeemed),
  };
}

function isLowStock(quantity, reorderLevel) {
  return Number(quantity) <= Number(reorderLevel);
}

module.exports = {
  VAT_RATE,
  POINT_EARN_UNIT,
  POINT_VALUE_RWF,
  roundMoney,
  calculateTier,
  calculatePointsEarned,
  calculateSaleTotals,
  isLowStock,
};

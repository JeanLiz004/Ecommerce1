// Coupon amounts are stored in DOP centavos. Percent discounts are capped at 100%.
exports.calculateDiscount = (subtotalCents, type, valueCentsOrPercent) => {
  const subtotal = Math.max(0, Math.floor(Number(subtotalCents) || 0));
  const value = Math.max(0, Math.floor(Number(valueCentsOrPercent) || 0));
  if (type === 'percent') return Math.min(subtotal, Math.round(subtotal * Math.min(100, value) / 100));
  return Math.min(subtotal, value);
};

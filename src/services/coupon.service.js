import Coupon from '../models/Coupon.js';

/**
 * Single source of truth for coupon maths.
 *
 * The client is never trusted with the order value: the cart page validates
 * against what it thinks the total is, but checkout always calls this with the
 * authoritative subtotal from the database.
 *
 * Returns { ok, discountAmount, coupon, error } - never throws for a bad code.
 */
export const resolveCoupon = async (code, orderValue) => {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) return { ok: false, error: 'Coupon code is required.' };

  const value = Number(orderValue) || 0;

  const coupon = await Coupon.findOne({ code: cleanCode, isActive: true });
  if (!coupon) return { ok: false, error: 'Invalid or expired coupon code.' };

  const now = new Date();
  if (coupon.validFrom && now < new Date(coupon.validFrom)) {
    return { ok: false, error: 'Coupon is not yet active.' };
  }
  if (coupon.validUntil && now > new Date(coupon.validUntil)) {
    return { ok: false, error: 'Coupon code has expired.' };
  }
  if (coupon.usageLimit !== null && coupon.usageLimit !== undefined && coupon.usedCount >= coupon.usageLimit) {
    return { ok: false, error: 'Coupon usage limit has been reached.' };
  }
  if (value < (coupon.minOrderValue || 0)) {
    return { ok: false, error: `Minimum order value of Rs ${coupon.minOrderValue} required for this coupon.` };
  }

  let discountAmount = 0;
  if (coupon.discountType === 'FLAT') {
    discountAmount = Math.min(coupon.discountValue, value);
  } else if (coupon.discountType === 'PERCENTAGE') {
    discountAmount = (value * coupon.discountValue) / 100;
    if (coupon.maxDiscountAmount && discountAmount > coupon.maxDiscountAmount) {
      discountAmount = coupon.maxDiscountAmount;
    }
  }

  discountAmount = Math.round(discountAmount * 100) / 100;

  return { ok: true, discountAmount, coupon };
};

/**
 * One formula for the whole system: subtotal + delivery - discount, never below 0.
 */
export const computePayableTotal = (subtotal, deliveryCharge, discountAmount) =>
  Math.max(
    0,
    Math.round(
      ((Number(subtotal) || 0) + (Number(deliveryCharge) || 0) - (Number(discountAmount) || 0)) * 100
    ) / 100
  );

function couponError(coupon, amount, today = new Date().toISOString().slice(0, 10)) {
    if (!coupon || coupon.is_active !== 1) return 'Invalid or inactive coupon code.';
    if ((coupon.start_date && coupon.start_date > today) || (coupon.expiry_date && coupon.expiry_date < today)) {
        return 'Coupon is not valid on this date.';
    }
    if (coupon.max_uses !== null && coupon.current_uses >= coupon.max_uses) return 'Coupon usage limit reached.';
    if (amount < (coupon.min_booking_value || 0)) return 'Booking amount is below the coupon minimum.';
    if (!['percentage', 'fixed'].includes(coupon.discount_type) || !Number.isFinite(coupon.discount_value) ||
        coupon.discount_value < 0 || (coupon.discount_type === 'percentage' && coupon.discount_value > 100)) {
        return 'Coupon configuration is invalid.';
    }
    return null;
}

function couponDiscount(coupon, amount) {
    return Math.min(amount, coupon.discount_type === 'percentage'
        ? amount * coupon.discount_value / 100
        : coupon.discount_value);
}

module.exports = { couponError, couponDiscount };

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { couponError, couponDiscount } = require('../src/services/couponService');

const coupon = { is_active: 1, discount_type: 'fixed', discount_value: 500, min_booking_value: 1000, start_date: '2030-01-01', expiry_date: '2030-01-31', current_uses: 0, max_uses: 1 };
test('coupons enforce dates, minimum amount, usage limit and bounded discounts', () => {
    assert.equal(couponError(coupon, 1000, '2030-01-15'), null);
    assert.match(couponError(coupon, 999, '2030-01-15'), /minimum/);
    assert.match(couponError(coupon, 1000, '2030-02-01'), /date/);
    assert.match(couponError({ ...coupon, current_uses: 1 }, 1000, '2030-01-15'), /limit/);
    assert.match(couponError({ ...coupon, discount_type: 'percentage', discount_value: 101 }, 1000, '2030-01-15'), /invalid/);
    assert.equal(couponDiscount({ ...coupon, discount_value: 2000 }, 1000), 1000);
});

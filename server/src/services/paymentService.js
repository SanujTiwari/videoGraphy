const Razorpay = require('razorpay');
const crypto = require('crypto');

async function createRazorpayOrder(params) {
    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
        throw new Error('Razorpay is not configured.');
    }
    const razorpay = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
    return razorpay.orders.create({
        amount: Math.round(params.amount * 100), currency: 'INR', receipt: params.receipt, notes: params.notes || {},
    });
}

function verifyRazorpaySignature(orderId, paymentId, signature) {
    if (!process.env.RAZORPAY_KEY_SECRET || !/^[a-f0-9]{64}$/i.test(signature || '')) return false;
    const expected = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
        .update(`${orderId}|${paymentId}`).digest();
    return crypto.timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

module.exports = { createRazorpayOrder, verifyRazorpaySignature };

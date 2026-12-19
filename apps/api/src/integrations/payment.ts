import crypto from 'node:crypto';

/**
 * SANDBOX payment gateway adapter. No real money moves. Deterministic test behaviour:
 * amount ending in .13 -> declined, otherwise approved. Same idempotency key -> same providerRef.
 */
export interface ChargeResult { providerRef: string; status: 'SUCCEEDED' | 'FAILED'; failureReason?: string }
export interface PaymentGateway { name: string; charge(input: { amount: number; idempotencyKey: string; description: string }): Promise<ChargeResult> }

export const sandboxGateway: PaymentGateway = {
  name: 'sandbox',
  async charge({ amount, idempotencyKey }) {
    const providerRef = 'sbx_' + crypto.createHash('sha256').update(idempotencyKey).digest('hex').slice(0, 24);
    if (Math.round(amount * 100) % 100 === 13) return { providerRef, status: 'FAILED', failureReason: 'card_declined (sandbox)' };
    return { providerRef, status: 'SUCCEEDED' };
  },
};

let gateway: PaymentGateway = sandboxGateway;
export const paymentGateway = () => gateway;
export const setPaymentGateway = (g: PaymentGateway) => { gateway = g; }; // test seam for failure injection

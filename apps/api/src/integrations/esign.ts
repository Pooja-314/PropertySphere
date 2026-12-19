import crypto from 'node:crypto';

/** SANDBOX e-signature adapter. Envelopes are NOT legally binding; they record intent for demo/testing only. */
export const esign = {
  mode: 'sandbox' as const,
  async createEnvelope(leaseId: string, signerEmail: string) {
    return { envelopeId: 'env_' + crypto.createHash('sha256').update(leaseId + signerEmail).digest('hex').slice(0, 20), signUrl: `sandbox://esign/${leaseId}` };
  },
};

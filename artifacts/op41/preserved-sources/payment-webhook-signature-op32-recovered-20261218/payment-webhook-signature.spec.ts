import { createHmac } from 'crypto';
import { PaymentController } from '../payment.controller';
import { MercadoPagoGateway } from '../gateways/mercado-pago.gateway';
import { PaymentGateway } from '../entities/payment-config.entity';

const WEBHOOK_SECRET = 'op25-synthetic-webhook-secret';
const REQUEST_ID = 'op25-request-001';
const DATA_ID = '99887766';
const TIMESTAMP = '1785400000';

function signDataId(dataId: string, requestId = REQUEST_ID): string {
  const manifest = `id:${dataId.toLowerCase()};request-id:${requestId};ts:${TIMESTAMP};`;
  const digest = createHmac('sha256', WEBHOOK_SECRET).update(manifest).digest('hex');
  return `ts=${TIMESTAMP},v1=${digest}`;
}

describe('MercadoPagoGateway webhook signature validation', () => {
  let gateway: MercadoPagoGateway;
  const payload = { type: 'payment', data: { id: DATA_ID } };

  beforeEach(() => {
    gateway = new MercadoPagoGateway();
    gateway.initialize({ webhookSecret: WEBHOOK_SECRET });
  });

  it('accepts the official manifest with signed query data.id and x-request-id', () => {
    expect(gateway.validateWebhookSignature(payload, signDataId(DATA_ID), REQUEST_ID, DATA_ID)).toBe(true);
  });

  it('normalizes uppercase alphanumeric ids for the official manifest', () => {
    const uppercaseDataId = 'ORD01JQ4S4KY8HWQ6NA5PXB65B3D3';
    const uppercasePayload = { type: 'payment', data: { id: uppercaseDataId } };
    expect(
      gateway.validateWebhookSignature(
        uppercasePayload,
        signDataId(uppercaseDataId),
        REQUEST_ID,
        uppercaseDataId,
      ),
    ).toBe(true);
  });
  it('rejects a missing request id or signed query data id', () => {
    const signature = signDataId(DATA_ID);
    expect(gateway.validateWebhookSignature(payload, signature, undefined, DATA_ID)).toBe(false);
    expect(gateway.validateWebhookSignature(payload, signature, REQUEST_ID, undefined)).toBe(false);
  });

  it('rejects a mismatched body data.id even when the query signature is valid', () => {
    const mismatchedPayload = { type: 'payment', data: { id: 'another-payment' } };
    expect(gateway.validateWebhookSignature(mismatchedPayload, signDataId(DATA_ID), REQUEST_ID, DATA_ID)).toBe(false);
  });

  it('rejects a signature when the request id differs from the signed header value', () => {
    expect(gateway.validateWebhookSignature(payload, signDataId(DATA_ID), 'different-request-id', DATA_ID)).toBe(false);
  });

  it('forwards the signature context from the controller to the payment service', async () => {
    const processWebhook = jest.fn().mockResolvedValue(undefined);
    const controller = Object.create(PaymentController.prototype) as PaymentController;
    Object.defineProperty(controller, 'paymentService', { value: { processWebhook } });
    const signature = signDataId(DATA_ID);

    await controller.handleWebhook(
      PaymentGateway.MERCADO_PAGO,
      payload,
      signature,
      undefined,
      REQUEST_ID,
      DATA_ID,
    );

    expect(processWebhook).toHaveBeenCalledWith(
      PaymentGateway.MERCADO_PAGO,
      payload,
      signature,
      REQUEST_ID,
      DATA_ID,
    );
  });
});
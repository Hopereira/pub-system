import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHmac } from 'crypto';
import { PaymentGateway } from '../entities/payment-config.entity';
import { TransactionStatus } from '../entities/payment-transaction.entity';
import { SubscriptionStatus } from '../entities/subscription.entity';
import {
  IPaymentGateway,
  CreatePaymentData,
  CreateSubscriptionData,
  PaymentResult,
  SubscriptionResult,
  ProviderStatusResolution,
  WebhookData,
} from '../interfaces/payment-gateway.interface';

/**
 * MercadoPagoGateway - Integração com Mercado Pago
 * 
 * Documentação: https://www.mercadopago.com.br/developers/pt/docs
 */
@Injectable()
export class MercadoPagoGateway implements IPaymentGateway {
  private readonly logger = new Logger(MercadoPagoGateway.name);
  readonly name = PaymentGateway.MERCADO_PAGO;

  private static readonly mappedPaymentStatuses: Record<string, TransactionStatus> = {
    approved: TransactionStatus.APPROVED,
    rejected: TransactionStatus.REJECTED,
    pending: TransactionStatus.PENDING,
    in_process: TransactionStatus.IN_PROCESS,
    refunded: TransactionStatus.REFUNDED,
    cancelled: TransactionStatus.CANCELLED,
  };

  private static readonly officialUnsupportedPaymentStatuses = new Set([
    'authorized',
    'charged_back',
    'partially_refunded',
    'expired',
  ]);

  private static readonly mappedSubscriptionStatuses: Record<string, SubscriptionStatus> = {
    active: SubscriptionStatus.ACTIVE,
    authorized: SubscriptionStatus.ACTIVE,
    pending: SubscriptionStatus.PENDING,
    cancelled: SubscriptionStatus.CANCELLED,
    paused: SubscriptionStatus.CANCELLED,
  };

  private static readonly officialUnsupportedSubscriptionStatuses = new Set([
    'expired',
    'charged_back',
    'partially_refunded',
  ]);

  private accessToken: string;
  private publicKey: string;
  private webhookSecret: string;
  private sandbox: boolean;
  private baseUrl: string;

  initialize(config: {
    publicKey?: string;
    accessToken?: string;
    secretKey?: string;
    webhookSecret?: string;
    sandbox?: boolean;
  }): void {
    this.accessToken = config.accessToken || '';
    this.publicKey = config.publicKey || '';
    this.webhookSecret = config.secretKey || config.webhookSecret || '';
    this.sandbox = config.sandbox ?? true;
    this.baseUrl = 'https://api.mercadopago.com';
    
    this.logger.log(`🔧 Mercado Pago inicializado (sandbox: ${this.sandbox})`);
  }

  async createPayment(data: CreatePaymentData): Promise<PaymentResult> {
    try {
      const preference = {
        items: [
          {
            title: data.description,
            quantity: 1,
            currency_id: 'BRL',
            unit_price: data.amount,
          },
        ],
        payer: {
          email: data.customer.email,
          name: data.customer.name,
          identification: data.customer.document
            ? { type: 'CPF', number: data.customer.document }
            : undefined,
        },
        back_urls: {
          success: data.successUrl || '',
          failure: data.failureUrl || '',
          pending: data.pendingUrl || '',
        },
        auto_return: 'approved',
        external_reference: data.metadata?.externalReference || '',
        notification_url: data.metadata?.webhookUrl || '',
      };

      const response = await fetch(`${this.baseUrl}/checkout/preferences`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.accessToken}`,
        },
        body: JSON.stringify(preference),
      });

      // These responses do not prove that the provider did not create the checkout.
      if (
        response.status === 408 ||
        response.status === 429 ||
        (response.status >= 500 && response.status <= 599)
      ) {
        throw new Error('Resultado da criação do pagamento indeterminado.');
      }

      if (!response.ok) {
        let result: any;
        try {
          result = await response.json();
        } catch (error) {
          if (response.status < 400 || response.status > 499) {
            throw error;
          }
          result = {};
        }

        this.logger.error('Erro ao criar preferência MP:', result);
        return {
          success: false,
          status: 'error',
          error: result?.message || 'Erro ao criar pagamento',
          rawResponse: result,
        };
      }

      const result = await response.json();
      const checkoutUrl = this.sandbox ? result?.sandbox_init_point : result?.init_point;
      if (
        !result || typeof result !== 'object' || Array.isArray(result) ||
        typeof result.id !== 'string' || !result.id.trim() ||
        typeof checkoutUrl !== 'string' || !checkoutUrl.trim()
      ) {
        throw new Error('Resposta de checkout do Mercado Pago incompleta.');
      }
      this.logger.log(`✅ Preferência MP criada: ${result.id}`);

      return {
        success: true,
        paymentId: result.id,
        status: 'pending',
        checkoutUrl,
        rawResponse: result,
      };
    } catch {
      this.logger.error('Resultado da criação do pagamento MP indeterminado após exceção.');
      throw new Error('Resultado da criação do pagamento indeterminado.');
    }
  }

  async createSubscription(data: CreateSubscriptionData): Promise<SubscriptionResult> {
    try {
      // Mercado Pago usa "preapproval" para assinaturas
      const preapproval = {
        reason: data.planName,
        auto_recurring: {
          frequency: data.billingCycle === 'monthly' ? 1 : 12,
          frequency_type: 'months',
          transaction_amount: data.price,
          currency_id: 'BRL',
        },
        payer_email: data.customer.email,
        back_url: data.metadata?.backUrl || '',
        external_reference: data.metadata?.externalReference || '',
      };

      const response = await fetch(`${this.baseUrl}/preapproval`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.accessToken}`,
        },
        body: JSON.stringify(preapproval),
      });

      const result = await response.json();

      if (!response.ok) {
        this.logger.error('Erro ao criar assinatura MP:', result);
        return {
          success: false,
          status: 'error',
          error: result.message || 'Erro ao criar assinatura',
          rawResponse: result,
        };
      }

      this.logger.log(`✅ Assinatura MP criada: ${result.id}`);

      return {
        success: true,
        subscriptionId: result.id,
        status: result.status,
        checkoutUrl: result.init_point,
        rawResponse: result,
      };
    } catch (error) {
      this.logger.error('Erro ao criar assinatura MP:', error);
      return {
        success: false,
        status: 'error',
        error: error.message,
      };
    }
  }

  async cancelSubscription(subscriptionId: string): Promise<{ success: boolean; error?: string }> {
    try {
      const response = await fetch(`${this.baseUrl}/preapproval/${subscriptionId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.accessToken}`,
        },
        body: JSON.stringify({ status: 'cancelled' }),
      });

      let result: any;
      try {
        result = await response.json();
      } catch {
        result = null;
      }

      if (!response.ok) {
        const message = typeof result?.message === 'string'
          ? result.message
          : 'Mercado Pago rejeitou a solicitação';
        return { success: false, error: message };
      }

      const confirmedStatus = typeof result?.status === 'string'
        ? result.status.trim().toLowerCase()
        : '';
      if (confirmedStatus !== 'cancelled' && confirmedStatus !== 'canceled') {
        return { success: false, error: 'Mercado Pago ainda não confirmou o status de cancelamento' };
      }

      this.logger.log(`✅ Assinatura MP cancelada: ${subscriptionId}`);
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  private normalizeStatus(rawStatus?: string): string {
    return typeof rawStatus === 'string' ? rawStatus.trim().toLowerCase() : '';
  }

  private classifyPaymentStatus(rawStatus?: string): ProviderStatusResolution {
    const normalized = this.normalizeStatus(rawStatus);

    if (normalized && MercadoPagoGateway.mappedPaymentStatuses[normalized]) {
      return {
        kind: 'mapped',
        rawStatus: rawStatus ?? normalized,
        status: MercadoPagoGateway.mappedPaymentStatuses[normalized],
      };
    }

    if (normalized && MercadoPagoGateway.officialUnsupportedPaymentStatuses.has(normalized)) {
      return {
        kind: 'unsupported',
        rawStatus: rawStatus ?? normalized,
      };
    }

    return {
      kind: 'unknown',
      rawStatus: (rawStatus ?? normalized) || 'unknown',
    };
  }

  private classifySubscriptionStatus(rawStatus?: string): ProviderStatusResolution {
    const normalized = this.normalizeStatus(rawStatus);

    if (normalized && MercadoPagoGateway.mappedSubscriptionStatuses[normalized]) {
      return {
        kind: 'mapped',
        rawStatus: rawStatus ?? normalized,
        status: MercadoPagoGateway.mappedSubscriptionStatuses[normalized],
      };
    }

    if (normalized && MercadoPagoGateway.officialUnsupportedSubscriptionStatuses.has(normalized)) {
      return {
        kind: 'unsupported',
        rawStatus: rawStatus ?? normalized,
      };
    }

    return {
      kind: 'unknown',
      rawStatus: (rawStatus ?? normalized) || 'unknown',
    };
  }

  private async fetchProviderJson(url: string, resourceName: string): Promise<any> {
    let response: Response;

    try {
      response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
        },
      });
    } catch (error) {
      throw new ServiceUnavailableException(
        `Mercado Pago indisponível ao consultar ${resourceName}`,
      );
    }

    let result: any = {};
    try {
      result = await response.json();
    } catch (error) {
      const responseOk = typeof response.ok === 'boolean' ? response.ok : true;
      if (responseOk) {
        throw new BadGatewayException(
          `Resposta inválida do Mercado Pago ao consultar ${resourceName}`,
        );
      }
    }

    const responseOk = typeof response.ok === 'boolean' ? response.ok : true;
    if (!responseOk) {
      if ((response.status ?? 0) >= 500) {
        throw new BadGatewayException(
          `Mercado Pago respondeu com erro ao consultar ${resourceName}`,
        );
      }
      return result;
    }

    return result;
  }

  async getPaymentStatus(paymentId: string): Promise<{ status: string; rawResponse?: any }> {
    const response = await this.fetchProviderJson(
      `${this.baseUrl}/v1/payments/${paymentId}`,
      'payment',
    );

    return {
      status: response.status || 'unknown',
      rawResponse: response,
    };
  }

  private async getPreapprovalStatus(subscriptionId: string): Promise<{ status: string; rawResponse?: any }> {
    const response = await this.fetchProviderJson(
      `${this.baseUrl}/preapproval/${subscriptionId}`,
      'preapproval',
    );

    return {
      status: response.status || 'unknown',
      rawResponse: response,
    }
  }

  private normalizeAuthorizedPaymentId(value: unknown): string | null {
    if (typeof value === 'number') {
      return Number.isSafeInteger(value) && value > 0 ? String(value) : null;
    }

    if (typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value)) {
      return value;
    }

    return null;
  }

  private async getAuthorizedPayment(authorizedPaymentId: string): Promise<any> {
    const response = await this.fetchProviderJson(
      `${this.baseUrl}/authorized_payments/${encodeURIComponent(authorizedPaymentId)}`,
      'authorized payment',
    );

    const responseId =
      typeof response?.id === 'string' || typeof response?.id === 'number'
        ? String(response.id)
        : '';
    const preapprovalId =
      typeof response?.preapproval_id === 'string' || typeof response?.preapproval_id === 'number'
        ? String(response.preapproval_id)
        : '';

    if (responseId !== authorizedPaymentId || !preapprovalId.trim()) {
      throw new BadGatewayException(
        'Resposta inválida do Mercado Pago ao consultar authorized payment',
      );
    }

    return response;
  }

  async processWebhook(payload: any): Promise<WebhookData> {
    const { type, data, action } = payload;
    const event = action || type || 'unknown';

    if (type === 'payment' && data?.id) {
      const paymentId = String(data.id);
      const paymentStatus = await this.getPaymentStatus(paymentId);
      const providerPayment = paymentStatus.rawResponse;
      const externalReference =
        typeof providerPayment?.external_reference === 'string'
          ? providerPayment.external_reference
          : undefined;
      const statusResolution = this.classifyPaymentStatus(
        typeof providerPayment?.status === 'string' ? providerPayment.status : paymentStatus.status,
      );

      return {
        gateway: PaymentGateway.MERCADO_PAGO,
        event: 'payment',
        paymentId,
        externalReference,
        status: paymentStatus.status,
        rawStatus: typeof providerPayment?.status === 'string' ? providerPayment.status : undefined,
        statusResolution,
      };
    }

    if (type === 'subscription_preapproval' && data?.id) {
      const subscriptionId = String(data.id);
      const subscriptionStatus = await this.getPreapprovalStatus(subscriptionId);
      const providerSubscription = subscriptionStatus.rawResponse;
      const autoRecurring = providerSubscription?.auto_recurring;
      const statusResolution = this.classifySubscriptionStatus(
        typeof providerSubscription?.status === 'string'
          ? providerSubscription.status
          : subscriptionStatus.status,
      );
      const periodStart =
        typeof autoRecurring?.start_date === 'string'
          ? autoRecurring.start_date
          : undefined;
      const nextBillingDate =
        typeof providerSubscription?.next_payment_date === 'string'
          ? providerSubscription.next_payment_date
          : undefined;

      return {
        gateway: PaymentGateway.MERCADO_PAGO,
        event,
        subscriptionId,
        externalReference:
          typeof providerSubscription?.external_reference === 'string'
            ? providerSubscription.external_reference
            : undefined,
        status: subscriptionStatus.status,
        rawStatus:
          typeof providerSubscription?.status === 'string'
            ? providerSubscription.status
            : undefined,
        statusResolution,
        periodStart,
        periodEnd: nextBillingDate,
        nextBillingDate,
        rawData: providerSubscription,
      };
    }

    if (type === 'subscription_authorized_payment') {
      const authorizedPaymentId = this.normalizeAuthorizedPaymentId(data?.id);
      if (!authorizedPaymentId) {
        throw new BadRequestException('Identificador de cobrança recorrente inválido');
      }

      const authorizedPayment = await this.getAuthorizedPayment(authorizedPaymentId);
      const payment = authorizedPayment?.payment;
      return {
        gateway: PaymentGateway.MERCADO_PAGO,
        event,
        providerEventId: authorizedPaymentId,
        subscriptionId: String(authorizedPayment.preapproval_id),
        status:
          typeof authorizedPayment.status === 'string'
            ? authorizedPayment.status
            : 'unknown',
        statusResolution: {
          kind: 'unknown',
          rawStatus:
            typeof authorizedPayment.status === 'string'
              ? authorizedPayment.status
              : 'unknown',
        },
        authorizedPayment: {
          id: authorizedPaymentId,
          status: typeof authorizedPayment.status === 'string' ? authorizedPayment.status : 'unknown',
          summarized:
            typeof authorizedPayment.summarized === 'string'
              ? authorizedPayment.summarized
              : undefined,
          lastModified:
            typeof authorizedPayment.last_modified === 'string'
              ? authorizedPayment.last_modified
              : undefined,
          amount:
            Number.isFinite(Number(authorizedPayment.transaction_amount))
              ? Number(authorizedPayment.transaction_amount)
              : undefined,
          currency:
            typeof authorizedPayment.currency_id === 'string'
              ? authorizedPayment.currency_id
              : undefined,
          paymentId:
            typeof payment?.id === 'string' || typeof payment?.id === 'number'
              ? String(payment.id)
              : undefined,
          paymentStatus: typeof payment?.status === 'string' ? payment.status : undefined,
        },
      };
    }

    return {
      gateway: PaymentGateway.MERCADO_PAGO,
      event,
      status: 'unknown',
      statusResolution: {
        kind: 'unknown',
        rawStatus: 'unknown',
      },
    };
  }

  validateWebhookSignature(payload: any, signature: string): boolean {
    // Mercado Pago envia x-signature no formato: 'ts=<timestamp>,v1=<hash>'
    // O hash é HMAC-SHA256 de 'id;<dataId>;ts;<timestamp>' com a webhookSecret.
    // Referência: https://www.mercadopago.com.br/developers/pt/docs/your-integrations/notifications/webhooks
    if (!this.webhookSecret) {
      this.logger.warn('⚠️ MercadoPago: webhookSecret não configurado — não é possível validar assinatura');
      return false;
    }

    try {
      // Extrair ts e v1 do header
      const parts: Record<string, string> = {};
      for (const part of signature.split(',')) {
        const [k, v] = part.split('=');
        if (k && v) parts[k.trim()] = v.trim();
      }

      const ts = parts['ts'];
      const v1 = parts['v1'];

      if (!ts || !v1) {
        this.logger.warn('⚠️ MercadoPago: formato de assinatura inválido');
        return false;
      }

      // Construir manifest: id;<dataId>;ts;<timestamp>
      const dataId: string = payload?.data?.id ? String(payload.data.id) : '';
      const manifest = `id:${dataId};request-id:;ts:${ts};`;

      const expected = createHmac('sha256', this.webhookSecret)
        .update(manifest)
        .digest('hex');

      // Comparação segura (timing-safe)
      if (expected.length !== v1.length) return false;
      const expectedBuf = Buffer.from(expected, 'hex');
      const receivedBuf = Buffer.from(v1, 'hex');
      if (expectedBuf.length !== receivedBuf.length) return false;

      const { timingSafeEqual } = require('crypto') as typeof import('crypto');
      return timingSafeEqual(expectedBuf, receivedBuf);
    } catch (err) {
      this.logger.error('❌ MercadoPago: erro ao validar assinatura', err);
      return false;
    }
  }
}

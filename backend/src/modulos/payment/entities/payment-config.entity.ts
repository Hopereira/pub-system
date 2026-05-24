import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Gateways de pagamento suportados
 */
export enum PaymentGateway {
  MERCADO_PAGO = 'mercado_pago',
  PAGSEGURO = 'pagseguro',
  PICPAY = 'picpay',
}

/**
 * Status de homologação do gateway.
 *
 * - HOMOLOGATED: testado e aprovado em sandbox + produção. Pode ser ativado.
 * - SANDBOX_ONLY: testado apenas em sandbox. Pode ser habilitado em sandbox.
 *   Produção bloqueada até homologação completa.
 * - UI_DISABLED: não apresentar ao usuário final como opção de pagamento.
 *   Pode existir no banco mas não é exibido na página de upgrade.
 * - BACKEND_DISABLED: rejeitado no backend mesmo se receber requisição.
 *   Usado para gateways com integração incompleta ou sem sandbox testado.
 * - NOT_IMPLEMENTED: código-esqueleto existe mas endpoint real não foi implementado.
 */
export enum GatewayHomologationStatus {
  HOMOLOGATED = 'HOMOLOGATED',
  SANDBOX_ONLY = 'SANDBOX_ONLY',
  UI_DISABLED = 'UI_DISABLED',
  BACKEND_DISABLED = 'BACKEND_DISABLED',
  NOT_IMPLEMENTED = 'NOT_IMPLEMENTED',
}

/**
 * PaymentConfig - Configuração global dos gateways de pagamento
 * 
 * Gerenciado pelo Super Admin para configurar credenciais
 * e ativar/desativar gateways na plataforma.
 */
@Entity('payment_configs')
export class PaymentConfig {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'enum',
    enum: PaymentGateway,
    unique: true,
  })
  gateway: PaymentGateway;

  @Column({ default: false })
  enabled: boolean;

  @Column({ default: false })
  sandbox: boolean;

  @Column({ type: 'text', nullable: true })
  publicKey: string;

  @Column({ type: 'text', nullable: true })
  accessToken: string;

  @Column({ type: 'text', nullable: true })
  secretKey: string;

  @Column({ type: 'text', nullable: true })
  webhookSecret: string;

  @Column({ type: 'jsonb', nullable: true })
  additionalConfig: Record<string, any>;

  @Column({
    type: 'varchar',
    nullable: true,
    default: GatewayHomologationStatus.NOT_IMPLEMENTED,
  })
  homologationStatus: GatewayHomologationStatus;

  @Column({ nullable: true })
  displayName: string;

  @Column({ nullable: true })
  logoUrl: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

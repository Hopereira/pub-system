-- PubSystem static bootstrap baseline v1; provenance: entity snapshot at commit 08e204138f8faa12b2c85faf6a2bf1e7dcdebc73.
-- That historical active migration directory contained 1707660000000 and 1709766000000 only.
-- The entity snapshot supplies the schema that those upgrade migrations assumed already existed.
-- This checked-in SQL is the installation artifact; runtime does not use synchronize/schema:sync.
-- All registered TypeORM migrations still execute and write their own history rows; this SQL never fabricates history.
-- Tenant FKs and simple tenant_id indexes for these operational tables are intentionally left for migration 1709766000000.
-- Run only through the fail-closed bootstrap runner against a truly empty public schema.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TYPE "public"."tenants_status_enum" AS ENUM('ATIVO', 'INATIVO', 'SUSPENSO', 'TRIAL');

CREATE TYPE "public"."tenants_plano_enum" AS ENUM('FREE', 'BASIC', 'PRO', 'ENTERPRISE');

CREATE TABLE "tenants" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "nome" character varying(255) NOT NULL, "slug" character varying(100) NOT NULL, "cnpj" character varying(18), "status" "public"."tenants_status_enum" NOT NULL DEFAULT 'ATIVO', "plano" "public"."tenants_plano_enum" NOT NULL DEFAULT 'FREE', "config" jsonb, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_2310ecc5cb8be427097154b18fc" UNIQUE ("slug"), CONSTRAINT "PK_53be67a04681c66b87ee27c9321" PRIMARY KEY ("id"));

CREATE UNIQUE INDEX "idx_tenants_slug" ON "tenants" ("slug");

CREATE INDEX "idx_tenants_status" ON "tenants" ("status");

CREATE TABLE "empresas" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "cnpj" character varying, "nomeFantasia" character varying NOT NULL, "razaoSocial" character varying NOT NULL, "telefone" character varying, "endereco" character varying, "slug" character varying(100), "ativo" boolean NOT NULL DEFAULT true, CONSTRAINT "UQ_f5ed71aeb4ef47f95df5f8830b8" UNIQUE ("cnpj"), CONSTRAINT "UQ_b358e930f7a4be79beb05c2cf82" UNIQUE ("slug"), CONSTRAINT "PK_ce7b122b37c6499bfd6520873e1" PRIMARY KEY ("id"));


CREATE UNIQUE INDEX "idx_empresas_slug" ON "empresas" ("slug");

CREATE TABLE "pontos_entrega" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "nome" character varying(100) NOT NULL, "descricao" text, "ativo" boolean NOT NULL DEFAULT true, "posicao" json, "tamanho" json, "mesa_proxima_id" uuid, "ambiente_atendimento_id" uuid, "ambiente_preparo_id" uuid NOT NULL, "empresa_id" uuid NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_68df8520a28d09d8a72f37442f3" PRIMARY KEY ("id"));


CREATE TABLE "clientes" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "cpf" character varying(14) NOT NULL, "nome" character varying NOT NULL, "email" character varying, "celular" character varying, "ambiente_id" uuid, "ponto_entrega_id" uuid, CONSTRAINT "PK_d76bf3571d906e4e86470482c08" PRIMARY KEY ("id"));


CREATE INDEX "idx_cliente_cpf" ON "clientes" ("cpf");

CREATE UNIQUE INDEX "idx_cliente_cpf_tenant" ON "clientes" ("cpf", "tenant_id");

CREATE TABLE "produtos" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "nome" character varying NOT NULL, "descricao" character varying, "preco" numeric(10,2) NOT NULL, "categoria" character varying NOT NULL, "urlImagem" character varying(512), "ativo" boolean NOT NULL DEFAULT true, "ambienteId" uuid, CONSTRAINT "PK_a5d976312809192261ed96174f3" PRIMARY KEY ("id"));


CREATE TYPE "public"."itens_pedido_status_enum" AS ENUM('FEITO', 'EM_PREPARO', 'QUASE_PRONTO', 'PRONTO', 'RETIRADO', 'ENTREGUE', 'CANCELADO', 'DEIXADO_NO_AMBIENTE');

CREATE TABLE "itens_pedido" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "quantidade" integer NOT NULL DEFAULT '1', "precoUnitario" numeric(10,2) NOT NULL, "observacao" character varying(255), "status" "public"."itens_pedido_status_enum" NOT NULL DEFAULT 'FEITO', "motivoCancelamento" character varying(255), "ambiente_retirada_id" uuid, "iniciadoEm" TIMESTAMP, "prontoEm" TIMESTAMP, "quase_pronto_em" TIMESTAMP, "retirado_em" TIMESTAMP, "entregueEm" TIMESTAMP, "retirado_por_garcom_id" uuid, "garcom_entrega_id" uuid, "tempoentregaminutos" integer, "tempo_preparo_minutos" integer, "tempo_reacao_minutos" integer, "tempo_entrega_final_minutos" integer, "pedidoId" uuid, "produtoId" uuid, CONSTRAINT "chk_quantidade_positiva" CHECK ("quantidade" > 0), CONSTRAINT "PK_34ba752329a604381e367c431ff" PRIMARY KEY ("id"));


CREATE INDEX "idx_item_pedido_status" ON "itens_pedido" ("status");

CREATE TYPE "public"."pedidos_status_enum" AS ENUM('FEITO', 'EM_PREPARO', 'QUASE_PRONTO', 'PRONTO', 'RETIRADO', 'ENTREGUE', 'CANCELADO', 'DEIXADO_NO_AMBIENTE');

CREATE TABLE "pedidos" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "status" "public"."pedidos_status_enum" NOT NULL DEFAULT 'FEITO', "total" numeric(10,2) NOT NULL DEFAULT '0', "data" TIMESTAMP NOT NULL DEFAULT now(), "motivoCancelamento" character varying(255), "criado_por_id" uuid, "criado_por_tipo" character varying(20) NOT NULL DEFAULT 'CLIENTE', "entregue_por_id" uuid, "entregue_em" TIMESTAMP, "tempo_total_minutos" integer, "comandaId" uuid, CONSTRAINT "PK_ebb5680ed29a24efdc586846725" PRIMARY KEY ("id"));


CREATE INDEX "idx_pedido_data" ON "pedidos" ("data");

CREATE TABLE "paginas_evento" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "titulo" character varying(100) NOT NULL, "url_imagem" text, "ativa" boolean NOT NULL DEFAULT true, "criado_em" TIMESTAMP NOT NULL DEFAULT now(), "atualizado_em" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_9cd8a83a55186b10f83ffea76bc" PRIMARY KEY ("id"));


CREATE TABLE "comanda_agregados" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "comanda_id" uuid NOT NULL, "nome" character varying(100) NOT NULL, "cpf" character varying(11), "ordem" integer NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_d3c32f25ada31514da3507e9a7a" PRIMARY KEY ("id"));


CREATE TYPE "public"."comandas_status_enum" AS ENUM('ABERTA', 'FECHADA', 'PAGA');

CREATE TABLE "comandas" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "status" "public"."comandas_status_enum" NOT NULL DEFAULT 'ABERTA', "dataAbertura" TIMESTAMP NOT NULL DEFAULT now(), "ponto_entrega_id" uuid, "criado_por_id" uuid, "criado_por_tipo" character varying(20) NOT NULL DEFAULT 'CLIENTE', "mesaId" uuid, "clienteId" uuid, "paginaEventoId" uuid, CONSTRAINT "PK_f2a79c4679e1b8f6342d758f964" PRIMARY KEY ("id"));


CREATE INDEX "idx_comanda_status" ON "comandas" ("status");

CREATE INDEX "idx_comanda_data_abertura" ON "comandas" ("dataAbertura");

CREATE TYPE "public"."mesas_status_enum" AS ENUM('LIVRE', 'OCUPADA', 'RESERVADA', 'AGUARDANDO_PAGAMENTO');

CREATE TABLE "mesas" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "numero" integer NOT NULL, "status" "public"."mesas_status_enum" NOT NULL DEFAULT 'LIVRE', "posicao" json, "tamanho" json, "rotacao" integer DEFAULT '0', "ambiente_id" uuid, CONSTRAINT "PK_ccff054bd3dad6539869d03350c" PRIMARY KEY ("id"));


CREATE UNIQUE INDEX "idx_mesa_numero_ambiente_tenant" ON "mesas" ("numero", "ambiente_id", "tenant_id");

CREATE TYPE "public"."ambientes_tipo_enum" AS ENUM('PREPARO', 'ATENDIMENTO');

CREATE TABLE "ambientes" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "nome" character varying(100) NOT NULL, "descricao" text, "tipo" "public"."ambientes_tipo_enum" NOT NULL DEFAULT 'ATENDIMENTO', "is_ponto_de_retirada" boolean NOT NULL DEFAULT false, CONSTRAINT "PK_a90809c19133ae8e8739e6a0038" PRIMARY KEY ("id"));


CREATE UNIQUE INDEX "idx_ambiente_nome_tenant" ON "ambientes" ("nome", "tenant_id");

CREATE TYPE "public"."funcionarios_cargo_enum" AS ENUM('SUPER_ADMIN', 'ADMIN', 'GERENTE', 'CAIXA', 'GARCOM', 'COZINHEIRO', 'COZINHA', 'BARTENDER');

CREATE TYPE "public"."funcionarios_status_enum" AS ENUM('ATIVO', 'INATIVO');

CREATE TABLE "funcionarios" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "nome" character varying NOT NULL, "email" character varying NOT NULL, "senha" character varying NOT NULL, "cargo" "public"."funcionarios_cargo_enum" NOT NULL DEFAULT 'GARCOM', "status" "public"."funcionarios_status_enum" NOT NULL DEFAULT 'INATIVO', "telefone" character varying, "endereco" character varying, "foto_url" character varying, "empresa_id" uuid, "ambiente_id" uuid, CONSTRAINT "PK_a6ee7c0e30d968db531ad073337" PRIMARY KEY ("id"));


CREATE INDEX "idx_funcionario_email" ON "funcionarios" ("email");

CREATE UNIQUE INDEX "idx_funcionario_email_tenant" ON "funcionarios" ("email", "tenant_id");

CREATE TABLE "refresh_tokens" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "token" text NOT NULL, "ipAddress" character varying(45), "userAgent" text, "expiresAt" TIMESTAMP NOT NULL, "revoked" boolean NOT NULL DEFAULT false, "revokedAt" TIMESTAMP, "revokedByIp" character varying(255), "replacedByToken" uuid, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "funcionarioId" uuid, CONSTRAINT "PK_7d8bee0204106019488c4c50ffa" PRIMARY KEY ("id"));


CREATE INDEX "IDX_cb9cd416f4938a02183b74bb18" ON "refresh_tokens" ("tenant_id", "funcionarioId");

CREATE TABLE "eventos" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "titulo" character varying NOT NULL, "descricao" text, "dataEvento" TIMESTAMP NOT NULL, "valor" numeric(10,2) NOT NULL DEFAULT '0', "urlImagem" character varying, "ativo" boolean NOT NULL DEFAULT true, "criado_em" TIMESTAMP NOT NULL DEFAULT now(), "atualizado_em" TIMESTAMP NOT NULL DEFAULT now(), "paginaEventoId" uuid, CONSTRAINT "PK_40d4a3c6a4bfd24280cb97a509e" PRIMARY KEY ("id"));


CREATE TABLE "turnos_funcionario" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "funcionario_id" uuid NOT NULL, "checkIn" TIMESTAMP NOT NULL, "checkOut" TIMESTAMP, "horasTrabalhadas" integer, "ativo" boolean NOT NULL DEFAULT true, "evento_id" uuid, "criadoEm" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_c3dcbbaf5963c296e2ca1370d01" PRIMARY KEY ("id")); COMMENT ON COLUMN "turnos_funcionario"."horasTrabalhadas" IS 'Tempo trabalhado em minutos';


CREATE INDEX "idx_turno_funcionario_ativo" ON "turnos_funcionario" ("funcionario_id", "ativo");

CREATE TABLE "plans" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "code" character varying(50) NOT NULL, "name" character varying(100) NOT NULL, "description" text, "priceMonthly" numeric(10,2) NOT NULL DEFAULT '0', "priceYearly" numeric(10,2) NOT NULL DEFAULT '0', "features" jsonb NOT NULL DEFAULT '[]', "limits" jsonb NOT NULL DEFAULT '{}', "isActive" boolean NOT NULL DEFAULT true, "isPopular" boolean NOT NULL DEFAULT false, "sortOrder" integer NOT NULL DEFAULT '0', "metadata" jsonb, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_95f7ef3fc4c31a3545b4d825dd4" UNIQUE ("code"), CONSTRAINT "PK_3720521a81c7c24fe9b7202ba61" PRIMARY KEY ("id"));

CREATE UNIQUE INDEX "idx_plans_code" ON "plans" ("code");

CREATE TABLE "retiradas_itens" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "item_pedido_id" uuid NOT NULL, "garcom_id" uuid NOT NULL, "ambiente_id" uuid NOT NULL, "retirado_em" TIMESTAMP NOT NULL DEFAULT now(), "tempo_reacao_minutos" integer, "observacao" text, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_b4d9e4cc8743b8216c7ce3a5d20" PRIMARY KEY ("id"));


CREATE TYPE "public"."payment_configs_gateway_enum" AS ENUM('mercado_pago', 'pagseguro', 'picpay');

CREATE TABLE "payment_configs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "gateway" "public"."payment_configs_gateway_enum" NOT NULL, "enabled" boolean NOT NULL DEFAULT false, "sandbox" boolean NOT NULL DEFAULT false, "publicKey" text, "accessToken" text, "secretKey" text, "webhookSecret" text, "additionalConfig" jsonb, "displayName" character varying, "logoUrl" character varying, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_88546719e0c3a58fcb206c341b1" UNIQUE ("gateway"), CONSTRAINT "PK_e7ba20b0ab1759fa24f99cca996" PRIMARY KEY ("id"));

CREATE TYPE "public"."subscriptions_plano_enum" AS ENUM('FREE', 'BASIC', 'PRO', 'ENTERPRISE');

CREATE TYPE "public"."subscriptions_status_enum" AS ENUM('active', 'pending', 'cancelled', 'expired', 'trial');

CREATE TYPE "public"."subscriptions_billingcycle_enum" AS ENUM('monthly', 'yearly');

CREATE TYPE "public"."subscriptions_gateway_enum" AS ENUM('mercado_pago', 'pagseguro', 'picpay');

CREATE TABLE "subscriptions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "tenantId" uuid NOT NULL, "plano" "public"."subscriptions_plano_enum" NOT NULL, "status" "public"."subscriptions_status_enum" NOT NULL DEFAULT 'pending', "billingCycle" "public"."subscriptions_billingcycle_enum" NOT NULL DEFAULT 'monthly', "gateway" "public"."subscriptions_gateway_enum", "price" numeric(10,2) NOT NULL, "externalSubscriptionId" character varying, "externalCustomerId" character varying, "currentPeriodStart" TIMESTAMP, "currentPeriodEnd" TIMESTAMP, "trialEndsAt" TIMESTAMP, "cancelledAt" TIMESTAMP, "cancellationReason" character varying, "metadata" jsonb, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_a87248d73155605cf782be9ee5e" PRIMARY KEY ("id"));

CREATE TYPE "public"."payment_transactions_gateway_enum" AS ENUM('mercado_pago', 'pagseguro', 'picpay');

CREATE TYPE "public"."payment_transactions_type_enum" AS ENUM('subscription', 'upgrade', 'downgrade', 'renewal', 'refund');

CREATE TYPE "public"."payment_transactions_status_enum" AS ENUM('pending', 'approved', 'rejected', 'refunded', 'cancelled', 'in_process');

CREATE TABLE "payment_transactions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "subscriptionId" uuid, "tenantId" uuid NOT NULL, "gateway" "public"."payment_transactions_gateway_enum" NOT NULL, "type" "public"."payment_transactions_type_enum" NOT NULL, "status" "public"."payment_transactions_status_enum" NOT NULL DEFAULT 'pending', "amount" numeric(10,2) NOT NULL, "currency" character varying NOT NULL DEFAULT 'BRL', "externalPaymentId" character varying, "externalTransactionId" character varying, "paymentMethod" character varying, "description" text, "failureReason" text, "gatewayResponse" jsonb, "metadata" jsonb, "ipAddress" character varying, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_d32b3c6b0d2c1d22604cbcc8c49" PRIMARY KEY ("id"));

CREATE TYPE "public"."medalhas_tipo_enum" AS ENUM('VELOCISTA', 'MARATONISTA', 'PONTUAL', 'MVP', 'CONSISTENTE', 'ROOKIE');

CREATE TYPE "public"."medalhas_nivel_enum" AS ENUM('bronze', 'prata', 'ouro');

CREATE TABLE "medalhas" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "tipo" "public"."medalhas_tipo_enum" NOT NULL, "nome" character varying(100) NOT NULL, "descricao" text NOT NULL, "icone" character varying(50) NOT NULL, "nivel" "public"."medalhas_nivel_enum" NOT NULL, "requisitos" jsonb NOT NULL, "ativo" boolean NOT NULL DEFAULT true, "criado_em" TIMESTAMP NOT NULL DEFAULT now(), "atualizado_em" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_29c41ddb6a5b20779a6b0a01ba9" PRIMARY KEY ("id"));


CREATE TABLE "layouts_estabelecimento" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "ambiente_id" uuid NOT NULL, "width" integer NOT NULL DEFAULT '1200', "height" integer NOT NULL DEFAULT '800', "backgroundImage" character varying, "gridSize" integer NOT NULL DEFAULT '20', "criadoEm" TIMESTAMP NOT NULL DEFAULT now(), "atualizadoEm" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_7de8081074358c3a62689f624e7" PRIMARY KEY ("id"));


CREATE TABLE "medalhas_garcons" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "funcionario_id" uuid NOT NULL, "medalha_id" uuid NOT NULL, "conquistada_em" TIMESTAMP NOT NULL DEFAULT now(), "metadata" jsonb, CONSTRAINT "PK_afeca028159a330687014538a26" PRIMARY KEY ("id"));


CREATE TYPE "public"."movimentacoes_caixa_tipo_enum" AS ENUM('ABERTURA', 'VENDA', 'SANGRIA', 'SUPRIMENTO', 'FECHAMENTO');

CREATE TYPE "public"."movimentacoes_caixa_formapagamento_enum" AS ENUM('DINHEIRO', 'PIX', 'DEBITO', 'CREDITO', 'VALE_REFEICAO', 'VALE_ALIMENTACAO');

CREATE TABLE "movimentacoes_caixa" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "abertura_caixa_id" uuid NOT NULL, "tipo" "public"."movimentacoes_caixa_tipo_enum" NOT NULL, "data" date NOT NULL, "hora" TIME NOT NULL, "valor" numeric(10,2) NOT NULL, "formaPagamento" "public"."movimentacoes_caixa_formapagamento_enum", "descricao" text NOT NULL, "funcionario_id" uuid NOT NULL, "comanda_id" character varying, "comanda_numero" character varying, "criadoEm" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_0b1f15ea93e657fd1c512258629" PRIMARY KEY ("id"));


CREATE INDEX "idx_movimentacao_data" ON "movimentacoes_caixa" ("data");

CREATE TYPE "public"."aberturas_caixa_status_enum" AS ENUM('ABERTO', 'FECHADO', 'CONFERENCIA');

CREATE TABLE "aberturas_caixa" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "turno_funcionario_id" uuid NOT NULL, "funcionario_id" uuid NOT NULL, "dataAbertura" date NOT NULL, "horaAbertura" TIME NOT NULL, "valorInicial" numeric(10,2) NOT NULL DEFAULT '0', "observacao" text, "status" "public"."aberturas_caixa_status_enum" NOT NULL DEFAULT 'ABERTO', "criadoEm" TIMESTAMP NOT NULL DEFAULT now(), "atualizadoEm" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_5b10db9126cb1729b2425e01f78" PRIMARY KEY ("id"));


CREATE TABLE "sangrias" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "abertura_caixa_id" uuid NOT NULL, "turno_funcionario_id" uuid NOT NULL, "funcionario_id" uuid NOT NULL, "dataSangria" date NOT NULL, "horaSangria" TIME NOT NULL, "valor" numeric(10,2) NOT NULL, "motivo" character varying(255) NOT NULL, "observacao" text, "autorizadoPor" character varying(255), "autorizadoCargo" character varying(50), "criadoEm" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_8b06fa757851ce63aac62ae5c46" PRIMARY KEY ("id"));


CREATE TYPE "public"."fechamentos_caixa_status_enum" AS ENUM('ABERTO', 'FECHADO', 'CONFERENCIA');

CREATE TABLE "fechamentos_caixa" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "abertura_caixa_id" uuid NOT NULL, "turno_funcionario_id" uuid NOT NULL, "funcionario_id" uuid NOT NULL, "dataFechamento" date NOT NULL, "horaFechamento" TIME NOT NULL, "valorEsperadoDinheiro" numeric(10,2) NOT NULL DEFAULT '0', "valorEsperadoPix" numeric(10,2) NOT NULL DEFAULT '0', "valorEsperadoDebito" numeric(10,2) NOT NULL DEFAULT '0', "valorEsperadoCredito" numeric(10,2) NOT NULL DEFAULT '0', "valorEsperadoValeRefeicao" numeric(10,2) NOT NULL DEFAULT '0', "valorEsperadoValeAlimentacao" numeric(10,2) NOT NULL DEFAULT '0', "valorEsperadoTotal" numeric(10,2) NOT NULL DEFAULT '0', "valorInformadoDinheiro" numeric(10,2) NOT NULL DEFAULT '0', "valorInformadoPix" numeric(10,2) NOT NULL DEFAULT '0', "valorInformadoDebito" numeric(10,2) NOT NULL DEFAULT '0', "valorInformadoCredito" numeric(10,2) NOT NULL DEFAULT '0', "valorInformadoValeRefeicao" numeric(10,2) NOT NULL DEFAULT '0', "valorInformadoValeAlimentacao" numeric(10,2) NOT NULL DEFAULT '0', "valorInformadoTotal" numeric(10,2) NOT NULL DEFAULT '0', "diferencaDinheiro" numeric(10,2) NOT NULL DEFAULT '0', "diferencaPix" numeric(10,2) NOT NULL DEFAULT '0', "diferencaDebito" numeric(10,2) NOT NULL DEFAULT '0', "diferencaCredito" numeric(10,2) NOT NULL DEFAULT '0', "diferencaValeRefeicao" numeric(10,2) NOT NULL DEFAULT '0', "diferencaValeAlimentacao" numeric(10,2) NOT NULL DEFAULT '0', "diferencaTotal" numeric(10,2) NOT NULL DEFAULT '0', "totalSangrias" numeric(10,2) NOT NULL DEFAULT '0', "quantidadeSangrias" integer NOT NULL DEFAULT '0', "quantidadeVendas" integer NOT NULL DEFAULT '0', "quantidadeComandasFechadas" integer NOT NULL DEFAULT '0', "ticketMedio" numeric(10,2) NOT NULL DEFAULT '0', "observacao" text, "status" "public"."fechamentos_caixa_status_enum" NOT NULL DEFAULT 'FECHADO', "criadoEm" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "REL_2df797d5e40e519f337118d2cc" UNIQUE ("abertura_caixa_id"), CONSTRAINT "PK_3274e49515343f73282c3e2a1ca" PRIMARY KEY ("id"));


CREATE TYPE "public"."audit_logs_action_enum" AS ENUM('CREATE', 'UPDATE', 'DELETE', 'LOGIN', 'LOGOUT', 'LOGIN_FAILED', 'PASSWORD_CHANGE', 'PERMISSION_CHANGE', 'EXPORT', 'IMPORT', 'ACCESS_DENIED');

CREATE TABLE "audit_logs" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "funcionarioEmail" character varying(255), "action" "public"."audit_logs_action_enum" NOT NULL, "entityName" character varying(100) NOT NULL, "entityId" uuid, "oldData" jsonb, "newData" jsonb, "ipAddress" character varying(45), "userAgent" text, "endpoint" character varying(255), "method" character varying(10), "description" text, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "funcionarioId" uuid, CONSTRAINT "PK_1bb179d048bbc581caa3b013439" PRIMARY KEY ("id"));


CREATE INDEX "IDX_c69efb19bf127c97e6740ad530" ON "audit_logs" ("createdAt");

CREATE INDEX "IDX_0ec936941eb8556fcd7a1f0eae" ON "audit_logs" ("action", "createdAt");

CREATE INDEX "IDX_c0ec52f017ac513f07ee6e749e" ON "audit_logs" ("entityName", "entityId");

CREATE INDEX "IDX_858118320f2c6de746cca2ccf6" ON "audit_logs" ("funcionarioId", "createdAt");

CREATE TABLE "avaliacoes" ("tenant_id" uuid, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "comandaId" uuid NOT NULL, "clienteId" uuid, "nota" integer NOT NULL, "comentario" text, "tempoEstadia" integer, "valorGasto" numeric(10,2) NOT NULL, "criadoEm" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_84647fe39434d93a8b0ced69d7a" PRIMARY KEY ("id"));




ALTER TABLE "pontos_entrega" ADD CONSTRAINT "FK_4c45ed8ec44343f2f94b1c212e4" FOREIGN KEY ("mesa_proxima_id") REFERENCES "mesas"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "pontos_entrega" ADD CONSTRAINT "FK_1d3445d603069f5294b1ea4d431" FOREIGN KEY ("ambiente_atendimento_id") REFERENCES "ambientes"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "pontos_entrega" ADD CONSTRAINT "FK_b49b5730f407a5a4f1eb871c977" FOREIGN KEY ("ambiente_preparo_id") REFERENCES "ambientes"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "pontos_entrega" ADD CONSTRAINT "FK_6ac1ee2694f3d444f34cb5c4f41" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE NO ACTION;


ALTER TABLE "clientes" ADD CONSTRAINT "FK_c11ca83284571d4840e27b997fa" FOREIGN KEY ("ambiente_id") REFERENCES "ambientes"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "clientes" ADD CONSTRAINT "FK_a28676f7112026235fa0f0648ae" FOREIGN KEY ("ponto_entrega_id") REFERENCES "pontos_entrega"("id") ON DELETE SET NULL ON UPDATE NO ACTION;


ALTER TABLE "produtos" ADD CONSTRAINT "FK_daf6d14dbfbb283e0a7741a3ba0" FOREIGN KEY ("ambienteId") REFERENCES "ambientes"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;


ALTER TABLE "itens_pedido" ADD CONSTRAINT "FK_ab2b96858c45196d22cce672215" FOREIGN KEY ("pedidoId") REFERENCES "pedidos"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "itens_pedido" ADD CONSTRAINT "FK_496c47b9befb817d2595f65a901" FOREIGN KEY ("produtoId") REFERENCES "produtos"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "itens_pedido" ADD CONSTRAINT "FK_33c85c6538e5dc530673159b92c" FOREIGN KEY ("ambiente_retirada_id") REFERENCES "ambientes"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "itens_pedido" ADD CONSTRAINT "FK_3bbdbd57bd0a3cb046c5fb40347" FOREIGN KEY ("retirado_por_garcom_id") REFERENCES "funcionarios"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "itens_pedido" ADD CONSTRAINT "FK_1e02e3a1ee45960fe7d96106604" FOREIGN KEY ("garcom_entrega_id") REFERENCES "funcionarios"("id") ON DELETE SET NULL ON UPDATE NO ACTION;


ALTER TABLE "pedidos" ADD CONSTRAINT "FK_361c6c207367cbe221559bec811" FOREIGN KEY ("comandaId") REFERENCES "comandas"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "pedidos" ADD CONSTRAINT "FK_4608742065d4e9a5d4af2508f4c" FOREIGN KEY ("criado_por_id") REFERENCES "funcionarios"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "pedidos" ADD CONSTRAINT "FK_3fffb9aad96e3a132561df14a04" FOREIGN KEY ("entregue_por_id") REFERENCES "funcionarios"("id") ON DELETE SET NULL ON UPDATE NO ACTION;



ALTER TABLE "comanda_agregados" ADD CONSTRAINT "FK_8364d92bed87e480932d1c38501" FOREIGN KEY ("comanda_id") REFERENCES "comandas"("id") ON DELETE CASCADE ON UPDATE NO ACTION;


ALTER TABLE "comandas" ADD CONSTRAINT "FK_daefbeebfbc0738515616077aa3" FOREIGN KEY ("mesaId") REFERENCES "mesas"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "comandas" ADD CONSTRAINT "FK_7f075e9a5fb43047f0b86c52142" FOREIGN KEY ("clienteId") REFERENCES "clientes"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "comandas" ADD CONSTRAINT "FK_2984edfd9a7f166586082fae74f" FOREIGN KEY ("ponto_entrega_id") REFERENCES "pontos_entrega"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "comandas" ADD CONSTRAINT "FK_679e9e0345e54f981b51034b4cf" FOREIGN KEY ("paginaEventoId") REFERENCES "paginas_evento"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "comandas" ADD CONSTRAINT "FK_f45c42043b75b51164429afe13b" FOREIGN KEY ("criado_por_id") REFERENCES "funcionarios"("id") ON DELETE SET NULL ON UPDATE NO ACTION;


ALTER TABLE "mesas" ADD CONSTRAINT "FK_12bb24cf56933ea8077059a09d8" FOREIGN KEY ("ambiente_id") REFERENCES "ambientes"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;



ALTER TABLE "funcionarios" ADD CONSTRAINT "FK_7bb6627315052ff194752287751" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "funcionarios" ADD CONSTRAINT "FK_3f4f865b4d45124a0a871610dff" FOREIGN KEY ("ambiente_id") REFERENCES "ambientes"("id") ON DELETE SET NULL ON UPDATE NO ACTION;


ALTER TABLE "refresh_tokens" ADD CONSTRAINT "FK_039d3fc73a2cb0218b1683c2a09" FOREIGN KEY ("funcionarioId") REFERENCES "funcionarios"("id") ON DELETE CASCADE ON UPDATE NO ACTION;


ALTER TABLE "eventos" ADD CONSTRAINT "FK_f0449752922ac3048bf729d8615" FOREIGN KEY ("paginaEventoId") REFERENCES "paginas_evento"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;


ALTER TABLE "turnos_funcionario" ADD CONSTRAINT "FK_d6bab954a914991d6dc375fb929" FOREIGN KEY ("funcionario_id") REFERENCES "funcionarios"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "turnos_funcionario" ADD CONSTRAINT "FK_6e216d4bdf0767f32c8c8074afa" FOREIGN KEY ("evento_id") REFERENCES "eventos"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;


ALTER TABLE "retiradas_itens" ADD CONSTRAINT "FK_06b0db0736e4cd8db7ef203e8d3" FOREIGN KEY ("item_pedido_id") REFERENCES "itens_pedido"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "retiradas_itens" ADD CONSTRAINT "FK_1ae5affc8f0d313a675b592b3b1" FOREIGN KEY ("garcom_id") REFERENCES "funcionarios"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "retiradas_itens" ADD CONSTRAINT "FK_ae569ce80e7952d38354888c800" FOREIGN KEY ("ambiente_id") REFERENCES "ambientes"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "subscriptions" ADD CONSTRAINT "FK_0c5fe8e5f9f4dd4a8c0134abc9c" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "payment_transactions" ADD CONSTRAINT "FK_aa196798389ceee121dc76cfaaf" FOREIGN KEY ("subscriptionId") REFERENCES "subscriptions"("id") ON DELETE SET NULL ON UPDATE NO ACTION;



ALTER TABLE "layouts_estabelecimento" ADD CONSTRAINT "FK_dc1dec68e33be2ae17adb7bb690" FOREIGN KEY ("ambiente_id") REFERENCES "ambientes"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;


ALTER TABLE "medalhas_garcons" ADD CONSTRAINT "FK_a84576cc6b2d9e3d655ad021379" FOREIGN KEY ("funcionario_id") REFERENCES "funcionarios"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "medalhas_garcons" ADD CONSTRAINT "FK_368d2f7f018554c1721b43f90c6" FOREIGN KEY ("medalha_id") REFERENCES "medalhas"("id") ON DELETE CASCADE ON UPDATE NO ACTION;


ALTER TABLE "movimentacoes_caixa" ADD CONSTRAINT "FK_ed394fea8cc946ff7d9b5b0365f" FOREIGN KEY ("abertura_caixa_id") REFERENCES "aberturas_caixa"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "movimentacoes_caixa" ADD CONSTRAINT "FK_315d05477347317e500c76ab851" FOREIGN KEY ("funcionario_id") REFERENCES "funcionarios"("id") ON DELETE CASCADE ON UPDATE NO ACTION;


ALTER TABLE "aberturas_caixa" ADD CONSTRAINT "FK_ad88632548e78c5fe2a136f54fa" FOREIGN KEY ("turno_funcionario_id") REFERENCES "turnos_funcionario"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "aberturas_caixa" ADD CONSTRAINT "FK_72d24fcf7e83a0c2fa4ccf3e33b" FOREIGN KEY ("funcionario_id") REFERENCES "funcionarios"("id") ON DELETE CASCADE ON UPDATE NO ACTION;


ALTER TABLE "sangrias" ADD CONSTRAINT "FK_d30159995ed0c6bb83d989e9e87" FOREIGN KEY ("abertura_caixa_id") REFERENCES "aberturas_caixa"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "sangrias" ADD CONSTRAINT "FK_394c0e8c1c7d436db9cb0351ea5" FOREIGN KEY ("turno_funcionario_id") REFERENCES "turnos_funcionario"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "sangrias" ADD CONSTRAINT "FK_363c2c9891a7ed129d65484a6b2" FOREIGN KEY ("funcionario_id") REFERENCES "funcionarios"("id") ON DELETE CASCADE ON UPDATE NO ACTION;


ALTER TABLE "fechamentos_caixa" ADD CONSTRAINT "FK_2df797d5e40e519f337118d2cc7" FOREIGN KEY ("abertura_caixa_id") REFERENCES "aberturas_caixa"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "fechamentos_caixa" ADD CONSTRAINT "FK_cfef48411b29c88b74bebc80069" FOREIGN KEY ("turno_funcionario_id") REFERENCES "turnos_funcionario"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "fechamentos_caixa" ADD CONSTRAINT "FK_497dc6b4fedac5912eb3d2fffbd" FOREIGN KEY ("funcionario_id") REFERENCES "funcionarios"("id") ON DELETE CASCADE ON UPDATE NO ACTION;


ALTER TABLE "audit_logs" ADD CONSTRAINT "FK_3eb1f4816fb0efc4ba38fddafe8" FOREIGN KEY ("funcionarioId") REFERENCES "funcionarios"("id") ON DELETE SET NULL ON UPDATE NO ACTION;


ALTER TABLE "avaliacoes" ADD CONSTRAINT "FK_8301c89eeb07a6f36b1c35ed478" FOREIGN KEY ("comandaId") REFERENCES "comandas"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "avaliacoes" ADD CONSTRAINT "FK_d510583fe3fdb55dbbc440bdb9e" FOREIGN KEY ("clienteId") REFERENCES "clientes"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

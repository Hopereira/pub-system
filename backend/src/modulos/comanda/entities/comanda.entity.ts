// Caminho: backend/src/modulos/comanda/entities/comanda.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  JoinColumn,
} from 'typeorm';
import { Mesa } from '../../mesa/entities/mesa.entity';
import { Cliente } from '../../cliente/entities/cliente.entity';
import { Pedido } from '../../pedido/entities/pedido.entity';
import { PaginaEvento } from '../../pagina-evento/entities/pagina-evento.entity';
import { PontoEntrega } from '../../ponto-entrega/entities/ponto-entrega.entity';
import { ComandaAgregado } from './comanda-agregado.entity';
import { Funcionario } from '../../funcionario/entities/funcionario.entity';
import { TenantAwareEntity } from '../../../common/tenant/entities/tenant-aware.entity';

export enum ComandaStatus {
  ABERTA = 'ABERTA',
  FECHADA = 'FECHADA',
  PAGA = 'PAGA',
}

@Entity('comandas')
export class Comanda extends TenantAwareEntity {
  @Column({ type: 'uuid', name: 'tenant_id', nullable: false })
  declare tenantId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  // ✅ CORREÇÃO DBA: Índice para busca de comandas abertas
  @Index('idx_comanda_status')
  @Column({ type: 'enum', enum: ComandaStatus, default: ComandaStatus.ABERTA })
  status: ComandaStatus;

  // ✅ CORREÇÃO DBA: Índice para relatórios por período
  @Index('idx_comanda_data_abertura')
  @CreateDateColumn()
  dataAbertura: Date;

  // Null for records closed before this field was introduced; historical
  // close times must not be inferred from cash movements.
  @Column({ type: 'timestamp', nullable: true })
  dataFechamento: Date | null;

  @ManyToOne(() => Mesa, (mesa) => mesa.comandas, {
    nullable: true,
  })
  mesa: Mesa;

  @ManyToOne(() => Cliente, (cliente) => cliente.comandas, {
    nullable: true,
  })
  cliente: Cliente;

  // Ponto de Entrega (alternativa a Mesa)
  @Column({ name: 'ponto_entrega_id', type: 'uuid', nullable: true })
  pontoEntregaId: string;

  @ManyToOne(() => PontoEntrega, (ponto) => ponto.comandas, {
    nullable: true,
  })
  @JoinColumn({ name: 'ponto_entrega_id' })
  pontoEntrega: PontoEntrega;

  // Agregados (familiares/amigos na mesma comanda)
  @OneToMany(() => ComandaAgregado, (agregado) => agregado.comanda, {
    cascade: true,
  })
  agregados: ComandaAgregado[];

  @OneToMany(() => Pedido, (pedido) => pedido.comanda)
  pedidos: Pedido[];

  @ManyToOne(() => PaginaEvento, { nullable: true })
  paginaEvento: PaginaEvento;

  // Rastreamento: Quem criou a comanda
  @Column({ name: 'criado_por_id', type: 'uuid', nullable: true })
  criadoPorId: string;

  @Column({
    name: 'criado_por_tipo',
    type: 'varchar',
    length: 20,
    default: 'CLIENTE',
  })
  criadoPorTipo: 'GARCOM' | 'CLIENTE';

  @ManyToOne(() => Funcionario, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'criado_por_id' })
  criadoPor: Funcionario;

}

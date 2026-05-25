import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  Index,
} from 'typeorm';
import { Funcionario } from '../../funcionario/entities/funcionario.entity';
import { Medalha } from './medalha.entity';
import { TenantAwareEntity } from '../../../common/tenant/entities/tenant-aware.entity';

@Entity('medalhas_garcons')
export class MedalhaGarcom extends TenantAwareEntity {
  @Column({ type: 'uuid', name: 'tenant_id', nullable: false })
  declare tenantId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'funcionario_id', type: 'uuid' })
  funcionarioId: string;

  @ManyToOne(() => Funcionario, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'funcionario_id' })
  funcionario: Funcionario;

  @Column({ name: 'medalha_id', type: 'uuid' })
  medalhaId: string;

  @ManyToOne(() => Medalha, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'medalha_id' })
  medalha: Medalha;

  @CreateDateColumn({ name: 'conquistada_em' })
  conquistadaEm: Date;

  @Column({ type: 'jsonb', nullable: true })
  metadata: {
    // Dados do momento da conquista
    valorAtingido?: number; // Ex: 50 entregas rápidas
    periodo?: string; // Ex: "07/11/2025"
    posicao?: number; // Ex: 1º lugar
    observacao?: string;
  };

}

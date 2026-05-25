// Caminho: backend/src/modulos/pagina-evento/entities/pagina-evento.entity.ts

import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { TenantAwareEntity } from '../../../common/tenant/entities/tenant-aware.entity';

@Entity('paginas_evento')
export class PaginaEvento extends TenantAwareEntity {
  @Column({ type: 'uuid', name: 'tenant_id', nullable: false })
  declare tenantId: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 100 })
  titulo: string;

  // ALTERAÇÃO AQUI: Adicionamos "nullable: true" para tornar a coluna opcional
  @Column({ type: 'text', name: 'url_imagem', nullable: true })
  urlImagem: string;

  @Column({ type: 'boolean', default: true })
  ativa: boolean;

  // Campos de tema para customização visual da landing page
  @Column({ 
    name: 'cor_primaria', 
    length: 7, 
    nullable: true,
    default: '#7c3aed' // violet-600 padrão
  })
  corPrimaria: string;

  @Column({ 
    name: 'fonte', 
    length: 50, 
    nullable: true,
    default: 'Inter'
  })
  fonte: string;

  @Column({ 
    name: 'tamanho_fonte', 
    type: 'int', 
    nullable: true,
    default: 24 // 24px padrão para o título
  })
  tamanhoFonte: number;

  @CreateDateColumn({ name: 'criado_em' })
  criadoEm: Date;

  @UpdateDateColumn({ name: 'atualizado_em' })
  atualizadoEm: Date;

}

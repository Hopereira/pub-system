import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Empresa } from './entities/empresa.entity';
import { EmpresaService } from './empresa.service';
import { EmpresaController } from './empresa.controller';
import { EmpresaRepository } from './empresa.repository';
import { Tenant } from '../../common/tenant/entities/tenant.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Empresa, Tenant])],
  controllers: [EmpresaController],
  providers: [EmpresaService, EmpresaRepository],
  exports: [EmpresaService, EmpresaRepository],
})
export class EmpresaModule {}

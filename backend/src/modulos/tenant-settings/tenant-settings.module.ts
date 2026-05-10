import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StorageModule } from '../../shared/storage/storage.module';
import { TenantSettingsController } from './tenant-settings.controller';
import { TenantSettingsService } from './tenant-settings.service';
import { Produto } from '../produto/entities/produto.entity';
import { Evento } from '../evento/entities/evento.entity';
import { PaginaEvento } from '../pagina-evento/entities/pagina-evento.entity';
import { Funcionario } from '../funcionario/entities/funcionario.entity';
import { Mesa } from '../mesa/entities/mesa.entity';
import { Ambiente } from '../ambiente/entities/ambiente.entity';
import { Empresa } from '../empresa/entities/empresa.entity';

@Module({
  imports: [
    StorageModule,
    TypeOrmModule.forFeature([
      Produto,
      Evento,
      PaginaEvento,
      Funcionario,
      Mesa,
      Ambiente,
      Empresa,
    ]),
  ],
  controllers: [TenantSettingsController],
  providers: [TenantSettingsService],
})
export class TenantSettingsModule {}

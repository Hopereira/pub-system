import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CaixaController } from './caixa.controller';
import { CaixaService } from './caixa.service';
import { AberturaCaixa } from './entities/abertura-caixa.entity';
import { FechamentoCaixa } from './entities/fechamento-caixa.entity';
import { Sangria } from './entities/sangria.entity';
import { MovimentacaoCaixa } from './entities/movimentacao-caixa.entity';
import { TurnoFuncionario } from '../turno/entities/turno-funcionario.entity';
import { Comanda } from '../comanda/entities/comanda.entity';
import { ComandaRepository } from '../comanda/comanda.repository';
import { PedidoModule } from '../pedido/pedido.module';
import { TurnoModule } from '../turno/turno.module';
import { AuthModule } from '../../auth/auth.module';
import {
  AberturaCaixaRepository,
  FechamentoCaixaRepository,
  SangriaRepository,
  MovimentacaoCaixaRepository,
} from './repositories';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AberturaCaixa,
      FechamentoCaixa,
      Sangria,
      MovimentacaoCaixa,
      TurnoFuncionario,
      Comanda,
    ]),
    forwardRef(() => PedidoModule),
    TurnoModule,
    AuthModule,
  ],
  controllers: [CaixaController],
  providers: [
    CaixaService,
    AberturaCaixaRepository,
    FechamentoCaixaRepository,
    SangriaRepository,
    MovimentacaoCaixaRepository,
    ComandaRepository,
  ],
  exports: [CaixaService],
})
export class CaixaModule {}

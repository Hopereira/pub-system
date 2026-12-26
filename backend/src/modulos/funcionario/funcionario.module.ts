import { forwardRef, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { FuncionarioService } from './funcionario.service';
import { FuncionarioController } from './funcionario.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Funcionario } from './entities/funcionario.entity';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { StorageModule } from 'src/shared/storage/storage.module';
import { FuncionarioRepository } from './funcionario.repository';
import { FuncionariosGateway } from './funcionarios.gateway';
import { AuthModule } from '../../auth/auth.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Funcionario]),
    ConfigModule,
    StorageModule,
    forwardRef(() => AuthModule),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: async (configService: ConfigService) => ({
        secret: configService.getOrThrow<string>('JWT_SECRET'),
        signOptions: { expiresIn: '1h' },
      }),
    }),
  ],
  controllers: [FuncionarioController],
  providers: [FuncionarioService, FuncionarioRepository, FuncionariosGateway],
  exports: [FuncionarioService, FuncionarioRepository, FuncionariosGateway],
})
export class FuncionarioModule {}

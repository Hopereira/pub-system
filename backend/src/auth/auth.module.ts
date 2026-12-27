import { forwardRef, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FuncionarioModule } from 'src/modulos/funcionario/funcionario.module';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { CreateSuperAdminController } from './create-super-admin.controller';
import { JwtStrategy } from './strategies/jwt.strategy';
import { RefreshTokenService } from './refresh-token.service';
import { RefreshTokenCleanupService } from './refresh-token-cleanup.service';
import { RefreshToken } from './entities/refresh-token.entity';
import { PasswordReset } from './entities/password-reset.entity';
import { Funcionario } from '../modulos/funcionario/entities/funcionario.entity';
import { TurnoFuncionario } from '../modulos/turno/entities/turno-funcionario.entity';
import { PasswordResetService } from './password-reset.service';
import { PasswordResetController } from './password-reset.controller';
import { EmployeeSessionGuard } from './guards/employee-session.guard';
import { SocketSessionRegistry } from './socket-session-registry';

@Module({
  imports: [
    TypeOrmModule.forFeature([RefreshToken, PasswordReset, Funcionario, TurnoFuncionario]),
    forwardRef(() => FuncionarioModule),
    PassportModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: async (configService: ConfigService) => ({
        secret: configService.getOrThrow<string>('JWT_SECRET'),
        signOptions: { expiresIn: '1h' },
      }),
    }),
  ],
  providers: [AuthService, RefreshTokenService, RefreshTokenCleanupService, PasswordResetService, JwtStrategy, EmployeeSessionGuard, SocketSessionRegistry],
  controllers: [AuthController, CreateSuperAdminController, PasswordResetController],
  exports: [AuthService, RefreshTokenService, PasswordResetService, EmployeeSessionGuard, SocketSessionRegistry],
})
export class AuthModule {}

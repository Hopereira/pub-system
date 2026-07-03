import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Cargo } from '../../modulos/funcionario/enums/cargo.enum';

@Injectable()
export class SuperAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (user?.cargo !== Cargo.SUPER_ADMIN && user?.cargo !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Acesso restrito ao Super Admin');
    }

    return true;
  }
}

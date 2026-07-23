import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { EventoController } from './evento.controller';

describe('EventoController roles', () => {
  const reflector = new Reflector();
  const allowed = [Cargo.ADMIN, Cargo.GERENTE];
  const controller = new EventoController({} as any);

  it.each([
    ['uploadImagem', controller.uploadImagem],
    ['create', controller.create],
    ['findAll', controller.findAll],
    ['update', controller.update],
    ['remove', controller.remove],
    ['findOne', controller.findOne],
  ])('%s permite ADMIN e GERENTE', (_name, handler) => {
    const roles = reflector.getAllAndOverride<Cargo[]>(ROLES_KEY, [handler, EventoController]);
    expect(roles).toEqual(allowed);
  });
});

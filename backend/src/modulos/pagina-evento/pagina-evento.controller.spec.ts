import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';
import { Feature, REQUIRE_FEATURE_KEY } from '../../common/tenant';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { PaginaEventoController } from './pagina-evento.controller';

describe('PaginaEventoController roles', () => {
  const reflector = new Reflector();
  const allowed = [Cargo.ADMIN, Cargo.GERENTE];
  const controller = new PaginaEventoController({} as any);

  it.each([
    ['create', controller.create],
    ['findAll', controller.findAll],
    ['findOne', controller.findOne],
    ['update', controller.update],
    ['remove', controller.remove],
    ['uploadMedia', controller.uploadMedia],
  ])('%s permite ADMIN e GERENTE', (_name, handler) => {
    const roles = reflector.getAllAndOverride<Cargo[]>(ROLES_KEY, [handler, PaginaEventoController]);
    expect(roles).toEqual(allowed);
    const features = reflector.getAllAndOverride<Feature[]>(REQUIRE_FEATURE_KEY, [handler, PaginaEventoController]);
    expect(features).toEqual([Feature.CARDAPIO_DIGITAL]);
  });
});

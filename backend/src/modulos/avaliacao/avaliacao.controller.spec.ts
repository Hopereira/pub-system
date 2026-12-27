import { AvaliacaoController } from './avaliacao.controller';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';
import { Cargo } from '../funcionario/enums/cargo.enum';

describe('AvaliacaoController role access', () => {
  it('allows GERENTE to load the dashboard daily satisfaction statistics', () => {
    const roles = Reflect.getMetadata(
      ROLES_KEY,
      AvaliacaoController.prototype.getEstatisticasDoDia,
    ) as Cargo[];

    expect(roles).toContain(Cargo.GERENTE);
  });
});

import { PUBLIC_COMANDA_ACCESS_METADATA_KEY } from './public-comanda.constants';
import {
  PublicComandaAccess,
  isValidPublicComandaAccessOptions,
} from './public-comanda.decorator';

describe('PublicComandaAccess', () => {
  it('registra origem param e chave explicitamente', () => {
    class TestController {
      handler() {}
    }

    const descriptor = Object.getOwnPropertyDescriptor(TestController.prototype, 'handler');
    PublicComandaAccess({ comandaIdFrom: 'param', key: 'id' })(
      TestController.prototype,
      'handler',
      descriptor!,
    );

    expect(Reflect.getMetadata(PUBLIC_COMANDA_ACCESS_METADATA_KEY, descriptor!.value)).toEqual({
      comandaIdFrom: 'param',
      key: 'id',
    });
  });

  it('aceita origem body com chave explícita', () => {
    expect(isValidPublicComandaAccessOptions({ comandaIdFrom: 'body', key: 'comandaId' })).toBe(
      true,
    );
  });

  it.each([
    undefined,
    { comandaIdFrom: 'query', key: 'id' },
    { comandaIdFrom: 'param', key: '' },
    { comandaIdFrom: 'param', key: '   ' },
  ])('rejeita configuração inválida: %p', (options) => {
    expect(() => PublicComandaAccess(options as any)).toThrow(TypeError);
    expect(isValidPublicComandaAccessOptions(options as any)).toBe(false);
  });
});

import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateClienteRapidoDto } from './create-cliente-rapido.dto';

describe('CreateClienteRapidoDto', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  const metadata = {
    type: 'body' as const,
    metatype: CreateClienteRapidoDto,
    data: '',
  };

  it('aceita somente a identidade mínima do cliente', async () => {
    await expect(
      pipe.transform(
        {
          nome: 'Cliente DTO',
          cpf: '52998224725',
          telefone: '11987654321',
        },
        metadata,
      ),
    ).resolves.toMatchObject({
      nome: 'Cliente DTO',
      cpf: '52998224725',
      telefone: '11987654321',
    });
  });

  it.each([
    ['ambienteId', { ambienteId: '00000000-0000-4000-8000-000000000000' }],
    ['pontoEntregaId', { pontoEntregaId: '00000000-0000-4000-8000-000000000001' }],
    [
      'ambienteId e pontoEntregaId',
      {
        ambienteId: '00000000-0000-4000-8000-000000000000',
        pontoEntregaId: '00000000-0000-4000-8000-000000000001',
      },
    ],
  ])('rejeita %s como campo fora do contrato', async (_label, extraFields) => {
    const transform = pipe.transform(
      {
        nome: 'Cliente DTO inválido',
        cpf: '52998224725',
        ...extraFields,
      },
      metadata,
    );

    await expect(transform).rejects.toBeInstanceOf(BadRequestException);
    await expect(transform).rejects.toMatchObject({
      response: expect.objectContaining({ statusCode: 400 }),
    });
  });
});

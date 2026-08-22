import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(
  path.join(process.cwd(), 'src/app/(cliente)/acesso-cliente/[comandaId]/resumo/page.tsx'),
  'utf8',
);

describe('resumo bootstrap boundary', () => {
  it('keeps the summary consumer behind the comanda-scoped boundary', () => {
    expect(source).toContain('useParams<{ comandaId: string }>()');
    expect(source).toContain('PublicComandaBootstrapBoundary comandaId={comandaId}');
    expect(source).toContain('<ResumoPedidoClientPage />');
  });
});

import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(
  path.join(process.cwd(), 'src/app/(cliente)/cardapio/[comandaId]/page.tsx'),
  'utf8',
);

describe('cardapio SSR capability boundary', () => {
  it('orders bootstrap outside the status guard and removes the server GET', () => {
    expect(source).not.toContain('getPublicComandaById');
    expect(source.indexOf('<PublicComandaBootstrapBoundary')).toBeLessThan(source.indexOf('<ComandaGuard'));
    expect(source).toContain('<CardapioClientPage comandaId={comandaId} />');
  });
});

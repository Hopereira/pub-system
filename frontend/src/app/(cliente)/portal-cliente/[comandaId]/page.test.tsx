import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(
  path.join(process.cwd(), 'src/app/(cliente)/portal-cliente/[comandaId]/page.tsx'),
  'utf8',
);

describe('portal SSR capability boundary', () => {
  it('does not execute a public comanda GET in the server entry', () => {
    expect(source).not.toContain('getPublicComandaById');
    expect(source).toContain('PublicComandaBootstrapBoundary');
    expect(source).toContain('<PortalClienteClientPage comandaId={comandaId} />');
  });
});

import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(
  path.join(process.cwd(), 'src/app/(cliente)/acesso-cliente/[comandaId]/page.tsx'),
  'utf8',
);

describe('acesso-cliente bootstrap boundary', () => {
  it('mounts the HTTP/WS consumer only inside the bootstrap boundary', () => {
    expect(source).toContain('PublicComandaBootstrapBoundary');
    expect(source.indexOf('PublicComandaBootstrapBoundary')).toBeLessThan(
      source.indexOf('ComandaClienteContent'),
    );
    expect(source).toContain('useComandaSubscription(comandaId)');
  });
});

import { captureSupportContext } from '../support-context';

describe('support context URL safety', () => {
  it('removes the fragment while preserving the legitimate query', () => {
    window.history.replaceState({}, '', '/acesso-cliente/comanda-a?source=qr#cap=SECRET');
    expect(captureSupportContext().url).toBe('http://localhost/acesso-cliente/comanda-a?source=qr');
  });
});

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LegalReacceptGate } from './LegalReacceptGate';
import api from '@/services/api';

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn() },
}));

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, ...props }: any) => <a {...props}>{children}</a>,
}));

const mockedApi = api as jest.Mocked<typeof api>;

describe('LegalReacceptGate', () => {
  beforeEach(() => jest.clearAllMocks());

  it('does not block access when forced reaccept is disabled', async () => {
    mockedApi.get.mockResolvedValueOnce({ data: { forceReaccept: false } } as any);

    render(<LegalReacceptGate><div>conteúdo protegido</div></LegalReacceptGate>);

    expect(await screen.findByText('conteúdo protegido')).toBeInTheDocument();
    expect(mockedApi.get).toHaveBeenCalledTimes(1);
  });

  it('blocks access until both current documents are accepted and submitted', async () => {
    mockedApi.get
      .mockResolvedValueOnce({ data: { forceReaccept: true, requiredTermsVersion: '1.1', requiredPrivacyVersion: '1.1' } } as any)
      .mockResolvedValueOnce({ data: {
        TERMS_OF_USE: { version: '1.0', acceptedAt: '2026-01-01T00:00:00Z' },
        PRIVACY_POLICY: { version: '1.0', acceptedAt: '2026-01-01T00:00:00Z' },
      } } as any)
      .mockResolvedValueOnce({ data: { forceReaccept: true, requiredTermsVersion: '1.1', requiredPrivacyVersion: '1.1' } } as any)
      .mockResolvedValueOnce({ data: {
        TERMS_OF_USE: { version: '1.1', acceptedAt: '2026-12-14T00:00:00Z' },
        PRIVACY_POLICY: { version: '1.1', acceptedAt: '2026-12-14T00:00:00Z' },
      } } as any);
    mockedApi.post.mockResolvedValueOnce({ data: { termsVersion: '1.1', privacyVersion: '1.1' } } as any);

    render(<LegalReacceptGate><div>conteúdo protegido</div></LegalReacceptGate>);

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByText('conteúdo protegido')).not.toBeInTheDocument();
    const submit = screen.getByRole('button', { name: 'Confirmar aceite' });
    expect(submit).toBeDisabled();

    fireEvent.click(screen.getByLabelText(/Li e aceito os Termos/));
    fireEvent.click(screen.getByLabelText(/Li e aceito a Política/));
    expect(submit).toBeEnabled();
    fireEvent.click(submit);

    await waitFor(() => expect(mockedApi.post).toHaveBeenCalledWith('/legal/acceptances', {
      acceptedTerms: true,
      acceptedPrivacy: true,
    }));
    expect(await screen.findByText('conteúdo protegido')).toBeInTheDocument();
  });
});


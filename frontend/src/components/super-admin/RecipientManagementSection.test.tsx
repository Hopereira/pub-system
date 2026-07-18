import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RecipientManagementSection } from './RecipientManagementSection';
import superAdminService, { LifecycleNotificationRecipientManagementState } from '@/services/superAdminService';

jest.mock('@/services/superAdminService', () => ({
  __esModule: true,
  default: {
    getLifecycleNotificationRecipientManagementState: jest.fn(),
  },
}));

const stateFor = (tenantId: string): LifecycleNotificationRecipientManagementState => ({
  tenantId,
  readiness: {
    primaryOwner: { readiness: 'CONFIGURED_VALID', blockers: [], warnings: [], recipientCount: 1, resolved: true, source: 'CONFIGURED_ROLE', legacyResolutionActive: false },
    billingContact: { readiness: 'NOT_CONFIGURED', blockers: [], warnings: [], recipientCount: 0, resolved: false, source: null, legacyResolutionActive: false },
    securityContact: { readiness: 'LEGACY_ONLY', blockers: [], warnings: [], recipientCount: 0, resolved: false, source: null, legacyResolutionActive: true },
    allActiveAdmins: { readiness: 'CONFIGURED_VALID', blockers: [], warnings: [], recipientCount: 1, resolved: true, source: 'ALL_ACTIVE_ADMINS', legacyResolutionActive: false },
  },
  assignments: {
    primaryOwners: [{ assignmentId: `owner-${tenantId}`, funcionarioId: `employee-${tenantId}`, role: 'PRIMARY_OWNER', assignedAt: '2026-01-01T00:00:00.000Z', isActive: true, recipientState: 'RESOLVED', display: { name: `Owner ${tenantId}`, emailMasked: 'o***@example.com', cargo: 'ADMIN', status: 'ATIVO' } }],
    currentPrimaryOwnerAssignmentId: `owner-${tenantId}`,
    billingContacts: [],
    securityContacts: [],
  },
  eligibleCandidates: { primaryOwner: [], billingContact: [], securityContact: [] },
});

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

const apiError = (status: number) => Promise.reject({ response: { status } });

describe('RecipientManagementSection', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each([
    [401, 'Sua sessão expirou. Entre novamente.'],
    [403, 'Você não tem permissão para visualizar este tenant.'],
    [404, 'Tenant não encontrado.'],
    [500, 'Não foi possível carregar o estado agora.'],
  ])('exibe mensagem específica para HTTP %i', async (status, message) => {
    (superAdminService.getLifecycleNotificationRecipientManagementState as jest.Mock).mockImplementation(() => apiError(status));

    render(<RecipientManagementSection tenantId="tenant-1" />);

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /tentar novamente/i })).toBeInTheDocument();
  });

  it('recupera após erro quando o retry retorna sucesso', async () => {
    (superAdminService.getLifecycleNotificationRecipientManagementState as jest.Mock)
      .mockImplementationOnce(() => apiError(500))
      .mockResolvedValueOnce(stateFor('tenant-1'));

    render(<RecipientManagementSection tenantId="tenant-1" />);
    fireEvent.click(await screen.findByRole('button', { name: /tentar novamente/i }));

    expect(await screen.findByText('Owner tenant-1')).toBeInTheDocument();
    expect(screen.queryByText('Não foi possível carregar o estado agora.')).not.toBeInTheDocument();
    expect(superAdminService.getLifecycleNotificationRecipientManagementState).toHaveBeenCalledTimes(2);
  });

  it('limpa dados anteriores durante a troca de tenant', async () => {
    const second = deferred<LifecycleNotificationRecipientManagementState>();
    (superAdminService.getLifecycleNotificationRecipientManagementState as jest.Mock)
      .mockResolvedValueOnce(stateFor('tenant-1'))
      .mockReturnValueOnce(second.promise);

    const { rerender } = render(<RecipientManagementSection tenantId="tenant-1" />);
    expect(await screen.findByText('Owner tenant-1')).toBeInTheDocument();

    rerender(<RecipientManagementSection tenantId="tenant-2" />);

    expect(screen.queryByText('Owner tenant-1')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Carregando destinatários')).toBeInTheDocument();
    second.resolve(stateFor('tenant-2'));
    expect(await screen.findByText('Owner tenant-2')).toBeInTheDocument();
  });

  it('ignora resposta atrasada do tenant anterior', async () => {
    const first = deferred<LifecycleNotificationRecipientManagementState>();
    const second = deferred<LifecycleNotificationRecipientManagementState>();
    (superAdminService.getLifecycleNotificationRecipientManagementState as jest.Mock)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { rerender } = render(<RecipientManagementSection tenantId="tenant-1" />);
    rerender(<RecipientManagementSection tenantId="tenant-2" />);

    second.resolve(stateFor('tenant-2'));
    expect(await screen.findByText('Owner tenant-2')).toBeInTheDocument();
    first.resolve(stateFor('tenant-1'));

    await waitFor(() => expect(screen.queryByText('Owner tenant-1')).not.toBeInTheDocument());
    expect(screen.getByText('Owner tenant-2')).toBeInTheDocument();
  });

  it('faz uma chamada por tenant e nenhuma chamada sem tenant', async () => {
    (superAdminService.getLifecycleNotificationRecipientManagementState as jest.Mock).mockImplementation((tenantId: string) => Promise.resolve(stateFor(tenantId)));

    const { rerender } = render(<RecipientManagementSection tenantId={null} />);
    expect(superAdminService.getLifecycleNotificationRecipientManagementState).not.toHaveBeenCalled();

    rerender(<RecipientManagementSection tenantId="tenant-1" />);
    expect(await screen.findByText('Owner tenant-1')).toBeInTheDocument();
    rerender(<RecipientManagementSection tenantId="tenant-2" />);
    expect(await screen.findByText('Owner tenant-2')).toBeInTheDocument();

    expect(superAdminService.getLifecycleNotificationRecipientManagementState).toHaveBeenNthCalledWith(1, 'tenant-1');
    expect(superAdminService.getLifecycleNotificationRecipientManagementState).toHaveBeenNthCalledWith(2, 'tenant-2');
    expect(superAdminService.getLifecycleNotificationRecipientManagementState).toHaveBeenCalledTimes(2);
  });
});

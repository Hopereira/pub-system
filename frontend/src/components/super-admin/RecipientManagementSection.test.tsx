import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { RecipientManagementSection } from './RecipientManagementSection';
import superAdminService, { LifecycleNotificationRecipientManagementState } from '@/services/superAdminService';

jest.mock('@/services/superAdminService', () => ({
  __esModule: true,
  default: {
    getLifecycleNotificationRecipientManagementState: jest.fn(),
    assignLifecycleNotificationRecipient: jest.fn(),
    revokeLifecycleNotificationRecipient: jest.fn(),
    transferPrimaryOwner: jest.fn(),
  },
}));

const assignment = (id: string, funcionarioId: string, role: 'PRIMARY_OWNER' | 'BILLING_CONTACT' | 'SECURITY_CONTACT', name: string) => ({
  assignmentId: id,
  funcionarioId,
  role,
  assignedAt: '2026-01-01T00:00:00.000Z',
  isActive: true as const,
  recipientState: 'RESOLVED' as const,
  display: { name, emailMasked: `${name[0].toLowerCase()}***@example.com`, cargo: 'ADMIN' as const, status: 'ATIVO' as const },
});

const candidate = (id: string, name: string, cargo: 'ADMIN' | 'GERENTE' = 'ADMIN') => ({
  funcionarioId: id,
  name,
  emailMasked: `${name[0].toLowerCase()}***@example.com`,
  cargo,
  status: 'ATIVO' as const,
});

const stateFor = (tenantId: string, partial?: Partial<LifecycleNotificationRecipientManagementState>): LifecycleNotificationRecipientManagementState => ({
  tenantId,
  readiness: {
    primaryOwner: { readiness: 'CONFIGURED_VALID', blockers: [], warnings: [], recipientCount: 1, resolved: true, source: 'CONFIGURED_ROLE', legacyResolutionActive: false },
    billingContact: { readiness: 'NOT_CONFIGURED', blockers: [], warnings: [], recipientCount: 0, resolved: false, source: null, legacyResolutionActive: false },
    securityContact: { readiness: 'LEGACY_ONLY', blockers: [], warnings: [], recipientCount: 0, resolved: false, source: null, legacyResolutionActive: true },
    allActiveAdmins: { readiness: 'CONFIGURED_VALID', blockers: [], warnings: [], recipientCount: 1, resolved: true, source: 'ALL_ACTIVE_ADMINS', legacyResolutionActive: false },
  },
  assignments: {
    primaryOwners: [assignment(`owner-${tenantId}`, `owner-employee-${tenantId}`, 'PRIMARY_OWNER', `Owner ${tenantId}`)],
    currentPrimaryOwnerAssignmentId: `owner-${tenantId}`,
    billingContacts: [],
    securityContacts: [],
  },
  eligibleCandidates: {
    primaryOwner: [candidate('new-owner', 'Novo Owner')],
    billingContact: [candidate('billing-1', 'Financeiro', 'GERENTE')],
    securityContact: [candidate('security-1', 'Segurança')],
  },
  ...partial,
});

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

const apiError = (status: number, code?: string) => Promise.reject({ response: { status, data: { code } } });

describe('RecipientManagementSection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(global, 'crypto', { value: { randomUUID: () => 'intent-key-1' }, configurable: true });
    (superAdminService.assignLifecycleNotificationRecipient as jest.Mock).mockResolvedValue({ status: 'ASSIGNED', tenantId: 'tenant-1', assignmentId: 'assignment-1', role: 'BILLING_CONTACT', funcionarioId: 'billing-1', readiness: 'CONFIGURED_VALID' });
    (superAdminService.revokeLifecycleNotificationRecipient as jest.Mock).mockResolvedValue({ status: 'REVOKED', tenantId: 'tenant-1', assignmentId: 'assignment-1', role: 'BILLING_CONTACT', funcionarioId: 'billing-1', readiness: 'CONFIGURED_VALID' });
    (superAdminService.transferPrimaryOwner as jest.Mock).mockResolvedValue({ status: 'TRANSFERRED', tenantId: 'tenant-1', previousOwnerAssignmentId: null, newOwnerAssignmentId: 'owner-1', readiness: 'CONFIGURED_VALID' });
  });

  it.each([
    [401, 'Sua sessão expirou. Entre novamente.'],
    [403, 'Você não tem permissão para alterar este tenant.'],
    [404, 'Registro não encontrado.'],
    [429, 'Muitas tentativas. Aguarde alguns instantes.'],
    [500, 'Não foi possível concluir a ação agora.'],
  ])('exibe mensagem específica para HTTP %i', async (status, message) => {
    (superAdminService.getLifecycleNotificationRecipientManagementState as jest.Mock).mockImplementation(() => apiError(status));

    render(<RecipientManagementSection tenantId="tenant-1" />);

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /tentar novamente/i })).toBeInTheDocument();
  });

  it('exibe inconsistências, assignments órfãos e ações disponíveis retornadas pelo backend', async () => {
    (superAdminService.getLifecycleNotificationRecipientManagementState as jest.Mock).mockResolvedValue(stateFor('tenant-1', {
      readiness: {
        primaryOwner: { readiness: 'CONFIGURED_INVALID', blockers: ['MULTIPLE_PRIMARY_OWNERS'], warnings: [], recipientCount: 2, resolved: false, source: null, legacyResolutionActive: false },
        billingContact: { readiness: 'NOT_CONFIGURED', blockers: [], warnings: [], recipientCount: 0, resolved: false, source: null, legacyResolutionActive: false },
        securityContact: { readiness: 'LEGACY_ONLY', blockers: [], warnings: [], recipientCount: 0, resolved: false, source: null, legacyResolutionActive: true },
        allActiveAdmins: { readiness: 'CONFIGURED_VALID', blockers: [], warnings: [], recipientCount: 1, resolved: true, source: 'ALL_ACTIVE_ADMINS', legacyResolutionActive: false },
      },
      assignments: {
        primaryOwners: [
          assignment('owner-a', 'f-a', 'PRIMARY_OWNER', 'Ana'),
          assignment('owner-b', 'f-b', 'PRIMARY_OWNER', 'Bia'),
        ],
        currentPrimaryOwnerAssignmentId: null,
        billingContacts: [],
        securityContacts: [
          {
            assignmentId: 'security-orphan',
            funcionarioId: 'missing-funcionario',
            role: 'SECURITY_CONTACT',
            assignedAt: '2026-01-01T00:00:00.000Z',
            isActive: true,
            recipientState: 'MISSING_FUNCIONARIO',
            display: { name: null, cargo: null, status: null },
          },
        ],
      },
      eligibleCandidates: {
        primaryOwner: [],
        billingContact: [],
        securityContact: [],
      },
    }));

    render(<RecipientManagementSection tenantId="tenant-1" />);

    expect(await screen.findByText('Destinatários de lifecycle')).toBeInTheDocument();
    expect(screen.getByText(/Inconsistência: há múltiplos owners ativos\./i)).toBeInTheDocument();
    expect(screen.getByText(/Primary owner: Configuração inválida/i)).toBeInTheDocument();
    expect(screen.getByText(/Billing: Não configurado/i)).toBeInTheDocument();
    expect(screen.getByText(/Security: Somente legado/i)).toBeInTheDocument();
    expect(screen.getByText(/MULTIPLE_PRIMARY_OWNERS/i)).toBeInTheDocument();
    expect(screen.getByText(/Assignment órfão preservado no histórico\./i)).toBeInTheDocument();
    expect(screen.getAllByText('Nenhum candidato elegível.')).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: /^Revogar atribuição$/i })).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /transferir responsável principal/i })).not.toBeInTheDocument();
    expect(superAdminService.getLifecycleNotificationRecipientManagementState).toHaveBeenCalledWith('tenant-1');
    expect(superAdminService.getLifecycleNotificationRecipientManagementState).toHaveBeenCalledTimes(1);
  });

  it('define owner quando não há responsável principal e refaz GET', async () => {
    const emptyOwner = stateFor('tenant-1', { assignments: { ...stateFor('tenant-1').assignments, primaryOwners: [], currentPrimaryOwnerAssignmentId: null } });
    (superAdminService.getLifecycleNotificationRecipientManagementState as jest.Mock).mockResolvedValueOnce(emptyOwner).mockResolvedValueOnce(stateFor('tenant-1'));

    render(<RecipientManagementSection tenantId="tenant-1" />);

    fireEvent.click(await screen.findByRole('button', { name: /definir responsável principal/i }));
    expect(screen.getByRole('button', { name: /^confirmar$/i })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Contato'), { target: { value: 'new-owner' } });
    fireEvent.click(screen.getByRole('button', { name: /^confirmar$/i }));

    await waitFor(() => expect(superAdminService.transferPrimaryOwner).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1',
      newFuncionarioId: 'new-owner',
      expectedCurrentOwnerAssignmentId: null,
      confirmation: 'TRANSFER_PRIMARY_OWNER',
      idempotencyKey: 'intent-key-1',
    })));
    await waitFor(() => expect(superAdminService.getLifecycleNotificationRecipientManagementState).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/Atribuição atualizada/)).toBeInTheDocument();
  });

  it('transfere owner com expected owner e impede selecionar o contato atual', async () => {
    (superAdminService.getLifecycleNotificationRecipientManagementState as jest.Mock).mockResolvedValueOnce(stateFor('tenant-1')).mockResolvedValueOnce(stateFor('tenant-1'));

    render(<RecipientManagementSection tenantId="tenant-1" />);

    fireEvent.click(await screen.findByRole('button', { name: /transferir responsável principal/i }));
    expect(screen.queryByRole('option', { name: /Owner tenant-1/i })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Contato'), { target: { value: 'new-owner' } });
    fireEvent.click(screen.getByRole('button', { name: /^confirmar$/i }));

    await waitFor(() => expect(superAdminService.transferPrimaryOwner).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1',
      newFuncionarioId: 'new-owner',
      expectedCurrentOwnerAssignmentId: 'owner-tenant-1',
    })));
  });

  it('bloqueia transferência comum quando há múltiplos owners ativos', async () => {
    (superAdminService.getLifecycleNotificationRecipientManagementState as jest.Mock).mockResolvedValue(stateFor('tenant-1', {
      assignments: { ...stateFor('tenant-1').assignments, primaryOwners: [assignment('owner-a', 'a', 'PRIMARY_OWNER', 'Ana'), assignment('owner-b', 'b', 'PRIMARY_OWNER', 'Bia')], currentPrimaryOwnerAssignmentId: null },
    }));

    render(<RecipientManagementSection tenantId="tenant-1" />);

    expect(await screen.findByText(/Mais de um primary owner está ativo/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /transferir responsável principal/i })).not.toBeInTheDocument();
  });

  it.each([
    ['Adicionar contato financeiro', 'assignLifecycleNotificationRecipient', 'BILLING_CONTACT', 'billing-1'],
    ['Adicionar contato de segurança', 'assignLifecycleNotificationRecipient', 'SECURITY_CONTACT', 'security-1'],
  ])('%s usa o mesmo fluxo de assign e refetch', async (buttonName, method, role, funcionarioId) => {
    (superAdminService.getLifecycleNotificationRecipientManagementState as jest.Mock).mockResolvedValueOnce(stateFor('tenant-1')).mockResolvedValueOnce(stateFor('tenant-1'));

    render(<RecipientManagementSection tenantId="tenant-1" />);

    fireEvent.click(await screen.findByRole('button', { name: buttonName }));
    fireEvent.change(screen.getByLabelText('Contato'), { target: { value: funcionarioId } });
    fireEvent.click(screen.getByRole('button', { name: /^confirmar$/i }));

    await waitFor(() => expect((superAdminService as any)[method]).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1',
      funcionarioId,
      role,
      idempotencyKey: 'intent-key-1',
    })));
    await waitFor(() => expect(superAdminService.getLifecycleNotificationRecipientManagementState).toHaveBeenCalledTimes(2));
  });

  it.each([
    ['PRIMARY_OWNER', stateFor('tenant-1').assignments.primaryOwners],
    ['BILLING_CONTACT', [assignment('billing-a', 'billing-a', 'BILLING_CONTACT', 'Financeiro')]],
    ['SECURITY_CONTACT', [assignment('security-a', 'security-a', 'SECURITY_CONTACT', 'Segurança')]],
  ])('revoga %s preservando confirmação e refetch', async (role, items) => {
    (superAdminService.getLifecycleNotificationRecipientManagementState as jest.Mock).mockResolvedValueOnce(stateFor('tenant-1', {
      assignments: { ...stateFor('tenant-1').assignments, ...(role === 'BILLING_CONTACT' ? { billingContacts: items as any } : role === 'SECURITY_CONTACT' ? { securityContacts: items as any } : { primaryOwners: items as any }) },
    })).mockResolvedValueOnce(stateFor('tenant-1'));

    render(<RecipientManagementSection tenantId="tenant-1" />);

    const triggerButtons = await screen.findAllByRole('button', { name: /revogar atribuição/i });
    fireEvent.click(role === 'PRIMARY_OWNER' ? triggerButtons[0] : triggerButtons[triggerButtons.length - 1]);
    const dialog = screen.getByRole('alertdialog');
    if (role === 'PRIMARY_OWNER') {
      expect(within(dialog).getByRole('button', { name: /revogar atribuição/i })).toBeDisabled();
      fireEvent.click(screen.getByRole('checkbox'));
    }
    fireEvent.click(within(dialog).getByRole('button', { name: /revogar atribuição/i }));

    await waitFor(() => expect(superAdminService.revokeLifecycleNotificationRecipient).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1',
      expectedRole: role,
      idempotencyKey: 'intent-key-1',
    })));
    await waitFor(() => expect(superAdminService.getLifecycleNotificationRecipientManagementState).toHaveBeenCalledTimes(2));
  });

  it('não duplica request em duplo clique e mantém a mesma key no retry', async () => {
    const pending = deferred<unknown>();
    (superAdminService.getLifecycleNotificationRecipientManagementState as jest.Mock).mockResolvedValue(stateFor('tenant-1'));
    (superAdminService.assignLifecycleNotificationRecipient as jest.Mock).mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ status: 'ASSIGNED', tenantId: 'tenant-1', assignmentId: 'assignment-1', role: 'BILLING_CONTACT', funcionarioId: 'billing-1', readiness: 'CONFIGURED_VALID' });

    render(<RecipientManagementSection tenantId="tenant-1" />);

    fireEvent.click(await screen.findByRole('button', { name: /adicionar contato financeiro/i }));
    fireEvent.change(screen.getByLabelText('Contato'), { target: { value: 'billing-1' } });
    const confirm = screen.getByRole('button', { name: /^confirmar$/i });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(superAdminService.assignLifecycleNotificationRecipient).toHaveBeenCalledTimes(1);
    pending.reject({ response: { status: 500, data: {} } });
    expect(await screen.findByText('Não foi possível concluir a ação agora.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^confirmar$/i }));

    await waitFor(() => expect(superAdminService.assignLifecycleNotificationRecipient).toHaveBeenCalledTimes(2));
    expect(superAdminService.assignLifecycleNotificationRecipient).toHaveBeenNthCalledWith(2, expect.objectContaining({ idempotencyKey: 'intent-key-1' }));
  });

  it('fecha ação e refaz GET em conflito 409', async () => {
    (superAdminService.getLifecycleNotificationRecipientManagementState as jest.Mock).mockResolvedValueOnce(stateFor('tenant-1')).mockResolvedValueOnce(stateFor('tenant-1'));
    (superAdminService.transferPrimaryOwner as jest.Mock).mockImplementation(() => apiError(409, 'PRIMARY_OWNER_EXPECTATION_MISMATCH'));

    render(<RecipientManagementSection tenantId="tenant-1" />);

    fireEvent.click(await screen.findByRole('button', { name: /transferir responsável principal/i }));
    fireEvent.change(screen.getByLabelText('Contato'), { target: { value: 'new-owner' } });
    fireEvent.click(screen.getByRole('button', { name: /^confirmar$/i }));

    expect(await screen.findByText('Outro operador alterou o responsável principal. O estado foi atualizado.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: /^confirmar$/i })).not.toBeInTheDocument());
    expect(superAdminService.getLifecycleNotificationRecipientManagementState).toHaveBeenCalledTimes(2);
  });

  it('ignora resposta atrasada quando o tenant muda durante mutação', async () => {
    const mutation = deferred<unknown>();
    (superAdminService.getLifecycleNotificationRecipientManagementState as jest.Mock).mockResolvedValue(stateFor('tenant-1'));
    (superAdminService.assignLifecycleNotificationRecipient as jest.Mock).mockReturnValue(mutation.promise);

    const { rerender } = render(<RecipientManagementSection tenantId="tenant-1" />);
    fireEvent.click(await screen.findByRole('button', { name: /adicionar contato financeiro/i }));
    fireEvent.change(screen.getByLabelText('Contato'), { target: { value: 'billing-1' } });
    fireEvent.click(screen.getByRole('button', { name: /^confirmar$/i }));
    rerender(<RecipientManagementSection tenantId="tenant-2" />);
    mutation.resolve({ status: 'ASSIGNED' });

    await waitFor(() => expect(screen.queryByText(/Atribuição atualizada/)).not.toBeInTheDocument());
  });

  it('mantém e-mail mascarado e não mostra idempotencyKey na UI', async () => {
    (superAdminService.getLifecycleNotificationRecipientManagementState as jest.Mock).mockResolvedValue(stateFor('tenant-1'));

    render(<RecipientManagementSection tenantId="tenant-1" />);

    expect(await screen.findByText(/o\*\*\*@example.com/)).toBeInTheDocument();
    expect(screen.queryByText('intent-key-1')).not.toBeInTheDocument();
  });
});

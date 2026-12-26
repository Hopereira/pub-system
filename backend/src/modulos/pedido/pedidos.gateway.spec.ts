import { PedidosGateway } from './pedidos.gateway';
import { SocketSessionRegistry } from '../../auth/socket-session-registry';

type TestClient = {
  id: string;
  data: Record<string, unknown>;
  rooms: Set<string>;
  join: jest.Mock;
  leave: jest.Mock;
};

const createClient = (id = 'client-1'): TestClient => {
  const client = {
    id,
    data: { tenantId: null },
    rooms: new Set<string>(),
    join: jest.fn(),
    leave: jest.fn(),
  } as TestClient;

  client.join.mockImplementation((room: string) => client.rooms.add(room));
  client.leave.mockImplementation((room: string) => client.rooms.delete(room));
  return client;
};

describe('PedidosGateway public capability lifecycle', () => {
  let gateway: PedidosGateway;
  let tokenService: { verify: jest.Mock };

  beforeEach(() => {
    jest.useFakeTimers();
    tokenService = { verify: jest.fn() };
    gateway = new PedidosGateway(
      {} as any,
      tokenService as any,
      { isActiveAccessSession: jest.fn() } as any,
      new SocketSessionRegistry(),
    );
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  const validPayload = (tenantId: string, comandaId: string, exp = Math.floor(Date.now() / 1000) + 3600) => ({
    tenantId,
    comandaId,
    scope: 'public_comanda',
    iat: Math.floor(Date.now() / 1000),
    exp,
  });

  it('rejects public string and tokenless joins', () => {
    const client = createClient();

    expect(gateway.handleJoinComanda(client as any, 'comanda-a')).toEqual({
      success: false,
      error: 'Acesso público da comanda não autorizado.',
    });
    expect(gateway.handleJoinComanda(client as any, { comandaId: 'comanda-a' } as any)).toEqual({
      success: false,
      error: 'Acesso público da comanda não autorizado.',
    });
    expect(client.join).not.toHaveBeenCalled();
  });

  it('joins the room selected by the verified token and schedules expiry eviction', () => {
    const client = createClient();
    tokenService.verify.mockReturnValue(validPayload('tenant-a', 'comanda-a'));

    expect(gateway.handleJoinComanda(client as any, {
      comandaId: 'comanda-a',
      publicAccessToken: 'token-a',
    })).toEqual({
      success: true,
      room: 'public_comanda_tenant-a_comanda-a',
    });
    expect(tokenService.verify).toHaveBeenCalledWith('token-a', 'comanda-a');
    expect(client.rooms.has('public_comanda_tenant-a_comanda-a')).toBe(true);
    expect(client.data.publicComandaExpiresAt).toBeDefined();

    jest.runOnlyPendingTimers();

    expect(client.leave).toHaveBeenCalledWith('public_comanda_tenant-a_comanda-a');
    expect(client.rooms.size).toBe(0);
    expect(client.data.publicComandaId).toBeUndefined();
  });

  it('keeps membership before exp and evicts it after the exact expiry boundary', () => {
    const client = createClient();
    const now = Date.parse('2026-08-22T20:00:00.000Z');
    jest.setSystemTime(now);
    const exp = Math.floor(now / 1000) + 10;
    tokenService.verify.mockReturnValue(validPayload('tenant-a', 'comanda-a', exp));

    gateway.handleJoinComanda(client as any, {
      comandaId: 'comanda-a',
      publicAccessToken: 'token-a',
    });

    jest.advanceTimersByTime(9_999);
    expect(client.rooms).toEqual(new Set(['public_comanda_tenant-a_comanda-a']));
    expect(client.data.publicComandaId).toBe('comanda-a');

    jest.advanceTimersByTime(1);
    expect(client.rooms).toEqual(new Set());
    expect(client.data.publicComandaId).toBeUndefined();
    expect(client.data.publicComandaExpiryTimer).toBeUndefined();
  });

  it('does not let a stale expiry timer evict a replacement public room', () => {
    const client = createClient();
    const now = Date.parse('2026-08-22T20:00:00.000Z');
    jest.setSystemTime(now);
    tokenService.verify
      .mockReturnValueOnce(validPayload('tenant-a', 'comanda-a', Math.floor(now / 1000) + 5))
      .mockReturnValueOnce(validPayload('tenant-b', 'comanda-b', Math.floor(now / 1000) + 60));

    gateway.handleJoinComanda(client as any, {
      comandaId: 'comanda-a',
      publicAccessToken: 'token-a',
    });
    jest.advanceTimersByTime(1_000);
    gateway.handleJoinComanda(client as any, {
      comandaId: 'comanda-b',
      publicAccessToken: 'token-b',
    });

    expect(client.rooms).toEqual(new Set(['public_comanda_tenant-b_comanda-b']));
    expect(client.data.publicComandaId).toBe('comanda-b');

    jest.advanceTimersByTime(3_999);
    expect(client.rooms).toEqual(new Set(['public_comanda_tenant-b_comanda-b']));
    expect(client.data.publicComandaId).toBe('comanda-b');

    jest.advanceTimersByTime(55_000);
    expect(client.rooms).toEqual(new Set(['public_comanda_tenant-b_comanda-b']));
    expect(client.data.publicComandaId).toBe('comanda-b');

    jest.advanceTimersByTime(1);
    expect(client.rooms).toEqual(new Set());
    expect(client.data.publicComandaId).toBeUndefined();
  });

  it('keeps the valid membership and timer after an invalid replacement attempt', () => {
    const client = createClient();
    const now = Date.parse('2026-08-22T20:00:00.000Z');
    jest.setSystemTime(now);
    const exp = Math.floor(now / 1000) + 5;
    tokenService.verify
      .mockReturnValueOnce(validPayload('tenant-a', 'comanda-a', exp))
      .mockImplementationOnce(() => { throw new Error('invalid'); });

    gateway.handleJoinComanda(client as any, {
      comandaId: 'comanda-a',
      publicAccessToken: 'token-a',
    });
    const rejected = gateway.handleJoinComanda(client as any, {
      comandaId: 'comanda-b',
      publicAccessToken: 'bad-token',
    });

    expect(rejected).toEqual({
      success: false,
      error: 'Acesso público da comanda não autorizado.',
    });
    expect(client.rooms).toEqual(new Set(['public_comanda_tenant-a_comanda-a']));
    expect(client.data.publicComandaId).toBe('comanda-a');

    jest.advanceTimersByTime(4_999);
    expect(client.rooms).toEqual(new Set(['public_comanda_tenant-a_comanda-a']));
    jest.advanceTimersByTime(1);
    expect(client.rooms).toEqual(new Set());
  });

  it('replaces one public membership only after the replacement token verifies', () => {
    const client = createClient();
    tokenService.verify
      .mockReturnValueOnce(validPayload('tenant-a', 'comanda-a'))
      .mockReturnValueOnce(validPayload('tenant-b', 'comanda-b'))
      .mockImplementationOnce(() => { throw new Error('invalid'); });

    gateway.handleJoinComanda(client as any, { comandaId: 'comanda-a', publicAccessToken: 'token-a' });
    gateway.handleJoinComanda(client as any, { comandaId: 'comanda-b', publicAccessToken: 'token-b' });

    expect(client.leave).toHaveBeenCalledWith('public_comanda_tenant-a_comanda-a');
    expect(client.rooms).toEqual(new Set(['public_comanda_tenant-b_comanda-b']));
    expect(client.data.publicComandaId).toBe('comanda-b');

    const rejected = gateway.handleJoinComanda(client as any, {
      comandaId: 'comanda-c',
      publicAccessToken: 'bad-token',
    });
    expect(rejected).toEqual({
      success: false,
      error: 'Acesso público da comanda não autorizado.',
    });
    expect(client.rooms).toEqual(new Set(['public_comanda_tenant-b_comanda-b']));
    expect(client.data.publicComandaId).toBe('comanda-b');
  });

  it('leaves the stored public room and clears its timer without trusting leave payload tenant data', () => {
    const client = createClient();
    tokenService.verify.mockReturnValue(validPayload('tenant-a', 'comanda-a'));
    gateway.handleJoinComanda(client as any, { comandaId: 'comanda-a', publicAccessToken: 'token-a' });

    expect(gateway.handleLeaveComanda(client as any, { comandaId: 'comanda-b' })).toEqual({
      success: true,
      room: 'public_comanda_tenant-a_comanda-a',
    });
    expect(client.leave).toHaveBeenCalledWith('public_comanda_tenant-a_comanda-a');
    expect(client.data.publicComandaId).toBeUndefined();
    expect(client.data.publicComandaExpiryTimer).toBeUndefined();
  });

  it('keeps authenticated JWT room behavior outside public capability lifecycle', () => {
    const client = createClient();
    client.data.tenantId = 'tenant-auth';

    expect(gateway.handleJoinComanda(client as any, 'comanda-a')).toEqual({
      success: true,
      room: 'comanda_tenant-auth_comanda-a',
    });
    expect(client.rooms).toEqual(new Set(['comanda_tenant-auth_comanda-a']));
    expect(tokenService.verify).not.toHaveBeenCalled();
  });

  it('clears the public timer on disconnect', () => {
    const client = createClient();
    tokenService.verify.mockReturnValue(validPayload('tenant-a', 'comanda-a'));
    gateway.handleJoinComanda(client as any, { comandaId: 'comanda-a', publicAccessToken: 'token-a' });

    gateway.handleDisconnect(client as any);

    expect(client.leave).toHaveBeenCalledWith('public_comanda_tenant-a_comanda-a');
    expect(client.data.publicComandaExpiryTimer).toBeUndefined();
  });
});

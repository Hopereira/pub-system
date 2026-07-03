type UserRoleLike = {
  cargo?: string | null;
  role?: string | null;
} | null | undefined;

const OPERATIONAL_PEDIDO_MANAGER_ROLES = new Set(['ADMIN', 'GERENTE']);

export const canBypassPedidoOperationalCheckIn = (user: UserRoleLike): boolean => {
  const role = user?.cargo || user?.role || '';
  return OPERATIONAL_PEDIDO_MANAGER_ROLES.has(role);
};

export const shouldBlockPedidoOperationalRead = ({
  user,
  verificandoTurno,
  temCheckIn,
}: {
  user: UserRoleLike;
  verificandoTurno: boolean;
  temCheckIn: boolean;
}): boolean => {
  if (canBypassPedidoOperationalCheckIn(user)) return false;
  return !verificandoTurno && !temCheckIn;
};

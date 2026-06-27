import { Comanda, ComandaStatus } from '@/types/comanda';

export type QrComandaStatusFiltro = 'TODAS' | ComandaStatus | 'CANCELADA';
export type QrComandaOrdenacao = 'alfabetica' | 'mesa' | 'recente' | 'antiga' | 'status';

export function onlyDigits(value?: string | null): string {
  return (value || '').replace(/\D/g, '');
}

export function getComandaCodigo(comanda: Comanda): string {
  return comanda.codigo || comanda.numero || comanda.id;
}

export function getComandaCodigoCurto(comanda: Comanda): string {
  const codigo = getComandaCodigo(comanda);
  return codigo.length > 12 ? `${codigo.slice(0, 8)}...` : codigo;
}

export function getClienteNomeComanda(comanda: Comanda): string {
  return comanda.cliente?.nome || 'Cliente não identificado';
}

export function getMesaLabelComanda(comanda: Comanda): string | null {
  if (!comanda.mesa) return null;
  const mesa = comanda.mesa as typeof comanda.mesa & { nome?: string };
  const numero = mesa.numero ? `Mesa ${mesa.numero}` : mesa.nome || 'Mesa';
  return mesa.ambiente?.nome ? `${numero} - ${mesa.ambiente.nome}` : numero;
}

export function getPontoEntregaLabelComanda(comanda: Comanda): string | null {
  return comanda.pontoEntrega?.nome ? `Ponto de entrega: ${comanda.pontoEntrega.nome}` : null;
}

export function getLocalComanda(comanda: Comanda): string {
  return getMesaLabelComanda(comanda) || getPontoEntregaLabelComanda(comanda) || 'Balcão / Sem mesa';
}

function getSearchHaystack(comanda: Comanda): string {
  const cliente = comanda.cliente;
  const mesa = comanda.mesa as typeof comanda.mesa & { nome?: string };
  const ponto = comanda.pontoEntrega;
  return [
    getComandaCodigo(comanda),
    comanda.id,
    comanda.status,
    cliente?.nome,
    cliente?.cpf,
    onlyDigits(cliente?.cpf),
    cliente?.telefone,
    onlyDigits(cliente?.telefone),
    cliente?.celular,
    onlyDigits(cliente?.celular),
    cliente?.email,
    mesa?.id,
    mesa?.nome,
    mesa?.numero?.toString(),
    mesa?.ambiente?.nome,
    ponto?.id,
    ponto?.nome,
    ponto?.ambienteAtendimento?.nome,
    ponto?.ambientePreparo?.nome,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

export function comandaMatchesBusca(comanda: Comanda, busca: string): boolean {
  const termo = busca.trim().toLowerCase();
  if (!termo) return true;

  const termoNumerico = onlyDigits(termo);
  const podeUsarBuscaNumerica = termoNumerico.length > 0 && !/[a-z]/i.test(termo);
  const haystack = getSearchHaystack(comanda);
  return haystack.includes(termo) || Boolean(podeUsarBuscaNumerica && haystack.includes(termoNumerico));
}

export function filtrarComandasQr(
  comandas: Comanda[],
  busca: string,
  status: QrComandaStatusFiltro,
): Comanda[] {
  return comandas.filter((comanda) => {
    if (status !== 'TODAS' && comanda.status !== status) return false;
    return comandaMatchesBusca(comanda, busca);
  });
}

export function ordenarComandasQr(comandas: Comanda[], ordenacao: QrComandaOrdenacao): Comanda[] {
  return [...comandas].sort((a, b) => {
    if (ordenacao === 'alfabetica') {
      return getClienteNomeComanda(a).localeCompare(getClienteNomeComanda(b), 'pt-BR');
    }
    if (ordenacao === 'mesa') {
      return getLocalComanda(a).localeCompare(getLocalComanda(b), 'pt-BR', { numeric: true });
    }
    if (ordenacao === 'status') {
      return String(a.status).localeCompare(String(b.status), 'pt-BR');
    }
    const dataA = new Date(a.dataAbertura || a.criadoEm || 0).getTime();
    const dataB = new Date(b.dataAbertura || b.criadoEm || 0).getTime();
    return ordenacao === 'antiga' ? dataA - dataB : dataB - dataA;
  });
}

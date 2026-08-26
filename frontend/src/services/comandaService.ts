// frontend/src/services/comandaService.ts
import { Comanda, ComandaStatus } from "@/types/comanda";
import { CreateComandaDto } from "@/types/comanda.dto";
import { UpdatePontoComandaDto } from "@/types/ponto-entrega.dto";
import api, { getTenantSlugFromHostname, publicApi } from "./api";
import { logger } from "@/lib/logger";
import { getPublicComandaCapabilityHeaders } from "@/lib/public-comanda-capability";

export interface PublicComandaCreateResponse {
  comanda: Comanda;
  publicAccessToken: string;
  expiresAt: string;
}

export interface PublicComandaAccessResponse {
  comandaId: string;
  publicAccessToken: string;
  expiresAt: string;
}

export interface RecuperarComandaPublicaResponse {
  id: string;
  status: ComandaStatus;
  cliente?: { nome: string } | null;
  mesa?: { id: string; numero: number } | null;
  pontoEntrega?: { id: string; nome: string } | null;
}

export const issuePublicComandaAccess = async (
  id: string,
): Promise<PublicComandaAccessResponse> => {
  const response = await api.post<PublicComandaAccessResponse>(`/comandas/${id}/public-token`);
  return response.data;
};

// Buscar todas as comandas
export const getAllComandas = async (): Promise<Comanda[]> => {
    try {
        const response = await api.get<Comanda[] | { data?: Comanda[] }>('/comandas', {
            params: {
                limit: 100,
                sortBy: 'dataAbertura',
                sortOrder: 'DESC',
            },
        });
        const payload = response.data;
        return Array.isArray(payload) ? payload : (payload.data ?? []);
    } catch (error) {
        logger.error('Erro ao buscar todas as comandas', { module: 'ComandaService', error: error as Error });
        throw error;
    }
}

// Buscar comandas abertas (usa search sem termo para retornar todas abertas)
export const getComandasAbertas = async (): Promise<Comanda[]> => {
    try {
        const response = await api.get<Comanda[]>('/comandas/search');
        return response.data;
    } catch (error) {
        logger.error('Erro ao buscar comandas abertas', { module: 'ComandaService', error: error as Error });
        throw error;
    }
}

// Esta função é para uso interno, por funcionários já logados
export const abrirComanda = async (data: CreateComandaDto): Promise<Comanda> => {
    try {
        const response = await api.post<Comanda>('/comandas', data);
        return response.data;
    } catch (error) {
        console.error('Erro ao abrir comanda:', error);
        throw error;
    }
}

// ✅ NOVA FUNÇÃO ADICIONADA: para o cliente se cadastrar sem estar logado
export const abrirComandaPublica = async (
  data: CreateComandaDto,
): Promise<PublicComandaCreateResponse> => {
  try {
    const response = await publicApi.post<PublicComandaCreateResponse>('/comandas/public', data);
    return response.data;
  } catch (error) {
    console.error('Erro ao abrir comanda pública:', error);
    throw error;
  }
}

export const recuperarComandaPublica = async (
  termo: string,
  tenantSlug?: string,
): Promise<RecuperarComandaPublicaResponse> => {
  const explicitTenantSlug = tenantSlug?.trim() || null;
  const hostnameTenantSlug = getTenantSlugFromHostname();

  if (
    explicitTenantSlug
    && hostnameTenantSlug
    && explicitTenantSlug !== hostnameTenantSlug
  ) {
    throw new Error('Não foi possível validar o estabelecimento para esta recuperação.');
  }

  const requestConfig: {
    params: { q: string };
    headers?: Record<string, string>;
  } = {
    params: { q: termo },
  };

  const effectiveTenantSlug = explicitTenantSlug ?? hostnameTenantSlug;
  if (effectiveTenantSlug) {
    requestConfig.headers = { 'X-Tenant-ID': effectiveTenantSlug };
  }

  const response = await publicApi.get<RecuperarComandaPublicaResponse>(
    '/comandas/recuperar',
    requestConfig,
  );
  return response.data;
};

// ... (resto do arquivo)
export const getComandaById = async (id: string): Promise<Comanda> => {
    try {
        const response = await api.get<Comanda>(`/comandas/${id}`, {
            headers: {
                'Cache-Control': 'no-cache',
                'Pragma': 'no-cache',
                'Expires': '0',
            },
        });
        return response.data;
    } catch (error) {
        console.error(`Erro ao buscar comanda ${id}:`, error);
        throw error;
    }
}

export const getComandaAbertaPorMesa = async (mesaId: string): Promise<Comanda> => {
    try {
        const response = await api.get<Comanda>(`/comandas/mesa/${mesaId}/aberta`);
        return response.data;
    } catch (error) {
        console.error(`Erro ao buscar comanda aberta para a mesa ${mesaId}:`, error);
        throw error;
    }
}

export const searchComandas = async (term: string): Promise<Comanda[]> => {
  if (!term) return [];
  try {
    const response = await api.get('/comandas/search', {
      params: { term },
    });
    return response.data;
  } catch (error) {
    console.error('Erro ao buscar comandas:', error);
    throw error;
  }
};

export interface FecharComandaDto {
  formaPagamento: 'DINHEIRO' | 'PIX' | 'DEBITO' | 'CREDITO' | 'VALE_REFEICAO' | 'VALE_ALIMENTACAO';
  valorPago?: number;
  observacao?: string;
}

export const fecharComanda = async (id: string, dto: FecharComandaDto): Promise<Comanda> => {
  try {
    const response = await api.patch<Comanda>(`/comandas/${id}/fechar`, dto);
    return response.data;
  } catch (error) {
    console.error(`Erro ao fechar comanda ${id}:`, error);
    throw error;
  }
};

export interface PublicComandaResponse extends Comanda {
  publicAccessToken?: string;
}

export const getPublicComandaById = async (id: string): Promise<PublicComandaResponse | null> => {
  try {
    const response = await publicApi.get<PublicComandaResponse>(`/comandas/${id}/public`, {
      headers: getPublicComandaCapabilityHeaders(id),
    });
    return response.data;
  } catch (error) {
    console.error(`Erro ao buscar comanda pública ${id}:`, error);
    return null;
  }
};

export const updateComanda = async (
  id: string,
  data: { mesaId?: string | null; pontoEntregaId?: string | null }
): Promise<Comanda> => {
  try {
    logger.log('🔄 Atualizando local da comanda (público)', {
      module: 'ComandaService',
      data: { id, ...data },
    });

    // Usar publicApi para endpoint público
    const response = await publicApi.patch<Comanda>(`/comandas/${id}/local`, data, {
      headers: getPublicComandaCapabilityHeaders(id),
    });

    logger.log('✅ Local da comanda atualizado', { module: 'ComandaService' });
    return response.data;
  } catch (error) {
    logger.error('❌ Erro ao atualizar local da comanda', {
      module: 'ComandaService',
      error: error as Error,
    });
    throw error;
  }
};

// Buscar comandas por ponto de entrega
export const getComandasByPontoEntrega = async (pontoEntregaId: string): Promise<Comanda[]> => {
  try {
    logger.debug(`🔍 Buscando comandas do ponto de entrega ${pontoEntregaId}`, { module: 'ComandaService' });

    const response = await api.get<Comanda[]>(`/comandas/ponto-entrega/${pontoEntregaId}`);

    const comandas = response.data.filter(
      (comanda) => comanda.pontoEntrega?.id === pontoEntregaId,
    );

    logger.log(`✅ ${comandas.length} comandas encontradas no ponto`, { module: 'ComandaService' });
    return comandas;
  } catch (error) {
    logger.error('❌ Erro ao buscar comandas do ponto de entrega', {
      module: 'ComandaService',
      error: error as Error,
    });
    throw error;
  }
};

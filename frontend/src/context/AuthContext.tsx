'use client';

import React, { createContext, useState, useContext, useEffect, useRef, useCallback, ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { login as apiLogin, logoutApi } from '@/services/authService';
import { LoginCredentials, User } from '@/types/auth';
import { jwtDecode } from 'jwt-decode';
import { logger } from '@/lib/logger';

interface AuthContextType {
  user: User | null;
  token: string | null;
  login: (credentials: LoginCredentials) => Promise<any>;
  completeLogin: (loginResponse: any) => any;
  logout: () => Promise<void>;
  isLoading: boolean;
  /** Ref compartilhado para o access_token em memória (usado pelo SocketContext) */
  tokenRef: React.RefObject<string | null>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  // SECURITY: Token mantido APENAS em memória React (useRef + useState).
  // O httpOnly cookie é a fonte autoritativa para a API.
  // Este estado em memória é usado somente para: (1) decode user info, (2) WebSocket handshake.
  const [token, setToken] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Sincroniza tokenRef com token state
  const updateToken = useCallback((newToken: string | null) => {
    tokenRef.current = newToken;
    setToken(newToken);
  }, []);

  // Na inicialização, restaura sessão isolada por aba via sessionStorage.
  // O sessionStorage é específico por aba — garante que múltiplos usuários
  // (admin, cozinheiro, caixa) possam estar logados em abas diferentes sem
  // que o último login sobrescreva os demais via cookie compartilhado.
  useEffect(() => {
    const restoreSession = async () => {
      try {
        // 1. Tentar token desta aba no sessionStorage (isolado por aba)
        const sessionToken = sessionStorage.getItem('access_token');
        if (sessionToken) {
          try {
            const decoded = jwtDecode<User & { exp?: number }>(sessionToken);
            const isExpired = decoded.exp ? Date.now() / 1000 > decoded.exp : false;
            if (!isExpired) {
              setUser(decoded);
              updateToken(sessionToken);
              logger.log('� Sessão restaurada do sessionStorage (aba)', { module: 'Auth' });
              return;
            }
            // Token expirado — tentar refresh para esta aba
            sessionStorage.removeItem('access_token');
          } catch {
            sessionStorage.removeItem('access_token');
          }
        }

        // 2. MIGRATION FALLBACK: token legado (authToken)
        const legacyToken = sessionStorage.getItem('authToken');
        if (legacyToken) {
          try {
            const decoded = jwtDecode<User & { exp?: number }>(legacyToken);
            const isExpired = decoded.exp ? Date.now() / 1000 > decoded.exp : false;
            if (!isExpired) {
              setUser(decoded);
              updateToken(legacyToken);
              sessionStorage.setItem('access_token', legacyToken);
              logger.log('� Sessão migrada do legado (authToken)', { module: 'Auth' });
              sessionStorage.removeItem('authToken');
              document.cookie = 'authSession=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
              return;
            }
          } catch { /* token inválido */ }
          sessionStorage.removeItem('authToken');
          document.cookie = 'authSession=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
        }

        // 3. Sem token na aba — não chamar refresh automaticamente
        // (o refresh_token cookie é compartilhado e retornaria o último usuário logado)
        // O usuário precisará fazer login explicitamente nesta aba.
      } catch {
        logger.debug('Sem sessão ativa (normal para visitantes)', { module: 'Auth' });
      } finally {
        setIsLoading(false);
      }
    };

    restoreSession();
  }, [updateToken]);

  // Sincroniza estado React quando o interceptor do api.ts faz refresh transparente
  useEffect(() => {
    const handleRefreshed = (e: Event) => {
      const newToken = (e as CustomEvent).detail?.token;
      if (newToken) {
        try {
          const decoded: User = jwtDecode(newToken);
          setUser(decoded);
          updateToken(newToken);
          // Persistir na aba para sobreviver a reload
          sessionStorage.setItem('access_token', newToken);
        } catch { /* token inválido, ignora */ }
      }
    };
    window.addEventListener('authTokenRefreshed', handleRefreshed);
    return () => window.removeEventListener('authTokenRefreshed', handleRefreshed);
  }, [updateToken]);

  const completeLogin = useCallback((loginResponse: any) => {
    // Verifica se está trocando de tenant (empresaId diferente)
    const oldEmpresaId = user?.empresaId || null;
    const { access_token } = loginResponse;
    const decodedUser: User = jwtDecode(access_token);
    const newEmpresaId = decodedUser.empresaId || null;

    // SECURITY: Token em memória + sessionStorage (isolamento por aba).
    // O httpOnly cookie é usado pelas chamadas de API (withCredentials).
    // O sessionStorage permite restaurar a sessão desta aba após reload,
    // sem depender do refresh_token global (que pertence ao último login).
    sessionStorage.setItem('access_token', access_token);
    // flushSync: força commit síncrono do estado antes de retornar,
    // evitando race condition onde AuthGuard vê user=null durante a navegação
    flushSync(() => {
      updateToken(access_token);
      setUser(decodedUser);
    });
    
    // Se mudou de tenant, força reload completo para limpar todo o cache/estado
    if (oldEmpresaId && newEmpresaId && oldEmpresaId !== newEmpresaId) {
      window.dispatchEvent(new CustomEvent('authTokenChanged', { detail: { hasToken: true } }));
      window.location.reload();
      return loginResponse;
    }
    
    // Dispara evento customizado para reconectar WebSocket na mesma aba
    window.dispatchEvent(new CustomEvent('authTokenChanged', { detail: { hasToken: true } }));
    
    // Retorna a resposta completa para que o componente possa acessar user.cargo
    return loginResponse;
  }, [updateToken, user?.empresaId]);

  const login = async ({ email, senha, tenantSlug }: LoginCredentials) => {
    const loginResponse = await apiLogin(email, senha, tenantSlug);
    return completeLogin(loginResponse);
  };

  const logout = async () => {
    // Revoga refresh token no backend e limpa httpOnly cookies
    try {
      await logoutApi();
    } catch {
      // Ignora erro no logout (token pode já estar expirado)
    }

    setUser(null);
    updateToken(null);
    
    // Limpa token desta aba e legados
    sessionStorage.removeItem('access_token');
    sessionStorage.removeItem('authToken');
    document.cookie = 'authSession=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    
    // Dispara evento customizado para desconectar WebSocket
    window.dispatchEvent(new CustomEvent('authTokenChanged', { detail: { hasToken: false } }));
    
    // Força reload completo para limpar todo cache e estado React
    // Isso garante que dados do tenant anterior não vazem
    window.location.href = '/login';
  };

  return (
    <AuthContext.Provider value={{ user, token, login, completeLogin, logout, isLoading, tokenRef }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

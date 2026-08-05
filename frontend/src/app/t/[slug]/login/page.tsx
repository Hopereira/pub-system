'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { Loader2, Beer, ArrowLeft, Eye, EyeOff, Info, Zap } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { getFriendlyErrorMessage } from '@/lib/errors';

interface TenantInfo {
  id: string;
  nome: string;
  slug: string;
}

export default function TenantLoginPage() {
  const params = useParams();
  const router = useRouter();
  const { login: authLogin } = useAuth();
  const slug = params.slug as string;
  
  const [loading, setLoading] = useState(false);
  const [loadingTenant, setLoadingTenant] = useState(true);
  const [tenant, setTenant] = useState<TenantInfo | null>(null);
  const isDemo = slug === 'pub-demo';
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  useEffect(() => {
    async function loadTenant() {
      try {
        const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';
        const response = await fetch(`${API_URL}/registro/tenant/${slug}`);
        if (response.ok) {
          const data = await response.json();
          setTenant(data);
          localStorage.setItem('tenant_slug', slug);
          localStorage.setItem('tenant_id', data.id);
        }
      } catch (err) {
        console.error('Erro ao carregar tenant:', err);
      } finally {
        setLoadingTenant(false);
      }
    }
    if (slug) loadTenant();
  }, [slug]);

  const handleDemoLogin = async () => {
    setDemoLoading(true);
    try {
      localStorage.setItem('tenant_slug', slug);
      if (tenant) localStorage.setItem('tenant_id', tenant.id);

      const response = await fetch('/api/auth/demo-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ tenantSlug: slug }),
      });

      const loginResponse = await response.json();

      if (!response.ok) {
        const errorMessage = Array.isArray(loginResponse?.message)
          ? loginResponse.message.join(', ')
          : loginResponse?.message;
        throw new Error(errorMessage || 'Não foi possível acessar a demonstração.');
      }

      if (!loginResponse?.access_token) {
        throw new Error('Não foi possível acessar a demonstração.');
      }

      sessionStorage.setItem('access_token', loginResponse.access_token);
      window.dispatchEvent(new CustomEvent('authTokenRefreshed', { detail: { token: loginResponse.access_token } }));
      window.dispatchEvent(new CustomEvent('authTokenChanged', { detail: { hasToken: true } }));

      toast.success('Bem-vindo ao Pub Demo!');
      const cargo = loginResponse?.user?.cargo;
      const token = loginResponse?.access_token;
      let ambienteId = null;
      if (token && typeof token === 'string' && token.includes('.')) {
        try {
          const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
          ambienteId = payload.ambienteId;
        } catch { /* ignora erro de decode */ }
      }
      switch (cargo) {
        case 'GARCOM': router.push('/garcom'); break;
        case 'CAIXA': router.replace('/caixa'); break;
        case 'COZINHA': case 'COZINHEIRO': case 'BARTENDER':
          router.replace(ambienteId ? `/dashboard/operacional/${ambienteId}` : '/cozinha');
          break;
        default: router.replace('/dashboard');
      }
    } catch (error: any) {
      toast.error(getFriendlyErrorMessage(error, 'Não foi possível acessar a demonstração. Tente novamente.'));
    } finally {
      setDemoLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      // Salvar dados do tenant antes do login
      localStorage.setItem('tenant_slug', slug);
      if (tenant) localStorage.setItem('tenant_id', tenant.id);
      
      // Passa o slug diretamente — não depende de extração do hostname
      const loginResponse = await authLogin({ email, senha, tenantSlug: slug });

      toast.success('Login realizado com sucesso!');

      // Redirecionar por cargo (fonte: backend) para evitar flicker no RoleGuard
      const cargo = loginResponse?.user?.cargo;
      const token = loginResponse?.access_token;
      let ambienteId = null;
      if (token && typeof token === 'string' && token.includes('.')) {
        try {
          const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
          ambienteId = payload.ambienteId;
        } catch { /* ignora erro de decode */ }
      }

      switch (cargo) {
        case 'SUPER_ADMIN':
          router.push('/super-admin');
          break;
        case 'GARCOM':
          router.push('/garcom');
          break;
        case 'CAIXA':
          router.replace('/caixa');
          break;
        case 'COZINHA':
        case 'COZINHEIRO':
        case 'BARTENDER':
          if (ambienteId) {
            router.replace(`/dashboard/operacional/${ambienteId}`);
          } else {
            router.replace('/cozinha');
          }
          break;
        default:
          router.replace('/dashboard');
      }
    } catch (error: any) {
      toast.error(getFriendlyErrorMessage(error, 'Não foi possível fazer login. Verifique suas credenciais e tente novamente.'));
    } finally {
      setLoading(false);
    }
  };

  if (loadingTenant) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-amber-50 to-orange-100">
        <Loader2 className="h-8 w-8 animate-spin text-amber-600" />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-amber-50 to-orange-100 p-4">
      <Card className="max-w-md w-full shadow-xl relative">
        <button
          onClick={() => router.push(`/t/${slug}`)}
          className="absolute top-4 left-4 text-gray-500 hover:text-gray-700"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        
        <CardHeader className="text-center pt-8">
          <div className="flex justify-center mb-4">
            <Beer className="h-12 w-12 text-amber-500" />
          </div>
          <CardTitle className="text-2xl font-bold text-gray-800">
            {tenant?.nome || 'Login'}
          </CardTitle>
          <CardDescription>
            Digite suas credenciais para acessar
          </CardDescription>
        </CardHeader>

        <CardContent>
            {isDemo && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-800 mb-4 space-y-2">
              <div className="flex items-start gap-2">
                <Info className="h-4 w-4 mt-0.5 shrink-0 text-amber-600" />
                <div>
                  <p className="font-semibold">Ambiente de demonstração</p>
                  <p className="text-xs mt-0.5">Clique no botão abaixo para entrar instantaneamente.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleDemoLogin}
                disabled={demoLoading || loadingTenant}
                className="w-full flex items-center justify-center gap-2 py-2 px-4 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition"
              >
                {demoLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                Entrar na demonstração
              </button>
            </div>
          )}
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu@email.com"
                required
                disabled={loading}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="senha">Senha</Label>
              <div className="relative">
                <Input
                  id="senha"
                  type={showPassword ? 'text' : 'password'}
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  placeholder="••••••"
                  required
                  disabled={loading}
                  className="pr-10"
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              className="w-full bg-amber-500 hover:bg-amber-600"
              disabled={loading}
            >
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Entrando...
                </>
              ) : (
                'Acessar'
              )}
            </Button>
          </form>

          <div className="mt-4 text-center">
            <a
              href="/recuperar-senha"
              className="text-sm text-gray-500 hover:text-amber-600 underline underline-offset-4"
            >
              Esqueci minha senha
            </a>
          </div>

          <p className="text-center text-xs text-gray-400 mt-4">
            Powered by Pub System
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

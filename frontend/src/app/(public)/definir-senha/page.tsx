'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { toast } from 'sonner';
import { Loader2, Lock, CheckCircle2, AlertCircle, Beer, Eye, EyeOff } from 'lucide-react';

function DefinirSenhaForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token');

  const [loading, setLoading] = useState(false);
  const [validating, setValidating] = useState(true);
  const [tokenValid, setTokenValid] = useState(false);
  const [tokenError, setTokenError] = useState('');
  const [tokenType, setTokenType] = useState('');
  const [success, setSuccess] = useState(false);
  const [senha, setSenha] = useState('');
  const [confirmarSenha, setConfirmarSenha] = useState('');
  const [showSenha, setShowSenha] = useState(false);
  const [showConfirmarSenha, setShowConfirmarSenha] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  function humanizeTokenError(error?: string): string {
    if (!error) return 'Link inválido. Solicite um novo link ao administrador.';
    const e = error.toLowerCase();
    if (e.includes('expirado')) return 'Este link expirou (válido por 24 horas). Solicite um novo link ao administrador.';
    if (e.includes('utilizado') || e.includes('usado')) return 'Este link já foi utilizado. Se precisar redefinir a senha, solicite um novo link.';
    if (e.includes('não encontrado') || e.includes('nao encontrado')) return 'Link não encontrado. Verifique se copiou o endereço completo do email.';
    if (e.includes('não informado') || e.includes('nao informado')) return 'Link incompleto. Verifique se abriu o link completo do email.';
    return 'Link inválido ou expirado. Solicite um novo link ao administrador.';
  }

  useEffect(() => {
    if (!token) {
      setValidating(false);
      setTokenError('Link incompleto. Verifique se abriu o link completo do email.');
      return;
    }

    const validate = async () => {
      try {
        const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';
        const res = await fetch(`${API_URL}/senha/validar-token?token=${encodeURIComponent(token)}`);
        const data = await res.json();

        if (data.valid) {
          setTokenValid(true);
          setTokenType(data.type || 'RESET');
        } else {
          setTokenError(humanizeTokenError(data.error));
        }
      } catch (err: any) {
        if (err?.status === 429) {
          setTokenError('Muitas tentativas em pouco tempo. Aguarde alguns minutos antes de tentar novamente.');
        } else {
          setTokenError('Não foi possível verificar o link. Verifique sua conexão e tente novamente.');
        }
      } finally {
        setValidating(false);
      }
    };

    validate();
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const newErrors: Record<string, string> = {};
    if (!senha) newErrors.senha = 'Senha é obrigatória';
    else if (senha.length < 6) newErrors.senha = 'Mínimo 6 caracteres';
    if (senha !== confirmarSenha) newErrors.confirmarSenha = 'As senhas não coincidem';
    setErrors(newErrors);
    if (Object.keys(newErrors).length > 0) return;

    setLoading(true);
    try {
      const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';
      const res = await fetch(`${API_URL}/senha/definir`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, novaSenha: senha }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (res.status === 429) {
          throw new Error('Muitas tentativas em pouco tempo. Aguarde alguns minutos antes de tentar novamente.');
        }
        const msg = data.message || data.error || 'Erro ao definir senha';
        if (msg.toLowerCase().includes('expirado')) {
          throw new Error('Este link expirou. Solicite um novo link ao administrador.');
        }
        if (msg.toLowerCase().includes('utilizado') || msg.toLowerCase().includes('usado')) {
          throw new Error('Este link já foi utilizado. Solicite um novo link.');
        }
        throw new Error(msg);
      }

      setSuccess(true);
      toast.success('Senha definida com sucesso!');
    } catch (error: any) {
      toast.error(error.message || 'Erro ao definir senha. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  if (validating) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 via-indigo-50 to-purple-50">
        <Card className="max-w-md w-full shadow-2xl">
          <CardContent className="py-12 text-center">
            <Loader2 className="h-8 w-8 animate-spin mx-auto text-amber-500 mb-4" />
            <p className="text-gray-500">Validando token...</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!tokenValid) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 via-indigo-50 to-purple-50 p-4">
        <Card className="max-w-md w-full shadow-2xl">
          <CardHeader className="text-center">
            <Beer className="h-10 w-10 text-amber-500 mx-auto mb-2" />
            <CardTitle className="text-xl">Link Inválido</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Alert className="bg-red-50 border-red-200">
              <AlertCircle className="h-4 w-4 text-red-600" />
              <AlertDescription className="text-red-800">{tokenError}</AlertDescription>
            </Alert>
            <div className="space-y-2">
              <Button
                className="w-full bg-amber-500 hover:bg-amber-600 text-black"
                onClick={() => router.push('/login')}
              >
                Ir para Login
              </Button>
              <p className="text-xs text-center text-gray-500">
                Precisando de um novo link? Entre em contato com o administrador do sistema.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (success) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 via-indigo-50 to-purple-50 p-4">
        <Card className="max-w-md w-full shadow-2xl">
          <CardHeader className="text-center">
            <CheckCircle2 className="h-12 w-12 text-green-500 mx-auto mb-2" />
            <CardTitle className="text-xl text-green-700">Senha Definida!</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-center">
            <p className="text-gray-600">
              {tokenType === 'SETUP'
                ? 'Sua senha foi criada com sucesso. Agora você pode fazer login e começar a usar o Pub System.'
                : 'Sua senha foi redefinida com sucesso. Agora você pode fazer login.'}
            </p>
            <Button
              className="w-full bg-amber-500 hover:bg-amber-600 text-black"
              onClick={() => router.push('/login')}
            >
              Fazer Login Agora
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 via-indigo-50 to-purple-50 p-4">
      <Card className="max-w-md w-full shadow-2xl">
        <CardHeader className="text-center space-y-2">
          <div className="flex justify-center">
            <Lock className="h-10 w-10 text-amber-500" />
          </div>
          <CardTitle className="text-xl">
            {tokenType === 'SETUP' ? 'Criar Senha' : 'Redefinir Senha'}
          </CardTitle>
          <p className="text-sm text-gray-500">
            {tokenType === 'SETUP'
              ? 'Defina a senha de acesso para sua conta.'
              : 'Digite sua nova senha abaixo.'}
          </p>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="senha">Nova Senha *</Label>
              <div className="relative">
                <Input
                  id="senha"
                  type={showSenha ? 'text' : 'password'}
                  value={senha}
                  onChange={(e) => { setSenha(e.target.value); setErrors({}); }}
                  placeholder="Mínimo 6 caracteres"
                  className={`pr-10 ${errors.senha ? 'border-red-500' : ''}`}
                  disabled={loading}
                />
                <button
                  type="button"
                  aria-label={showSenha ? 'Ocultar senha' : 'Mostrar senha'}
                  onClick={() => setShowSenha((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  tabIndex={-1}
                >
                  {showSenha ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {errors.senha && (
                <p className="text-xs text-red-500 flex items-center gap-1">
                  <AlertCircle className="h-3 w-3" /> {errors.senha}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="confirmarSenha">Confirmar Senha *</Label>
              <div className="relative">
                <Input
                  id="confirmarSenha"
                  type={showConfirmarSenha ? 'text' : 'password'}
                  value={confirmarSenha}
                  onChange={(e) => { setConfirmarSenha(e.target.value); setErrors({}); }}
                  placeholder="Repita a senha"
                  className={`pr-10 ${errors.confirmarSenha ? 'border-red-500' : ''}`}
                  disabled={loading}
                />
                <button
                  type="button"
                  aria-label={showConfirmarSenha ? 'Ocultar confirmação' : 'Mostrar confirmação'}
                  onClick={() => setShowConfirmarSenha((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  tabIndex={-1}
                >
                  {showConfirmarSenha ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {errors.confirmarSenha && (
                <p className="text-xs text-red-500 flex items-center gap-1">
                  <AlertCircle className="h-3 w-3" /> {errors.confirmarSenha}
                </p>
              )}
            </div>

            <Button
              type="submit"
              className="w-full bg-amber-500 hover:bg-amber-600 text-black"
              disabled={loading}
            >
              {loading ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Salvando...</>
              ) : (
                'Definir Senha'
              )}
            </Button>
          </form>

          <div className="mt-4 text-center">
            <button
              type="button"
              onClick={() => router.push('/login')}
              className="text-xs text-gray-500 hover:text-amber-600 hover:underline"
            >
              Voltar para Login
            </button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function DefinirSenhaPage() {
  return (
    <Suspense fallback={null}>
      <DefinirSenhaForm />
    </Suspense>
  );
}

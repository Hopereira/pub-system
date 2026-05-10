"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/context/AuthContext";
import { checkFirstAccess } from "@/services/firstAccessService";
import { Loader2, Eye, EyeOff, Clock } from "lucide-react";

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [checkingFirstAccess, setCheckingFirstAccess] = useState(true);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [sessionExpiredMsg, setSessionExpiredMsg] = useState<string | null>(null);

  // Exibe mensagem se sessão operacional expirou
  useEffect(() => {
    const msg = sessionStorage.getItem('session_expired_message');
    if (msg) {
      setSessionExpiredMsg(msg);
      sessionStorage.removeItem('session_expired_message');
    }
  }, []);

  // Verifica se é o primeiro acesso ao carregar a página
  useEffect(() => {
    async function checkFirst() {
      try {
        const isFirst = await checkFirstAccess();
        if (isFirst) {
          router.push('/primeiro-acesso');
        }
      } catch (error) {
        console.error('Erro ao verificar primeiro acesso:', error);
      } finally {
        setCheckingFirstAccess(false);
      }
    }
    checkFirst();
  }, [router]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setIsLoading(true);

    // Safety timeout: garante que loading pare após 10s mesmo se a Promise pendurar
    const safetyTimeout = setTimeout(() => {
      setIsLoading(false);
      setError("Tempo de resposta excedido. Tente novamente.");
    }, 10000);

    try {
      // Faz login e obtém o usuário do backend
      const loginResponse = await login({ email, senha: password });
      
      // Limpa safety timeout em caso de sucesso
      clearTimeout(safetyTimeout);
      
      // Usa o cargo retornado pelo BACKEND (fonte confiável)
      const cargo = loginResponse.user?.cargo;
      
      // Decodifica o token APENAS para pegar o ambienteId
      const token = loginResponse.access_token;
      let ambienteId = null;
      if (token && typeof token === 'string' && token.includes('.')) {
        try {
          const base64Payload = token.split('.')[1];
          const decodedPayload = atob(base64Payload.replace(/-/g, '+').replace(/_/g, '/'));
          const decodedUser = JSON.parse(decodedPayload);
          ambienteId = decodedUser.ambienteId;
          
          // Redireciona baseado no cargo e ambienteId
          switch (cargo) {
            case 'SUPER_ADMIN':
              router.push('/super-admin');
              break;
            case 'GARCOM':
              router.push('/garcom');
              break;
            case 'ADMIN':
              router.push('/dashboard');
              break;
            case 'GERENTE':
              router.replace('/dashboard');
              break;
            case 'CAIXA':
              router.replace('/caixa');
              break;
            case 'COZINHA':
            case 'COZINHEIRO':
            case 'BARTENDER':
              // Se tem ambienteId, vai direto para o painel operacional
              if (ambienteId) {
                router.replace(`/dashboard/operacional/${ambienteId}`);
              } else {
                router.replace('/cozinha');
              }
              break;
            default:
              router.replace('/dashboard');
          }
        } catch (decodeErr) {
          console.error('Erro ao decodificar token:', decodeErr);
          router.push('/dashboard');
        }
      }
    } catch (err: any) {
      // Limpa safety timeout em caso de erro
      clearTimeout(safetyTimeout);
      
      const message = err?.message || "Credenciais inválidas. Verifique seu email e senha.";
      setError(message);
      console.error('[Login Error]', err);
    } finally {
      // Limpa safety timeout se ainda não limpo
      clearTimeout(safetyTimeout);
      setIsLoading(false);
    }
  };

  // Mostra loading enquanto verifica primeiro acesso
  if (checkingFirstAccess) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center">
        <div className="text-center space-y-4">
          <Loader2 className="h-8 w-8 animate-spin mx-auto text-primary" />
          <p className="text-muted-foreground">Verificando sistema...</p>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center">
      <Card className="w-full max-w-sm">
        <form onSubmit={handleSubmit}>
          <CardHeader>
            <CardTitle className="text-2xl">Login</CardTitle>
            <CardDescription>
              Digite seu email e senha para acessar o painel.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            {sessionExpiredMsg && (
              <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{sessionExpiredMsg}</span>
              </div>
            )}
            {error && <p className="text-sm font-medium text-destructive">{error}</p>}
            <div className="grid gap-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                placeholder="admin@admin.com"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={isLoading}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="password">Senha</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={isLoading}
                  className="pr-10"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </CardContent>
          <CardFooter className="flex-col gap-3">
            <Button type="submit" className="w-full" disabled={isLoading}>
              {isLoading ? 'Acessando...' : 'Acessar'}
            </Button>
            <a
              href="/recuperar-senha"
              className="text-sm text-center text-muted-foreground hover:text-foreground underline underline-offset-4"
            >
              Esqueci minha senha
            </a>
            <p className="text-xs text-center text-muted-foreground">
              Ao acessar, você concorda com os{' '}
              <a href="/termos-de-uso" target="_blank" className="underline hover:text-foreground">Termos de Uso</a>
              {' '}e a{' '}
              <a href="/politica-de-privacidade" target="_blank" className="underline hover:text-foreground">Política de Privacidade</a>.
            </p>
          </CardFooter>
        </form>
      </Card>
    </main>
  );
}
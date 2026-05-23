'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Loader2, Mail, CheckCircle2, Beer } from 'lucide-react';
import { recuperarSenha } from '@/services/authService';

const RATE_LIMIT_MESSAGE = 'Muitas tentativas em pouco tempo. Aguarde alguns minutos antes de tentar novamente.';

export default function RecuperarSenhaPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      await recuperarSenha(email);
      setSuccess(true);
    } catch (err: any) {
      if (err?.status === 429 || err?.response?.status === 429) {
        setError(RATE_LIMIT_MESSAGE);
      } else {
        setError('Não foi possível processar sua solicitação. Verifique sua conexão e tente novamente.');
      }
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 via-indigo-50 to-purple-50 p-4">
        <Card className="max-w-md w-full shadow-2xl">
          <CardHeader className="text-center space-y-2">
            <CheckCircle2 className="h-12 w-12 text-green-500 mx-auto" />
            <CardTitle className="text-xl text-green-700">Instruções Enviadas</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-center">
            <p className="text-gray-600">
              Se o e-mail existir em nossa base, você receberá as instruções para redefinir sua senha em instantes.
            </p>
            <p className="text-sm text-gray-400">
              Verifique também a caixa de spam.
            </p>
            <a
              href="/login"
              className="block w-full text-center py-2 px-4 bg-amber-500 hover:bg-amber-600 text-black font-medium rounded-md transition"
            >
              Voltar ao Login
            </a>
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
            <Beer className="h-10 w-10 text-amber-500" />
          </div>
          <CardTitle className="text-xl">Recuperar Senha</CardTitle>
          <p className="text-sm text-gray-500">
            Informe seu e-mail para receber as instruções.
          </p>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <Alert className="bg-red-50 border-red-200">
                <AlertDescription className="text-red-800 text-sm">{error}</AlertDescription>
              </Alert>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="email">E-mail</Label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <Input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="seu@email.com"
                  required
                  disabled={loading}
                  className="pl-9"
                  autoComplete="email"
                />
              </div>
            </div>

            <Button
              type="submit"
              className="w-full bg-amber-500 hover:bg-amber-600 text-black"
              disabled={loading || !email}
            >
              {loading ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Enviando...</>
              ) : (
                'Enviar Instruções'
              )}
            </Button>
          </form>

          <div className="mt-4 text-center">
            <a
              href="/login"
              className="text-sm text-gray-500 hover:text-amber-600 underline underline-offset-4"
            >
              Voltar ao Login
            </a>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

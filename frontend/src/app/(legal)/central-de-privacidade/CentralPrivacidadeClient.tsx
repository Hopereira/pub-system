'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { Loader2, Download, Trash2, UserX, Eye, RefreshCw, MessageSquare } from 'lucide-react';

const REQUEST_TYPE_MAP: Record<string, string> = {
  ACESSO: 'access',
  PORTABILIDADE: 'portability',
  CORRECAO: 'correction',
  EXCLUSAO: 'deletion',
  REVOGACAO: 'consent_revocation',
  CONTATO_DPO: 'other',
};

type RequestType = 'ACESSO' | 'CORRECAO' | 'EXCLUSAO' | 'PORTABILIDADE' | 'REVOGACAO' | 'CONTATO_DPO';

interface RequestForm {
  nome: string;
  email: string;
  cpf: string;
  tipo: RequestType;
  descricao: string;
}

const REQUEST_TYPES: { value: RequestType; label: string; desc: string; icon: React.ReactNode }[] = [
  { value: 'ACESSO', label: 'Ver meus dados', desc: 'Solicitar cópia de todos os dados que temos sobre você', icon: <Eye className="h-5 w-5" /> },
  { value: 'PORTABILIDADE', label: 'Exportar meus dados', desc: 'Receber seus dados em formato estruturado (JSON/CSV)', icon: <Download className="h-5 w-5" /> },
  { value: 'CORRECAO', label: 'Corrigir dados', desc: 'Atualizar dados incorretos ou desatualizados', icon: <RefreshCw className="h-5 w-5" /> },
  { value: 'EXCLUSAO', label: 'Excluir conta', desc: 'Solicitar exclusão permanente de todos os seus dados', icon: <Trash2 className="h-5 w-5" /> },
  { value: 'REVOGACAO', label: 'Revogar consentimento', desc: 'Retirar consentimento para tratamento específico de dados', icon: <UserX className="h-5 w-5" /> },
  { value: 'CONTATO_DPO', label: 'Falar com o DPO', desc: 'Outras dúvidas sobre privacidade e proteção de dados', icon: <MessageSquare className="h-5 w-5" /> },
];

interface SubmitResult {
  protocol: string;
  tipoLabel: string;
  email: string;
}

export default function CentralPrivacidadeClient() {
  const [form, setForm] = useState<RequestForm>({
    nome: '',
    email: '',
    cpf: '',
    tipo: 'ACESSO',
    descricao: '',
  });
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const validate = () => {
    const e: Record<string, string> = {};
    if (!form.nome.trim()) e.nome = 'Nome é obrigatório';
    if (!form.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email))
      e.email = 'E-mail inválido';
    if (!form.tipo) e.tipo = 'Selecione o tipo de solicitação';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    setLoading(true);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';
      const response = await fetch(`${apiUrl}/privacy-requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestType: REQUEST_TYPE_MAP[form.tipo],
          name: form.nome,
          email: form.email,
          message: form.descricao || undefined,
        }),
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(
          err?.message || 'Erro ao enviar solicitação. Tente novamente.',
        );
      }

      const data = await response.json();
      setResult({
        protocol: data.protocol,
        tipoLabel: REQUEST_TYPES.find((t) => t.value === form.tipo)?.label ?? form.tipo,
        email: form.email,
      });
      toast.success('Solicitação enviada! Responderemos em até 15 dias úteis.');
    } catch (err: any) {
      toast.error(
        err?.message ||
          'Erro ao enviar solicitação. Tente novamente ou envie e-mail para dpo@pubsystem.com.br',
      );
    } finally {
      setLoading(false);
    }
  };

  if (result) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col">
        <header className="bg-white border-b">
          <div className="max-w-4xl mx-auto px-4 py-4">
            <Link href="/" className="text-amber-600 font-bold text-xl">
              Pub System
            </Link>
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center p-4">
          <Card className="max-w-md w-full text-center">
            <CardContent className="pt-8 pb-8">
              <div className="text-5xl mb-4">✅</div>
              <h2 className="text-2xl font-bold mb-2">Solicitação Registrada!</h2>
              <p className="text-gray-600 mb-4">
                Recebemos sua solicitação de <strong>{result.tipoLabel}</strong>.
              </p>
              <p className="text-sm text-gray-500 mb-6">
                Responderemos para <strong>{result.email}</strong> em até{' '}
                <strong>15 dias úteis</strong>, conforme exigido pela LGPD (Art. 18, §3°).
              </p>
              <Badge variant="outline" className="mb-6 font-mono text-sm">
                Protocolo: {result.protocol}
              </Badge>
              <div className="flex gap-3 justify-center">
                <Button variant="outline" asChild>
                  <Link href="/">Voltar ao início</Link>
                </Button>
                <Button
                  onClick={() => setResult(null)}
                  className="bg-amber-500 hover:bg-amber-600 text-black"
                >
                  Nova solicitação
                </Button>
              </div>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b sticky top-0 z-10">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center justify-between">
          <Link href="/" className="text-amber-600 font-bold text-xl">
            Pub System
          </Link>
          <nav className="flex gap-4 text-sm text-gray-500">
            <Link href="/termos-de-uso" className="hover:text-gray-900">Termos</Link>
            <Link href="/politica-de-privacidade" className="hover:text-gray-900">Privacidade</Link>
            <Link href="/politica-de-cookies" className="hover:text-gray-900">Cookies</Link>
          </nav>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-10">
        <div className="mb-8">
          <h1 className="text-3xl font-bold mb-2">Central de Privacidade</h1>
          <p className="text-gray-600">
            Exercite seus direitos de titular de dados conforme a{' '}
            <strong>Lei Geral de Proteção de Dados (LGPD — Lei 13.709/2018)</strong>.
          </p>
        </div>

        <div className="grid md:grid-cols-3 gap-4 mb-8">
          <Card className="bg-blue-50 border-blue-200">
            <CardContent className="pt-4 pb-4 text-sm">
              <p className="font-semibold text-blue-900 mb-1">⏱ Prazo de resposta</p>
              <p className="text-blue-700">Até 15 dias úteis conforme LGPD Art. 18, §3°</p>
            </CardContent>
          </Card>
          <Card className="bg-green-50 border-green-200">
            <CardContent className="pt-4 pb-4 text-sm">
              <p className="font-semibold text-green-900 mb-1">📧 DPO direto</p>
              <p className="text-green-700">dpo@pubsystem.com.br</p>
            </CardContent>
          </Card>
          <Card className="bg-amber-50 border-amber-200">
            <CardContent className="pt-4 pb-4 text-sm">
              <p className="font-semibold text-amber-900 mb-1">🏛 ANPD</p>
              <p className="text-amber-700">Você pode reclamar em anpd.gov.br</p>
            </CardContent>
          </Card>
        </div>

        <div className="grid md:grid-cols-2 gap-8">
          <div>
            <h2 className="text-lg font-semibold mb-4">Seus Direitos (LGPD Art. 18)</h2>
            <div className="space-y-3">
              {REQUEST_TYPES.map((type) => (
                <button
                  key={type.value}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, tipo: type.value }))}
                  className={`w-full text-left p-3 rounded-lg border-2 transition-all flex items-start gap-3 ${
                    form.tipo === type.value
                      ? 'border-amber-500 bg-amber-50'
                      : 'border-gray-200 bg-white hover:border-gray-300'
                  }`}
                >
                  <span
                    className={`mt-0.5 ${
                      form.tipo === type.value ? 'text-amber-600' : 'text-gray-400'
                    }`}
                  >
                    {type.icon}
                  </span>
                  <div>
                    <p className="font-medium text-sm">{type.label}</p>
                    <p className="text-xs text-gray-500 mt-0.5">{type.desc}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <h2 className="text-lg font-semibold mb-4">Formulário de Solicitação</h2>
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  {REQUEST_TYPES.find((t) => t.value === form.tipo)?.label}
                </CardTitle>
                <CardDescription className="text-xs">
                  {REQUEST_TYPES.find((t) => t.value === form.tipo)?.desc}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="nome">Nome completo *</Label>
                    <Input
                      id="nome"
                      value={form.nome}
                      onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))}
                      placeholder="Seu nome"
                      className={errors.nome ? 'border-red-500' : ''}
                    />
                    {errors.nome && <p className="text-xs text-red-500">{errors.nome}</p>}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="email">E-mail *</Label>
                    <Input
                      id="email"
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                      placeholder="seu@email.com"
                      className={errors.email ? 'border-red-500' : ''}
                    />
                    {errors.email && <p className="text-xs text-red-500">{errors.email}</p>}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="cpf">CPF (opcional — para identificação)</Label>
                    <Input
                      id="cpf"
                      value={form.cpf}
                      onChange={(e) => setForm((f) => ({ ...f, cpf: e.target.value }))}
                      placeholder="000.000.000-00"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="descricao">Descrição adicional</Label>
                    <Textarea
                      id="descricao"
                      value={form.descricao}
                      onChange={(e) => setForm((f) => ({ ...f, descricao: e.target.value }))}
                      placeholder="Descreva sua solicitação com mais detalhes (opcional)"
                      rows={3}
                    />
                  </div>

                  <div className="bg-gray-50 rounded-lg p-3 text-xs text-gray-500">
                    Ao enviar, confirmamos que responderemos em até{' '}
                    <strong>15 dias úteis</strong>. Os dados desta solicitação serão usados
                    exclusivamente para atendimento da sua requisição LGPD.
                  </div>

                  <Button
                    type="submit"
                    disabled={loading}
                    className="w-full bg-amber-500 hover:bg-amber-600 text-black"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Enviando...
                      </>
                    ) : (
                      'Enviar Solicitação'
                    )}
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>
        </div>
      </main>

      <footer className="border-t bg-white mt-10">
        <div className="max-w-4xl mx-auto px-4 py-6 flex flex-wrap gap-4 text-sm text-gray-500 justify-between items-center">
          <span>© {new Date().getFullYear()} Pub System. Todos os direitos reservados.</span>
          <div className="flex gap-4">
            <Link href="/termos-de-uso" className="hover:text-gray-900">Termos de Uso</Link>
            <Link href="/politica-de-privacidade" className="hover:text-gray-900">Privacidade</Link>
            <Link href="/politica-de-cookies" className="hover:text-gray-900">Cookies</Link>
            <Link href="/sla" className="hover:text-gray-900">SLA</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

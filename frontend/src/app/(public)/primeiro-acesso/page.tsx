'use client';

import { useState, Suspense, useCallback, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { toast } from 'sonner';
import {
  Loader2, CheckCircle2, AlertCircle, Sparkles, Beer,
  Building2, MapPin, CreditCard, Check, ArrowRight, ArrowLeft,
  Eye, EyeOff,
} from 'lucide-react';
import {
  formatCnpj, formatPhoneBR, isValidCnpj, isValidPhoneBR, isValidEmail, onlyDigits,
  PII_MESSAGES,
} from '@/lib/pii';

const STEPS = [
  { id: 'empresa', label: 'Empresa', icon: Building2 },
  { id: 'endereco', label: 'Endereço', icon: MapPin },
  { id: 'plano', label: 'Plano', icon: Sparkles },
  { id: 'pagamento', label: 'Pagamento', icon: CreditCard },
  { id: 'confirmacao', label: 'Confirmação', icon: Check },
] as const;

interface PlanoPublico {
  code: string;
  name: string;
  description: string;
  priceMonthly: number;
  priceYearly: number;
  features: string[];
  limits: { maxMesas: number; maxFuncionarios: number; maxProdutos: number; maxAmbientes: number; maxEventos: number; storageGB: number };
  isPopular: boolean;
}

function formatLimit(val: number, label: string): string {
  return val === -1 ? `Ilimitado (${label})` : `${val} ${label}`;
}

function buildDisplayFeatures(p: PlanoPublico): string[] {
  const items: string[] = [];
  if (p.limits.maxAmbientes) items.push(formatLimit(p.limits.maxAmbientes, 'ambientes'));
  if (p.limits.maxMesas) items.push(formatLimit(p.limits.maxMesas, 'mesas'));
  if (p.limits.maxFuncionarios) items.push(formatLimit(p.limits.maxFuncionarios, 'usuarios'));
  if (p.features.includes('analytics')) items.push('Analytics');
  if (p.features.includes('suporte_prioritario')) items.push('Suporte prioritario');
  if (p.features.includes('api_externa')) items.push('API dedicada');
  if (p.features.includes('white_label')) items.push('White Label');
  return items;
}

interface FormData {
  nomeEstabelecimento: string;
  cnpj: string;
  razaoSocial: string;
  telefone: string;
  nome: string;
  email: string;
  senha: string;
  confirmarSenha: string;
  cep: string;
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  estado: string;
  plano: string;
  acceptedTerms: boolean;
  acceptedPrivacy: boolean;
}

const LEGAL_V2_ENABLED = process.env.NEXT_PUBLIC_LEGAL_ACCEPTANCE_V2_ENABLED === 'true';

function PrimeiroAcessoForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const planoQuery = (searchParams.get('plano') || 'free').toUpperCase();

  const [currentStep, setCurrentStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [cepLoading, setCepLoading] = useState(false);
  const [showSenhaAdmin, setShowSenhaAdmin] = useState(false);
  const [showConfirmarSenhaAdmin, setShowConfirmarSenhaAdmin] = useState(false);
  const [planos, setPlanos] = useState<PlanoPublico[]>([]);
  const [planosLoading, setPlanosLoading] = useState(true);
  const [legalVersions, setLegalVersions] = useState<{ termsVersion: string; privacyVersion: string } | null>(null);
  const [legalVersionsLoading, setLegalVersionsLoading] = useState(LEGAL_V2_ENABLED);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';
    fetch(`${apiUrl}/plans/public`)
      .then(r => r.json())
      .then((data: PlanoPublico[]) => setPlanos(Array.isArray(data) ? data : []))
      .catch(() => setPlanos([]))
      .finally(() => setPlanosLoading(false));
  }, []);

  useEffect(() => {
    if (!LEGAL_V2_ENABLED) return;

    let active = true;
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';
    fetch(`${apiUrl}/legal/current-versions`, { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('Não foi possível consultar as versões legais vigentes.');
        return response.json();
      })
      .then((versions) => {
        if (!active || !versions?.termsVersion || !versions?.privacyVersion) return;
        setLegalVersions({
          termsVersion: versions.termsVersion,
          privacyVersion: versions.privacyVersion,
        });
      })
      .catch(() => {
        if (active) setErrors((previous) => ({
          ...previous,
          legalVersions: 'Não foi possível validar as versões legais. Atualize a página para tentar novamente.',
        }));
      })
      .finally(() => {
        if (active) setLegalVersionsLoading(false);
      });

    return () => { active = false; };
  }, []);
  const [formData, setFormData] = useState<FormData>({
    nomeEstabelecimento: '',
    cnpj: '',
    razaoSocial: '',
    telefone: '',
    nome: '',
    email: '',
    senha: '',
    confirmarSenha: '',
    cep: '',
    rua: '',
    numero: '',
    complemento: '',
    bairro: '',
    cidade: '',
    estado: '',
    plano: planoQuery,
    acceptedTerms: false,
    acceptedPrivacy: false,
  });

  const handleInputChange = useCallback((field: string, value: string) => {
    let processed = value;
    if (field === 'cnpj') processed = formatCnpj(value);
    if (field === 'telefone') processed = formatPhoneBR(value);
    setFormData(prev => ({ ...prev, [field]: processed }));
    if (errors[field]) {
      setErrors(prev => ({ ...prev, [field]: '' }));
    }
  }, [errors]);

  const buscarCep = useCallback(async (cep: string) => {
    const cepLimpo = cep.replace(/\D/g, '');
    if (cepLimpo.length !== 8) return;

    setCepLoading(true);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${cepLimpo}/json/`);
      const data = await res.json();

      if (data.erro) {
        setErrors(prev => ({ ...prev, cep: 'CEP não encontrado' }));
        return;
      }

      setFormData(prev => ({
        ...prev,
        rua: data.logradouro || prev.rua,
        bairro: data.bairro || prev.bairro,
        cidade: data.localidade || prev.cidade,
        estado: data.uf || prev.estado,
      }));
      setErrors(prev => ({ ...prev, cep: '' }));
    } catch {
      setErrors(prev => ({ ...prev, cep: 'Erro ao buscar CEP' }));
    } finally {
      setCepLoading(false);
    }
  }, []);

  const validateStep = (step: number): boolean => {
    const newErrors: Record<string, string> = {};

    if (step === 0) {
      if (!formData.nomeEstabelecimento.trim()) newErrors.nomeEstabelecimento = 'Nome do estabelecimento é obrigatório';
      else if (formData.nomeEstabelecimento.trim().length < 3) newErrors.nomeEstabelecimento = 'Mínimo 3 caracteres';
      if (formData.cnpj && !isValidCnpj(formData.cnpj)) newErrors.cnpj = PII_MESSAGES.cnpj.invalid;
      if (formData.telefone && !isValidPhoneBR(formData.telefone)) newErrors.telefone = PII_MESSAGES.phone.invalid;
      if (!formData.nome.trim()) newErrors.nome = 'Nome é obrigatório';
      if (!formData.email.trim()) newErrors.email = PII_MESSAGES.email.required;
      else if (!isValidEmail(formData.email)) newErrors.email = PII_MESSAGES.email.invalid;
      if (!formData.senha) newErrors.senha = 'Senha é obrigatória';
      else if (formData.senha.length < 6) newErrors.senha = 'Mínimo 6 caracteres';
      if (formData.senha !== formData.confirmarSenha) newErrors.confirmarSenha = 'As senhas não coincidem';
    }

    if (step === STEPS.length - 1 && LEGAL_V2_ENABLED) {
      if (legalVersionsLoading || !legalVersions) {
        newErrors.legalVersions = 'Aguarde a validação das versões legais vigentes.';
      }
      if (!formData.acceptedTerms) newErrors.acceptedTerms = 'Você deve aceitar os Termos de Uso';
      if (!formData.acceptedPrivacy) newErrors.acceptedPrivacy = 'Você deve aceitar a Política de Privacidade';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const goNext = () => {
    if (validateStep(currentStep)) {
      setCurrentStep(prev => Math.min(prev + 1, STEPS.length - 1));
    } else {
      toast.error('Corrija os erros antes de continuar');
    }
  };

  const goBack = () => setCurrentStep(prev => Math.max(prev - 1, 0));

  const handleSubmit = async () => {
    if (!validateStep(0)) {
      setCurrentStep(0);
      toast.error('Corrija os erros no formulário');
      return;
    }
    if (!validateStep(STEPS.length - 1)) {
      setCurrentStep(STEPS.length - 1);
      toast.error('Confirme as versões legais vigentes antes de continuar');
      return;
    }

    setLoading(true);
    try {
      if (LEGAL_V2_ENABLED && !legalVersions) {
        throw new Error('Não foi possível validar as versões legais vigentes. Atualize a página e tente novamente.');
      }
      const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';
      const response = await fetch(`${API_URL}/registro`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nomeEstabelecimento: formData.nomeEstabelecimento,
          nomeAdmin: formData.nome,
          emailAdmin: formData.email,
          senhaAdmin: formData.senha,
          plano: formData.plano,
          cnpj: formData.cnpj ? onlyDigits(formData.cnpj) : undefined,
          razaoSocial: formData.razaoSocial || undefined,
          telefone: formData.telefone ? onlyDigits(formData.telefone) : undefined,
          cep: formData.cep || undefined,
          rua: formData.rua || undefined,
          numero: formData.numero || undefined,
          complemento: formData.complemento || undefined,
          bairro: formData.bairro || undefined,
          cidade: formData.cidade || undefined,
          estado: formData.estado || undefined,
          acceptedTerms: formData.acceptedTerms || undefined,
          acceptedPrivacy: formData.acceptedPrivacy || undefined,
          acceptedTermsVersion: formData.acceptedTerms ? legalVersions?.termsVersion : undefined,
          acceptedPrivacyVersion: formData.acceptedPrivacy ? legalVersions?.privacyVersion : undefined,
          acceptedAt: (formData.acceptedTerms || formData.acceptedPrivacy)
            ? new Date().toISOString()
            : undefined,
          cookieConsentVersion: (() => {
            try {
              const raw = localStorage.getItem('pub_cookie_consent_anon_v1');
              return raw ? JSON.parse(raw)?.version ?? undefined : undefined;
            } catch {
              return undefined;
            }
          })(),
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Erro ao criar conta');
      }

      const result = await response.json();
      toast.success('Pub registrado com sucesso!');

      const urlLogin = result.dados?.urlLogin;
      setTimeout(() => {
        if (urlLogin) window.location.href = urlLogin;
        else router.push('/login');
      }, 2000);
    } catch (error: any) {
      if (error.message?.includes('já existe') || error.message?.includes('já está')) {
        toast.error('Este email ou nome de estabelecimento já está em uso.');
      } else {
        toast.error(error.message || 'Erro ao criar conta. Tente novamente.');
      }
    } finally {
      setLoading(false);
    }
  };

  const renderField = (id: string, label: string, type = 'text', placeholder = '', required = false, props: Record<string, any> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-sm font-medium">
        {label}{required && ' *'}
      </Label>
      <Input
        id={id}
        type={type}
        value={(formData as any)[id]}
        onChange={(e) => handleInputChange(id, e.target.value)}
        placeholder={placeholder}
        className={errors[id] ? 'border-red-500' : ''}
        disabled={loading}
        {...props}
      />
      {errors[id] && (
        <p className="text-xs text-red-500 flex items-center gap-1">
          <AlertCircle className="h-3 w-3" />
          {errors[id]}
        </p>
      )}
    </div>
  );

  const renderStepEmpresa = () => (
    <div className="space-y-4">
      <div className="text-center mb-2">
        <h3 className="text-lg font-semibold">Dados do Estabelecimento</h3>
        <p className="text-sm text-gray-500">Informações básicas e conta do administrador</p>
      </div>
      {renderField('nomeEstabelecimento', 'Nome do Estabelecimento', 'text', 'Bar do João, Pub Central...', true)}
      <div className="grid grid-cols-2 gap-3">
        {renderField('cnpj', 'CNPJ', 'text', '00.000.000/0000-00')}
        {renderField('telefone', 'Telefone', 'tel', '(11) 99999-9999')}
      </div>
      {renderField('razaoSocial', 'Razão Social', 'text', 'Opcional')}
      <div className="border-t pt-4 mt-4">
        <p className="text-sm font-medium text-gray-700 mb-3">Dados do Administrador</p>
        {renderField('nome', 'Nome Completo', 'text', 'João Silva', true)}
        {renderField('email', 'E-mail', 'email', 'joao@empresa.com', true)}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="senha" className="text-sm font-medium">Senha *</Label>
            <div className="relative">
              <Input
                id="senha"
                type={showSenhaAdmin ? 'text' : 'password'}
                value={formData.senha}
                onChange={(e) => handleInputChange('senha', e.target.value)}
                placeholder="Mínimo 6 caracteres"
                className={`pr-10 ${errors.senha ? 'border-red-500' : ''}`}
                disabled={loading}
              />
              <button
                type="button"
                aria-label={showSenhaAdmin ? 'Ocultar senha' : 'Mostrar senha'}
                onClick={() => setShowSenhaAdmin((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                tabIndex={-1}
              >
                {showSenhaAdmin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {errors.senha && (
              <p className="text-xs text-red-500 flex items-center gap-1">
                <AlertCircle className="h-3 w-3" />{errors.senha}
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirmarSenha" className="text-sm font-medium">Confirmar Senha *</Label>
            <div className="relative">
              <Input
                id="confirmarSenha"
                type={showConfirmarSenhaAdmin ? 'text' : 'password'}
                value={formData.confirmarSenha}
                onChange={(e) => handleInputChange('confirmarSenha', e.target.value)}
                placeholder="Repita a senha"
                className={`pr-10 ${errors.confirmarSenha ? 'border-red-500' : ''}`}
                disabled={loading}
              />
              <button
                type="button"
                aria-label={showConfirmarSenhaAdmin ? 'Ocultar confirmação' : 'Mostrar confirmação'}
                onClick={() => setShowConfirmarSenhaAdmin((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                tabIndex={-1}
              >
                {showConfirmarSenhaAdmin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {errors.confirmarSenha && (
              <p className="text-xs text-red-500 flex items-center gap-1">
                <AlertCircle className="h-3 w-3" />{errors.confirmarSenha}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  const renderStepEndereco = () => (
    <div className="space-y-4">
      <div className="text-center mb-2">
        <h3 className="text-lg font-semibold">Endereço</h3>
        <p className="text-sm text-gray-500">Opcional — pode preencher depois</p>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div className="col-span-1 space-y-1.5">
          <Label htmlFor="cep" className="text-sm font-medium">CEP</Label>
          <div className="relative">
            <Input
              id="cep"
              type="text"
              value={formData.cep}
              onChange={(e) => {
                const val = e.target.value;
                handleInputChange('cep', val);
                buscarCep(val);
              }}
              placeholder="00000-000"
              maxLength={9}
              className={errors.cep ? 'border-red-500 pr-8' : 'pr-8'}
              disabled={loading}
            />
            {cepLoading && (
              <Loader2 className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-amber-500" />
            )}
            {!cepLoading && formData.rua && (
              <CheckCircle2 className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 text-green-500" />
            )}
          </div>
          {errors.cep && (
            <p className="text-xs text-red-500 flex items-center gap-1">
              <AlertCircle className="h-3 w-3" />{errors.cep}
            </p>
          )}
        </div>
        <div className="col-span-2">{renderField('rua', 'Rua / Logradouro', 'text', 'Rua das Flores')}</div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div className="col-span-1">{renderField('numero', 'Número', 'text', '123')}</div>
        <div className="col-span-2">{renderField('complemento', 'Complemento', 'text', 'Sala 1, Bloco A...')}</div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div className="col-span-1">{renderField('bairro', 'Bairro', 'text', 'Centro')}</div>
        <div className="col-span-1">{renderField('cidade', 'Cidade', 'text', 'São Paulo')}</div>
        <div className="col-span-1">{renderField('estado', 'UF', 'text', 'SP', false, { maxLength: 2 })}</div>
      </div>
    </div>
  );

  const renderStepPlano = () => (
    <div className="space-y-4">
      <div className="text-center mb-2">
        <h3 className="text-lg font-semibold">Escolha seu Plano</h3>
        <p className="text-sm text-gray-500">Comece grátis e faça upgrade quando quiser</p>
      </div>
      {planosLoading ? (
        <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-amber-500" /></div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {planos.map((plan: PlanoPublico) => (
            <button
              key={plan.code}
              type="button"
              onClick={() => handleInputChange('plano', plan.code)}
              className={`relative p-4 rounded-xl border-2 text-left transition-all ${
                formData.plano === plan.code
                  ? 'border-amber-500 bg-amber-50 shadow-md'
                  : 'border-gray-200 hover:border-gray-300'
              }`}
            >
              {plan.isPopular && (
                <span className="absolute -top-2 right-2 text-[10px] bg-amber-500 text-black px-2 py-0.5 rounded-full font-bold">
                  POPULAR
                </span>
              )}
              <p className="font-semibold text-sm">{plan.name}</p>
              <p className="text-lg font-bold mt-1">
                {Number(plan.priceMonthly) === 0 ? 'Grátis' : `R$ ${Number(plan.priceMonthly).toFixed(0)}`}
                {Number(plan.priceMonthly) > 0 && <span className="text-xs font-normal text-gray-500">/mês</span>}
              </p>
              <p className="text-xs text-gray-500 mt-1">{plan.description}</p>
              <ul className="mt-2 space-y-1">
                {buildDisplayFeatures(plan).map((f: string) => (
                  <li key={f} className="text-xs text-gray-600 flex items-center gap-1">
                    <Check className="h-3 w-3 text-green-500 flex-shrink-0" />
                    {f}
                  </li>
                ))}
              </ul>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  const renderStepPagamento = () => {
    const selected = planos.find((p: PlanoPublico) => p.code === formData.plano);
    const isFree = !selected || Number(selected.priceMonthly) === 0;
    return (
      <div className="space-y-4">
        <div className="text-center mb-2">
          <h3 className="text-lg font-semibold">Pagamento</h3>
          <p className="text-sm text-gray-500">
            {isFree
              ? 'Plano gratuito — nenhum pagamento necessário'
              : 'Integração de pagamento em breve'}
          </p>
        </div>
        <div className="bg-gray-50 rounded-xl p-6 text-center">
          <CreditCard className="h-12 w-12 text-gray-300 mx-auto mb-3" />
          {isFree ? (
            <>
              <p className="text-lg font-semibold text-green-600">Plano Free Selecionado</p>
              <p className="text-sm text-gray-500 mt-1">Não é necessário informar dados de pagamento.</p>
              <p className="text-sm text-gray-500">Você pode fazer upgrade a qualquer momento.</p>
            </>
          ) : (
            <>
              <p className="text-lg font-semibold text-gray-600">Em breve</p>
              <p className="text-sm text-gray-500 mt-1">
                O pagamento do plano <strong>{selected?.name}</strong> (R$ {Number(selected?.priceMonthly).toFixed(0)}/mês)
                será configurado após o cadastro.
              </p>
              <p className="text-sm text-gray-500 mt-2">
                Você terá acesso completo durante o período trial.
              </p>
            </>
          )}
        </div>
      </div>
    );
  };

  const renderStepConfirmacao = () => {
    const selected = planos.find((p: PlanoPublico) => p.code === formData.plano);
    return (
      <div className="space-y-4">
        <div className="text-center mb-2">
          <h3 className="text-lg font-semibold">Confirme seus Dados</h3>
          <p className="text-sm text-gray-500">Revise antes de finalizar o cadastro</p>
        </div>
        <div className="space-y-3 text-sm">
          <div className="bg-gray-50 rounded-lg p-3">
            <p className="font-medium text-gray-700 mb-1 flex items-center gap-1.5"><Building2 className="h-4 w-4 text-amber-500" /> Empresa</p>
            <p><strong>{formData.nomeEstabelecimento}</strong></p>
            {formData.cnpj && <p className="text-gray-500">CNPJ: {formData.cnpj}</p>}
            {formData.telefone && <p className="text-gray-500">Tel: {formData.telefone}</p>}
          </div>
          {(formData.rua || formData.cidade) && (
            <div className="bg-gray-50 rounded-lg p-3">
              <p className="font-medium text-gray-700 mb-1 flex items-center gap-1.5"><MapPin className="h-4 w-4 text-amber-500" /> Endereço</p>
              <p className="text-gray-600">
                {[formData.rua, formData.numero, formData.bairro, formData.cidade, formData.estado].filter(Boolean).join(', ')}
                {formData.cep && ` — CEP: ${formData.cep}`}
              </p>
            </div>
          )}
          <div className="bg-gray-50 rounded-lg p-3">
            <p className="font-medium text-gray-700 mb-1 flex items-center gap-1.5"><Sparkles className="h-4 w-4 text-amber-500" /> Plano</p>
            <p>{selected?.name} — {Number(selected?.priceMonthly) === 0 ? 'Grátis' : `R$ ${Number(selected?.priceMonthly).toFixed(0)}/mês`}</p>
          </div>
          <div className="bg-gray-50 rounded-lg p-3">
            <p className="font-medium text-gray-700 mb-1">Administrador</p>
            <p>{formData.nome} ({formData.email})</p>
          </div>
        </div>
        <Alert className="bg-amber-50 border-amber-200">
          <CheckCircle2 className="h-4 w-4 text-amber-600" />
          <AlertDescription className="text-amber-900 text-sm">
            Ao finalizar, seu pub será criado com ambientes e mesas padrão.
          </AlertDescription>
        </Alert>

        {LEGAL_V2_ENABLED && (
          <div className="space-y-2 mt-2">
            <p className="text-xs text-gray-600">
              {legalVersionsLoading
                ? 'Consultando versões legais vigentes…'
                : legalVersions
                  ? `Termos v${legalVersions.termsVersion} · Privacidade v${legalVersions.privacyVersion}`
                  : 'Versões legais indisponíveis; atualize a página antes de aceitar.'}
            </p>
            {errors.legalVersions && <p role="alert" className="text-xs text-red-500">{errors.legalVersions}</p>}
            <div className="flex items-start gap-2">
              <input
                type="checkbox"
                id="acceptedTerms"
                checked={formData.acceptedTerms}
                onChange={e => setFormData(prev => ({ ...prev, acceptedTerms: e.target.checked }))}
                className="mt-1 h-4 w-4 accent-amber-500"
              />
              <label htmlFor="acceptedTerms" className="text-xs text-gray-700 cursor-pointer">
                Li e aceito os{' '}
                <a href="/termos-de-uso" target="_blank" rel="noopener noreferrer" className="text-amber-600 underline">
                  Termos de Uso
                </a>
                {' '}*
              </label>
            </div>
            {errors.acceptedTerms && <p className="text-xs text-red-500 pl-6">{errors.acceptedTerms}</p>}

            <div className="flex items-start gap-2">
              <input
                type="checkbox"
                id="acceptedPrivacy"
                checked={formData.acceptedPrivacy}
                onChange={e => setFormData(prev => ({ ...prev, acceptedPrivacy: e.target.checked }))}
                className="mt-1 h-4 w-4 accent-amber-500"
              />
              <label htmlFor="acceptedPrivacy" className="text-xs text-gray-700 cursor-pointer">
                Li e aceito a{' '}
                <a href="/politica-de-privacidade" target="_blank" rel="noopener noreferrer" className="text-amber-600 underline">
                  Política de Privacidade
                </a>
                {' '}e o tratamento de dados conforme a LGPD *
              </label>
            </div>
            {errors.acceptedPrivacy && <p className="text-xs text-red-500 pl-6">{errors.acceptedPrivacy}</p>}
          </div>
        )}
      </div>
    );
  };

  const stepRenderers = [renderStepEmpresa, renderStepEndereco, renderStepPlano, renderStepPagamento, renderStepConfirmacao];

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 via-indigo-50 to-purple-50 p-4">
      <Card className="max-w-lg w-full shadow-2xl">
        <CardHeader className="text-center space-y-3 pb-4">
          <div className="flex justify-center">
            <Beer className="h-10 w-10 text-amber-500" />
          </div>
          <CardTitle className="text-2xl font-bold bg-gradient-to-r from-amber-500 to-orange-600 bg-clip-text text-transparent">
            Criar Meu Pub
          </CardTitle>
          {/* Step indicator */}
          <div className="flex items-center justify-center gap-1 pt-2">
            {STEPS.map((step, idx) => {
              const StepIcon = step.icon;
              const isActive = idx === currentStep;
              const isComplete = idx < currentStep;
              return (
                <div key={step.id} className="flex items-center">
                  {idx > 0 && (
                    <div className={`w-6 h-0.5 ${isComplete ? 'bg-amber-500' : 'bg-gray-200'}`} />
                  )}
                  <button
                    type="button"
                    onClick={() => { if (isComplete) setCurrentStep(idx); }}
                    className={`flex items-center justify-center w-8 h-8 rounded-full text-xs transition-all ${
                      isActive
                        ? 'bg-amber-500 text-white shadow-md scale-110'
                        : isComplete
                          ? 'bg-amber-100 text-amber-700 cursor-pointer hover:bg-amber-200'
                          : 'bg-gray-100 text-gray-400'
                    }`}
                    disabled={!isComplete && !isActive}
                    title={step.label}
                  >
                    {isComplete ? <Check className="h-3.5 w-3.5" /> : <StepIcon className="h-3.5 w-3.5" />}
                  </button>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-gray-500">
            Passo {currentStep + 1} de {STEPS.length} — {STEPS[currentStep].label}
          </p>
        </CardHeader>

        <CardContent>
          <div className="min-h-[320px]">
            {stepRenderers[currentStep]()}
          </div>

          {/* Navigation */}
          <div className="flex items-center justify-between mt-6 pt-4 border-t">
            {currentStep > 0 ? (
              <Button variant="outline" onClick={goBack} disabled={loading} size="sm">
                <ArrowLeft className="mr-1 h-4 w-4" /> Voltar
              </Button>
            ) : (
              <div />
            )}

            {currentStep < STEPS.length - 1 ? (
              <Button
                onClick={goNext}
                className="bg-amber-500 hover:bg-amber-600 text-black"
                size="sm"
              >
                Próximo <ArrowRight className="ml-1 h-4 w-4" />
              </Button>
            ) : (
              <Button
                onClick={handleSubmit}
                className="bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-black"
                disabled={loading}
                size="sm"
              >
                {loading ? (
                  <>
                    <Loader2 className="mr-1 h-4 w-4 animate-spin" /> Registrando...
                  </>
                ) : (
                  <>
                    <Beer className="mr-1 h-4 w-4" /> Finalizar Cadastro
                  </>
                )}
              </Button>
            )}
          </div>

          {/* Login link */}
          <div className="mt-4 text-center">
            <p className="text-xs text-gray-500">
              Já tem conta?{' '}
              <button type="button" onClick={() => router.push('/login')} className="text-amber-600 hover:underline font-medium">
                Fazer login
              </button>
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function PrimeiroAcessoPage() {
  return (
    <Suspense fallback={null}>
      <PrimeiroAcessoForm />
    </Suspense>
  );
}


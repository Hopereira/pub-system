'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { 
  Beer, 
  BarChart3, 
  Users, 
  Zap, 
  Globe, 
  CheckCircle,
  ArrowRight,
  QrCode,
  ChefHat,
  Bell,
  Sun,
  Moon,
  Loader2,
  Utensils,
  CreditCard,
  CalendarDays,
  Image,
  MapPin,
  Download,
  ShieldCheck,
  HelpCircle,
  Layers,
} from 'lucide-react';

interface PlanFromAPI {
  code: string;
  name: string;
  description: string;
  priceMonthly: number | string | null;
  priceYearly: number | string | null;
  features: string[];
  limits: {
    maxMesas: number;
    maxFuncionarios: number;
    maxProdutos: number;
    maxAmbientes: number;
    maxEventos: number;
    storageGB: number;
  };
  isPopular: boolean;
  isActive?: boolean;
}

const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

function parsePlanPrice(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }

  if (typeof value === 'string' && value.trim() !== '') {
    const normalized = Number(value);
    return Number.isFinite(normalized) && normalized >= 0 ? normalized : null;
  }

  return null;
}

function formatPlanPrice(value: unknown): string | null {
  const price = parsePlanPrice(value);
  return price === null ? null : currencyFormatter.format(price);
}

function normalizePublicPlans(data: unknown): PlanFromAPI[] {
  if (!Array.isArray(data)) return [];

  return data.filter((plan): plan is PlanFromAPI => {
    if (!plan || typeof plan !== 'object') return false;

    const candidate = plan as Partial<PlanFromAPI>;
    if (candidate.isActive === false) return false;
    if (typeof candidate.code !== 'string' || typeof candidate.name !== 'string') return false;
    if (parsePlanPrice(candidate.priceMonthly) === null) {
      console.error('[Landing] Plano público com preço mensal inválido omitido', {
        code: candidate.code,
      });
      return false;
    }

    return true;
  });
}

export default function LandingPage() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [apiPlans, setApiPlans] = useState<PlanFromAPI[]>([]);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [plansError, setPlansError] = useState(false);

  useEffect(() => {
    // Carregar tema salvo
    const savedTheme = localStorage.getItem('landing-theme') as 'dark' | 'light';
    if (savedTheme) {
      setTheme(savedTheme);
    }
  }, []);

  useEffect(() => {
    // Salvar tema
    localStorage.setItem('landing-theme', theme);
  }, [theme]);

  const loadPlans = useCallback(async () => {
    setLoadingPlans(true);
    setPlansError(false);

    try {
      const response = await fetch('/api/proxy/plans/public', { cache: 'no-store' });
      if (!response.ok) {
        throw new Error(`Falha ao carregar catálogo público: status ${response.status}`);
      }

      const data = await response.json();
      setApiPlans(normalizePublicPlans(data));
    } catch (error) {
      console.error('[Landing] Erro sanitizado ao carregar planos públicos', {
        message: error instanceof Error ? error.message : 'unknown',
      });
      setApiPlans([]);
      setPlansError(true);
    } finally {
      setLoadingPlans(false);
    }
  }, []);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  const toggleTheme = () => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  };

  const formatLimit = (value: number) => {
    return value === -1 ? 'Ilimitado' : value.toString();
  };

  const getPlanFeaturesList = (plan: PlanFromAPI): string[] => {
    const list: string[] = [];
    
    // Adicionar limites
    if (plan.limits.maxAmbientes > 0) {
      list.push(`${formatLimit(plan.limits.maxAmbientes)} ambiente${plan.limits.maxAmbientes !== 1 ? 's' : ''} de preparo`);
    }
    list.push(`${formatLimit(plan.limits.maxMesas)} mesas`);
    list.push(`${formatLimit(plan.limits.maxFuncionarios)} funcionários`);
    
    // Adicionar algumas features principais
    if (plan.features.includes('relatorios_avancados') || plan.features.includes('analytics')) {
      list.push('Relatórios avançados');
    } else if (plan.features.includes('comandas')) {
      list.push('Relatórios básicos');
    }
    
    if (plan.features.includes('suporte_prioritario')) {
      list.push('Suporte 24/7');
    } else if (plan.features.includes('eventos')) {
      list.push('Suporte prioritário');
    } else {
      list.push('Suporte por email');
    }

    if (plan.features.includes('api_externa')) {
      list.push('API de integração');
    }

    if (plan.features.includes('white_label')) {
      list.push('White-label');
    }

    if (plan.features.includes('multi_unidade')) {
      list.push('Multi-unidades');
    }

    return list;
  };

  const getCTA = (planCode: string): string => {
    switch (planCode) {
      case 'FREE': return 'Começar Grátis';
      case 'BASIC': return 'Assinar Basic';
      case 'STANDARD': return 'Assinar Standard';
      case 'PRO': return 'Assinar Pro';
      case 'ENTERPRISE': return 'Assinar Enterprise';
      default: return 'Assinar';
    }
  };

  type FeatureCategory = 'operacao' | 'administracao' | 'crescimento';

  const featureCategories: { id: FeatureCategory; label: string }[] = [
    { id: 'operacao', label: 'Operação' },
    { id: 'administracao', label: 'Administração' },
    { id: 'crescimento', label: 'Crescimento e Segurança' },
  ];

  const features: { icon: React.ElementType; title: string; description: string; category: FeatureCategory }[] = [
    {
      icon: QrCode,
      title: 'Comandas Digitais',
      description: 'Clientes e equipe acompanham pedidos por mesa, comanda e QR Code, sem complicação.',
      category: 'operacao',
    },
    {
      icon: Bell,
      title: 'Pedidos em Tempo Real',
      description: 'Garçom, cozinha e gestão recebem atualizações instantâneas sem precisar atualizar a página.',
      category: 'operacao',
    },
    {
      icon: ChefHat,
      title: 'Gestão de Cozinha',
      description: 'Painel de preparo para organizar pedidos, marcar itens prontos e agilizar entregas.',
      category: 'operacao',
    },
    {
      icon: Utensils,
      title: 'Área do Garçom',
      description: 'O garçom acompanha pedidos prontos, entregas, mesas e atendimento em uma tela simples.',
      category: 'operacao',
    },
    {
      icon: CreditCard,
      title: 'Controle de Caixa',
      description: 'Abra e feche caixas, acompanhe comandas, pagamentos e movimentações financeiras.',
      category: 'operacao',
    },
    {
      icon: Layers,
      title: 'Cardápio Digital com Fotos',
      description: 'Cadastre produtos, categorias, preços, imagens e disponibilidade em tempo real.',
      category: 'operacao',
    },
    {
      icon: QrCode,
      title: 'QR Code Inteligente',
      description: 'Gere QR Codes para comandas, páginas de boas-vindas e entrada de eventos.',
      category: 'administracao',
    },
    {
      icon: CalendarDays,
      title: 'Agenda de Eventos',
      description: 'Crie eventos com data, horário, valor de entrada, imagem e QR Code de acesso.',
      category: 'administracao',
    },
    {
      icon: Globe,
      title: 'Páginas Personalizadas',
      description: 'Monte páginas de boas-vindas com cores, fontes, imagens e identidade do estabelecimento.',
      category: 'administracao',
    },
    {
      icon: Users,
      title: 'Funcionários e Permissões',
      description: 'Controle acessos por cargo: administrador, gerente, caixa, garçom e cozinha.',
      category: 'administracao',
    },
    {
      icon: BarChart3,
      title: 'Relatórios e Indicadores',
      description: 'Acompanhe vendas, produtos mais vendidos, satisfação, pedidos e desempenho do bar.',
      category: 'administracao',
    },
    {
      icon: MapPin,
      title: 'Endereço Próprio',
      description: 'Cada estabelecimento pode ter um endereço personalizado, como seubar.pubsystem.com.br.',
      category: 'crescimento',
    },
    {
      icon: Download,
      title: 'Exportação de dados',
      description: 'Exporte manualmente dados suportados do estabelecimento em JSON conforme a configuração do plano.',
      category: 'crescimento',
    },
    {
      icon: Image,
      title: 'Mídias e Fotos',
      description: 'Gerencie imagens usadas em produtos, eventos e páginas públicas.',
      category: 'crescimento',
    },
    {
      icon: ShieldCheck,
      title: 'Segurança e LGPD',
      description: 'Termos, privacidade, cookies, logs seguros e proteção de dados integrados.',
      category: 'crescimento',
    },
    {
      icon: HelpCircle,
      title: 'Ajuda Teleguiada',
      description: 'Tours, guias por tela e checklist ajudam o administrador a configurar o sistema.',
      category: 'crescimento',
    },
  ];

  const displayPlans = apiPlans;

  // Classes baseadas no tema
  const themeClasses = theme === 'dark' ? {
    bg: 'bg-gradient-to-b from-gray-900 via-gray-800 to-gray-900',
    text: 'text-white',
    textMuted: 'text-gray-400',
    textSubtle: 'text-gray-500',
    header: 'bg-gray-900/80 border-gray-800',
    card: 'bg-gray-800/50 border-gray-700',
    cardHighlight: 'bg-amber-500/10 border-amber-500',
    button: 'bg-gray-700 hover:bg-gray-600 text-white',
    border: 'border-gray-800',
  } : {
    bg: 'bg-gradient-to-b from-gray-50 via-white to-gray-100',
    text: 'text-gray-900',
    textMuted: 'text-gray-600',
    textSubtle: 'text-gray-500',
    header: 'bg-white/80 border-gray-200',
    card: 'bg-white border-gray-200 shadow-sm',
    cardHighlight: 'bg-amber-50 border-amber-500 shadow-lg',
    button: 'bg-gray-200 hover:bg-gray-300 text-gray-900',
    border: 'border-gray-200',
  };

  return (
    <div className={`min-h-screen ${themeClasses.bg} ${themeClasses.text}`}>
      {/* Header */}
      <header className={`fixed top-0 left-0 right-0 z-50 backdrop-blur-md border-b ${themeClasses.header}`}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <div className="flex items-center gap-2">
              <Beer className="h-8 w-8 text-amber-500" />
              <span className="text-xl font-bold">Pub System</span>
            </div>
            <nav className="hidden md:flex items-center gap-8">
              <a href="#features" className={`${themeClasses.textMuted} hover:${themeClasses.text} transition`}>Recursos</a>
              <a href="#pricing" className={`${themeClasses.textMuted} hover:${themeClasses.text} transition`}>Planos</a>
              <Link href="/ajuda#contato" className={`${themeClasses.textMuted} hover:${themeClasses.text} transition`}>Contato</Link>
            </nav>
            <div className="flex items-center gap-4">
              {/* Toggle Tema */}
              <button
                onClick={toggleTheme}
                className={`p-2 rounded-lg ${themeClasses.button} transition`}
                title={theme === 'dark' ? 'Modo Claro' : 'Modo Escuro'}
              >
                {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
              </button>
              <Link 
                href="/login"
                className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-black font-semibold rounded-lg transition"
              >
                Área Admin
              </Link>
            </div>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="pt-32 pb-20 px-4">
        <div className="max-w-7xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 px-4 py-2 bg-amber-500/10 border border-amber-500/20 rounded-full text-amber-400 text-sm mb-8">
            <Zap className="h-4 w-4" />
            Sistema completo para bares e pubs
          </div>
          <h1 className="text-4xl md:text-6xl font-bold mb-6 leading-tight">
            Gerencie seu bar com
            <span className="text-amber-500"> inteligência</span>
          </h1>
          <p className="text-xl text-gray-400 max-w-2xl mx-auto mb-10">
            Comandas digitais, gestão de pedidos em tempo real, painéis de preparo 
            e muito mais. Tudo em uma plataforma moderna e fácil de usar.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link 
              href="/primeiro-acesso"
              className="inline-flex items-center gap-2 px-8 py-4 bg-amber-500 hover:bg-amber-600 text-black font-bold rounded-xl transition"
            >
              Começar Gratuitamente
              <ArrowRight className="h-5 w-5" />
            </Link>
            <a 
              href="https://pub-demo.pubsystem.com.br/t/pub-demo/login"
              target="_blank"
              rel="noopener noreferrer"
              className="px-8 py-4 border border-gray-600 hover:border-gray-500 rounded-xl transition flex items-center gap-2"
            >
              Ver Demonstração
            </a>
          </div>
          <p className="text-sm text-gray-500 mt-6">
            ✓ Sem cartão de crédito &nbsp; ✓ Setup em 5 minutos &nbsp; ✓ Suporte incluído
          </p>
        </div>
      </section>

      {/* Stats */}
      <section className={`py-12 border-y ${themeClasses.border}`}>
        <div className="max-w-7xl mx-auto px-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-8 text-center">
            <div>
              <p className="text-3xl md:text-4xl font-bold text-amber-500">500+</p>
              <p className="text-gray-400 mt-1">Bares ativos</p>
            </div>
            <div>
              <p className="text-3xl md:text-4xl font-bold text-amber-500">50k+</p>
              <p className="text-gray-400 mt-1">Pedidos/dia</p>
            </div>
            <div>
              <p className="text-3xl md:text-4xl font-bold text-amber-500">99.9%</p>
              <p className="text-gray-400 mt-1">Uptime</p>
            </div>
            <div>
              <p className="text-3xl md:text-4xl font-bold text-amber-500">4.9</p>
              <p className="text-gray-400 mt-1">Avaliação</p>
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="py-20 px-4">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-4xl font-bold mb-4">
              Tudo que seu bar precisa
            </h2>
            <p className={`${themeClasses.textMuted} max-w-2xl mx-auto`}>
              Uma plataforma completa para operação, gestão e crescimento do seu estabelecimento.
            </p>
          </div>

          {/* Tabs */}
          <FeatureTabs
            categories={featureCategories}
            features={features}
            themeClasses={themeClasses}
          />
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className={`py-20 px-4 ${theme === 'dark' ? 'bg-gray-800/30' : 'bg-gray-100/50'}`}>
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl md:text-4xl font-bold mb-4">
              Planos para todos os tamanhos
            </h2>
            <p className="text-gray-400 max-w-2xl mx-auto">
              Comece grátis e escale conforme seu negócio cresce.
            </p>
          </div>
          {loadingPlans ? (
            <div className="flex justify-center py-12" role="status" aria-label="Carregando planos">
              <Loader2 className="h-8 w-8 animate-spin text-amber-500" />
            </div>
          ) : plansError ? (
            <div className={`max-w-xl mx-auto p-6 rounded-2xl border text-center ${themeClasses.card}`}>
              <p className="font-semibold">Não foi possível carregar os planos agora.</p>
              <p className={`text-sm ${themeClasses.textMuted} mt-2`}>
                Tente novamente em instantes.
              </p>
              <button
                type="button"
                onClick={loadPlans}
                className="mt-5 px-5 py-2.5 bg-amber-500 hover:bg-amber-600 text-black font-semibold rounded-lg transition"
              >
                Tentar novamente
              </button>
            </div>
          ) : displayPlans.length === 0 ? (
            <div className={`max-w-xl mx-auto p-6 rounded-2xl border text-center ${themeClasses.card}`}>
              <p className="font-semibold">Nenhum plano disponível no momento.</p>
              <p className={`text-sm ${themeClasses.textMuted} mt-2`}>
                Consulte nossa equipe para mais informações.
              </p>
            </div>
          ) : (
            <div className={`grid gap-6 ${displayPlans.length <= 4 ? 'md:grid-cols-2 lg:grid-cols-4' : 'md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5'}`}>
              {displayPlans.map((plan) => {
                const monthlyPrice = formatPlanPrice(plan.priceMonthly);

                return (
                  <div
                    key={plan.code}
                    className={`p-6 rounded-2xl border ${
                      plan.isPopular
                        ? themeClasses.cardHighlight
                        : themeClasses.card
                    } relative`}
                  >
                    {plan.isPopular && (
                      <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-1 bg-amber-500 text-black text-xs font-bold rounded-full">
                        MAIS POPULAR
                      </div>
                    )}
                    <div className="text-center mb-6">
                      <h3 className={`text-lg font-semibold ${themeClasses.textMuted}`}>{plan.name}</h3>
                      <div className="mt-2">
                        <span className="text-4xl font-bold">
                          {parsePlanPrice(plan.priceMonthly) === 0 ? 'Grátis' : monthlyPrice}
                        </span>
                        {parsePlanPrice(plan.priceMonthly) !== 0 && (
                          <span className={themeClasses.textMuted}>/mês</span>
                        )}
                      </div>
                      <p className={`text-sm ${themeClasses.textSubtle} mt-1`}>{plan.description}</p>
                    </div>
                    <ul className="space-y-3 mb-6">
                      {getPlanFeaturesList(plan).map((feature) => (
                        <li key={feature} className="flex items-center gap-2 text-sm">
                          <CheckCircle className="h-4 w-4 text-green-500 flex-shrink-0" />
                          <span className={themeClasses.textMuted}>{feature}</span>
                        </li>
                      ))}
                    </ul>
                    <Link
                      href={`/primeiro-acesso?plano=${plan.code.toLowerCase()}`}
                      className={`w-full py-3 rounded-xl font-semibold transition flex items-center justify-center ${
                        plan.isPopular
                          ? 'bg-amber-500 hover:bg-amber-600 text-black'
                          : themeClasses.button
                      }`}
                    >
                      {getCTA(plan.code)}
                    </Link>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* CTA */}
      <section className="py-20 px-4">
        <div className="max-w-4xl mx-auto text-center">
          <h2 className="text-3xl md:text-4xl font-bold mb-6">
            Pronto para modernizar seu bar?
          </h2>
          <p className="text-xl text-gray-400 mb-8">
            Junte-se a centenas de estabelecimentos que já usam o Pub System.
          </p>
          <Link 
            href="/primeiro-acesso"
            className="inline-flex items-center gap-2 px-8 py-4 bg-amber-500 hover:bg-amber-600 text-black font-bold rounded-xl transition"
          >
            Criar Conta Grátis
            <ArrowRight className="h-5 w-5" />
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer id="contato" className={`py-12 px-4 border-t ${themeClasses.border}`}>
        <div className="max-w-7xl mx-auto">
          <div className="grid md:grid-cols-4 gap-8">
            <div>
              <div className="flex items-center gap-2 mb-4">
                <Beer className="h-6 w-6 text-amber-500" />
                <span className="font-bold">Pub System</span>
              </div>
              <p className={`text-sm ${themeClasses.textMuted}`}>
                Sistema completo de gestão para bares, pubs e restaurantes.
              </p>
            </div>
            <div>
              <h4 className="font-semibold mb-4">Produto</h4>
              <ul className={`space-y-2 text-sm ${themeClasses.textMuted}`}>
                <li><a href="#features" className="hover:text-white">Recursos</a></li>
                <li><a href="#pricing" className="hover:text-white">Planos</a></li>
                <li><a href="https://pub-demo.pubsystem.com.br/t/pub-demo/login" target="_blank" rel="noopener noreferrer" className="hover:text-white">Demonstração</a></li>
              </ul>
            </div>
            <div>
              <h4 className="font-semibold mb-4">Suporte</h4>
              <ul className={`space-y-2 text-sm ${themeClasses.textMuted}`}>
                <li><Link href="/ajuda" className="hover:text-white">Central de Ajuda</Link></li>
                <li><Link href="/documentacao" className="hover:text-white">Documentação</Link></li>
                <li><Link href="/ajuda#contato" className="hover:text-white">Contato</Link></li>
              </ul>
            </div>
            <div>
              <h4 className="font-semibold mb-4">Legal</h4>
              <ul className={`space-y-2 text-sm ${themeClasses.textMuted}`}>
                <li><Link href="/termos-de-uso" className="hover:text-white">Termos de Uso</Link></li>
                <li><Link href="/politica-de-privacidade" className="hover:text-white">Privacidade</Link></li>
              </ul>
            </div>
          </div>
          <div className={`mt-12 pt-8 border-t ${themeClasses.border} text-center text-sm ${themeClasses.textSubtle}`}>
            &copy; {new Date().getFullYear()} Pub System. Todos os direitos reservados.
          </div>
        </div>
      </footer>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Componente de abas para a seção de recursos
// ---------------------------------------------------------------------------
function FeatureTabs({
  categories,
  features,
  themeClasses,
}: {
  categories: { id: string; label: string }[];
  features: { icon: React.ElementType; title: string; description: string; category: string }[];
  themeClasses: Record<string, string>;
}) {
  const [active, setActive] = useState(categories[0].id);
  const visible = features.filter((f) => f.category === active);

  return (
    <div>
      {/* Tab buttons */}
      <div className="flex flex-wrap justify-center gap-2 mb-10">
        {categories.map((cat) => (
          <button
            key={cat.id}
            onClick={() => setActive(cat.id)}
            className={`px-5 py-2.5 rounded-full text-sm font-medium transition-all ${
              active === cat.id
                ? 'bg-amber-500 text-black shadow-lg shadow-amber-500/30'
                : `${themeClasses.card} border ${themeClasses.textMuted} hover:border-amber-500/50`
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Cards grid */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {visible.map((feature) => {
          const Icon = feature.icon;
          return (
            <div
              key={feature.title}
              className={`p-6 ${themeClasses.card} border rounded-2xl hover:border-amber-500/50 transition-all group`}
            >
              <div className="w-12 h-12 bg-amber-500/10 rounded-xl flex items-center justify-center mb-4 group-hover:bg-amber-500/20 transition-colors">
                <Icon className="h-6 w-6 text-amber-500" />
              </div>
              <h3 className="text-lg font-semibold mb-2">{feature.title}</h3>
              <p className={`text-sm leading-relaxed ${themeClasses.textMuted}`}>{feature.description}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

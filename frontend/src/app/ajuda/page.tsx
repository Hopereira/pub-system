import type { Metadata } from 'next';
import Link from 'next/link';
import {
  Beer,
  BookOpen,
  ChefHat,
  CreditCard,
  HelpCircle,
  LayoutDashboard,
  Mail,
  MessageCircle,
  QrCode,
  Settings,
  Shield,
  Users,
  Zap,
  ChevronDown,
  ExternalLink,
  ArrowRight,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'Central de Ajuda | Pub System',
  description: 'Encontre ajuda, documentação, demonstração e suporte para usar o Pub System.',
};

const helpCategories = [
  {
    icon: LayoutDashboard,
    title: 'Começando',
    description: 'Aprenda como acessar o sistema, configurar sua empresa e iniciar o uso.',
    items: [
      'Como acessar o painel',
      'Primeiro acesso',
      'Recuperar senha',
      'Configurar empresa',
      'Configurar slug/endereço',
    ],
  },
  {
    icon: ChefHat,
    title: 'Operação do Bar',
    description: 'Guias para usar comandas, pedidos, cozinha, garçom e caixa.',
    items: [
      'Criar comanda',
      'Fazer pedido',
      'Enviar pedido para cozinha',
      'Marcar pedido como pronto',
      'Entregar pedido',
      'Fechar caixa',
    ],
  },
  {
    icon: QrCode,
    title: 'Cardápio e Mesas',
    description: 'Configure produtos, categorias, ambientes, mesas e pontos de entrega.',
    items: [
      'Cadastrar produtos',
      'Adicionar fotos',
      'Criar ambientes',
      'Gerir mesas',
      'Gerar QR Code',
    ],
  },
  {
    icon: Zap,
    title: 'Eventos e Páginas',
    description: 'Crie páginas públicas, eventos e experiências para seus clientes.',
    items: [
      'Criar evento',
      'Página de boas-vindas',
      'Página pública do evento',
      'Configurações visuais',
    ],
  },
  {
    icon: Settings,
    title: 'Administração',
    description: 'Gerencie funcionários, permissões, empresa, backup e mídias.',
    items: [
      'Criar funcionário',
      'Permissões por cargo',
      'Configurações da empresa',
      'Backup/exportação do tenant',
      'Mídias e fotos',
    ],
  },
  {
    icon: Shield,
    title: 'Conta, Segurança e LGPD',
    description: 'Entenda termos, privacidade, recuperação de senha e proteção de dados.',
    items: [
      'Termos de uso',
      'Política de privacidade',
      'Recuperação de senha',
      'Exportação de dados',
      'Segurança da conta',
    ],
  },
];

const faqItems = [
  {
    question: 'O que é o Pub System?',
    answer:
      'É uma plataforma de gestão para bares, pubs, restaurantes e eventos, com comandas, pedidos, cozinha, caixa, cardápio, mesas, eventos e administração SaaS.',
  },
  {
    question: 'Como faço uma demonstração?',
    answer:
      'Acesse a demonstração pública em pub-demo.pubsystem.com.br. Você poderá explorar todos os módulos do sistema sem precisar criar uma conta.',
  },
  {
    question: 'Esqueci minha senha. O que faço?',
    answer:
      'Acesse a tela de login e clique em "Esqueci minha senha". Você receberá instruções por e-mail para redefinir sua senha com segurança.',
  },
  {
    question: 'Posso cadastrar funcionários?',
    answer:
      'Sim. O administrador do estabelecimento pode cadastrar funcionários e definir permissões por função: Admin, Gerente, Caixa, Garçom e Cozinheiro.',
  },
  {
    question: 'O sistema tem controle de cozinha e garçom?',
    answer:
      'Sim. O Pub System possui painéis operacionais para garçom, cozinha, pedidos prontos, pedidos entregues e caixa, todos em tempo real via WebSocket.',
  },
  {
    question: 'Posso exportar meus dados?',
    answer:
      'Sim. O administrador do tenant pode exportar dados do estabelecimento conforme as permissões disponíveis no plano contratado.',
  },
  {
    question: 'O sistema respeita LGPD?',
    answer:
      'Sim. O Pub System possui Termos de Uso, Política de Privacidade, Política de Cookies e processos para proteção de dados conforme a Lei Geral de Proteção de Dados.',
  },
  {
    question: 'Como entro em contato com suporte?',
    answer:
      'Use os contatos disponíveis nesta página: e-mail pereira_hebert@msn.com ou WhatsApp +55 24 99828-5751.',
  },
];

export default function AjudaPage() {
  return (
    <div className="min-h-screen bg-gray-950 text-white">
      {/* Header */}
      <header className="border-b border-gray-800 sticky top-0 z-10 bg-gray-950/95 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 py-4 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <Beer className="h-6 w-6 text-amber-500" />
            <span className="font-bold text-lg">Pub System</span>
          </Link>
          <nav className="hidden md:flex gap-6 text-sm text-gray-400">
            <Link href="/" className="hover:text-white transition">Início</Link>
            <Link href="/documentacao" className="hover:text-white transition">Documentação</Link>
            <a href="#contato" className="hover:text-white transition">Contato</a>
          </nav>
          <Link
            href="/login"
            className="text-sm px-4 py-2 bg-amber-500 hover:bg-amber-600 text-black font-semibold rounded-lg transition"
          >
            Acessar Sistema
          </Link>
        </div>
      </header>

      {/* Hero */}
      <section className="py-20 px-4 text-center bg-gradient-to-b from-gray-900 to-gray-950">
        <div className="max-w-3xl mx-auto">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 text-sm mb-6">
            <HelpCircle className="h-4 w-4" />
            Central de Ajuda
          </div>
          <h1 className="text-4xl md:text-5xl font-bold mb-4 leading-tight">
            Central de Ajuda{' '}
            <span className="text-amber-500">Pub System</span>
          </h1>
          <p className="text-xl text-gray-400 mb-10">
            Encontre respostas rápidas, veja a demonstração e fale com nosso suporte.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <a
              href="https://pub-demo.pubsystem.com.br/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-6 py-3 bg-amber-500 hover:bg-amber-600 text-black font-semibold rounded-xl transition"
            >
              <ExternalLink className="h-4 w-4" />
              Ver Demonstração
            </a>
            <Link
              href="/documentacao"
              className="inline-flex items-center gap-2 px-6 py-3 border border-gray-700 hover:border-gray-500 rounded-xl text-gray-300 hover:text-white transition"
            >
              <BookOpen className="h-4 w-4" />
              Acessar Documentação
            </Link>
            <a
              href="#contato"
              className="inline-flex items-center gap-2 px-6 py-3 border border-amber-500/30 hover:border-amber-500 rounded-xl text-amber-400 hover:text-amber-300 transition"
            >
              <MessageCircle className="h-4 w-4" />
              Falar com Suporte
            </a>
          </div>
        </div>
      </section>

      {/* Cards de Categorias */}
      <section className="py-16 px-4">
        <div className="max-w-7xl mx-auto">
          <h2 className="text-2xl font-bold text-center mb-3">Categorias de Ajuda</h2>
          <p className="text-gray-400 text-center mb-12">
            Escolha uma categoria para encontrar o que precisa.
          </p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {helpCategories.map((cat) => {
              const Icon = cat.icon;
              return (
                <div
                  key={cat.title}
                  className="bg-gray-900 border border-gray-800 rounded-2xl p-6 hover:border-amber-500/40 transition group"
                >
                  <div className="flex items-center gap-3 mb-3">
                    <div className="p-2 rounded-lg bg-amber-500/10 text-amber-500">
                      <Icon className="h-5 w-5" />
                    </div>
                    <h3 className="font-semibold text-lg">{cat.title}</h3>
                  </div>
                  <p className="text-sm text-gray-400 mb-4">{cat.description}</p>
                  <ul className="space-y-1.5">
                    {cat.items.map((item) => (
                      <li key={item} className="flex items-center gap-2 text-sm text-gray-500 group-hover:text-gray-400 transition">
                        <ArrowRight className="h-3 w-3 text-amber-500/60 flex-shrink-0" />
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Demo Block */}
      <section className="py-16 px-4 bg-gray-900">
        <div className="max-w-4xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 text-sm mb-6">
            <Zap className="h-4 w-4" />
            Demonstração
          </div>
          <h2 className="text-3xl font-bold mb-4">Veja o Pub System em funcionamento</h2>
          <p className="text-gray-400 mb-8 text-lg">
            Explore uma demonstração real do sistema e conheça os módulos de atendimento, cozinha, caixa, cardápio e administração.
          </p>
          <a
            href="https://pub-demo.pubsystem.com.br/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-8 py-4 bg-amber-500 hover:bg-amber-600 text-black font-bold rounded-xl transition text-lg"
          >
            <ExternalLink className="h-5 w-5" />
            Abrir Demonstração
          </a>
          <p className="text-sm text-gray-500 mt-4">
            Acesse em:{' '}
            <a
              href="https://pub-demo.pubsystem.com.br/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-amber-400 hover:underline"
            >
              pub-demo.pubsystem.com.br
            </a>
          </p>
        </div>
      </section>

      {/* FAQ */}
      <section className="py-16 px-4">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-2xl font-bold text-center mb-3">Perguntas Frequentes</h2>
          <p className="text-gray-400 text-center mb-12">Dúvidas comuns sobre o Pub System.</p>
          <div className="space-y-4">
            {faqItems.map((item, idx) => (
              <details
                key={idx}
                className="group bg-gray-900 border border-gray-800 rounded-xl overflow-hidden"
              >
                <summary className="flex items-center justify-between p-5 cursor-pointer list-none hover:bg-gray-800/50 transition">
                  <span className="font-medium pr-4">{item.question}</span>
                  <ChevronDown className="h-4 w-4 text-gray-400 flex-shrink-0 group-open:rotate-180 transition-transform" />
                </summary>
                <div className="px-5 pb-5 text-gray-400 text-sm leading-relaxed border-t border-gray-800 pt-4">
                  {item.answer}
                </div>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Documentação */}
      <section className="py-16 px-4 bg-gray-900">
        <div className="max-w-4xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 text-sm mb-6">
            <BookOpen className="h-4 w-4" />
            Documentação
          </div>
          <h2 className="text-3xl font-bold mb-4">Documentação</h2>
          <p className="text-gray-400 mb-8 text-lg">
            Consulte guias e informações sobre o funcionamento da plataforma.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Link
              href="/documentacao"
              className="inline-flex items-center gap-2 px-6 py-3 bg-amber-500 hover:bg-amber-600 text-black font-semibold rounded-xl transition"
            >
              <BookOpen className="h-4 w-4" />
              Acessar Documentação
            </Link>
            <Link
              href="/termos-de-uso"
              className="inline-flex items-center gap-2 px-6 py-3 border border-gray-700 hover:border-gray-500 rounded-xl text-gray-300 hover:text-white transition"
            >
              Termos de Uso
            </Link>
            <Link
              href="/politica-de-privacidade"
              className="inline-flex items-center gap-2 px-6 py-3 border border-gray-700 hover:border-gray-500 rounded-xl text-gray-300 hover:text-white transition"
            >
              Política de Privacidade
            </Link>
          </div>
        </div>
      </section>

      {/* Contato */}
      <section id="contato" className="py-16 px-4">
        <div className="max-w-2xl mx-auto">
          <div className="text-center mb-10">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 text-sm mb-6">
              <MessageCircle className="h-4 w-4" />
              Suporte
            </div>
            <h2 className="text-3xl font-bold mb-3">Fale com o suporte</h2>
            <p className="text-gray-400">
              Nos envie uma mensagem com o nome do estabelecimento, e-mail de acesso e uma breve descrição do problema.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 gap-6 mb-8">
            <div className="bg-gray-900 border border-gray-800 rounded-2xl p-6 text-center hover:border-amber-500/30 transition">
              <div className="flex justify-center mb-3">
                <div className="p-3 rounded-full bg-amber-500/10 text-amber-500">
                  <Mail className="h-6 w-6" />
                </div>
              </div>
              <h3 className="font-semibold mb-1">E-mail</h3>
              <p className="text-sm text-gray-400 mb-4 break-all">pereira_hebert@msn.com</p>
              <a
                href="mailto:pereira_hebert@msn.com"
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-amber-500 hover:bg-amber-600 text-black font-semibold rounded-lg transition text-sm w-full justify-center"
                aria-label="Enviar e-mail para suporte"
              >
                <Mail className="h-4 w-4" />
                Enviar E-mail
              </a>
            </div>
            <div className="bg-gray-900 border border-gray-800 rounded-2xl p-6 text-center hover:border-green-500/30 transition">
              <div className="flex justify-center mb-3">
                <div className="p-3 rounded-full bg-green-500/10 text-green-500">
                  <MessageCircle className="h-6 w-6" />
                </div>
              </div>
              <h3 className="font-semibold mb-1">WhatsApp</h3>
              <p className="text-sm text-gray-400 mb-4">+55 24 99828-5751</p>
              <a
                href="https://wa.me/5524998285751"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-green-600 hover:bg-green-700 text-white font-semibold rounded-lg transition text-sm w-full justify-center"
                aria-label="Chamar no WhatsApp"
              >
                <MessageCircle className="h-4 w-4" />
                Chamar no WhatsApp
              </a>
            </div>
          </div>
          <p className="text-center text-sm text-gray-500">
            Atendimento em horário comercial. Resposta em até 24 horas úteis.
          </p>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-gray-800 py-10 px-4">
        <div className="max-w-7xl mx-auto">
          <div className="grid md:grid-cols-4 gap-8 mb-8">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Beer className="h-5 w-5 text-amber-500" />
                <span className="font-bold">Pub System</span>
              </div>
              <p className="text-sm text-gray-500">
                Sistema completo de gestão para bares, pubs e restaurantes.
              </p>
            </div>
            <div>
              <h4 className="font-semibold mb-3 text-sm">Produto</h4>
              <ul className="space-y-2 text-sm text-gray-500">
                <li><Link href="/#features" className="hover:text-white transition">Recursos</Link></li>
                <li><Link href="/#pricing" className="hover:text-white transition">Planos</Link></li>
                <li>
                  <a href="https://pub-demo.pubsystem.com.br/" target="_blank" rel="noopener noreferrer" className="hover:text-white transition">
                    Demonstração
                  </a>
                </li>
              </ul>
            </div>
            <div>
              <h4 className="font-semibold mb-3 text-sm">Suporte</h4>
              <ul className="space-y-2 text-sm text-gray-500">
                <li><Link href="/ajuda" className="hover:text-white transition">Central de Ajuda</Link></li>
                <li><Link href="/documentacao" className="hover:text-white transition">Documentação</Link></li>
                <li><a href="#contato" className="hover:text-white transition">Contato</a></li>
              </ul>
            </div>
            <div>
              <h4 className="font-semibold mb-3 text-sm">Legal</h4>
              <ul className="space-y-2 text-sm text-gray-500">
                <li><Link href="/termos-de-uso" className="hover:text-white transition">Termos de Uso</Link></li>
                <li><Link href="/politica-de-privacidade" className="hover:text-white transition">Privacidade</Link></li>
                <li><Link href="/central-de-privacidade" className="hover:text-white transition">Central LGPD</Link></li>
              </ul>
            </div>
          </div>
          <div className="border-t border-gray-800 pt-6 text-center text-sm text-gray-600">
            &copy; {new Date().getFullYear()} Pub System. Todos os direitos reservados.
          </div>
        </div>
      </footer>
    </div>
  );
}

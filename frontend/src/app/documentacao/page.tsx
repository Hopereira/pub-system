import type { Metadata } from 'next';
import Link from 'next/link';
import { Beer, BookOpen, ChevronRight, ExternalLink } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Documentação | Pub System',
  description: 'Guias de uso do Pub System para bares, pubs, restaurantes e eventos.',
};

const sections = [
  {
    id: 'primeiros-passos',
    title: 'Primeiros Passos',
    items: [
      {
        title: 'Acessar o painel',
        content:
          'Acesse pubsystem.com.br e clique em "Entrar" ou "Área Admin". Informe o e-mail e senha cadastrados. Se for seu primeiro acesso, use o link recebido por e-mail para definir sua senha.',
      },
      {
        title: 'Recuperar senha',
        content:
          'Na tela de login, clique em "Esqueci minha senha". Informe seu e-mail e siga as instruções enviadas. O link de redefinição expira em 24 horas.',
      },
      {
        title: 'Configurar empresa',
        content:
          'Após o primeiro acesso, vá em Configurações → Empresa e preencha o nome do estabelecimento, logo, endereço e demais informações. Essas informações aparecem nos recibos e páginas públicas.',
      },
    ],
  },
  {
    id: 'operacao',
    title: 'Operação',
    items: [
      {
        title: 'Comandas',
        content:
          'Uma comanda é vinculada a uma mesa ou cliente. Para abrir uma comanda, acesse o Terminal de Caixa ou use o app do garçom. A comanda permanece aberta até ser fechada e paga.',
      },
      {
        title: 'Pedidos',
        content:
          'Um pedido contém um ou mais itens. O garçom seleciona produtos do cardápio e confirma o pedido. O sistema envia automaticamente para o ambiente de preparo correspondente.',
      },
      {
        title: 'Cozinha',
        content:
          'O painel da cozinha exibe pedidos em colunas: Novos, Em Preparo, Prontos. A equipe de preparo atualiza o status de cada item. O garçom é notificado quando um pedido fica pronto.',
      },
      {
        title: 'Garçom',
        content:
          'O garçom vê pedidos prontos para entrega em seu painel. Ao marcar como entregue, o item é registrado com hora e nome do responsável. O sistema suporta check-in/check-out de turno.',
      },
      {
        title: 'Caixa',
        content:
          'O terminal de caixa permite buscar comandas por nome, CPF ou número de mesa. É possível fechar a comanda, aplicar descontos e registrar o pagamento. Relatórios diários ficam disponíveis no painel.',
      },
    ],
  },
  {
    id: 'administracao',
    title: 'Administração',
    items: [
      {
        title: 'Funcionários',
        content:
          'Acesse Dashboard → Administração → Funcionários. Cadastre com nome, e-mail, CPF e cargo. Os cargos disponíveis são: Admin, Gerente, Caixa, Garçom e Cozinheiro. Cada cargo tem acesso a módulos específicos.',
      },
      {
        title: 'Cardápio',
        content:
          'Acesse Dashboard → Cardápio. Cadastre produtos com nome, preço, categoria, foto e ambiente de preparo. Produtos podem ser ativados ou desativados sem precisar ser excluídos.',
      },
      {
        title: 'Mesas',
        content:
          'Acesse Dashboard → Mesas. Cada mesa é vinculada a um ambiente de atendimento e tem um número identificador. O QR Code da comanda permite acompanhar pedidos e fazer novos pedidos. O QR Code fixo por mesa está previsto para uma fase posterior.',
      },
      {
        title: 'Ambientes',
        content:
          'Ambientes são os espaços físicos do estabelecimento: Cozinha, Bar, Salão, Varanda, etc. Ambientes de preparo recebem pedidos de produtos a eles associados. Ambientes de atendimento organizam as mesas.',
      },
      {
        title: 'Eventos',
        content:
          'Crie eventos com título, imagem, valor de entrada e data. Cada evento pode ter uma página pública personalizada. O QR Code do evento pode ser compartilhado com os clientes para entrada e abertura de comanda.',
      },
      {
        title: 'Backup e exportação',
        content:
          'Acesse Configurações → Backup. O administrador pode exportar todos os dados do estabelecimento a qualquer momento enquanto a conta estiver ativa ou suspensa. Após a exclusão permanente, os dados operacionais não podem ser recuperados. Veja a seção "Trial e Ciclo de Vida" para entender os prazos.',
      },
    ],
  },
  {
    id: 'trial-lifecycle',
    title: 'Trial e Ciclo de Vida',
    items: [
      {
        title: 'Período de teste (Trial)',
        content:
          'Toda conta nova recebe 14 dias de trial gratuito com acesso completo às funcionalidades do plano escolhido. O contador inicia no momento do cadastro. Durante o trial, o sistema envia avisos automáticos por e-mail 3 dias antes do vencimento e no próprio dia do vencimento para que você possa assinar um plano antes da suspensão.',
      },
      {
        title: 'Suspensão por fim do trial',
        content:
          'Quando o trial vence sem assinatura ativa, a conta é automaticamente suspensa. Durante a suspensão, o acesso ao painel fica bloqueado, mas todos os dados são preservados integralmente. Um e-mail de notificação é enviado ao administrador no momento da suspensão. Para reativar, basta assinar um plano — o acesso é restaurado imediatamente.',
      },
      {
        title: 'Preservação temporária dos dados',
        content:
          'Durante todo o período de suspensão, seus dados (comandas, produtos, clientes, funcionários, mesas, configurações) ficam preservados sem qualquer modificação. A suspensão não apaga nada. Você pode reativar a conta a qualquer momento e retomar de onde parou.',
      },
      {
        title: 'Aviso de exclusão futura',
        content:
          'Se a conta permanecer suspensa por mais de 30 dias corridos, o sistema agenda uma data de exclusão futura (aproximadamente 15 dias após o aviso) e envia um e-mail formal com a data exata. A exclusão não é automática: você recebe aviso prévio formal e ainda pode reativar ou exportar seus dados antes da data agendada.',
      },
      {
        title: 'Exportação antes da exclusão',
        content:
          'Enquanto a conta estiver ativa ou suspensa (antes da data de exclusão programada), o administrador pode exportar todos os dados do estabelecimento em Configurações → Backup. Os dados são fornecidos em formato estruturado. Após a exclusão permanente, não é possível recuperar os dados operacionais — apenas logs de auditoria são retidos por 12 meses por exigência legal.',
      },
    ],
  },
  {
    id: 'seguranca',
    title: 'Segurança e Dados',
    items: [
      {
        title: 'Termos de Uso',
        content:
          'Ao utilizar o Pub System, você concorda com os Termos de Uso. Eles definem responsabilidades, uso permitido, cancelamento e muito mais.',
        link: { href: '/termos-de-uso', label: 'Ler Termos de Uso' },
      },
      {
        title: 'Política de Privacidade',
        content:
          'Descrevemos como coletamos, usamos e protegemos seus dados pessoais e os dados dos seus clientes, em conformidade com a LGPD.',
        link: { href: '/politica-de-privacidade', label: 'Ler Política de Privacidade' },
      },
      {
        title: 'LGPD',
        content:
          'O Pub System está em conformidade com a Lei Geral de Proteção de Dados (LGPD). Você pode solicitar acesso, correção ou exclusão dos seus dados a qualquer momento.',
        link: { href: '/central-de-privacidade', label: 'Central LGPD' },
      },
      {
        title: 'Exportação de dados',
        content:
          'Você pode solicitar a exportação completa dos dados do seu estabelecimento no painel de Configurações. Fornecemos os dados em formato padronizado.',
      },
    ],
  },
];

const usefulLinks = [
  { href: '/ajuda', label: 'Central de Ajuda', internal: true },
  { href: 'https://pub-demo.pubsystem.com.br/', label: 'Demonstração', internal: false },
  { href: '/login', label: 'Login', internal: true },
  { href: '/termos-de-uso', label: 'Termos de Uso', internal: true },
  { href: '/politica-de-privacidade', label: 'Privacidade', internal: true },
];

export default function DocumentacaoPage() {
  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white border-b sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 py-4 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <Beer className="h-6 w-6 text-amber-500" />
            <span className="font-bold text-lg text-gray-900">Pub System</span>
          </Link>
          <nav className="hidden md:flex gap-6 text-sm text-gray-500">
            <Link href="/ajuda" className="hover:text-gray-900 transition">Central de Ajuda</Link>
            <Link href="/termos-de-uso" className="hover:text-gray-900 transition">Termos</Link>
            <Link href="/politica-de-privacidade" className="hover:text-gray-900 transition">Privacidade</Link>
          </nav>
          <Link
            href="/login"
            className="text-sm px-4 py-2 bg-amber-500 hover:bg-amber-600 text-black font-semibold rounded-lg transition"
          >
            Acessar Sistema
          </Link>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 py-10 flex gap-8">
        {/* Sidebar com sumário */}
        <aside className="hidden lg:block w-56 flex-shrink-0">
          <div className="sticky top-24">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Conteúdo</p>
            <nav className="space-y-1">
              {sections.map((s) => (
                <a
                  key={s.id}
                  href={`#${s.id}`}
                  className="block text-sm text-gray-600 hover:text-amber-600 hover:bg-amber-50 px-3 py-1.5 rounded-lg transition"
                >
                  {s.title}
                </a>
              ))}
              <a
                href="#links-uteis"
                className="block text-sm text-gray-600 hover:text-amber-600 hover:bg-amber-50 px-3 py-1.5 rounded-lg transition"
              >
                Links Úteis
              </a>
            </nav>
          </div>
        </aside>

        {/* Conteúdo principal */}
        <main className="flex-1 min-w-0">
          {/* Hero */}
          <div className="bg-white rounded-2xl border p-8 mb-8 shadow-sm">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2 rounded-lg bg-amber-500/10 text-amber-600">
                <BookOpen className="h-6 w-6" />
              </div>
              <div>
                <h1 className="text-2xl font-bold text-gray-900">Documentação Pub System</h1>
                <p className="text-sm text-gray-500">Guias para clientes e usuários da plataforma</p>
              </div>
            </div>
            <p className="text-gray-600 leading-relaxed">
              Bem-vindo à documentação do Pub System. Aqui você encontra guias para configurar, operar e administrar
              seu estabelecimento usando a plataforma. Navegue pelas seções abaixo ou use o menu lateral.
            </p>
            <div className="flex flex-wrap gap-3 mt-6">
              <a
                href="https://pub-demo.pubsystem.com.br/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sm px-4 py-2 bg-amber-500 hover:bg-amber-600 text-black font-semibold rounded-lg transition"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Ver Demonstração
              </a>
              <Link
                href="/ajuda"
                className="inline-flex items-center gap-1.5 text-sm px-4 py-2 border border-gray-200 hover:border-gray-300 rounded-lg text-gray-700 hover:text-gray-900 transition"
              >
                Central de Ajuda
              </Link>
            </div>
          </div>

          {/* Seções */}
          <div className="space-y-8">
            {sections.map((section) => (
              <section key={section.id} id={section.id}>
                <h2 className="text-xl font-bold text-gray-900 mb-4 flex items-center gap-2">
                  <span className="w-1 h-6 bg-amber-500 rounded-full inline-block" />
                  {section.title}
                </h2>
                <div className="space-y-4">
                  {section.items.map((item) => (
                    <div key={item.title} className="bg-white rounded-xl border p-5 shadow-sm">
                      <div className="flex items-start gap-2 mb-2">
                        <ChevronRight className="h-4 w-4 text-amber-500 flex-shrink-0 mt-0.5" />
                        <h3 className="font-semibold text-gray-900">{item.title}</h3>
                      </div>
                      <p className="text-sm text-gray-600 leading-relaxed pl-6">{item.content}</p>
                      {item.link && (
                        <div className="pl-6 mt-3">
                          <Link
                            href={item.link.href}
                            className="inline-flex items-center gap-1 text-sm text-amber-600 hover:text-amber-700 font-medium"
                          >
                            {item.link.label}
                            <ChevronRight className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            ))}

            {/* Links Úteis */}
            <section id="links-uteis">
              <h2 className="text-xl font-bold text-gray-900 mb-4 flex items-center gap-2">
                <span className="w-1 h-6 bg-amber-500 rounded-full inline-block" />
                Links Úteis
              </h2>
              <div className="bg-white rounded-xl border p-5 shadow-sm">
                <div className="grid sm:grid-cols-2 gap-3">
                  {usefulLinks.map((link) =>
                    link.internal ? (
                      <Link
                        key={link.href}
                        href={link.href}
                        className="flex items-center gap-2 text-sm text-amber-600 hover:text-amber-700 font-medium p-2 rounded-lg hover:bg-amber-50 transition"
                      >
                        <ChevronRight className="h-4 w-4" />
                        {link.label}
                      </Link>
                    ) : (
                      <a
                        key={link.href}
                        href={link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2 text-sm text-amber-600 hover:text-amber-700 font-medium p-2 rounded-lg hover:bg-amber-50 transition"
                      >
                        <ExternalLink className="h-4 w-4" />
                        {link.label}
                      </a>
                    )
                  )}
                </div>
              </div>
            </section>
          </div>
        </main>
      </div>

      {/* Footer */}
      <footer className="border-t bg-white mt-10">
        <div className="max-w-6xl mx-auto px-4 py-6 flex flex-wrap gap-4 text-sm text-gray-500 justify-between items-center">
          <span>© {new Date().getFullYear()} Pub System. Todos os direitos reservados.</span>
          <div className="flex flex-wrap gap-4">
            <Link href="/ajuda" className="hover:text-gray-900 transition">Central de Ajuda</Link>
            <Link href="/termos-de-uso" className="hover:text-gray-900 transition">Termos de Uso</Link>
            <Link href="/politica-de-privacidade" className="hover:text-gray-900 transition">Privacidade</Link>
            <Link href="/central-de-privacidade" className="hover:text-gray-900 transition">Central LGPD</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

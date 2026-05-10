import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Termos de Uso | Pub System',
  description: 'Termos e condições de uso da plataforma Pub System',
};

export default function TermosDeUsoPage() {
  const lastUpdate = '08 de maio de 2026';

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b sticky top-0 z-10">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center justify-between">
          <Link href="/" className="text-amber-600 font-bold text-xl">Pub System</Link>
          <nav className="flex gap-4 text-sm text-gray-500">
            <Link href="/politica-de-privacidade" className="hover:text-gray-900">Privacidade</Link>
            <Link href="/politica-de-cookies" className="hover:text-gray-900">Cookies</Link>
            <Link href="/central-de-privacidade" className="hover:text-gray-900">Central LGPD</Link>
          </nav>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-10">
        <div className="bg-white rounded-xl shadow-sm border p-8">
          <h1 className="text-3xl font-bold mb-2">Termos de Uso</h1>
          <p className="text-sm text-gray-500 mb-8">Última atualização: {lastUpdate} — Versão 1.0</p>

          <div className="prose prose-gray max-w-none space-y-6 text-gray-700 leading-relaxed">

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">1. Aceitação dos Termos</h2>
              <p>
                Ao acessar ou utilizar a plataforma <strong>Pub System</strong> (&ldquo;Serviço&rdquo;), operada por
                <strong> Hebert de Oliveira Pereira.</strong>, você concorda em cumprir e ficar vinculado a estes
                Termos de Uso. Caso não concorde com qualquer parte destes termos, você não está autorizado a
                utilizar o Serviço.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">2. Descrição do Serviço</h2>
              <p>
                O Pub System é uma plataforma SaaS (Software as a Service) de gestão para estabelecimentos de
                alimentação e bebidas, incluindo bares, pubs, restaurantes e similares. O Serviço inclui, sem
                limitação:
              </p>
              <ul className="list-disc pl-6 space-y-1 mt-2">
                <li>Gestão de comandas, pedidos e itens</li>
                <li>Gestão de mesas e ambientes</li>
                <li>Cardápio digital com QR Code</li>
                <li>Gestão de funcionários e permissões</li>
                <li>Landing pages para eventos</li>
                <li>Analytics e relatórios</li>
                <li>Terminal de caixa</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">3. Cadastro e Conta</h2>
              <p>
                Para utilizar o Serviço, você deve criar uma conta fornecendo informações verdadeiras, precisas e
                completas. Você é responsável por:
              </p>
              <ul className="list-disc pl-6 space-y-1 mt-2">
                <li>Manter a confidencialidade de suas credenciais de acesso</li>
                <li>Todas as atividades que ocorram em sua conta</li>
                <li>Notificar imediatamente a Pub System sobre qualquer uso não autorizado</li>
                <li>Garantir que as informações da conta estejam sempre atualizadas</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">4. Planos e Assinaturas</h2>
              <p>
                O Pub System oferece diferentes planos de assinatura (FREE, BASIC, PRO, ENTERPRISE). Ao assinar
                um plano pago:
              </p>
              <ul className="list-disc pl-6 space-y-1 mt-2">
                <li>A cobrança é realizada mensalmente ou anualmente, conforme o plano escolhido</li>
                <li>Os valores são informados no momento da contratação e podem ser alterados mediante aviso prévio de 30 dias</li>
                <li>O cancelamento pode ser realizado a qualquer momento; o acesso permanece até o fim do período pago</li>
                <li>Não há reembolso proporcional para cancelamentos antes do fim do período</li>
                <li>O plano FREE é gratuito e pode ser descontinuado com aviso prévio de 60 dias</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">5. Uso Permitido</h2>
              <p>Você concorda em utilizar o Serviço apenas para fins legítimos e de acordo com estes Termos. É <strong>expressamente proibido</strong>:</p>
              <ul className="list-disc pl-6 space-y-1 mt-2">
                <li>Tentar acessar dados de outros tenants (outros estabelecimentos)</li>
                <li>Realizar engenharia reversa, descompilar ou desmontar o Serviço</li>
                <li>Usar o Serviço para atividades ilegais ou fraudulentas</li>
                <li>Sobrecarregar os servidores com requisições automatizadas (DoS/DDoS)</li>
                <li>Compartilhar credenciais de acesso com terceiros não autorizados</li>
                <li>Extrair dados em massa sem autorização prévia por escrito</li>
                <li>Remover avisos de propriedade intelectual do Serviço</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">6. Propriedade Intelectual</h2>
              <p>
                O Serviço, incluindo seu código-fonte, design, funcionalidades, marcas e conteúdo, é propriedade
                da Pub System Tecnologia Ltda. e está protegido por leis de propriedade intelectual. Você recebe
                uma licença limitada, não exclusiva e não transferível para utilizar o Serviço conforme estes Termos.
              </p>
              <p className="mt-2">
                Os dados inseridos por você no Serviço (comandas, produtos, clientes, etc.) permanecem de sua
                propriedade. Você concede à Pub System uma licença para processar esses dados exclusivamente para
                fins de prestação do Serviço.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">7. Limitação de Responsabilidade</h2>
              <p>
                Na máxima extensão permitida pela lei aplicável, a Pub System não será responsável por:
              </p>
              <ul className="list-disc pl-6 space-y-1 mt-2">
                <li>Perdas indiretas, incidentais, especiais ou consequenciais</li>
                <li>Perda de lucros, receitas ou dados</li>
                <li>Danos resultantes de interrupções de serviço por força maior</li>
                <li>Ações de terceiros, incluindo ataques cibernéticos</li>
                <li>Erros ou omissões no conteúdo inserido pelo próprio usuário</li>
              </ul>
              <p className="mt-2">
                Nossa responsabilidade total para com você, em qualquer circunstância, está limitada ao valor
                pago por você pelo Serviço nos 12 meses anteriores ao evento que deu origem à reclamação.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">8. Suspensão e Encerramento</h2>
              <p>
                Reservamo-nos o direito de suspender ou encerrar sua conta, a nosso exclusivo critério, nas
                seguintes situações:
              </p>
              <ul className="list-disc pl-6 space-y-1 mt-2">
                <li>Violação destes Termos de Uso</li>
                <li>Inadimplência no pagamento do plano contratado</li>
                <li>Uso fraudulento ou abusivo do Serviço</li>
                <li>Solicitação judicial ou determinação regulatória</li>
              </ul>
              <p className="mt-2">
                Após o encerramento, seus dados ficam disponíveis para exportação por 30 dias, após os quais
                serão permanentemente deletados.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">9. Privacidade e LGPD</h2>
              <p>
                O tratamento de dados pessoais está descrito em nossa{' '}
                <Link href="/politica-de-privacidade" className="text-amber-600 underline">
                  Política de Privacidade
                </Link>
                , que é parte integrante destes Termos de Uso. Ao utilizar o Serviço, você concorda com o
                tratamento de dados conforme descrito naquele documento.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">10. Alterações nos Termos</h2>
              <p>
                Podemos atualizar estes Termos periodicamente. Notificaremos sobre mudanças significativas por
                e-mail ou notificação no sistema com, no mínimo, 30 dias de antecedência. O uso continuado do
                Serviço após a vigência das novas condições constitui aceitação.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">11. Lei Aplicável e Foro</h2>
              <p>
                Estes Termos são regidos pelas leis da República Federativa do Brasil. Fica eleito o foro da
                Comarca de São Paulo/SP para dirimir quaisquer controvérsias decorrentes destes Termos, com
                renúncia expressa a qualquer outro, por mais privilegiado que seja.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">12. Contato</h2>
              <p>
                Para dúvidas sobre estes Termos, entre em contato:
              </p>
              <ul className="list-none pl-0 space-y-1 mt-2">
                <li><strong>Email:</strong> pereira_hebert@msn.com</li>
                <li><strong>Endereço:</strong> Petrópolis, RJ, Brasil</li>
                <li><strong>Cel:</strong> +55 24 998285751</li>
              </ul>
            </section>

          </div>
        </div>
      </main>

      <footer className="border-t bg-white mt-10">
        <div className="max-w-4xl mx-auto px-4 py-6 flex flex-wrap gap-4 text-sm text-gray-500 justify-between items-center">
          <span>© {new Date().getFullYear()} Pub System. Todos os direitos reservados.</span>
          <div className="flex gap-4">
            <Link href="/politica-de-privacidade" className="hover:text-gray-900">Política de Privacidade</Link>
            <Link href="/politica-de-cookies" className="hover:text-gray-900">Cookies</Link>
            <Link href="/sla" className="hover:text-gray-900">SLA</Link>
            <Link href="/central-de-privacidade" className="hover:text-gray-900">Central LGPD</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

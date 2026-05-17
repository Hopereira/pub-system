import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Política de Privacidade | Pub System',
  description: 'Como coletamos, usamos e protegemos seus dados pessoais — em conformidade com a LGPD.',
};

export default function PoliticaDePrivacidadePage() {
  const lastUpdate = '17 de maio de 2026';

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b sticky top-0 z-10">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center justify-between">
          <Link href="/" className="text-amber-600 font-bold text-xl">Pub System</Link>
          <nav className="flex gap-4 text-sm text-gray-500">
            <Link href="/termos-de-uso" className="hover:text-gray-900">Termos</Link>
            <Link href="/politica-de-cookies" className="hover:text-gray-900">Cookies</Link>
            <Link href="/central-de-privacidade" className="hover:text-gray-900">Central LGPD</Link>
          </nav>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-10">
        <div className="bg-white rounded-xl shadow-sm border p-8">
          <div className="flex items-start gap-4 mb-2">
            <div>
              <h1 className="text-3xl font-bold">Política de Privacidade</h1>
              <p className="text-sm text-gray-500 mt-1">Última atualização: {lastUpdate} — Versão 1.1</p>
            </div>
          </div>
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-8 text-sm text-blue-800">
            Esta Política descreve como a <strong>Pub System Tecnologia Ltda.</strong> trata dados pessoais em
            conformidade com a <strong>Lei Geral de Proteção de Dados (Lei 13.709/2018 — LGPD)</strong>.
          </div>

          <div className="prose prose-gray max-w-none space-y-6 text-gray-700 leading-relaxed">

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">1. Controlador dos Dados</h2>
              <p>
                O <strong>Controlador</strong> dos dados pessoais tratados nesta plataforma é a
                <strong> Pub System Tecnologia Ltda.</strong>, com sede em São Paulo/SP.
                Para contato com o Encarregado de Proteção de Dados (DPO):
              </p>
              <ul className="list-none pl-0 mt-2 space-y-1">
                <li><strong>Email DPO:</strong> dpo@pubsystem.com.br</li>
                <li><strong>Assunto:</strong> LGPD — [Seu Nome]</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">2. Dados Coletados</h2>

              <h3 className="font-semibold mt-4 mb-2">2.1 Dados dos Estabelecimentos (Tenants)</h3>
              <ul className="list-disc pl-6 space-y-1">
                <li>Nome do estabelecimento, CNPJ, razão social</li>
                <li>Endereço completo (CEP, rua, cidade, estado)</li>
                <li>Telefone de contato</li>
                <li>Nome e e-mail do administrador</li>
                <li>Plano contratado e histórico de pagamentos</li>
              </ul>

              <h3 className="font-semibold mt-4 mb-2">2.2 Dados dos Funcionários</h3>
              <ul className="list-disc pl-6 space-y-1">
                <li>Nome completo, e-mail, cargo (role)</li>
                <li>Senha (armazenada como hash bcrypt — nunca em texto puro)</li>
                <li>Tokens de sessão (JWT — armazenados temporariamente em sessionStorage)</li>
                <li>Logs de acesso (IP, user-agent, ações realizadas)</li>
              </ul>

              <h3 className="font-semibold mt-4 mb-2">2.3 Dados dos Clientes Finais</h3>
              <ul className="list-disc pl-6 space-y-1">
                <li>Nome completo</li>
                <li>CPF (armazenado sem formatação)</li>
                <li>E-mail (opcional)</li>
                <li>Celular (opcional)</li>
                <li>Histórico de comandas e pedidos</li>
              </ul>

              <h3 className="font-semibold mt-4 mb-2">2.4 Dados Técnicos e de Uso</h3>
              <ul className="list-disc pl-6 space-y-1">
                <li>Endereço IP nas requisições de autenticação</li>
                <li>User-agent do navegador</li>
                <li>Logs de audit (ações CREATE/UPDATE/DELETE/LOGIN)</li>
                <li>Logs de erros (via Sentry — sem dados pessoais identificáveis em mensagens de erro)</li>
                <li>Cookies de sessão (httpOnly, secure)</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">3. Finalidade e Base Legal</h2>
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-gray-50">
                    <th className="text-left p-2 border">Dado</th>
                    <th className="text-left p-2 border">Finalidade</th>
                    <th className="text-left p-2 border">Base Legal (LGPD)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="p-2 border">Dados do estabelecimento</td>
                    <td className="p-2 border">Onboarding e prestação do serviço</td>
                    <td className="p-2 border">Execução de contrato (Art. 7°, V)</td>
                  </tr>
                  <tr className="bg-gray-50">
                    <td className="p-2 border">E-mail e senha</td>
                    <td className="p-2 border">Autenticação e comunicação</td>
                    <td className="p-2 border">Execução de contrato (Art. 7°, V)</td>
                  </tr>
                  <tr>
                    <td className="p-2 border">CPF do cliente final</td>
                    <td className="p-2 border">Identificação única na comanda</td>
                    <td className="p-2 border">Legítimo interesse (Art. 7°, IX)</td>
                  </tr>
                  <tr className="bg-gray-50">
                    <td className="p-2 border">IP e user-agent</td>
                    <td className="p-2 border">Segurança e auditoria</td>
                    <td className="p-2 border">Legítimo interesse (Art. 7°, IX)</td>
                  </tr>
                  <tr>
                    <td className="p-2 border">Logs de uso</td>
                    <td className="p-2 border">Auditoria e prevenção de fraudes</td>
                    <td className="p-2 border">Legítimo interesse (Art. 7°, IX)</td>
                  </tr>
                </tbody>
              </table>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">4. Compartilhamento de Dados</h2>
              <p>Seus dados podem ser compartilhados com:</p>
              <ul className="list-disc pl-6 space-y-1 mt-2">
                <li><strong>Google Cloud Storage:</strong> armazenamento de imagens de produtos e eventos</li>
                <li><strong>Sentry:</strong> monitoramento de erros (logs anônimos, sem dados pessoais)</li>
                <li><strong>Cloudflare:</strong> CDN e proteção DDoS (não armazena dados pessoais)</li>
                <li><strong>Prestadores de pagamento:</strong> quando aplicável ao plano contratado</li>
              </ul>
              <p className="mt-2">
                <strong>Não vendemos nem alugamos dados pessoais a terceiros.</strong> Todos os parceiros
                operam com acordos de processamento de dados compatíveis com a LGPD.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">5. Retenção de Dados</h2>
              <ul className="list-disc pl-6 space-y-1">
                <li><strong>Conta ativa:</strong> dados preservados enquanto houver contrato vigente</li>
                <li><strong>Trial vencido sem assinatura:</strong> conta suspensa, dados preservados integralmente durante a suspensão</li>
                <li><strong>Após 30 dias suspenso:</strong> e-mail de aviso enviado com data de exclusão programada (~15 dias após o aviso)</li>
                <li><strong>Exclusão programada:</strong> dados do estabelecimento removidos na data agendada após aviso prévio formal</li>
                <li><strong>Logs de auditoria:</strong> retidos por mínimo 12 meses independentemente do status da conta (obrigação legal)</li>
                <li><strong>Tokens JWT:</strong> expiração em 1 hora (access token); refresh token via cookie httpOnly</li>
                <li><strong>Cookies de sessão:</strong> expiração com o fechamento do navegador</li>
              </ul>

              <h3 className="font-semibold mt-4 mb-2">5.1 Ciclo de Vida e Notificações Automáticas</h3>
              <p>O sistema envia e-mails automáticos ao administrador da conta nos seguintes eventos de lifecycle:</p>
              <div className="overflow-x-auto mt-2">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="bg-gray-50">
                      <th className="text-left p-2 border">Evento</th>
                      <th className="text-left p-2 border">Prazo</th>
                      <th className="text-left p-2 border">Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="p-2 border">Trial expirando</td>
                      <td className="p-2 border">3 dias antes do vencimento</td>
                      <td className="p-2 border">E-mail de aviso antecipado enviado ao admin</td>
                    </tr>
                    <tr className="bg-gray-50">
                      <td className="p-2 border">Trial vencendo hoje</td>
                      <td className="p-2 border">No dia do vencimento</td>
                      <td className="p-2 border">E-mail de último aviso enviado ao admin</td>
                    </tr>
                    <tr>
                      <td className="p-2 border">Conta suspensa</td>
                      <td className="p-2 border">No momento da suspensão</td>
                      <td className="p-2 border">E-mail de notificação de suspensão; dados preservados</td>
                    </tr>
                    <tr className="bg-gray-50">
                      <td className="p-2 border">Suspensão prolongada</td>
                      <td className="p-2 border">Após 30 dias suspenso</td>
                      <td className="p-2 border">E-mail de aviso de exclusão futura com data exata</td>
                    </tr>
                    <tr>
                      <td className="p-2 border">Exclusão agendada</td>
                      <td className="p-2 border">~15 dias após aviso</td>
                      <td className="p-2 border">Remoção permanente dos dados operacionais</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="text-sm text-gray-500 mt-2">
                A reativação da conta mediante assinatura de um plano cancela imediatamente qualquer exclusão programada
                e restaura o acesso integral aos dados preservados.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">6. Segurança</h2>
              <ul className="list-disc pl-6 space-y-1">
                <li>Comunicação criptografada (HTTPS/TLS em produção)</li>
                <li>Senhas hasheadas com bcrypt</li>
                <li>Isolamento multi-tenant (tenant_id em todas as queries)</li>
                <li>JWT com expiração curta + refresh token httpOnly</li>
                <li>Headers de segurança (HSTS, CSP, X-Frame-Options)</li>
                <li>Rate limiting nas rotas de autenticação</li>
                <li>Sem armazenamento de dados de cartão (tokenização via gateway)</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">7. Seus Direitos (LGPD Art. 18)</h2>
              <p>Como titular de dados, você tem direito a:</p>
              <ul className="list-disc pl-6 space-y-1 mt-2">
                <li><strong>Confirmação:</strong> saber se tratamos seus dados</li>
                <li><strong>Acesso:</strong> obter cópia dos dados que temos sobre você</li>
                <li><strong>Correção:</strong> corrigir dados incompletos ou incorretos</li>
                <li><strong>Anonimização/Bloqueio:</strong> para dados desnecessários ou excessivos</li>
                <li><strong>Portabilidade:</strong> receber seus dados em formato estruturado</li>
                <li><strong>Eliminação:</strong> solicitar a exclusão de dados tratados com consentimento</li>
                <li><strong>Revogação do consentimento:</strong> a qualquer momento</li>
                <li><strong>Informação sobre compartilhamento:</strong> saber com quem compartilhamos</li>
              </ul>
              <p className="mt-2">
                Para exercer esses direitos, acesse a{' '}
                <Link href="/central-de-privacidade" className="text-amber-600 underline">
                  Central de Privacidade
                </Link>{' '}
                ou envie e-mail para <strong>dpo@pubsystem.com.br</strong>.
                Responderemos em até <strong>15 dias úteis</strong>.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">8. Cookies</h2>
              <p>
                Para informações detalhadas sobre os cookies utilizados, acesse nossa{' '}
                <Link href="/politica-de-cookies" className="text-amber-600 underline">
                  Política de Cookies
                </Link>.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">9. Contato e DPO</h2>
              <ul className="list-none pl-0 space-y-1">
                <li><strong>Encarregado (DPO):</strong> dpo@pubsystem.com.br</li>
                <li><strong>Assunto:</strong> LGPD — [descreva sua solicitação]</li>
                <li><strong>Prazo de resposta:</strong> até 15 dias úteis</li>
                <li><strong>ANPD:</strong> Você também pode registrar reclamação na Autoridade Nacional de Proteção de Dados (anpd.gov.br)</li>
              </ul>
            </section>

          </div>
        </div>
      </main>

      <footer className="border-t bg-white mt-10">
        <div className="max-w-4xl mx-auto px-4 py-6 flex flex-wrap gap-4 text-sm text-gray-500 justify-between items-center">
          <span>© {new Date().getFullYear()} Pub System. Todos os direitos reservados.</span>
          <div className="flex gap-4">
            <Link href="/termos-de-uso" className="hover:text-gray-900">Termos de Uso</Link>
            <Link href="/politica-de-cookies" className="hover:text-gray-900">Cookies</Link>
            <Link href="/sla" className="hover:text-gray-900">SLA</Link>
            <Link href="/central-de-privacidade" className="hover:text-gray-900">Central LGPD</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

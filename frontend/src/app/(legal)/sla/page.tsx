import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'SLA — Acordo de Nível de Serviço | Pub System',
  description: 'Compromissos de disponibilidade, suporte e qualidade do Pub System.',
};

export default function SlaPage() {
  const lastUpdate = '08 de maio de 2026';

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b sticky top-0 z-10">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center justify-between">
          <Link href="/" className="text-amber-600 font-bold text-xl">Pub System</Link>
          <nav className="flex gap-4 text-sm text-gray-500">
            <Link href="/termos-de-uso" className="hover:text-gray-900">Termos</Link>
            <Link href="/politica-de-privacidade" className="hover:text-gray-900">Privacidade</Link>
            <Link href="/central-de-privacidade" className="hover:text-gray-900">Central LGPD</Link>
          </nav>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-10">
        <div className="bg-white rounded-xl shadow-sm border p-8">
          <h1 className="text-3xl font-bold mb-2">SLA — Acordo de Nível de Serviço</h1>
          <p className="text-sm text-gray-500 mb-8">Última atualização: {lastUpdate} — Versão 1.0</p>

          <div className="prose prose-gray max-w-none space-y-6 text-gray-700 leading-relaxed">

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">1. Objetivo</h2>
              <p>
                Este Acordo de Nível de Serviço (SLA) define os compromissos de disponibilidade, desempenho e
                suporte que a <strong>Pub System Tecnologia Ltda.</strong> oferece aos seus clientes,
                diferenciados por plano contratado.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">2. Disponibilidade (Uptime)</h2>
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-gray-50">
                    <th className="text-left p-3 border">Plano</th>
                    <th className="text-left p-3 border">Uptime Garantido</th>
                    <th className="text-left p-3 border">Downtime Máximo/Mês</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="p-3 border">FREE</td>
                    <td className="p-3 border">99,0%</td>
                    <td className="p-3 border">~7h 18min</td>
                  </tr>
                  <tr className="bg-gray-50">
                    <td className="p-3 border">BASIC</td>
                    <td className="p-3 border">99,5%</td>
                    <td className="p-3 border">~3h 39min</td>
                  </tr>
                  <tr>
                    <td className="p-3 border">PRO</td>
                    <td className="p-3 border">99,8%</td>
                    <td className="p-3 border">~1h 27min</td>
                  </tr>
                  <tr className="bg-gray-50">
                    <td className="p-3 border font-semibold">ENTERPRISE</td>
                    <td className="p-3 border font-semibold">99,9%</td>
                    <td className="p-3 border font-semibold">~43min</td>
                  </tr>
                </tbody>
              </table>
              <p className="text-sm text-gray-500 mt-3">
                O uptime é calculado mensalmente, excluindo janelas de manutenção programada com aviso prévio de 24h.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">3. Suporte</h2>
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-gray-50">
                    <th className="text-left p-3 border">Plano</th>
                    <th className="text-left p-3 border">Canal</th>
                    <th className="text-left p-3 border">Horário</th>
                    <th className="text-left p-3 border">Tempo de Resposta</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="p-3 border">FREE</td>
                    <td className="p-3 border">E-mail</td>
                    <td className="p-3 border">Dias úteis</td>
                    <td className="p-3 border">72h úteis</td>
                  </tr>
                  <tr className="bg-gray-50">
                    <td className="p-3 border">BASIC</td>
                    <td className="p-3 border">E-mail + Chat</td>
                    <td className="p-3 border">Seg-Sex 9h-18h</td>
                    <td className="p-3 border">24h úteis</td>
                  </tr>
                  <tr>
                    <td className="p-3 border">PRO</td>
                    <td className="p-3 border">E-mail + Chat + WhatsApp</td>
                    <td className="p-3 border">Seg-Sáb 8h-22h</td>
                    <td className="p-3 border">8h úteis</td>
                  </tr>
                  <tr className="bg-gray-50">
                    <td className="p-3 border font-semibold">ENTERPRISE</td>
                    <td className="p-3 border font-semibold">Todos os canais + CS dedicado</td>
                    <td className="p-3 border font-semibold">24/7</td>
                    <td className="p-3 border font-semibold">2h</td>
                  </tr>
                </tbody>
              </table>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">4. Manutenção Programada</h2>
              <ul className="list-disc pl-6 space-y-2">
                <li>Janelas de manutenção são anunciadas com no mínimo <strong>24 horas de antecedência</strong></li>
                <li>Preferência por horários de baixo uso (02h–05h, horário de Brasília)</li>
                <li>Manutenções de emergência podem ocorrer sem aviso prévio em casos de segurança crítica</li>
                <li>Tempo máximo por janela de manutenção planejada: 2 horas</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">5. Backup e Recuperação</h2>
              <ul className="list-disc pl-6 space-y-2">
                <li><strong>Frequência:</strong> Backup diário automático do banco de dados</li>
                <li><strong>Retenção:</strong> 7 dias para planos FREE/BASIC, 30 dias para PRO/ENTERPRISE</li>
                <li><strong>RTO (Recovery Time Objective):</strong> 4 horas para falhas graves</li>
                <li><strong>RPO (Recovery Point Objective):</strong> 24 horas (última backup)</li>
                <li><strong>Imagens:</strong> armazenadas no Google Cloud Storage com redundância geográfica</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">6. Compensações por Violação do SLA</h2>
              <p>
                Caso o uptime garantido não seja atingido em um mês, o cliente terá direito a créditos no serviço:
              </p>
              <table className="w-full text-sm border-collapse mt-2">
                <thead>
                  <tr className="bg-gray-50">
                    <th className="text-left p-3 border">Uptime Real</th>
                    <th className="text-left p-3 border">Crédito</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="p-3 border">Entre meta - 0,5%</td>
                    <td className="p-3 border">5% do valor mensal</td>
                  </tr>
                  <tr className="bg-gray-50">
                    <td className="p-3 border">Entre meta - 1,0%</td>
                    <td className="p-3 border">10% do valor mensal</td>
                  </tr>
                  <tr>
                    <td className="p-3 border">Abaixo de meta - 1,0%</td>
                    <td className="p-3 border">25% do valor mensal</td>
                  </tr>
                </tbody>
              </table>
              <p className="text-sm text-gray-500 mt-2">
                Créditos são aplicados na próxima fatura. Não aplicável ao plano FREE.
                Para solicitar crédito, entre em contato em até 30 dias após o incidente.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">7. Exclusões do SLA</h2>
              <p>O SLA não se aplica a interrupções causadas por:</p>
              <ul className="list-disc pl-6 space-y-1 mt-2">
                <li>Força maior (desastres naturais, guerras, pandemias)</li>
                <li>Ações do próprio cliente (uso abusivo, scripts automatizados)</li>
                <li>Falhas em serviços de terceiros além do nosso controle (provedores de internet, DNS)</li>
                <li>Janelas de manutenção programadas e comunicadas</li>
                <li>Ataques DDoS de grande escala</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">8. Contato para Incidentes</h2>
              <ul className="list-none pl-0 space-y-1">
                <li><strong>Email:</strong> suporte@pubsystem.com.br</li>
                <li><strong>Incidentes críticos (PRO/ENTERPRISE):</strong> via WhatsApp Business</li>
                <li><strong>Status da plataforma:</strong> status.pubsystem.com.br</li>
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
            <Link href="/politica-de-privacidade" className="hover:text-gray-900">Privacidade</Link>
            <Link href="/politica-de-cookies" className="hover:text-gray-900">Cookies</Link>
            <Link href="/central-de-privacidade" className="hover:text-gray-900">Central LGPD</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Política de Cookies | Pub System',
  description: 'Como o Pub System utiliza cookies e como você pode gerenciar suas preferências.',
};

export default function PoliticaDeCookiesPage() {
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
          <h1 className="text-3xl font-bold mb-2">Política de Cookies</h1>
          <p className="text-sm text-gray-500 mb-8">Última atualização: {lastUpdate} — Versão 1.0</p>

          <div className="prose prose-gray max-w-none space-y-6 text-gray-700 leading-relaxed">

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">1. O que são Cookies?</h2>
              <p>
                Cookies são pequenos arquivos de texto que um site armazena no seu navegador quando você o visita.
                Eles permitem que o site lembre suas preferências, mantenha sua sessão ativa e analise como você
                utiliza o serviço.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">2. Cookies que Utilizamos</h2>

              <h3 className="font-semibold mt-4 mb-3">2.1 Cookies Essenciais (sempre ativos)</h3>
              <p className="text-sm text-gray-500 mb-2">
                Necessários para o funcionamento básico da plataforma. Não podem ser desativados.
              </p>
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-gray-50">
                    <th className="text-left p-2 border">Cookie</th>
                    <th className="text-left p-2 border">Finalidade</th>
                    <th className="text-left p-2 border">Duração</th>
                    <th className="text-left p-2 border">Tipo</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="p-2 border font-mono text-xs">refresh_token</td>
                    <td className="p-2 border">Manter sessão autenticada (httpOnly, secure)</td>
                    <td className="p-2 border">7 dias</td>
                    <td className="p-2 border">httpOnly</td>
                  </tr>
                  <tr className="bg-gray-50">
                    <td className="p-2 border font-mono text-xs">authSession</td>
                    <td className="p-2 border">Dados básicos da sessão do usuário logado</td>
                    <td className="p-2 border">Sessão</td>
                    <td className="p-2 border">httpOnly</td>
                  </tr>
                  <tr>
                    <td className="p-2 border font-mono text-xs">cookie_consent</td>
                    <td className="p-2 border">Armazena preferências de consentimento de cookies</td>
                    <td className="p-2 border">1 ano</td>
                    <td className="p-2 border">Funcional</td>
                  </tr>
                </tbody>
              </table>

              <h3 className="font-semibold mt-6 mb-3">2.2 Cookies Funcionais</h3>
              <p className="text-sm text-gray-500 mb-2">
                Melhoram a experiência do usuário. Podem ser desativados, mas podem afetar funcionalidades.
              </p>
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-gray-50">
                    <th className="text-left p-2 border">Cookie</th>
                    <th className="text-left p-2 border">Finalidade</th>
                    <th className="text-left p-2 border">Duração</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="p-2 border font-mono text-xs">theme</td>
                    <td className="p-2 border">Preferência de tema (claro/escuro)</td>
                    <td className="p-2 border">1 ano</td>
                  </tr>
                </tbody>
              </table>

              <h3 className="font-semibold mt-6 mb-3">2.3 Cookies de Analytics (requerem consentimento)</h3>
              <p className="text-sm text-gray-500 mb-2">
                Usados para entender como os usuários interagem com a plataforma. Ativados apenas com consentimento.
              </p>
              <div className="bg-green-50 border border-green-200 rounded-lg p-3 text-sm text-green-800">
                ✅ <strong>Atualmente não utilizamos cookies de analytics de terceiros</strong> (Google Analytics,
                Meta Pixel, Hotjar, etc.). Toda análise é feita internamente com dados anonimizados.
              </div>

              <h3 className="font-semibold mt-6 mb-3">2.4 Cookies de Marketing (requerem consentimento)</h3>
              <div className="bg-green-50 border border-green-200 rounded-lg p-3 text-sm text-green-800">
                ✅ <strong>Não utilizamos cookies de marketing ou rastreamento publicitário.</strong>
              </div>

              <h3 className="font-semibold mt-6 mb-3">2.5 Cookies de Terceiros</h3>
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-gray-50">
                    <th className="text-left p-2 border">Terceiro</th>
                    <th className="text-left p-2 border">Finalidade</th>
                    <th className="text-left p-2 border">Política</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="p-2 border">Cloudflare</td>
                    <td className="p-2 border">CDN, proteção DDoS, desempenho</td>
                    <td className="p-2 border">
                      <a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noopener noreferrer" className="text-amber-600 underline">
                        Ver política
                      </a>
                    </td>
                  </tr>
                </tbody>
              </table>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">3. Storage Local (não são cookies)</h2>
              <p>Além de cookies, utilizamos armazenamento local do navegador:</p>
              <table className="w-full text-sm border-collapse mt-2">
                <thead>
                  <tr className="bg-gray-50">
                    <th className="text-left p-2 border">Item</th>
                    <th className="text-left p-2 border">Storage</th>
                    <th className="text-left p-2 border">Finalidade</th>
                    <th className="text-left p-2 border">Duração</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="p-2 border font-mono text-xs">access_token</td>
                    <td className="p-2 border">sessionStorage</td>
                    <td className="p-2 border">Isolamento de sessão por aba (segurança multi-usuário)</td>
                    <td className="p-2 border">Aba aberta</td>
                  </tr>
                </tbody>
              </table>
              <p className="text-sm text-gray-500 mt-2">
                O <code>sessionStorage</code> é isolado por aba do navegador e não é acessível por outros domínios.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">4. Como Gerenciar Cookies</h2>

              <h3 className="font-semibold mt-4 mb-2">4.1 Banner de Consentimento</h3>
              <p>
                Ao acessar a plataforma pela primeira vez, exibimos um banner de consentimento onde você pode
                aceitar, recusar ou personalizar as categorias de cookies não essenciais.
              </p>

              <h3 className="font-semibold mt-4 mb-2">4.2 Revogar Consentimento</h3>
              <p>
                Você pode alterar suas preferências a qualquer momento na{' '}
                <Link href="/central-de-privacidade" className="text-amber-600 underline">
                  Central de Privacidade
                </Link>.
              </p>

              <h3 className="font-semibold mt-4 mb-2">4.3 Configurações do Navegador</h3>
              <p>
                Você também pode gerenciar cookies diretamente no seu navegador. Atenção: desativar cookies
                essenciais impedirá o login na plataforma.
              </p>
              <ul className="list-disc pl-6 space-y-1 mt-2">
                <li><a href="https://support.google.com/chrome/answer/95647" target="_blank" rel="noopener noreferrer" className="text-amber-600 underline">Chrome</a></li>
                <li><a href="https://support.mozilla.org/pt-BR/kb/protecao-aprimorada-contra-rastreamento" target="_blank" rel="noopener noreferrer" className="text-amber-600 underline">Firefox</a></li>
                <li><a href="https://support.apple.com/pt-br/guide/safari/sfri11471/mac" target="_blank" rel="noopener noreferrer" className="text-amber-600 underline">Safari</a></li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">5. Contato</h2>
              <p>
                Para dúvidas sobre cookies e privacidade, entre em contato com nosso DPO:
                <strong> dpo@pubsystem.com.br</strong>
              </p>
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
            <Link href="/sla" className="hover:text-gray-900">SLA</Link>
            <Link href="/central-de-privacidade" className="hover:text-gray-900">Central LGPD</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

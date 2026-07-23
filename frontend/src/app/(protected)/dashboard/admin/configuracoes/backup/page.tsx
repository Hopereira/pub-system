'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Download, Building2, BookOpen, Users, Package, AlertTriangle } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { exportTenantData, ExportType } from '@/services/tenantSettingsService';
import { HowToUseButton } from '@/components/help/HowToUseButton';
import { FeatureGate, Feature } from '@/hooks/usePlanFeatures';
import { RoleGuard } from '@/components/guards/RoleGuard';

interface ExportOption {
  type: ExportType;
  label: string;
  description: string;
  icon: React.ElementType;
  badge?: string;
}

const EXPORT_OPTIONS: ExportOption[] = [
  {
    type: 'empresa',
    label: 'Dados da Empresa',
    description: 'Nome fantasia, razão social, CNPJ, endereço, telefone e slug.',
    icon: Building2,
  },
  {
    type: 'cardapio',
    label: 'Cardápio e Ambientes',
    description: 'Todos os produtos, categorias, preços e configuração de ambientes.',
    icon: BookOpen,
  },
  {
    type: 'operacional',
    label: 'Dados Operacionais',
    description: 'Funcionários (sem senhas), mesas, eventos e páginas de boas-vindas.',
    icon: Users,
  },
  {
    type: 'all',
    label: 'Exportação consolidada dos dados suportados',
    description: 'Reúne as categorias disponíveis acima em um único arquivo JSON.',
    icon: Package,
    badge: 'Recomendado',
  },
];

function BackupPageContent() {
  const [loadingType, setLoadingType] = useState<ExportType | null>(null);

  const handleExport = async (type: ExportType) => {
    setLoadingType(type);
    try {
      const data = await exportTenantData(type);
      const json = JSON.stringify(data, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const filename = `pubsystem-export-${type}-${new Date().toISOString().slice(0, 10)}.json`;

      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);

      toast.success(`Exportação "${type}" concluída com sucesso.`);
    } catch {
      toast.error('Erro ao exportar dados. Tente novamente.');
    } finally {
      setLoadingType(null);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <Card>
        <CardHeader data-help-id="admin-backup-header">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <Download className="h-5 w-5 text-purple-600" />
              <CardTitle>Exportação de dados</CardTitle>
            </div>
            <HowToUseButton />
          </div>
          <CardDescription>
            Esta ferramenta gera uma exportação manual em JSON dos dados suportados do tenant.
            O arquivo deve ser armazenado pelo próprio administrador em local seguro.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Alert variant="default" className="mb-6 border-blue-200 bg-blue-50 dark:bg-blue-950">
            <AlertTriangle className="h-4 w-4 text-blue-600" />
            <AlertDescription className="text-blue-800 dark:text-blue-200 text-sm">
              <strong>Escopo:</strong> a exportação é manual, em JSON, e não inclui restauração automática,
              dump SQL, arquivos ou objetos de storage.
            </AlertDescription>
          </Alert>

          <div className="grid gap-4 sm:grid-cols-2">
            {EXPORT_OPTIONS.map(opt => {
              const Icon = opt.icon;
              const isLoading = loadingType === opt.type;
              return (
                <div
                  key={opt.type}
                  data-help-id={`admin-backup-export-${opt.type}`}
                  className="flex flex-col gap-3 rounded-lg border p-4 hover:border-purple-300 transition-colors"
                >
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 rounded-md bg-purple-100 p-2 dark:bg-purple-900">
                      <Icon className="h-4 w-4 text-purple-600" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-medium text-sm">{opt.label}</p>
                        {opt.badge && (
                          <Badge variant="secondary" className="text-xs">
                            {opt.badge}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-gray-500 mt-1 leading-relaxed">{opt.description}</p>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant={opt.type === 'all' ? 'default' : 'outline'}
                    onClick={() => handleExport(opt.type)}
                    disabled={loadingType !== null}
                    className="w-full"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Exportando…
                      </>
                    ) : (
                      <>
                        <Download className="mr-2 h-4 w-4" />
                        Exportar
                      </>
                    )}
                  </Button>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card className="border-gray-200 dark:border-gray-700">
        <CardHeader>
          <CardTitle className="text-base">Limitações da exportação</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="text-sm text-gray-600 dark:text-gray-400 space-y-1 list-disc list-inside">
            <li>Restauração automática</li>
            <li>Dump SQL</li>
            <li>Arquivos ou objetos de storage</li>
            <li>Cópia periódica automática</li>
            <li>Senhas e hashes de autenticação</li>
            <li>Tokens de acesso e refresh tokens</li>
            <li>Chaves de API de pagamentos</li>
            <li>Dados financeiros de comandas e pagamentos</li>
            <li>Logs internos e registros de auditoria</li>
            <li>Dados de outros tenants</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}

export default function BackupPage() {
  return (
    <RoleGuard allowedRoles={['ADMIN']}>
      <FeatureGate
        feature={Feature.BACKUP_EXPORT}
        fallback={
        <div className="max-w-3xl mx-auto">
          <div className="p-8 bg-gradient-to-r from-purple-50 to-blue-50 rounded-xl border border-purple-200 text-center">
            <div className="text-4xl mb-4">🔒</div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">Recurso indisponível no plano atual</h3>
            <p className="text-gray-600 mb-4">
              Este recurso não está incluído no seu plano atual. Consulte os planos disponíveis que oferecem exportação manual de dados JSON.
            </p>
            <a href="/dashboard/configuracoes/plano?feature=backup_export" className="inline-block px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition text-sm">Ver planos</a>
          </div>
        </div>
        }
      >
        <BackupPageContent />
      </FeatureGate>
    </RoleGuard>
  );
}

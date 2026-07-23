'use client';

import { useEffect, useState, useCallback } from 'react';
import Image from 'next/image';
import { toast } from 'sonner';
import {
  Loader2, Trash2, RefreshCw, ImageIcon, AlertTriangle,
  ShieldAlert, Package, Calendar, Users, FileImage, HelpCircle
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { listMedia, deleteMedia, MediaItem } from '@/services/tenantSettingsService';
import { HowToUseButton } from '@/components/help/HowToUseButton';
import { FeatureGate, Feature } from '@/hooks/usePlanFeatures';
import { RoleGuard } from '@/components/guards/RoleGuard';

const TYPE_LABELS: Record<string, { label: string; icon: React.ElementType; color: string }> = {
  produto:     { label: 'Produto',     icon: Package,    color: 'text-blue-600' },
  evento:      { label: 'Evento',      icon: Calendar,   color: 'text-purple-600' },
  pagina:      { label: 'Página',      icon: FileImage,  color: 'text-indigo-600' },
  funcionario: { label: 'Funcionário', icon: Users,      color: 'text-green-600' },
  empresa:     { label: 'Empresa',     icon: ImageIcon,  color: 'text-orange-600' },
  orphan:      { label: 'Órfã',        icon: AlertTriangle, color: 'text-red-600' },
  unknown:     { label: 'Desconhecido',icon: HelpCircle, color: 'text-gray-400' },
};

function MediaCard({
  item,
  onDeleted,
}: {
  item: MediaItem;
  onDeleted: (id: string) => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const typeInfo = TYPE_LABELS[item.type] ?? TYPE_LABELS.unknown;
  const TypeIcon = typeInfo.icon;

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteMedia(item.id);
      toast.success('Mídia removida com sucesso.');
      onDeleted(item.id);
    } catch (error: any) {
      const msg = error?.response?.data?.message ?? 'Erro ao remover mídia.';
      toast.error(msg);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex flex-col rounded-lg border overflow-hidden hover:border-gray-400 transition-colors">
      <div className="relative h-40 bg-gray-100 dark:bg-gray-800 flex items-center justify-center overflow-hidden">
        <Image
          src={item.url}
          alt={item.filename}
          fill
          className="object-cover"
          sizes="(max-width: 768px) 100vw, 33vw"
          onError={(e) => {
            (e.target as HTMLImageElement).style.display = 'none';
          }}
          unoptimized
        />
      </div>

      <div className="flex flex-col gap-2 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <TypeIcon className={`h-3.5 w-3.5 flex-shrink-0 ${typeInfo.color}`} />
            <span className="text-xs font-medium truncate">{item.entityName ?? item.filename}</span>
          </div>
          <Badge
            variant={item.inUse ? 'secondary' : 'destructive'}
            className="flex-shrink-0 text-xs"
          >
            {item.inUse ? 'Em uso' : 'Órfã'}
          </Badge>
        </div>

        <p className="text-xs text-gray-500 truncate" title={item.filename}>
          {item.filename}
        </p>

        {item.canDelete ? (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button size="sm" variant="destructive" className="w-full mt-1" disabled={deleting}>
                {deleting ? (
                  <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="mr-2 h-3.5 w-3.5" />
                )}
                Remover
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Remover mídia órfã?</AlertDialogTitle>
                <AlertDialogDescription>
                  O arquivo <strong>{item.filename}</strong> será permanentemente removido do storage.
                  Esta ação não pode ser desfeita.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction onClick={handleDelete} className="bg-red-600 hover:bg-red-700">
                  Remover permanentemente
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : (
          <Button size="sm" variant="outline" className="w-full mt-1" disabled>
            <ShieldAlert className="mr-2 h-3.5 w-3.5" />
            Em uso — não removível
          </Button>
        )}
      </div>
    </div>
  );
}

function MidiasPageContent() {
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'orphan' | 'in_use'>('all');

  const loadMedia = useCallback(async () => {
    setIsLoading(true);
    try {
      const items = await listMedia();
      setMedia(items);
    } catch {
      toast.error('Erro ao carregar mídias. Verifique a conexão com o servidor.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMedia();
  }, [loadMedia]);

  const handleDeleted = (id: string) => {
    setMedia(prev => prev.filter(m => m.id !== id));
  };

  const orphans = media.filter(m => !m.inUse);
  const inUse   = media.filter(m => m.inUse);

  const filtered =
    filter === 'orphan'  ? orphans :
    filter === 'in_use'  ? inUse   : media;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader data-help-id="admin-midias-header">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-2">
              <ImageIcon className="h-5 w-5 text-purple-600" />
              <div>
                <CardTitle>Mídias e Fotos</CardTitle>
                <CardDescription className="mt-0.5">
                  Gerencie todos os arquivos de imagem do seu estabelecimento no storage.
                </CardDescription>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <HowToUseButton />
              <Button variant="outline" size="sm" onClick={loadMedia} disabled={isLoading}>
                <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
                Atualizar
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {orphans.length > 0 && (
            <Alert data-help-id="admin-midias-orphans-alert" variant="default" className="border-red-200 bg-red-50 dark:bg-red-950">
              <AlertTriangle className="h-4 w-4 text-red-600" />
              <AlertDescription className="text-red-800 dark:text-red-200 text-sm">
                <strong>{orphans.length} arquivo{orphans.length > 1 ? 's' : ''} órfão{orphans.length > 1 ? 's' : ''}</strong> encontrado{orphans.length > 1 ? 's' : ''} —
                não referenciados em nenhum produto, evento ou página. Você pode removê-los com segurança.
              </AlertDescription>
            </Alert>
          )}

          <div data-help-id="admin-midias-filters" className="flex gap-2 flex-wrap">
            <Button
              variant={filter === 'all' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setFilter('all')}
            >
              Todos ({media.length})
            </Button>
            <Button
              variant={filter === 'orphan' ? 'destructive' : 'outline'}
              size="sm"
              onClick={() => setFilter('orphan')}
            >
              Órfãos ({orphans.length})
            </Button>
            <Button
              variant={filter === 'in_use' ? 'secondary' : 'outline'}
              size="sm"
              onClick={() => setFilter('in_use')}
            >
              Em uso ({inUse.length})
            </Button>
          </div>

          {isLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center py-12 text-gray-400 gap-2">
              <ImageIcon className="h-10 w-10" />
              <p className="text-sm">
                {filter === 'orphan'
                  ? 'Nenhum arquivo órfão encontrado. Storage limpo!'
                  : 'Nenhuma mídia encontrada no storage deste tenant.'}
              </p>
            </div>
          ) : (
            <div className="grid gap-4 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {filtered.map(item => (
                <MediaCard key={item.id} item={item} onDeleted={handleDeleted} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function MidiasPage() {
  return (
    <RoleGuard allowedRoles={['ADMIN']}>
      <FeatureGate
        feature={Feature.MEDIA_MANAGER}
        fallback={
        <div className="max-w-3xl mx-auto">
          <div className="p-8 bg-gradient-to-r from-purple-50 to-blue-50 rounded-xl border border-purple-200 text-center">
            <div className="text-4xl mb-4">🔒</div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">Recurso disponível no plano Pro ou superior</h3>
            <p className="text-gray-600 mb-4">A gestão de mídias e fotos está disponível a partir do plano Pro. Faça upgrade para gerenciar imagens do estabelecimento.</p>
            <a href="/dashboard/configuracoes/plano?feature=media_manager" className="inline-block px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition text-sm">Ver planos</a>
          </div>
        </div>
        }
      >
        <MidiasPageContent />
      </FeatureGate>
    </RoleGuard>
  );
}

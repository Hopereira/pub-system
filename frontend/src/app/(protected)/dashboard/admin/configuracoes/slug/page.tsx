'use client';

import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { toast } from 'sonner';
import { Loader2, Link2, ExternalLink, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage, FormDescription } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { getSlug, updateSlug, SlugInfo } from '@/services/tenantSettingsService';
import { HowToUseButton } from '@/components/help/HowToUseButton';
import { FeatureGate, Feature } from '@/hooks/usePlanFeatures';
import { RoleGuard } from '@/components/guards/RoleGuard';

const slugSchema = z.object({
  slug: z
    .string()
    .min(3, 'Slug deve ter ao menos 3 caracteres.')
    .max(100, 'Slug deve ter no máximo 100 caracteres.')
    .regex(/^[a-z0-9][a-z0-9-]{1,98}[a-z0-9]$/, {
      message: 'Apenas letras minúsculas, números e hífens. Não pode começar ou terminar com hífen.',
    }),
});

type SlugForm = z.infer<typeof slugSchema>;

function SlugPageContent() {
  const [info, setInfo] = useState<SlugInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [confirmado, setConfirmado] = useState(false);

  const form = useForm<SlugForm>({
    resolver: zodResolver(slugSchema),
    defaultValues: { slug: '' },
  });

  const watchedSlug = form.watch('slug');
  const previewUrl = watchedSlug
    ? `https://${watchedSlug}.pubsystem.com.br`
    : null;

  useEffect(() => {
    getSlug()
      .then(data => {
        setInfo(data);
        if (data.slug) form.reset({ slug: data.slug });
      })
      .catch((err: any) => {
        const status = err?.response?.status;
        if (status === 404) {
          toast.error('Empresa ainda não cadastrada. Preencha os dados em "Empresa" primeiro.');
        } else {
          toast.error('Erro ao carregar slug atual.');
        }
      })
      .finally(() => setIsLoading(false));
  }, [form]);

  const handleSubmit = async (values: SlugForm) => {
    if (!confirmado) {
      setConfirmado(true);
      return;
    }
    try {
      const result = await updateSlug(values.slug);
      setInfo({ slug: result.slug, publicUrl: result.publicUrl });
      toast.success(`Slug atualizado para "${result.slug}".`);
      setConfirmado(false);
    } catch (error: any) {
      const msg = error?.response?.data?.message ?? 'Erro ao atualizar slug.';
      toast.error(msg);
      setConfirmado(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex justify-center items-center p-10">
        <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <Link2 className="h-5 w-5 text-purple-600" />
              <CardTitle>Slug e URL Pública</CardTitle>
            </div>
            <HowToUseButton />
          </div>
          <CardDescription>
            O slug identifica seu estabelecimento na plataforma e define a URL pública de acesso.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {info?.publicUrl && (
            <div data-help-id="admin-slug-current-url" className="flex items-center gap-3 rounded-lg border bg-gray-50 px-4 py-3 dark:bg-gray-800">
              <CheckCircle2 className="h-4 w-4 text-green-500 flex-shrink-0" />
              <div className="min-w-0">
                <p className="text-xs text-gray-500 mb-0.5">URL pública atual</p>
                <a
                  href={info.publicUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm font-medium text-purple-600 hover:underline flex items-center gap-1 truncate"
                >
                  {info.publicUrl}
                  <ExternalLink className="h-3 w-3 flex-shrink-0" />
                </a>
              </div>
              <Badge variant="secondary" className="ml-auto flex-shrink-0">Ativo</Badge>
            </div>
          )}

          <Alert data-help-id="admin-slug-warning" variant="default" className="border-amber-200 bg-amber-50 dark:bg-amber-950">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <AlertDescription className="text-amber-800 dark:text-amber-200 text-sm">
              <strong>Atenção:</strong> Alterar o slug muda a URL pública do seu estabelecimento.
              Links existentes que usam a URL antiga deixarão de funcionar.
            </AlertDescription>
          </Alert>
        </CardContent>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(handleSubmit)}>
            <CardContent className="space-y-4 pt-0">
              <FormField
                control={form.control}
                name="slug"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Novo slug</FormLabel>
                    <FormControl>
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-gray-500 flex-shrink-0">pubsystem.com.br/</span>
                        <Input
                          data-help-id="admin-slug-input"
                          placeholder="seu-estabelecimento"
                          {...field}
                          onChange={e => {
                            field.onChange(e.target.value.toLowerCase().replace(/\s+/g, '-'));
                            setConfirmado(false);
                          }}
                          disabled={info?.slug === 'pub-demo'}
                          className="font-mono"
                        />
                      </div>
                    </FormControl>
                    <FormDescription>
                      Apenas letras minúsculas, números e hífens (ex: <code>bar-do-ze-123</code>).
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {previewUrl && watchedSlug !== info?.slug && (
                <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 dark:bg-blue-950">
                  <p className="text-xs text-blue-600 mb-0.5">Pré-visualização da nova URL</p>
                  <p className="text-sm font-mono text-blue-800 dark:text-blue-200">{previewUrl}</p>
                </div>
              )}

              {confirmado && (
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription>
                    Confirma a alteração do slug para <strong>{watchedSlug}</strong>?
                    Clique em &quot;Confirmar Alteração&quot; novamente para prosseguir.
                  </AlertDescription>
                </Alert>
              )}
            </CardContent>

            <CardFooter className="border-t px-6 py-4 gap-3">
              {confirmado && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setConfirmado(false)}
                >
                  Cancelar
                </Button>
              )}
              <Button
                data-help-id="admin-slug-save"
                type="submit"
                disabled={form.formState.isSubmitting || watchedSlug === info?.slug || info?.slug === 'pub-demo'}
                variant={confirmado ? 'destructive' : 'default'}
                title={info?.slug === 'pub-demo' ? 'Alteração de slug desabilitada no ambiente de demonstração.' : undefined}
              >
                {form.formState.isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {confirmado ? 'Confirmar Alteração' : 'Alterar Slug'}
              </Button>
            </CardFooter>
          </form>
        </Form>
      </Card>
    </div>
  );
}

export default function SlugPage() {
  return (
    <RoleGuard allowedRoles={['ADMIN']}>
      <FeatureGate
        feature={Feature.SLUG_URL}
        fallback={
          <div className="max-w-2xl mx-auto">
            <div className="p-8 bg-gradient-to-r from-purple-50 to-blue-50 rounded-xl border border-purple-200 text-center">
              <div className="text-4xl mb-4">🔒</div>
              <h3 className="text-lg font-semibold text-gray-900 mb-2">Recurso disponível no plano Pro ou superior</h3>
              <p className="text-gray-600 mb-4">A personalização do endereço público (Slug e URL Pública) está disponível a partir do plano Pro.</p>
              <a href="/dashboard/configuracoes/plano?feature=slug_url" className="inline-block px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition text-sm">Ver planos</a>
            </div>
          </div>
        }
      >
        <SlugPageContent />
      </FeatureGate>
    </RoleGuard>
  );
}

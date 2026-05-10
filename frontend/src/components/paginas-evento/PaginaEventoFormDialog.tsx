// Caminho: frontend/src/components/paginas-evento/PaginaEventoFormDialog.tsx

'use client';

import React, { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { PaginaEvento } from '@/types/pagina-evento';
import { createPaginaEvento, updatePaginaEvento } from '@/services/paginaEventoService';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Smartphone, Monitor, Eye, Palette, Type, Ruler } from 'lucide-react';

// Lista de fontes disponíveis
const FONTES_DISPONIVEIS = [
  { value: 'Inter', label: 'Inter (Moderno)' },
  { value: 'Roboto', label: 'Roboto (Clássico)' },
  { value: 'Poppins', label: 'Poppins (Amigável)' },
  { value: 'Montserrat', label: 'Montserrat (Elegante)' },
  { value: 'Playfair Display', label: 'Playfair Display (Sofisticado)' },
  { value: 'Bebas Neue', label: 'Bebas Neue (Impactante)' },
  { value: 'Lora', label: 'Lora (Elegante Serif)' },
  { value: 'Merriweather', label: 'Merriweather (Jornalístico)' },
];

// Cores predefinidas
const CORES_PREDEFINIDAS = [
  '#7c3aed', // violet
  '#dc2626', // red
  '#ea580c', // orange
  '#d97706', // amber
  '#16a34a', // green
  '#0891b2', // cyan
  '#2563eb', // blue
  '#4f46e5', // indigo
  '#c026d3', // fuchsia
  '#e11d48', // rose
  '#000000', // black
  '#374151', // gray
];

const formSchema = z.object({
  titulo: z.string().min(3, { message: "O título é obrigatório." }),
  corPrimaria: z.string().regex(/^#[0-9A-Fa-f]{6}$/, { message: "Cor inválida (use formato #RRGGBB)" }).optional(),
  fonte: z.string().optional(),
  tamanhoFonte: z.number().min(12).max(72).optional(),
});

type FormValues = z.infer<typeof formSchema>;

interface PaginaEventoFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  paginaToEdit?: PaginaEvento | null;
}

export default function PaginaEventoFormDialog({ open, onOpenChange, onSuccess, paginaToEdit }: PaginaEventoFormDialogProps) {
  const isEditMode = !!paginaToEdit;
  const [activeTab, setActiveTab] = useState('editar');
  const [isEditingTitle, setIsEditingTitle] = useState(false);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      titulo: '',
      corPrimaria: '#7c3aed',
      fonte: 'Inter',
      tamanhoFonte: 24,
    },
  });

  // Watch para preview em tempo real
  const watchedValues = form.watch();

  // Função para atualizar título do preview
  const handleTitleChange = (newTitle: string) => {
    form.setValue('titulo', newTitle, { shouldValidate: true, shouldDirty: true });
  };

  useEffect(() => {
    if (open) {
      if (isEditMode && paginaToEdit) {
        form.reset({
          titulo: paginaToEdit.titulo,
          corPrimaria: paginaToEdit.corPrimaria || '#7c3aed',
          fonte: paginaToEdit.fonte || 'Inter',
          tamanhoFonte: paginaToEdit.tamanhoFonte || 24,
        });
      } else {
        form.reset({
          titulo: '',
          corPrimaria: '#7c3aed',
          fonte: 'Inter',
          tamanhoFonte: 24,
        });
      }
    }
  }, [open, isEditMode, paginaToEdit, form]);

  const onSubmit = async (values: FormValues) => {
    try {
      if (isEditMode && paginaToEdit) {
        await updatePaginaEvento(paginaToEdit.id, {
          titulo: values.titulo,
          corPrimaria: values.corPrimaria,
          fonte: values.fonte,
          tamanhoFonte: values.tamanhoFonte,
        });
        toast.success('Página atualizada com sucesso!');
      } else {
        await createPaginaEvento({
          titulo: values.titulo,
          corPrimaria: values.corPrimaria,
          fonte: values.fonte,
          tamanhoFonte: values.tamanhoFonte,
        });
        toast.success('Nova página criada com sucesso!');
      }
      onSuccess();
    } catch (err) {
      toast.error(`Falha ao ${isEditMode ? 'atualizar' : 'criar'} a página.`);
    }
  };

  // Componente de Preview Mobile
  const PreviewMobile = () => (
    <div className="flex justify-center">
      <div className="w-[280px] h-[500px] border-8 border-gray-800 rounded-[32px] overflow-hidden bg-white shadow-2xl">
        <div className="h-full overflow-y-auto">
          {/* Hero Section com Imagem de Fundo */}
          <div className="relative h-[150px]">
            {paginaToEdit?.urlImagem ? (
              <>
                <img
                  src={paginaToEdit.urlImagem}
                  alt="Imagem do evento"
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-black/50" />
              </>
            ) : (
              <div className="absolute inset-0 bg-gradient-to-r from-blue-600 to-purple-600" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
            <div className="absolute bottom-0 left-0 right-0 p-4">
              {isEditingTitle ? (
                <input
                  type="text"
                  value={watchedValues.titulo || ''}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  onBlur={() => setIsEditingTitle(false)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') setIsEditingTitle(false);
                  }}
                  autoFocus
                  className="w-full font-bold bg-transparent border-b-2 border-white/50 focus:border-white outline-none placeholder-white/50"
                  style={{
                    fontFamily: watchedValues.fonte || 'Inter',
                    fontSize: `${Math.min((watchedValues.tamanhoFonte || 24) * 0.6, 28)}px`,
                    color: watchedValues.corPrimaria || '#7c3aed',
                  }}
                  placeholder="Título do Evento"
                />
              ) : (
                <h1
                  className="font-bold drop-shadow-lg leading-tight cursor-pointer hover:opacity-80 transition-opacity"
                  onClick={() => setIsEditingTitle(true)}
                  style={{
                    fontFamily: watchedValues.fonte || 'Inter',
                    fontSize: `${Math.min((watchedValues.tamanhoFonte || 24) * 0.6, 28)}px`,
                    color: watchedValues.corPrimaria || '#7c3aed',
                  }}
                  title="Clique para editar"
                >
                  {watchedValues.titulo || 'Título do Evento'}
                  <span className="ml-2 text-xs opacity-50">✎</span>
                </h1>
              )}
            </div>
          </div>
          {/* Conteúdo */}
          <div className="p-4 space-y-4">
            <div className="flex items-center space-x-2">
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs"
                style={{ backgroundColor: watchedValues.corPrimaria || '#7c3aed' }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              </div>
              <span className="text-xs text-gray-600">Cliente: Nome do Cliente</span>
            </div>
            {/* Card exemplo */}
            <div className="border rounded-lg p-3 shadow-sm">
              <h3 className="text-sm font-semibold mb-2">Onde Você Está?</h3>
              <button
                className="w-full py-2 rounded-md text-white text-xs"
                style={{ backgroundColor: watchedValues.corPrimaria || '#7c3aed' }}
              >
                Informar Minha Localização
              </button>
            </div>
            {/* Cards grid */}
            <div className="grid grid-cols-3 gap-2">
              {['Cardápio', 'Meus Pedidos', 'Eventos'].map((item) => (
                <div key={item} className="border rounded-lg p-2 text-center">
                  <div className="text-gray-400 mb-1">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mx-auto">
                      <rect x="3" y="3" width="18" height="18" rx="2" />
                    </svg>
                  </div>
                  <span className="text-[10px] text-gray-600">{item}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  // Componente de Preview Web
  const PreviewWeb = () => (
    <div className="w-full h-[400px] border rounded-lg overflow-hidden bg-white shadow-lg">
      <div className="h-full overflow-y-auto">
        {/* Hero Section Web com Imagem de Fundo */}
        <div className="relative h-[200px]">
          {paginaToEdit?.urlImagem ? (
            <>
              <img
                src={paginaToEdit.urlImagem}
                alt="Imagem do evento"
                className="absolute inset-0 w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-black/50" />
            </>
          ) : (
            <div className="absolute inset-0 bg-gradient-to-r from-blue-600 to-purple-600" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
          <div className="absolute bottom-0 left-0 right-0 p-6">
            {isEditingTitle ? (
              <input
                type="text"
                value={watchedValues.titulo || ''}
                onChange={(e) => handleTitleChange(e.target.value)}
                onBlur={() => setIsEditingTitle(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') setIsEditingTitle(false);
                }}
                autoFocus
                className="w-full font-bold bg-transparent border-b-2 border-white/50 focus:border-white outline-none placeholder-white/50 drop-shadow-lg"
                style={{
                  fontFamily: watchedValues.fonte || 'Inter',
                  fontSize: `${watchedValues.tamanhoFonte || 24}px`,
                  color: watchedValues.corPrimaria || '#7c3aed',
                }}
                placeholder="Título do Evento"
              />
            ) : (
              <h1
                className="font-bold drop-shadow-lg cursor-pointer hover:opacity-80 transition-opacity"
                onClick={() => setIsEditingTitle(true)}
                style={{
                  fontFamily: watchedValues.fonte || 'Inter',
                  fontSize: `${watchedValues.tamanhoFonte || 24}px`,
                  color: watchedValues.corPrimaria || '#7c3aed',
                }}
                title="Clique para editar"
              >
                {watchedValues.titulo || 'Título do Evento'}
                <span className="ml-2 text-sm opacity-50">✎</span>
              </h1>
            )}
            <p className="text-white/80 mt-2 text-sm">Para começar, por favor, preencha os seus dados abaixo.</p>
          </div>
        </div>
        {/* Formulário exemplo */}
        <div className="container max-w-md mx-auto px-4 -mt-8 relative z-10">
          <div className="bg-white rounded-lg shadow-xl border-2 p-6">
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">Nome Completo</label>
                <input type="text" className="w-full px-3 py-2 border rounded-md" placeholder="Seu nome" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">CPF</label>
                <input type="text" className="w-full px-3 py-2 border rounded-md" placeholder="000.000.000-00" />
              </div>
              <button
                className="w-full py-2 rounded-md text-white"
                style={{ backgroundColor: watchedValues.corPrimaria || '#7c3aed' }}
              >
                Criar Acesso e Entrar
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-help-id="paginas-evento-modal-criar" className="sm:max-w-[900px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEditMode ? 'Editar Página de Boas-Vindas' : 'Adicionar Nova Página'}</DialogTitle>
          <DialogDescription>
            {isEditMode ? 'Personalize a aparência da sua página.' : 'Crie uma nova página de boas-vindas personalizada.'}
          </DialogDescription>
        </DialogHeader>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList data-help-id="paginas-evento-modal-tabs" className="grid w-full grid-cols-2">
            <TabsTrigger value="editar" className="flex items-center gap-2">
              <Palette className="h-4 w-4" />
              Editar
            </TabsTrigger>
            <TabsTrigger value="preview" className="flex items-center gap-2">
              <Eye className="h-4 w-4" />
              Preview
            </TabsTrigger>
          </TabsList>

          <TabsContent value="editar" className="space-y-4">
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 py-4">
                {/* Seção: Título */}
                <div data-help-id="paginas-evento-titulo" className="space-y-4">
                  <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                    <Type className="h-4 w-4" />
                    Informações Básicas
                  </h3>
                  <FormField
                    control={form.control}
                    name="titulo"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Título da Página</FormLabel>
                        <FormControl>
                          <Input placeholder="Ex: Festa da Cerveja Artesanal" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                {/* Seção: Tema */}
                <div data-help-id="paginas-evento-personalizacao" className="space-y-4 border-t pt-4">
                  <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                    <Palette className="h-4 w-4" />
                    Personalização Visual
                  </h3>

                  {/* Seletor de Cor */}
                  <FormField
                    control={form.control}
                    name="corPrimaria"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Cor Primária</FormLabel>
                        <FormControl>
                          <div className="flex flex-wrap gap-2">
                            {CORES_PREDEFINIDAS.map((cor) => (
                              <button
                                key={cor}
                                type="button"
                                onClick={() => field.onChange(cor)}
                                className={`w-8 h-8 rounded-full border-2 transition-all ${
                                  field.value === cor ? 'border-black scale-110' : 'border-transparent hover:scale-105'
                                }`}
                                style={{ backgroundColor: cor }}
                                title={cor}
                              />
                            ))}
                            <div className="flex items-center gap-2 ml-2">
                              <input
                                type="color"
                                value={field.value || '#7c3aed'}
                                onChange={(e) => field.onChange(e.target.value)}
                                className="w-8 h-8 rounded cursor-pointer"
                              />
                              <Input
                                value={field.value || ''}
                                onChange={(e) => field.onChange(e.target.value)}
                                placeholder="#7c3aed"
                                className="w-24 text-xs"
                              />
                            </div>
                          </div>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* Seletor de Fonte */}
                  <FormField
                    control={form.control}
                    name="fonte"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="flex items-center gap-2">
                          <Type className="h-4 w-4" />
                          Fonte
                        </FormLabel>
                        <FormControl>
                          <select
                            value={field.value || 'Inter'}
                            onChange={(e) => field.onChange(e.target.value)}
                            className="w-full px-3 py-2 border rounded-md bg-white"
                            style={{ fontFamily: field.value || 'Inter' }}
                          >
                            {FONTES_DISPONIVEIS.map((fonte) => (
                              <option key={fonte.value} value={fonte.value} style={{ fontFamily: fonte.value }}>
                                {fonte.label}
                              </option>
                            ))}
                          </select>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* Seletor de Tamanho */}
                  <FormField
                    control={form.control}
                    name="tamanhoFonte"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="flex items-center gap-2">
                          <Ruler className="h-4 w-4" />
                          Tamanho da Fonte do Título ({field.value || 24}px)
                        </FormLabel>
                        <FormControl>
                          <input
                            type="range"
                            min={12}
                            max={72}
                            value={field.value || 24}
                            onChange={(e) => field.onChange(parseInt(e.target.value))}
                            className="w-full"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                    Cancelar
                  </Button>
                  <Button data-help-id="paginas-evento-criar-confirmar" type="submit" disabled={form.formState.isSubmitting}>
                    {form.formState.isSubmitting ? 'Salvando...' : (isEditMode ? 'Salvar Alterações' : 'Criar Página')}
                  </Button>
                </DialogFooter>
              </form>
            </Form>
          </TabsContent>

          <TabsContent value="preview" className="space-y-4">
            <Tabs defaultValue="mobile" className="w-full">
              <TabsList className="grid w-full grid-cols-2 mb-4">
                <TabsTrigger value="mobile" className="flex items-center gap-2">
                  <Smartphone className="h-4 w-4" />
                  Mobile
                </TabsTrigger>
                <TabsTrigger value="web" className="flex items-center gap-2">
                  <Monitor className="h-4 w-4" />
                  Web
                </TabsTrigger>
              </TabsList>

              <TabsContent value="mobile">
                <PreviewMobile />
              </TabsContent>

              <TabsContent value="web">
                <PreviewWeb />
              </TabsContent>
            </Tabs>

            <div className="flex justify-center gap-2 pt-4">
              <Button type="button" variant="outline" onClick={() => setActiveTab('editar')}>
                Voltar para Editar
              </Button>
              <Button
                type="button"
                onClick={() => form.handleSubmit(onSubmit)()}
                disabled={form.formState.isSubmitting}
              >
                {form.formState.isSubmitting ? 'Salvando...' : (isEditMode ? 'Salvar Alterações' : 'Criar Página')}
              </Button>
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
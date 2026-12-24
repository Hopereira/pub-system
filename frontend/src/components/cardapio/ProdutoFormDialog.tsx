'use client';

import React, { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Terminal } from 'lucide-react';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
import { Produto } from '@/types/produto';
import { createProduto, updateProduto } from '@/services/produtoService';
import { AmbienteData } from '@/services/ambienteService';

interface ProdutoFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  produtoToEdit?: Produto | null;
  ambientesDePreparo: AmbienteData[];
}

const MAX_PRODUCT_IMAGE_MB = 5;
const MAX_PRODUCT_IMAGE_BYTES = MAX_PRODUCT_IMAGE_MB * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const formSchema = z.object({
  nome: z.string().min(2, { message: "O nome é obrigatório." }),
  descricao: z.string().optional(),
  categoria: z.string().min(2, { message: "A categoria é obrigatória." }),
  preco: z.coerce.number().positive({ message: "O preço deve ser um número positivo." }),
  ambienteId: z.string({ message: "Por favor, selecione um ambiente." }).uuid({ message: "Seleção de ambiente inválida."}),
});

type FormValues = z.infer<typeof formSchema>;

export default function ProdutoFormDialog({ open, onOpenChange, onSuccess, produtoToEdit, ambientesDePreparo }: ProdutoFormDialogProps) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [imagemFile, setImagemFile] = useState<File | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const isEditMode = !!produtoToEdit;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema) as any,
    // --- CORREÇÃO APLICADA AQUI ---
    // Garantimos que o valor padrão NUNCA é uma string vazia se houver ambientes.
    defaultValues: {
      nome: '',
      descricao: '',
      preco: 0,
      categoria: '',
      ambienteId: ambientesDePreparo[0]?.id || undefined, // Usa o primeiro ambiente como padrão
    },
  });
  const { getValues, reset, setValue } = form;

  useEffect(() => {
    if (open) {
      setError(null);
      setImagemFile(null);
      setImageError(null);
      // Reseta o formulário com os valores corretos ao abrir
      if (isEditMode && produtoToEdit) {
        reset({
            nome: produtoToEdit.nome,
            descricao: produtoToEdit.descricao || '',
            preco: produtoToEdit.preco,
            categoria: produtoToEdit.categoria,
            ambienteId: produtoToEdit.ambiente?.id,
        });
      } else {
        reset({
            nome: '',
            descricao: '',
            preco: 0,
            categoria: '',
            ambienteId: '',
        });
      }
    }
  }, [open, isEditMode, produtoToEdit, reset]);

  useEffect(() => {
    if (!open || isEditMode || ambientesDePreparo.length === 0 || getValues('ambienteId')) return;
    setValue('ambienteId', ambientesDePreparo[0].id, { shouldDirty: false, shouldValidate: false });
  }, [open, isEditMode, ambientesDePreparo, getValues, setValue]);

  const onSubmit = async (values: FormValues) => {
    if (imageError) return;
    setError(null);
    try {
      const formData = new FormData();
      
      formData.append('nome', values.nome);
      formData.append('descricao', values.descricao || '');
      formData.append('categoria', values.categoria);
      formData.append('preco', String(values.preco).replace(',', '.'));
      formData.append('ambienteId', values.ambienteId);
      
      if (imagemFile) {
        formData.append('imagemFile', imagemFile);
      }

      if (isEditMode && produtoToEdit) {
        await updateProduto(produtoToEdit.id, formData);
        toast.success('Produto atualizado com sucesso!');
      } else {
        await createProduto(formData);
        toast.success('Produto criado com sucesso!');
      }
      onSuccess();
    } catch (err: any) {
      const isPlanLimit = err.response?.data?.error === 'PLAN_LIMIT_REACHED';
      const apiErrorMessages = err.response?.data?.message;
      if (isPlanLimit && apiErrorMessages) {
        onOpenChange(false);
        toast.error(apiErrorMessages, {
          duration: 8000,
          action: { label: 'Ver planos', onClick: () => router.push('/dashboard/configuracoes/plano') },
        });
        return;
      }
      const httpStatus = err.response?.status;
      if (httpStatus === 413) {
        setError(`A imagem é muito grande. Envie uma imagem de até ${MAX_PRODUCT_IMAGE_MB} MB.`);
        return;
      }
      const displayError = Array.isArray(apiErrorMessages) 
        ? apiErrorMessages.join('. ') 
        : apiErrorMessages || `Não foi possível salvar o produto agora. Confira os dados e tente novamente.`;
      setError(displayError);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>{isEditMode ? 'Editar Produto' : 'Adicionar Novo Produto'}</DialogTitle>
          <DialogDescription>{isEditMode ? 'Altere os dados do item do cardápio.' : 'Preencha os dados para adicioná-lo ao cardápio.'}</DialogDescription>
        </DialogHeader>
        <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 py-2">
                {error && ( <Alert variant="destructive"><Terminal className="h-4 w-4" /><AlertTitle>Erro na Submissão</AlertTitle><AlertDescription>{error}</AlertDescription></Alert> )}
                <FormField control={form.control} name="nome" render={({ field }) => ( <FormItem><FormLabel>Nome do Produto</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem> )}/>
                <FormField control={form.control} name="descricao" render={({ field }) => ( <FormItem><FormLabel>Descrição</FormLabel><FormControl><Textarea className="resize-none" {...field} /></FormControl><FormMessage /></FormItem> )}/>
                <FormItem>
                  <FormLabel>Imagem do Produto</FormLabel>
                  <FormControl>
                    <Input 
                      type="file"
                      accept="image/png, image/jpeg, image/jpg, image/webp"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) { setImagemFile(null); setImageError(null); return; }
                        if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
                          setImageError('Este tipo de imagem não é permitido. Use JPG, PNG ou WEBP.');
                          setImagemFile(null);
                          e.target.value = '';
                          return;
                        }
                        if (file.size > MAX_PRODUCT_IMAGE_BYTES) {
                          setImageError(`A imagem é muito grande. Envie uma imagem de até ${MAX_PRODUCT_IMAGE_MB} MB.`);
                          setImagemFile(null);
                          e.target.value = '';
                          return;
                        }
                        setImageError(null);
                        setImagemFile(file);
                      }}
                    />
                  </FormControl>
                  {imageError && <p className="text-sm font-medium text-destructive">{imageError}</p>}
                </FormItem>
                <FormField control={form.control} name="categoria" render={({ field }) => ( <FormItem><FormLabel>Categoria</FormLabel><FormControl><Input placeholder="Ex: Bebidas, Petiscos" {...field} /></FormControl><FormMessage /></FormItem> )}/>
                <FormField control={form.control} name="preco" render={({ field }) => ( <FormItem><FormLabel>Preço (R$)</FormLabel><FormControl><Input type="text" {...field} /></FormControl><FormMessage /></FormItem> )}/>
                  <FormField control={form.control} name="ambienteId" render={({ field }) => ( <FormItem><FormLabel>Ambiente de Preparo</FormLabel><Select onValueChange={field.onChange} value={field.value ?? ''}><FormControl><SelectTrigger><SelectValue placeholder="Selecione um ambiente" /></SelectTrigger></FormControl><SelectContent>{ambientesDePreparo.map(ambiente => <SelectItem key={ambiente.id} value={ambiente.id}>{ambiente.nome}</SelectItem>)}</SelectContent></Select><FormMessage /></FormItem> )}/>
                <DialogFooter>
                    <Button type="submit" disabled={form.formState.isSubmitting}>{form.formState.isSubmitting ? 'Salvando...' : 'Salvar'}</Button>
                </DialogFooter>
            </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

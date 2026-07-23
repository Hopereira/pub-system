'use client';

import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { toast } from 'sonner';
import { Empresa } from '@/types/empresa';
import { getEmpresa, createEmpresa, updateEmpresa } from '@/services/empresaService';
import { Loader2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { HowToUseButton } from '@/components/help/HowToUseButton';
import { isValidCnpj, isValidPhoneBR, formatCnpj, formatPhoneBR, onlyDigits, PII_MESSAGES } from '@/lib/pii';
import { RoleGuard } from '@/components/guards/RoleGuard';

// ✅ CORREÇÃO: Schema de validação agora inclui TODOS os seus campos.
const formSchema = z.object({
  nomeFantasia: z.string().min(2, 'O nome fantasia é obrigatório.'),
  razaoSocial: z.string().min(2, 'A razão social é obrigatória.'),
  cnpj: z.string()
    .min(1, 'Informe o CNPJ para continuar.')
    .refine((v) => isValidCnpj(v), PII_MESSAGES.cnpj.invalid),
  endereco: z.string().min(5, 'O endereço é obrigatório.'),
  telefone: z.string()
    .min(1, 'Informe um celular com DDD para contato.')
    .refine((v) => isValidPhoneBR(v), PII_MESSAGES.phone.invalid),
});

type FormValues = z.infer<typeof formSchema>;

export default function EmpresaPage() {
  return (
    <RoleGuard allowedRoles={['ADMIN']}>
      <EmpresaPageContent />
    </RoleGuard>
  );
}

function EmpresaPageContent() {
  const [empresa, setEmpresa] = useState<Empresa | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      nomeFantasia: '',
      razaoSocial: '',
      cnpj: '',
      endereco: '',
      telefone: '',
    },
  });

  useEffect(() => {
    async function carregarDados() {
      setIsLoading(true);
      try {
        const dadosEmpresa = await getEmpresa();
        if (dadosEmpresa) {
          setEmpresa(dadosEmpresa);
          form.reset({
            ...dadosEmpresa,
            cnpj: dadosEmpresa.cnpj ? formatCnpj(dadosEmpresa.cnpj) : '',
            endereco: dadosEmpresa.endereco ?? '',
            telefone: dadosEmpresa.telefone ? formatPhoneBR(dadosEmpresa.telefone) : '',
          });
        }
      } catch (error) {
        console.info("Nenhuma empresa encontrada para carregar. O formulário está em modo de criação.");
      } finally {
        setIsLoading(false);
      }
    }
    carregarDados();
  }, [form]);

  const handleSubmit = async (values: FormValues) => {
    try {
      const payload = {
        ...values,
        cnpj: onlyDigits(values.cnpj),
        telefone: onlyDigits(values.telefone),
      };
      if (empresa) {
        const empresaAtualizada = await updateEmpresa(empresa.id, payload);
        setEmpresa(empresaAtualizada);
        toast.success("Dados da empresa atualizados com sucesso.");
      } else {
        const novaEmpresa = await createEmpresa(payload);
        setEmpresa(novaEmpresa);
        toast.success("Empresa cadastrada com sucesso.");
      }
    } catch (error) {
      toast.error("Não foi possível salvar agora. Confira os dados e tente novamente.");
    }
  };

  if (isLoading) {
    return (
      <div className="flex justify-center items-center p-6">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  return (
    <Card data-help-id="admin-empresa-form" className="max-w-3xl mx-auto">
      <CardHeader>
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <CardTitle>{empresa ? 'Configurações da Empresa' : 'Bem-vindo ao Pub System!'}</CardTitle>
            <CardDescription className="mt-1">
              {empresa 
                ? 'Atualize as informações principais do seu estabelecimento.' 
                : 'Cadastre as informações do seu estabelecimento para começar.'}
            </CardDescription>
          </div>
          <HowToUseButton />
        </div>
      </CardHeader>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(handleSubmit)}>
          <CardContent className="space-y-6">
            <FormField control={form.control} name="nomeFantasia" render={({ field }) => (
              <FormItem>
                <FormLabel>Nome Fantasia</FormLabel>
                <FormControl><Input placeholder="Nome do seu Pub" {...field} /></FormControl>
                <FormMessage />
              </FormItem>
            )}/>
            
            {/* ✅ CORREÇÃO: Campo Razão Social adicionado */}
            <FormField control={form.control} name="razaoSocial" render={({ field }) => (
              <FormItem>
                <FormLabel>Razão Social</FormLabel>
                <FormControl><Input placeholder="Sua Empresa Ltda." {...field} /></FormControl>
                <FormMessage />
              </FormItem>
            )}/>

            <FormField control={form.control} name="cnpj" render={({ field }) => (
              <FormItem data-help-id="admin-empresa-cnpj">
                <FormLabel>CNPJ</FormLabel>
                <FormControl>
                  <Input
                    placeholder="00.000.000/0000-00"
                    {...field}
                    disabled={!!empresa?.cnpj}
                    onChange={(e) => field.onChange(formatCnpj(e.target.value))}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}/>
            
            {/* ✅ CORREÇÃO: Campo Endereço adicionado */}
            <FormField control={form.control} name="endereco" render={({ field }) => (
              <FormItem>
                <FormLabel>Endereço</FormLabel>
                <FormControl><Input placeholder="Rua, Número, Bairro, Cidade - Estado" {...field} /></FormControl>
                <FormMessage />
              </FormItem>
            )}/>

            {/* ✅ CORREÇÃO: Campo Telefone adicionado */}
            <FormField control={form.control} name="telefone" render={({ field }) => (
              <FormItem>
                <FormLabel>Telefone</FormLabel>
                <FormControl>
                  <Input
                    placeholder="(XX) XXXXX-XXXX"
                    {...field}
                    onChange={(e) => field.onChange(formatPhoneBR(e.target.value))}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}/>
          </CardContent>
          <CardFooter className="border-t px-6 py-4">
            <Button data-help-id="admin-empresa-save" type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {empresa ? 'Salvar Alterações' : 'Cadastrar Empresa'}
            </Button>
          </CardFooter>
        </form>
      </Form>
    </Card>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ShoppingBag, Users, CreditCard, TrendingUp, AlertCircle } from 'lucide-react';

export default function TenantDashboardPage() {
  const params = useParams();
  const slug = params.slug as string;
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setReady(true);
  }, [slug]);

  if (!ready) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-amber-600"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-800">Dashboard</h1>
        <p className="text-gray-500">Visão geral do seu estabelecimento</p>
      </div>

      {/* Métricas em tempo real — integrações futuras */}
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-5 flex items-start gap-3">
        <AlertCircle className="h-5 w-5 text-amber-600 mt-0.5 shrink-0" />
        <div>
          <p className="font-medium text-amber-800">Métricas operacionais em desenvolvimento</p>
          <p className="text-sm text-amber-700 mt-1">
            Pedidos, mesas, comandas e faturamento em tempo real estarão disponíveis em breve.
            Use as Ações Rápidas abaixo para acessar cada módulo diretamente.
          </p>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="bg-white rounded-xl p-6 border shadow-sm">
        <h2 className="text-lg font-semibold text-gray-800 mb-4">Ações Rápidas</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <Link href={`/t/${slug}/pedidos`} className="flex flex-col items-center gap-2 p-4 rounded-lg bg-blue-50 hover:bg-blue-100 transition">
            <ShoppingBag className="h-8 w-8 text-blue-500" />
            <span className="text-sm font-medium text-gray-700">Ver Pedidos</span>
          </Link>
          <Link href={`/t/${slug}/mesas`} className="flex flex-col items-center gap-2 p-4 rounded-lg bg-green-50 hover:bg-green-100 transition">
            <Users className="h-8 w-8 text-green-500" />
            <span className="text-sm font-medium text-gray-700">Ver Mesas</span>
          </Link>
          <Link href={`/t/${slug}/caixa/comandas`} className="flex flex-col items-center gap-2 p-4 rounded-lg bg-purple-50 hover:bg-purple-100 transition">
            <CreditCard className="h-8 w-8 text-purple-500" />
            <span className="text-sm font-medium text-gray-700">Comandas</span>
          </Link>
          <Link href={`/t/${slug}/relatorios`} className="flex flex-col items-center gap-2 p-4 rounded-lg bg-amber-50 hover:bg-amber-100 transition">
            <TrendingUp className="h-8 w-8 text-amber-500" />
            <span className="text-sm font-medium text-gray-700">Relatórios</span>
          </Link>
        </div>
      </div>

      {/* Info Alert */}
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
        <AlertCircle className="h-5 w-5 text-amber-600 mt-0.5" />
        <div>
          <p className="font-medium text-amber-800">Bem-vindo ao Pub System!</p>
          <p className="text-sm text-amber-700">
            Use o menu lateral para navegar entre as funcionalidades.
            Configure seus ambientes, mesas e cardápio para começar.
          </p>
        </div>
      </div>
    </div>
  );
}

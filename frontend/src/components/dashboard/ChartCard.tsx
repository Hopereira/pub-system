'use client';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import { Lock } from 'lucide-react';

const planLabels: Record<string, string> = {
  BASIC: 'Basic',
  PRO: 'Pro',
  ENTERPRISE: 'Enterprise',
};

interface LockedChartCardProps {
  title: string;
  description?: string;
  requiredPlan: 'BASIC' | 'PRO' | 'ENTERPRISE';
  className?: string;
}

export function LockedChartCard({ title, description, requiredPlan, className }: LockedChartCardProps) {
  return (
    <Link href="/meu-plano" className="block group relative">
      <Card className={cn('border-2 border-gray-200 opacity-50 select-none', className)}>
        <CardHeader>
          <CardTitle className="text-lg text-gray-400">{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        <CardContent className="h-24 flex items-center justify-center">
          <div className="space-y-2 w-full px-2">
            {[80, 60, 45, 30, 20].map((w, i) => (
              <div key={i} className="h-2 bg-gray-200 rounded-full" style={{ width: `${w}%` }} />
            ))}
          </div>
        </CardContent>
      </Card>
      <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none">
        <div className="bg-gray-900 text-white text-xs rounded-lg px-3 py-2 shadow-xl max-w-[200px] text-center z-10">
          <Lock className="h-4 w-4 mx-auto mb-1 text-yellow-400" />
          <p className="font-semibold">Plano {planLabels[requiredPlan]} necessário</p>
          <p className="text-gray-300 mt-0.5">Clique para fazer upgrade</p>
        </div>
      </div>
    </Link>
  );
}

interface ChartCardProps {
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
}

export function ChartCard({ title, description, children, className }: ChartCardProps) {
  return (
    <Card className={cn('border-2', className)}>
      <CardHeader>
        <CardTitle className="text-lg">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="pl-2">
        {children}
      </CardContent>
    </Card>
  );
}

interface MiniChartData {
  label: string;
  value: number;
  color?: string;
}

interface MiniBarChartProps {
  data: MiniChartData[];
  maxValue?: number;
}

export function MiniBarChart({ data, maxValue }: MiniBarChartProps) {
  const max = maxValue || Math.max(...data.map((d) => d.value));

  return (
    <div className="space-y-3">
      {data.map((item, index) => {
        const percentage = (item.value / max) * 100;
        const barColor = item.color || 'bg-primary';

        return (
          <div key={index} className="space-y-1">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium truncate">{item.label}</span>
              <span className="text-muted-foreground ml-2">{item.value}</span>
            </div>
            <div className="h-2 bg-gray-200 dark:bg-gray-800 rounded-full overflow-hidden">
              <div
                className={cn('h-full rounded-full transition-all duration-500', barColor)}
                style={{ width: `${percentage}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

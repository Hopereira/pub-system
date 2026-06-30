'use client';

import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '../ui/button';
import { Pedido } from '@/types/pedido';
import { PedidoStatus } from '@/types/pedido-status.enum';
import { Separator } from '../ui/separator';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogClose } from '../ui/dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';

interface PedidoCardProps {
  pedido: Pedido;
  onUpdateStatus: (itemPedidoId: string, novoStatus: PedidoStatus) => void;
  onCancel: (itemPedidoId: string, motivo: string) => void;
  filtroStatus: PedidoStatus;
  onClienteRetirou?: (itemPedidoId: string) => Promise<void>;
}

export function PedidoCard({ pedido, onUpdateStatus, onCancel, filtroStatus, onClienteRetirou }: PedidoCardProps) {
  const [motivo, setMotivo] = useState('');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [currentItemId, setCurrentItemId] = useState<string | null>(null);
  const [clienteRetirandoId, setClienteRetirandoId] = useState<string | null>(null);

  const handleConfirmarCancelamento = () => {
    if (currentItemId && motivo.trim().length >= 5) {
      onCancel(currentItemId, motivo);
      setIsDialogOpen(false);
      setMotivo('');
      setCurrentItemId(null);
    } else {
      alert('O motivo deve ter pelo menos 5 caracteres.');
    }
  };
  
  const handleOpenCancelDialog = (itemId: string) => {
    setCurrentItemId(itemId);
    setIsDialogOpen(true);
  };

  const handleClienteRetirouClick = async (itemId: string) => {
    if (!onClienteRetirou || clienteRetirandoId) return;
    setClienteRetirandoId(itemId);
    try {
      await onClienteRetirou(itemId);
    } finally {
      setClienteRetirandoId(null);
    }
  };

  const itensFiltrados = pedido.itens.filter(item => item.status === filtroStatus);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Mesa {pedido.comanda?.mesa?.numero || 'Balcão'}</CardTitle>
        <p className="text-xs text-muted-foreground truncate">Pedido ID: {pedido.id}</p>
      </CardHeader>
      <CardContent className="space-y-3">
        {itensFiltrados.map((item) => {
          const podeCancelar = item.status !== PedidoStatus.DEIXADO_NO_AMBIENTE;

          return (
            <div key={item.id}>
              <div className="flex justify-between items-center text-sm">
                <span className="font-semibold">{item.quantidade}x</span>
                <span>{item.produto.nome}</span>
              </div>
              {item.observacao && <p className="text-xs text-gray-500 italic ml-4">Obs: {item.observacao}</p>}
              
              <div className="flex justify-end space-x-2 mt-2">
                {item.status === PedidoStatus.FEITO && (
                  <Button variant="outline" size="sm" onClick={() => onUpdateStatus(item.id, PedidoStatus.EM_PREPARO)}>Em Preparo</Button>
                )}
                {item.status === PedidoStatus.EM_PREPARO && (
                  <Button size="sm" onClick={() => onUpdateStatus(item.id, PedidoStatus.PRONTO)}>Pronto</Button>
                )}
                {item.status === PedidoStatus.QUASE_PRONTO && (
                  <Button size="sm" className="bg-orange-600 hover:bg-orange-700" onClick={() => onUpdateStatus(item.id, PedidoStatus.PRONTO)}>✅ Finalizar</Button>
                )}
                {item.status === PedidoStatus.PRONTO && (
                  <>
                    <span className="text-xs text-emerald-700 font-medium">Disponível para retirada</span>
                    {onClienteRetirou && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-emerald-600 text-emerald-700 hover:bg-emerald-50"
                        disabled={clienteRetirandoId === item.id}
                        onClick={() => handleClienteRetirouClick(item.id)}
                      >
                        {clienteRetirandoId === item.id ? 'Registrando...' : 'Cliente retirou'}
                      </Button>
                    )}
                  </>
                )}
                {item.status === PedidoStatus.RETIRADO && (
                  <span className="text-xs text-blue-700 font-medium">
                    A caminho com {item.retiradoPorGarcom?.nome || 'garçom responsável'}
                  </span>
                )}
                {item.status === PedidoStatus.DEIXADO_NO_AMBIENTE && (
                  <>
                    <span className="text-xs text-orange-700 font-medium">Aguardando retirada pelo cliente</span>
                    {onClienteRetirou && (
                      <Button
                        size="sm"
                        className="bg-orange-600 hover:bg-orange-700 text-white"
                        disabled={clienteRetirandoId === item.id}
                        onClick={() => handleClienteRetirouClick(item.id)}
                      >
                        {clienteRetirandoId === item.id ? 'Registrando...' : 'Cliente retirou'}
                      </Button>
                    )}
                  </>
                )}
                {podeCancelar && (
                  <Button variant="destructive" size="sm" onClick={() => handleOpenCancelDialog(item.id)}>Cancelar</Button>
                )}
              </div>
              <Separator className="mt-3"/>
            </div>
          );
        })}

        {/* ================== INÍCIO DA CORREÇÃO ================== */}
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogContent>
            <DialogHeader><DialogTitle>Cancelar Item</DialogTitle></DialogHeader>
            <div className="grid gap-4 py-4">
              <Label htmlFor="motivo">Motivo do Cancelamento</Label>
              <Input id="motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex: Item em falta"/>
            </div>
            <DialogFooter>
              <DialogClose asChild><Button variant="outline">Voltar</Button></DialogClose>
              <Button variant="destructive" onClick={handleConfirmarCancelamento}>Confirmar</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
    // =================== FIM DA CORREÇÃO ====================
  );
}

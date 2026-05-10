// Caminho: frontend/src/components/funcionarios/FuncionariosTable.tsx

'use client';

import React from 'react';
import { Funcionario } from '@/types/funcionario';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Pencil, Trash2 } from 'lucide-react';

interface FuncionariosTableProps {
  funcionarios: Funcionario[];
  onEdit: (funcionario: Funcionario) => void;
  onDelete: (funcionario: Funcionario) => void;
  onViewDetails: (funcionario: Funcionario) => void;
}

export default function FuncionariosTable({ funcionarios, onEdit, onDelete, onViewDetails }: FuncionariosTableProps) {
  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Nome</TableHead>
            <TableHead>E-mail</TableHead>
            <TableHead>Cargo</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Ações</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {funcionarios.length === 0 ? (
            <TableRow>
              <TableCell colSpan={5} className="text-center text-muted-foreground">
                Nenhum funcionário encontrado.
              </TableCell>
            </TableRow>
          ) : (
            funcionarios.map((funcionario, index) => (
              <TableRow key={funcionario.id}>
                <TableCell 
                  className="font-medium text-primary cursor-pointer hover:underline"
                  onClick={() => onViewDetails(funcionario)}
                >
                  {funcionario.nome}
                </TableCell>
                <TableCell>{funcionario.email}</TableCell>
                <TableCell>
                  <Badge
                    variant="outline"
                    {...(index === 0 ? { 'data-help-id': 'admin-funcionarios-cargo' } : {})}
                  >
                    {funcionario.cargo}
                  </Badge>
                </TableCell>
                <TableCell>
                  <Badge 
                    variant={funcionario.status === 'ATIVO' ? 'default' : 'secondary'}
                    className={funcionario.status === 'ATIVO' ? 'bg-green-600 hover:bg-green-700' : ''}
                  >
                    {funcionario.status}
                  </Badge>
                </TableCell>
                <TableCell className="text-right">
                    <Button
                      variant="outline"
                      size="icon"
                      className="mr-2"
                      onClick={() => onEdit(funcionario)}
                      {...(index === 0 ? { 'data-help-id': 'admin-funcionarios-edit' } : {})}
                    >
                        <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="destructive"
                      size="icon"
                      onClick={() => onDelete(funcionario)}
                      {...(index === 0 ? { 'data-help-id': 'admin-funcionarios-delete' } : {})}
                    >
                        <Trash2 className="h-4 w-4" />
                    </Button>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
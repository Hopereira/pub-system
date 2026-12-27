import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ProdutoFormDialog from './ProdutoFormDialog';
import { createProduto, updateProduto } from '@/services/produtoService';
import { toast } from 'sonner';

jest.mock('@/services/produtoService', () => ({
  createProduto: jest.fn(),
  updateProduto: jest.fn(),
}));

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('sonner', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

const preparationEnvironment = {
  id: '550e8400-e29b-41d4-a716-446655440020',
  nome: 'Cozinha sintética',
  tipo: 'PREPARO' as const,
  isPontoDeRetirada: false,
  productCount: 0,
  tableCount: 0,
};

describe('ProdutoFormDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (createProduto as jest.Mock).mockResolvedValue({});
  });

  it('preserves entered values when preparation environments load during creation', async () => {
    const onSuccess = jest.fn();
    const props = {
      open: true,
      onOpenChange: jest.fn(),
      onSuccess,
      produtoToEdit: null,
    };
    const { rerender } = render(
      <ProdutoFormDialog {...props} ambientesDePreparo={[]} />,
    );

    fireEvent.change(screen.getByLabelText('Nome do Produto'), {
      target: { value: 'Produto sintético' },
    });
    fireEvent.change(screen.getByLabelText('Descrição'), {
      target: { value: 'Fixture de teste' },
    });
    fireEvent.change(screen.getByLabelText('Categoria'), {
      target: { value: 'Teste' },
    });
    fireEvent.change(screen.getByLabelText('Preço (R$)'), {
      target: { value: '12.50' },
    });

    rerender(
      <ProdutoFormDialog
        {...props}
        ambientesDePreparo={[preparationEnvironment]}
      />,
    );

    expect(screen.getByLabelText('Nome do Produto')).toHaveValue('Produto sintético');
    expect(screen.getByLabelText('Descrição')).toHaveValue('Fixture de teste');
    expect(screen.getByLabelText('Categoria')).toHaveValue('Teste');
    expect(screen.getByLabelText('Preço (R$)')).toHaveValue('12.50');
    expect(
      screen.getByRole('combobox', { name: 'Ambiente de Preparo' }),
    ).toHaveTextContent('Cozinha sintética');

    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(createProduto).toHaveBeenCalledTimes(1));
    const submittedForm = (createProduto as jest.Mock).mock.calls[0][0] as FormData;
    expect(submittedForm.get('nome')).toBe('Produto sintético');
    expect(submittedForm.get('descricao')).toBe('Fixture de teste');
    expect(submittedForm.get('categoria')).toBe('Teste');
    expect(submittedForm.get('preco')).toBe('12.5');
    expect(submittedForm.get('ambienteId')).toBe(preparationEnvironment.id);
    expect(updateProduto).not.toHaveBeenCalled();
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith('Produto criado com sucesso!');
  });
});

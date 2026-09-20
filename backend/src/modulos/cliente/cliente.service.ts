import {
  ConflictException,
  Injectable,
  NotFoundException,
  // ✅ Importar BadRequestException para o erro de validação (futuro)
  BadRequestException,
} from '@nestjs/common';
import { Brackets } from 'typeorm';
import { CreateClienteDto } from './dto/create-cliente.dto';
import { CreateClienteRapidoDto } from './dto/create-cliente-rapido.dto';
import { UpdateClienteDto } from './dto/update-cliente.dto';
import { PublicClienteIdentityDto } from './dto/public-cliente-identity.dto';
import { ClienteBuscaDto } from './dto/buscar-cliente.dto';
import { Cliente } from './entities/cliente.entity';
import { ClienteRepository } from './cliente.repository';
import { ComandaStatus } from '../comanda/entities/comanda.entity';

/**
 * ClienteService - Gerenciamento de clientes
 * 
 * #### DECISÃO DE DESIGN: CLIENTES SÃO GLOBAIS
 * 
 * Os clientes são identificados globalmente por CPF, não por tenant.
 * Isso significa que:
 * 
 * 1. **Um CPF = Um cliente** no sistema inteiro
 * 2. **Mesmo cliente em vários bares**: Se um cliente frequenta múltiplos
 *    bares do Pub System, ele usa o mesmo cadastro
 * 3. **Histórico unificado**: O cliente pode ver seu histórico de todos
 *    os estabelecimentos (futuro)
 * 4. **Privacidade**: Cada bar só vê os pedidos feitos no próprio bar
 *    (filtrado por tenant_id nas comandas/pedidos)
 * 
 * #### POR QUE ESSA DECISÃO?
 * 
 * - **UX simplificada**: Cliente não precisa se cadastrar em cada bar
 * - **Fidelização cross-bar**: Futuro programa de fidelidade unificado
 * - **Consistência de dados**: CPF é naturalmente único no Brasil
 * 
 * #### IMPLICAÇÕES TÉCNICAS:
 * 
 * - `findByCpf()` usa `findByCpfPublic()` (sem filtro de tenant)
 * - `create()` verifica CPF globalmente antes de criar
 * - O tenant_id do cliente é definido quando associado a uma comanda
 * 
 * @see ClienteRepository para métodos `*Public()` que ignoram tenant
 */
@Injectable()
export class ClienteService {
  constructor(
    private readonly clienteRepository: ClienteRepository,
  ) {}

  async create(createClienteDto: CreateClienteDto): Promise<PublicClienteIdentityDto> {
    // ==========================================================
    // ✅ VALIDAÇÃO DE CPF (Comentada para Futuro Desbloqueio)
    // ==========================================================
    /*
    if (!this.validarCpf(createClienteDto.cpf)) {
        throw new BadRequestException('O CPF fornecido não é válido.');
    }
    */
    // ==========================================================

    // Usar método público para verificar existência (sem exigir tenant)
    const clienteExistente = await this.clienteRepository.findByCpfPublic(createClienteDto.cpf);

    if (clienteExistente) {
      // Lança 409 Conflict se o cliente tentar se recadastrar
      throw new ConflictException(
        'Um cliente com este CPF já está cadastrado.',
      );
    }

    // Usar métodos públicos para criar cliente (sem exigir tenant)
    // O tenantId será definido quando o cliente for associado a uma comanda
    const cliente = this.clienteRepository.createPublic(createClienteDto);
    return this.toPublicClienteIdentity(await this.clienteRepository.savePublic(cliente));
  }

  // ✅ NOVO: Criar cliente rápido (campos mínimos) - Rota Pública
  async createRapido(dto: CreateClienteRapidoDto): Promise<PublicClienteIdentityDto> {
    // Se CPF foi fornecido, verifica se já existe (usando método público)
    if (dto.cpf) {
      const clienteExistente = await this.clienteRepository.findByCpfPublic(dto.cpf);

      if (clienteExistente) {
        // Retorna o cliente existente ao invés de erro
        return this.toPublicClienteIdentity(clienteExistente);
      }
    }

    // Gera CPF temporário se não fornecido (para permitir criação rápida)
    const cpfFinal = dto.cpf || this.gerarCpfTemporario();

    // Usar métodos públicos para criar cliente (sem exigir tenant)
    const cliente = this.clienteRepository.createPublic({
      nome: dto.nome,
      cpf: cpfFinal,
      celular: dto.telefone || null,
      email: null, // Opcional
    });

    return this.toPublicClienteIdentity(await this.clienteRepository.savePublic(cliente));
  }

  // Gera CPF temporário único
  private gerarCpfTemporario(): string {
    const timestamp = Date.now().toString();
    const random = Math.floor(Math.random() * 1000)
      .toString()
      .padStart(3, '0');
    return `999${timestamp.slice(-8)}`.slice(0, 11);
  }

  findAll(): Promise<Cliente[]> {
    return this.clienteRepository.find();
  }

  // Função para buscar o cliente pelo CPF (essencial para o fluxo de entrada pública)
  // Usa busca SEM filtro de tenant pois CPF é único globalmente
  async findByCpf(cpf: string): Promise<PublicClienteIdentityDto> {
    const cliente = await this.clienteRepository.findByCpfPublic(cpf);

    if (!cliente) {
      // ESSENCIAL: Lança 404 para que o frontend saiba que deve CRIAR o cliente.
      throw new NotFoundException(`Cliente com CPF "${cpf}" não encontrado.`);
    }

    return this.toPublicClienteIdentity(cliente);
  }

  private toPublicClienteIdentity(cliente: Cliente): PublicClienteIdentityDto {
    return {
      id: cliente.id,
      nome: cliente.nome,
      cpf: cliente.cpf,
    };
  }

  private toClienteBuscaDto(cliente: Cliente): ClienteBuscaDto {
    return {
      id: cliente.id,
      nome: cliente.nome,
      cpf: cliente.cpf,
      comandas: (cliente.comandas ?? []).map((comanda) => ({
        id: comanda.id,
        status: comanda.status,
        mesa: comanda.mesa ? { id: comanda.mesa.id, numero: comanda.mesa.numero, ambiente: comanda.mesa.ambiente ? { id: comanda.mesa.ambiente.id, nome: comanda.mesa.ambiente.nome } : undefined } : undefined,
        pontoEntrega: comanda.pontoEntrega ? { id: comanda.pontoEntrega.id, nome: comanda.pontoEntrega.nome } : undefined,
      })),
    };
  }

  // Busca flexível por nome ou CPF — filtrada por tenant
  async buscar(termo: string): Promise<ClienteBuscaDto[]> {
    const termoOriginal = (termo || '').trim();
    if (!termoOriginal) return [];

    const termoNormalizado = termoOriginal.replace(/[.\-\s()]/g, '');
    const termoNumerico = termoOriginal.replace(/\D/g, '');
    const tenantId = this.clienteRepository.getCurrentTenantId();
    const termoLike = `%${termoOriginal}%`;
    const termoNormalizadoLike = `%${termoNormalizado}%`;
    const termoNumericoLike = `%${termoNumerico}%`;

    const queryBuilder = this.clienteRepository
      .createQueryBuilder('cliente')
      .select([
        'cliente.id', 'cliente.nome', 'cliente.cpf',
        'comanda.id', 'comanda.status',
        'mesa.id', 'mesa.numero',
        'mesaAmbiente.id', 'mesaAmbiente.nome',
        'pontoEntrega.id', 'pontoEntrega.nome',
      ])
      .leftJoinAndSelect(
        'cliente.comandas',
        'comanda',
        'comanda.tenantId = :tenantId AND comanda.status = :statusAberta',
        { tenantId, statusAberta: ComandaStatus.ABERTA },
      )
      .leftJoinAndSelect('comanda.mesa', 'mesa')
      .leftJoinAndSelect('mesa.ambiente', 'mesaAmbiente')
      .leftJoinAndSelect('comanda.pontoEntrega', 'pontoEntrega')
      .where('(cliente.tenantId = :tenantId OR comanda.id IS NOT NULL)', { tenantId })
      .andWhere(
        new Brackets((qb) => {
          qb.where('LOWER(cliente.nome) LIKE LOWER(:termoLike)', { termoLike })
            .orWhere('LOWER(cliente.email) LIKE LOWER(:termoLike)', { termoLike })
            .orWhere('CAST(comanda.id AS text) ILIKE :termoNormalizadoLike', {
              termoNormalizadoLike,
            });

          if (termoNumerico) {
            qb.orWhere(
              "regexp_replace(COALESCE(cliente.cpf, ''), '[^0-9]', '', 'g') LIKE :termoNumericoLike",
              { termoNumericoLike },
            ).orWhere(
              "regexp_replace(COALESCE(cliente.celular, ''), '[^0-9]', '', 'g') LIKE :termoNumericoLike",
              { termoNumericoLike },
            );
          }
        }),
      )
      .orderBy('cliente.nome', 'ASC')
      .addOrderBy('comanda.dataAbertura', 'DESC')
      .limit(10);

    return (await queryBuilder.getMany()).map((cliente) => this.toClienteBuscaDto(cliente));
  }

  async findOne(id: string): Promise<Cliente> {
    const cliente = await this.clienteRepository.findOne({ where: { id } });
    if (!cliente) {
      throw new NotFoundException(`Cliente com ID "${id}" não encontrado.`);
    }
    return cliente;
  }

  async update(
    id: string,
    updateClienteDto: UpdateClienteDto,
  ): Promise<Cliente> {
    const cliente = await this.clienteRepository.preload({
      id,
      ...updateClienteDto,
    });
    if (!cliente) {
      throw new NotFoundException(`Cliente com ID "${id}" não encontrado.`);
    }
    return this.clienteRepository.save(cliente);
  }

  async remove(id: string): Promise<void> {
    const cliente = await this.findOne(id);
    await this.clienteRepository.remove(cliente);
  }

  // ✅ MÉTODO ADICIONADO: Função privada para validação de CPF
  /**
   * Valida se um número de CPF é logicamente válido.
   * Fonte: Algoritmo padrão de validação de CPF.
   */
  private validarCpf(cpf: string): boolean {
    cpf = cpf.replace(/[^\d]/g, ''); // Remove caracteres não numéricos

    if (cpf.length !== 11) return false;
    // Bloqueia CPFs com dígitos repetidos (ex: 111.111.111-11)
    if (/^(\d)\1{10}$/.test(cpf)) return false;

    let sum = 0;
    let remainder;

    // Cálculo do 1º dígito verificador
    for (let i = 1; i <= 9; i++) {
      sum = sum + parseInt(cpf.substring(i - 1, i)) * (11 - i);
    }
    remainder = (sum * 10) % 11;
    if (remainder === 10 || remainder === 11) remainder = 0;
    if (remainder !== parseInt(cpf.substring(9, 10))) return false;

    sum = 0;
    // Cálculo do 2º dígito verificador
    for (let i = 1; i <= 10; i++) {
      sum = sum + parseInt(cpf.substring(i - 1, i)) * (12 - i);
    }
    remainder = (sum * 10) % 11;
    if (remainder === 10 || remainder === 11) remainder = 0;
    if (remainder !== parseInt(cpf.substring(10, 11))) return false;

    return true;
  }
}

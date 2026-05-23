# Fase 6/12 — Validação Forte e Amigável de CPF/CNPJ/Telefone/E-mail

**Data:** 2026-05-22  
**Status:** ✅ Concluída  
**Testes:** 844 / 52 suites (era 810/51) — +34 testes novos

---

## Diagnóstico inicial (divergências encontradas)

| Campo | DTO/Formulário | Problema anterior |
|-------|---------------|-------------------|
| `cpf` | `CreateClienteDto` | Apenas `@Length(11,11)` — sem dígito verificador |
| `cpf` | `CreateClienteRapidoDto` | Apenas `@Length(11,11)` — sem dígito verificador |
| `cnpj` | `CreateEmpresaDto` | Apenas `@IsString() + @IsNotEmpty()` — sem tamanho, sem dígito |
| `cnpj` | `PublicRegistrationDto` | Apenas `@IsString()` — sem qualquer validação |
| `telefone` | Todos os DTOs | Apenas `@IsString()` ou ausente — sem DDD, sem tamanho |
| `telefone` | Empresa page (frontend) | `z.string().min(10)` — sem DDD obrigatório |
| `cnpj` | Empresa page (frontend) | `z.string().length(14)` — sem dígito verificador |
| `cpf` | garcom/novo-pedido | Formatação local sem validação algorítmica |
| `AllExceptionsFilter` | Backend | Array de mensagens de validação exposto diretamente |

---

## O que foi implementado

### Backend

#### `backend/src/common/validators/pii.validators.ts` (novo)
Helpers puros sem dependências externas:
- `normalizeDigits(value)` — strip de não-dígitos
- `isValidCpf(value)` — algoritmo oficial + blacklist de sequências repetidas
- `isValidCnpj(value)` — algoritmo oficial + blacklist
- `isValidCpfOrCnpj(value)` — despacha por comprimento
- `isValidBrazilianPhone(value)` — aceita 10 (fixo) ou 11 (celular) dígitos
- `maskCpfLog(cpf)` — `529.***.***-**` (seguro para logs)
- `maskCnpjLog(cnpj)` — `11.***.***/****-**`
- `maskPhoneLog(phone)` — `(21)*****-****`

#### `backend/src/common/validators/pii.decorators.ts` (novo)
Decorators `class-validator` reutilizáveis:
- `@IsCpf()` — valida CPF com dígito verificador (campo opcional: `undefined/null/''` → passa)
- `@IsCnpj()` — valida CNPJ com dígito verificador
- `@IsCpfOrCnpj()` — valida CPF ou CNPJ com mensagem contextual
- `@IsBrazilianPhone()` — valida telefone com DDD

Todos os decorators são **permissivos em campos opcionais** (retornam `true` para `undefined/null/''`), prevenindo quebra de legacy data em `update`.

#### DTOs atualizados
- `CreateClienteDto` — `@IsCpf` obrigatório + `@IsBrazilianPhone` opcional + `@IsEmail` com mensagem amigável
- `CreateClienteRapidoDto` — `@IsCpf` opcional + `@IsBrazilianPhone` opcional
- `CreateEmpresaDto` — `@IsCnpj` obrigatório + `@IsBrazilianPhone` opcional
- `CreateFuncionarioDto` — `@IsEmail` mensagem amigável + `@IsBrazilianPhone` opcional
- `PublicRegistrationDto` — `@IsCnpj` opcional + `@IsBrazilianPhone` opcional

#### `AllExceptionsFilter` (atualizado)
- Erros de validação (array de mensagens) → `message: "Confira os campos destacados antes de continuar."` + `errors: [...]`
- Exceções não capturadas → mensagem genérica sem stack trace
- Log de validação: apenas contagem de erros, sem PII

### Frontend

#### `frontend/src/lib/pii.ts` (novo)
Espelha os validators do backend para validação client-side:
- Máscaras progressivas: `formatCpf`, `formatCnpj`, `formatCpfOrCnpj`, `formatPhoneBR`
- Validators: `isValidCpf`, `isValidCnpj`, `isValidCpfOrCnpj`, `isValidPhoneBR`, `isValidEmail`
- `onlyDigits(value)` — normalização antes de enviar ao backend
- `PII_MESSAGES` — mensagens amigáveis centralizadas

#### Formulários atualizados

**`primeiro-acesso/page.tsx`**
- `handleInputChange` aplica `formatCnpj`/`formatPhoneBR` em tempo real (máscara enquanto digita)
- `validateStep` valida CNPJ e telefone com dígito verificador
- Envio normaliza: `onlyDigits(cnpj)`, `onlyDigits(telefone)`

**`dashboard/admin/empresa/page.tsx`**
- Schema Zod substituído: `z.string().length(14)` → `z.string().refine(isValidCnpj)`
- Máscara nos inputs `onChange` via `formatCnpj`/`formatPhoneBR`
- `form.reset` formata CNPJ/telefone do banco para exibição
- `handleSubmit` normaliza antes de enviar: `onlyDigits(cnpj)`, `onlyDigits(telefone)`

**`garcom/novo-pedido/page.tsx`**
- `formatarCPF` local substituída por `formatCpf` do `pii.ts`
- Validação algorítmica de CPF com `isValidCpf` antes de criar cliente
- Máscara de telefone com `formatPhoneBR`
- Normalização: `onlyDigits(telefoneRapido)` antes de enviar

---

## Testes adicionados

`backend/src/common/validators/tests/pii.validators.spec.ts` — 34 testes:
- `normalizeDigits` (3 casos)
- `isValidCpf` (6 casos incluindo sequências repetidas, dígito incorreto, letras)
- `isValidCnpj` (6 casos)
- `isValidCpfOrCnpj` (5 casos)
- `isValidBrazilianPhone` (6 casos incluindo fixo, celular, pontuação)
- `maskCpfLog`, `maskCnpjLog`, `maskPhoneLog` (2 casos cada)

---

## Compatibilidade com legacy data

- Decorators `@IsCpf`, `@IsCnpj`, `@IsBrazilianPhone` retornam `true` para `undefined/null/''`
- `UpdateClienteDto` e `UpdateEmpresaDto` extendem via `PartialType` → todos os campos opcionais → legacy data não quebra em `PATCH`
- Nenhuma migration foi necessária

---

## Segurança / PII

- Logs de validação: apenas contagem de erros (ex: `2 erro(s)`) — sem CPF/CNPJ/telefone/e-mail
- `maskCpfLog`, `maskCnpjLog`, `maskPhoneLog` disponíveis para uso em services/logs futuros
- Exceções não capturadas retornam mensagem genérica sem stack trace para o cliente

---

## Resultado final

| Métrica | Antes | Depois |
|---------|-------|--------|
| Testes backend | 810 / 51 suites | **844 / 52 suites** |
| Erros TypeScript | 0 | **0** |
| DTOs com validação algorítmica | 0 | **5** |
| Formulários com máscara + validação | 0 | **3** |
| Helpers PII centralizados backend | 0 | **1 arquivo** |
| Helpers PII centralizados frontend | 0 | **1 arquivo** |

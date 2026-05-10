# Password Recovery UI — Pub System

**Data:** 2026-05-10

---

## Fluxo Completo

```
[Login] → clica "Esqueci minha senha"
    ↓
[/recuperar-senha] → digita email → POST /senha/recuperar
    ↓ (backend envia email com link)
[Email] → link: /definir-senha?token=<token>
    ↓
[/definir-senha?token=...] → valida token → define nova senha → POST /senha/definir
    ↓
[/login] → acesso normal
```

O backend **sempre** retorna a mesma mensagem neutra, independente de o email existir ou não:
> "Se o email estiver cadastrado, você receberá um link para redefinir a senha."

---

## Arquivos Envolvidos

### Frontend

| Arquivo | Rota | Papel |
|---------|------|-------|
| `src/app/(auth)/login/page.tsx` | `/login` | Link "Esqueci minha senha" → `/recuperar-senha` |
| `src/app/t/[slug]/login/page.tsx` | `/t/[slug]/login` | Link "Esqueci minha senha" → `/recuperar-senha` |
| `src/app/(public)/recuperar-senha/page.tsx` | `/recuperar-senha` | Formulário de solicitação (apenas email) |
| `src/app/(public)/definir-senha/page.tsx` | `/definir-senha?token=...` | Formulário de nova senha (já existia) |
| `src/services/authService.ts` | — | `recuperarSenha(email)` → `POST /senha/recuperar` |

### Backend (não alterado)

| Endpoint | Descrição |
|----------|-----------|
| `POST /senha/recuperar` | Solicita reset — retorna mensagem neutra sempre |
| `GET /senha/validar-token?token=...` | Valida se token é válido e não expirado |
| `POST /senha/definir` | Define nova senha com token válido |

---

## Multi-tenant

O endpoint `POST /senha/recuperar` localiza o `Funcionario` pelo email **globalmente** (sem filtro de tenant). Isso é correto porque:
- SUPER_ADMIN não tem tenant
- ADMIN e funcionários têm email único por tenant, mas o reset por email é seguro pois o link vai para o email cadastrado

O token de reset não expõe tenant. A sessão nova é criada normalmente no login pós-reset.

---

## Segurança

- **Enumeração de usuários:** impossível — resposta sempre idêntica
- **Senha em log:** nunca logada (backend usa `maskEmail()` nos logs)
- **Token em log:** nunca logado completo
- **Token de reset:** expira em 24h, uso único
- **Rate limit:** herdado do ThrottlerModule do backend
- **Expiração de sessão:** não alterada pelo reset

---

## Show/Hide Senha — Telas Afetadas

| Tela | Campo(s) com show/hide |
|------|------------------------|
| `/login` | Senha |
| `/t/[slug]/login` | Senha |
| `/definir-senha` | Nova Senha + Confirmar Senha |
| `/primeiro-acesso` | Senha Admin + Confirmar Senha Admin |

Implementação: `type={show ? 'text' : 'password'}` + botão `Eye`/`EyeOff` com `type="button"` (não dispara submit) e `tabIndex={-1}`.

---

## Edge Cases

| Situação | Comportamento |
|----------|--------------|
| Email não cadastrado | Mensagem neutra (não revela) |
| Token expirado (>24h) | Tela de erro humanizado em `/definir-senha` |
| Token já utilizado | Tela de erro humanizado em `/definir-senha` |
| Token inválido/truncado | Tela de erro humanizado em `/definir-senha` |
| Email sem configuração SMTP | Email não enviado, mas resposta é a mesma (EMAIL_ENABLED=false) |

---

## Como Testar

```
1. Acesse /login — campo senha inicia oculto
2. Clique no olho — senha fica visível
3. Clique novamente — senha fica oculta
4. Pressione Enter — formulário NÃO é submetido (botão é type="button")
5. Clique "Esqueci minha senha" — vai para /recuperar-senha
6. Digite um email inexistente → mensagem neutra (não revela)
7. Digite um email existente → mesma mensagem neutra
8. Com EMAIL_ENABLED=true, verifique email recebido com link /definir-senha?token=...
9. Acesse link → define nova senha → redireciona para /login
10. Login com nova senha funciona
11. Token reutilizado → mensagem de erro segura
12. Token expirado → mensagem de erro segura
```

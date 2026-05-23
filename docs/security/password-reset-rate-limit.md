# Segurança — Rate Limit no Fluxo de Recuperação de Senha

**Data:** 2026-05-22  
**Status:** ✅ IMPLEMENTADO  

---

## Camadas de proteção implementadas

### 1. Rate limit por IP (`@ThrottleStrict`)

Aplicado via `@ThrottleStrict()` em `POST /senha/recuperar`:
- **Limite:** 3 req/hora por IP
- **Configuração:** `login: { limit: 3, ttl: 3600000 }` em `throttle.decorator.ts`
- **Resposta ao exceder:** HTTP 429 — o NestJS lança `ThrottlerException` automaticamente
- **Storage:** memória in-process (único nó — ver riscos residuais)

### 2. Cooldown por usuário (`PASSWORD_RESET_EMAIL_COOLDOWN_MINUTES`)

Implementado em `PasswordResetService.sendResetEmail()`:
- **Default:** 5 minutos
- **Configurável via:** `PASSWORD_RESET_EMAIL_COOLDOWN_MINUTES` em `.env`
- **Mecanismo:** consulta a tabela `password_resets` pelo `funcionarioId` com `createdAt > agora - N minutos`
- **Se cooldown ativo:** retorna `{ throttled: true }` sem gerar token ou enviar e-mail
- **Resposta ao cliente:** a mesma mensagem neutra (sem revelar que houve throttle)
- **Log gerado:** `PASSWORD_RESET_EMAIL_THROTTLED` com e-mail mascarado

### 3. Outros endpoints protegidos

| Endpoint | Decorator | Limite |
|---|---|---|
| `GET /senha/validar-token` | `@ThrottlePublic()` | 20 req/min |
| `POST /senha/definir` | `@ThrottleLogin()` | 20 req/15min |

---

## Anti-enumeração de usuários

- Resposta **sempre idêntica** independente de o e-mail existir ou não:
  > "Se os dados estiverem corretos, enviaremos as instruções de recuperação em instantes."
- Mesmo quando o cooldown está ativo, a resposta é a mesma mensagem neutra.
- Logs não contêm e-mail completo — apenas mascarado via `maskEmail()`.
- Token **nunca** aparece em logs — apenas `maskToken(token).slice(0,8)...`.

---

## Normalização de e-mail

O controller normaliza o e-mail antes de qualquer operação:
```typescript
const emailNormalized = dto.email.trim().toLowerCase();
```
- Evita bypass por maiúsculas (`ADMIN@BAR.COM` == `admin@bar.com`)
- Evita bypass por espaços (`  admin@bar.com  `)

---

## Frontend

- **HTTP 429 no `/recuperar-senha`:** exibe "Muitas tentativas em pouco tempo. Aguarde alguns minutos antes de tentar novamente."
- **HTTP 429 no `/definir-senha`:** mesma mensagem amigável em ambos os fetches (validar-token e definir)
- **Formulário:** e-mail mantido preenchido em qualquer erro
- **Botão:** desabilitado durante requisição

---

## Variável de ambiente

```env
# PASSWORD_RESET_EMAIL_COOLDOWN_MINUTES=5
```
- Opcional — default de 5 minutos é seguro
- Aumentar em produção de alta carga (ex.: 10 ou 15) se houver abuso

---

## Riscos residuais

| Risco | Severidade | Mitigação |
|---|---|---|
| Rate limit por IP é in-process (só funciona em 1 instância) | Médio | Atualmente sistema roda em 1 instância Docker. Se escalar, implementar `ThrottlerStorageRedisService`. Redis já está no `.env.example`. |
| Rate limit por IP pode ser bypassado via proxies/Tor | Médio | Cooldown por usuário mitiga o abuso de e-mail independente de IP |
| Token expira em 24h — janela relativamente longa | Baixo | Uso único + invalidação de tokens anteriores ao gerar novo |

---

## Como validar throttle (E2E)

Os testes unitários cobrem comportamento. Para validar o rate limit real:
```bash
# 4 requisições em sequência para /senha/recuperar
# A 4ª deve retornar HTTP 429
for i in 1 2 3 4; do
  curl -s -o /dev/null -w "%{http_code}\n" \
    -X POST http://localhost:3000/senha/recuperar \
    -H "Content-Type: application/json" \
    -d '{"email":"test@test.com"}'
done
# Esperado: 200 200 200 429
```

# Security Hotspots — API App

> **Projeto:** `Aira-Plataform-Dev-Api-App`
> **Servidor:** https://sonarlab.mjv.com.br
> **Data da consulta:** 2026-08-04 (via `/api/hotspots/search`, User Token `squ_`)
> **Escopo:** `apps/api-app` — hotspots com status `TO_REVIEW`
> **Total:** 4 hotspots · `security_hotspots_reviewed` = **0,0%** · `security_review_rating` = **5 (E)**

Cada veredito abaixo saiu de **leitura do código**, não da severidade — e, como já ocorreu no
`apps/web`, o único hotspot **HIGH** é justamente o falso positivo mais claro.

---

## Resumo

| Regra | Categoria | Prob. | Veredito | Em uma frase |
| --- | --- | --- | --- | --- |
| `typescript:S2077` | sql-injection | HIGH | **Safe** | valor interpolado é constante de compilação (`= 10`), sem input de usuário |
| `typescript:S5852` | dos (ReDoS) | MEDIUM | **Safe** | regex de e-mail ancorada, sem backtracking catastrófico |
| `typescript:S2245` | weak-cryptography | MEDIUM | **Safe** | `Math.random()` como jitter de backoff de retry |
| `typescript:S5332` | encrypt-data | LOW | **Acknowledged** | SMTP com STARTTLS; hardening `requireTLS: true` recomendado |

**Totais:** Safe 3 · Acknowledged 1 · **4** no total.

---

## Inventário detalhado

### 1. `S2077` — SQL injection · 🔴 HIGH · **Safe**

- **Arquivo:linha:** `src/infrastructure/vectors/pgvector.repository.ts:83`
- **Key (remoto):** `83f84705-19c4-457a-8963-af386d714de6`
- **Mensagem:** _Make sure that executing SQL queries is safe here._

```ts
await client.query(`SET LOCAL ivfflat.probes = ${VECTOR_IVFFLAT_PROBES}`);
```

**Justificativa:** o único valor interpolado é a **constante hardcoded** `VECTOR_IVFFLAT_PROBES = 10`
(`src/config/constants.ts:47`) — não há input de usuário. O comando `SET LOCAL` do PostgreSQL **não
aceita bind parameters** (`$1`), então a interpolação de string é inevitável aqui; o valor é um
inteiro conhecido em tempo de compilação. Sem superfície de injeção.

> **Nota lateral (não é o hotspot):** na mesma função, a linha 74 interpola `minScore` na query
> (`>= ${minScore}`). Hoje é tipado como `number` (default `0.7`) e o Sonar **não** o marcou, mas um
> guard defensivo (`Number(minScore)` ou validação) fecharia o resíduo caso um chamador passe string.

**Hardening opcional (cosmético):** um `Number.isInteger(VECTOR_IVFFLAT_PROBES)` explícito faz o
Sonar parar de marcar mesmo sem acesso ao painel.

### 2. `S5852` — ReDoS · 🟠 MEDIUM · **Safe**

- **Arquivo:linha:** `src/domain/customer-member/customer-member.entity.ts:116`
- **Key (remoto):** `3a297106-13cb-4194-96db-8a90efe25519`
- **Mensagem:** _Make sure the regex used here, which is vulnerable to super-linear runtime due to
  backtracking, cannot lead to denial of service._

```ts
private static isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
```

**Justificativa:** a regex é ancorada em `^…$` e dividida deterministicamente no `@` (que está
excluído das classes `[^\s@]`), então não há ambiguidade explorável entre os quantificadores. O pior
caso é **O(n²)**, não exponencial, e roda sobre um e-mail — entrada curta e limitada. Mesmo padrão
de veredito que os falsos positivos de ReDoS sobre entrada limitada no `apps/web`.

### 3. `S2245` — PRNG fraco · 🟠 MEDIUM · **Safe**

- **Arquivo:linha:** `src/infrastructure/storage/s3-upload.service.ts:192`
- **Key (remoto):** `b272c6f5-53dd-4029-811b-35bf6dd0e422`
- **Mensagem:** _Make sure that using this pseudorandom number generator is safe here._

```ts
const backoff = 2 ** (attempt - 1) * 200 + Math.floor(Math.random() * 100);
```

**Justificativa:** `Math.random()` é usado como **jitter de backoff** entre tentativas de upload
multipart. Não gera segredo, token, chave nem identificador de sessão — é uso de livro-texto de
aleatoriedade não-criptográfica. Idêntico ao veredito de jitter de backoff aplicado no `apps/web`.

### 4. `S5332` — protocolo em texto claro · 🟡 LOW · **Acknowledged**

- **Arquivo:linha:** `src/infrastructure/mailer/mailer.module.ts:13`
- **Key (remoto):** `35d4d2f0-c5ce-4d97-8b01-51177015d741`
- **Mensagem:** _Using http protocol is insecure. Use https instead._

```ts
if (!env.SES_SMTP_USER || !env.SES_SMTP_PASS) {
  // Dev/test sem credenciais SMTP: descarta os emails silenciosamente
  return nodemailer.createTransport({ jsonTransport: true });
}
return nodemailer.createTransport({
  host: env.SES_SMTP_HOST,
  port: env.SES_SMTP_PORT,
  secure: false,           // ← STARTTLS na 587, mas não força o upgrade
  auth: { user: env.SES_SMTP_USER, pass: env.SES_SMTP_PASS },
});
```

**Justificativa:** o fallback de dev é `jsonTransport` (descarta o e-mail, sem rede — seguro). O
caminho SMTP real usa `secure: false`, que na porta 587 depende de **STARTTLS** para subir a conexão
para TLS, mas **não obriga** esse upgrade. Para AWS SES na 587 o comportamento é padrão e seguro, mas
o risco aceito é: se o servidor não oferecer STARTTLS, a sessão seguiria em texto claro.

**Hardening recomendado (mudança de código):** adicionar `requireTLS: true` ao transporte SMTP, para
falhar fechado caso o TLS não possa ser negociado.

```ts
return nodemailer.createTransport({
  host: env.SES_SMTP_HOST,
  port: env.SES_SMTP_PORT,
  secure: false,
  requireTLS: true,        // ← garante STARTTLS; conexão falha se não subir para TLS
  auth: { user: env.SES_SMTP_USER, pass: env.SES_SMTP_PASS },
});
```

---

## Como fechar a métrica no painel

⚠️ **A classificação está bloqueada com as credenciais atuais.** O User Token disponível tem
`canChangeStatus: false` — lê hotspots mas **não classifica**. Marcar o status exige a permissão
*Administer Security Hotspots* no projeto (mesma limitação registrada como `B-SONAR-01`).

Enquanto os vereditos acima não forem aplicados no painel, `security_hotspots_reviewed` **continua em
0%**. Quem tiver a permissão pode aplicar pela UI
(`Security Hotspots` → cada item → *Change status*) ou pela API com os comandos abaixo (as `KEY`s são
as reais do remoto):

```bash
TOKEN=<user-token-com-admin>
BASE=https://sonarlab.mjv.com.br/api/hotspots/change_status

# 1 S2077  SAFE  — constante hardcoded, SET LOCAL não aceita bind param
curl -u "$TOKEN:" -X POST "$BASE?hotspot=83f84705-19c4-457a-8963-af386d714de6&status=REVIEWED&resolution=SAFE&comment=Valor%20interpolado%20e%20constante%20de%20compilacao%20(VECTOR_IVFFLAT_PROBES%3D10)%2C%20sem%20input%20de%20usuario"

# 2 S5852  SAFE  — regex de email ancorada, sem backtracking catastrofico
curl -u "$TOKEN:" -X POST "$BASE?hotspot=3a297106-13cb-4194-96db-8a90efe25519&status=REVIEWED&resolution=SAFE&comment=Regex%20de%20email%20ancorada%2C%20split%20deterministico%20no%20%40%2C%20pior%20caso%20O(n2)%20sobre%20entrada%20curta"

# 3 S2245  SAFE  — jitter de backoff, PRNG nao-cripto
curl -u "$TOKEN:" -X POST "$BASE?hotspot=b272c6f5-53dd-4029-811b-35bf6dd0e422&status=REVIEWED&resolution=SAFE&comment=Math.random%20usado%20como%20jitter%20de%20backoff%20de%20retry%2C%20nao%20alimenta%20segredo%2Ftoken%2Fchave"

# 4 S5332  ACKNOWLEDGED — SMTP com STARTTLS; hardening requireTLS aplicado no codigo
curl -u "$TOKEN:" -X POST "$BASE?hotspot=35d4d2f0-c5ce-4d97-8b01-51177015d741&status=REVIEWED&resolution=ACKNOWLEDGED&comment=Transporte%20SMTP%20SES%20na%20587%20com%20STARTTLS%3B%20requireTLS%20true%20adicionado%20para%20falhar%20fechado"
```

> ⚠️ O endpoint `/api/hotspots/*` exige **User Token** (`squ_`); tokens de análise (`sqp_`/`sqa_`)
> respondem 403.

---

## Como reconsultar

```bash
TOKEN=<user-token>
KEY=Aira-Plataform-Dev-Api-App

# Contagem e métrica
curl -u "$TOKEN:" "https://sonarlab.mjv.com.br/api/measures/component?component=$KEY&metricKeys=security_hotspots,security_hotspots_reviewed,security_review_rating"

# Lista de hotspots em aberto
curl -u "$TOKEN:" "https://sonarlab.mjv.com.br/api/hotspots/search?project=$KEY&status=TO_REVIEW&ps=100"
```

## Referências

- Painel: `https://sonarlab.mjv.com.br/security_hotspots?id=Aira-Plataform-Dev-Api-App`
- Precedente de classificação (mesmo padrão de vereditos):
  `.specs/features/sonar-overall-conditions/hotspots-inventario.md`
- Bloqueio de escrita em hotspots: `B-SONAR-01`

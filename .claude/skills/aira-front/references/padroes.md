# Padrões do `apps/web`

**Regra que resolve a maioria das dúvidas: leia dois ou três vizinhos e faça igual.** O
código é o padrão; este arquivo só explica os *porquês* que não estão visíveis nele.

---

## 1 · DRY — a segunda ocorrência vira abstração

Duplicação é a causa estrutural do retrabalho aqui: cada cópia precisa ser corrigida
separadamente, e sempre sobra uma. Já aconteceu com uma função de slug replicada em sete
arquivos — sete correções para o mesmo defeito.

**A regra:** primeira vez, escreva. Segunda vez, **extraia**. Não espere a terceira.

| O que se repete | Para onde vai |
|---|---|
| string de classes Tailwind | componente — o call site perde o direito de decidir |
| lógica pura (formatar, ordenar, derivar) | `features/<dominio>/lib/` ou `src/lib/` |
| sequência de estado ou efeito | hook em `features/<dominio>/hooks/` |
| tipo de resposta da API | `features/<dominio>/types.ts`, **um** por contrato |
| texto de UI usado em 2+ lugares | `src/lib/ui/copy.ts` |
| chamada de API do domínio | `features/<dominio>/services/` |

**Antes de escrever qualquer helper, procure:**

```bash
grep -rn "nomeProvavel" apps/web/src/lib apps/web/src/hooks
ls apps/web/src/lib apps/web/src/hooks
```

Existem utilitários prontos para slug, id, aleatoriedade segura, avatar, força de senha,
export de PDF e mais. Reescrever um deles é criar a segunda cópia.

**Cada decisão de layout tem um dono.** Se um componente é dono do rótulo mas o recuo do
corpo fica com quem chama, os call sites divergem — foi assim que seis blocos saíram
desalinhados. Detalhe completo em `apps/web/AGENTS.md`, seção "Entregáveis (readouts)"
(uma das duas seções válidas daquele arquivo).

**DRY não é copiar menos, é ter um dono.** Abstração prematura sobre dois casos que só
*parecem* iguais é pior que duplicação: quando divergirem, o parâmetro booleano aparece.
Extraia quando a **decisão** é a mesma, não quando o texto coincide.

---

## 2 · Design system primeiro

Criar o que já existe é o erro mais caro: um componente novo nasce fora do tema, fora da
acessibilidade e fora da manutenção do time de DS.

```bash
ls apps/web/packages/aira-ui/src/components/   # primitivos
ls apps/web/packages/aira-ui/src/patterns/     # composições
```

Ordem de busca — **só crie depois de esgotar as três**:
`@aira/ui` → `src/components/` → `features/<dominio>/components/`

Cada componente do DS tem `.preview.tsx` e `.meta.ts` ao lado: leia antes de usar, é a
documentação viva da API dele.

**Estender sim, substituir não.** Precisa de variação? Componha por props e `className`.
Nunca copie o componente para dentro de `src/` para poder editá-lo, e nunca sobrescreva o
DS com `!important` ou CSS global — ver `fronteiras.md`.

### Estilo

- classes Tailwind no componente; `cn()` para condicionais
- cor sempre por **token** (`text-muted-foreground`, `bg-card`, `border-border`) — nunca
  hex cru, ou o tema claro/escuro quebra
- variantes com `class-variance-authority`, como no próprio DS
- sem `!important`; se precisou, o problema é estrutural
- sem `uppercase` — regra de produto, ver skill `aira-ux-writing`

### CSS global: sempre dentro de `@layer`

Regra com seletor amplo (`*`, `:where()`, `html`, `body`) **fora** de `@layer` vence
`@layer utilities` inteira e desliga silenciosamente as utilities do Tailwind — sem erro
de build, só a tela errada.

```css
@layer base {                                    /* ✅ */
  :where(*, ::before, ::after) { border-color: var(--border); }
}
```

Texto completo em `apps/web/AGENTS.md`, seção "CSS: regras globais SEMPRE dentro de
`@layer`" — a outra seção válida daquele arquivo.

---

## 3 · Contratos de API

### O contrato é do backend; o front apenas o reflete

`apps/web` **não** consome `packages/shared-types` — cada domínio redeclara o contrato à
mão em `features/<dominio>/types.ts`. Isso significa que **nada valida seu tipo contra a
API real**: um campo inventado compila e só quebra na tela do usuário.

Por isso a regra é absoluta: **endpoint ou campo que você não encontrou no código não
existe.**

```bash
grep -rn "caminho/do/endpoint" apps/web/src apps/api-gateway/src
```

Não achou? **Pergunte.** Não deduza pelo nome, não "espelhe" um endpoint parecido.

Um tipo por contrato, em `types.ts` — se duas telas leem a mesma resposta, elas compartilham
o tipo. Duas declarações do mesmo contrato divergem na primeira mudança do backend.

### A pilha

```
componente → useFetch / useMutation → apiFetch → api-gateway → serviço
```

`apiFetch` (`src/lib/api.ts`) resolve base URL, `Content-Type`, `Authorization`, CSRF,
retry de 401 com refresh e a camada de mock. `fetch()` cru perde tudo isso.

**Leitura — `useFetch(url, mapper, invalidateKey?, headers?)`**

Leia a assinatura na fonte (`src/hooks/use-fetch.ts`) antes de usar. Os quatro parâmetros
existem por um motivo:

| Parâmetro | Use para |
|---|---|
| `url` | **`null` = não busca.** É assim que se espera um id chegar — nunca `if` em volta do hook |
| `mapper` | traduzir a resposta para o formato da tela; mantém o componente livre do formato do backend |
| `invalidateKey` | forçar re-busca sem mudar a URL — é como uma lista se atualiza após mutação |
| `headers` | escopo de tenant. **Entra na chave de cache**: sem ele, trocar de cliente mostra o dado do anterior |

Retorna `{ data, loading, error }`. **Trate os três** — tela sem estado de carregamento e
de erro é entrega incompleta.

**Escrita — `useMutation`**

Toasts de sucesso e erro já saem do hook (não adicione `toast.*` por fora); `isPending`
desabilita o botão e evita o duplo clique; e o `onSuccess` incrementa o `invalidateKey`
para revalidar a leitura.

**`fetch()` cru** só para **SSE** (o `apiFetch` faz `JSON.parse` da resposta inteira) e
**upload** (`FormData` não é JSON), e sempre dentro de `features/<dominio>/services/`.
Copie o serviço vizinho: ele já trata token, tenant e cancelamento.

### Multi-tenant

A plataforma isola clientes. Toda listagem e mutação carrega o tenant atual, e permissão
por papel é verificada **antes de exibir**, não só antes de chamar. Falha aqui não dá erro
— mostra o dado do cliente errado.

---

## 4 · React manutenível e performático

### Estado

- **Derive, não sincronize.** Valor que dá para calcular na renderização não vira estado.
  `useEffect` que só copia prop para estado é bug esperando acontecer.
- **Efeito é para efeito colateral** — assinatura, timer, integração externa. Buscar dado
  é trabalho do `useFetch`; transformar dado é função pura.
- **Estado mora no nível mais baixo possível.** Subir estado só quando dois irmãos
  precisam dele; subir cedo demais re-renderiza a árvore inteira.
- **Hook nunca dentro de condicional, laço ou callback.** Se o dado é condicional, a
  condição vai nos argumentos (`url = cond ? path : null`).

### Renderização

- **`key` é id estável**, nunca índice — com índice, o React reaproveita o nó errado e o
  estado interno vaza de um item para outro
- **Não memoize por reflexo.** `memo`, `useMemo` e `useCallback` têm custo e escondem
  bugs de dependência. Use quando houver lista grande, cálculo caro ou identidade que
  precisa ser estável — e saiba dizer qual dos três.
- **Contexto separado por frequência de mudança.** Valor que muda a cada tecla no mesmo
  provider de valor estável re-renderiza todos os consumidores.
- **Tela nova entra por `React.lazy`**, como as rotas em `src/App.tsx` — o bundle já é
  grande e o build avisa sobre chunks acima de 500 kB.

### Componentes

- **Um componente, uma responsabilidade.** Buscar, transformar e renderizar no mesmo
  arquivo é o padrão que gerou as correções de complexidade cognitiva do histórico.
- **Funções rasas.** Callback dentro de callback dentro de callback: extraia função nomeada.
- **Props explícitas.** Um booleano que muda o layout inteiro é dois componentes.

### Assincronismo — a causa nº 1 de correções neste repo

Toda `Promise` é `await`-ada ou descartada com `void`. `async` solto num handler vira
*unhandled rejection*: sem toast, sem log, sem nada — o usuário clica e não acontece nada.

```tsx
<Button onClick={() => { void salvar(); }} />     // ✅
useEffect(() => { void carregar(); }, []);        // ✅
```

Melhor ainda: não escreva o async à mão — `useMutation` já trata erro e toast.

### TypeScript sem rede

`strict` está desligado no app (confirme com o comando em `ambiente.md`). O compilador
**não** pega `null`/`undefined` — exatamente o que resposta de API produz.

- trate `null` explicitamente antes de renderizar (`if (!data) return <Skeleton />`)
- `?.` e `??` em todo acesso a dado de rede
- sem `any`, sem `@ts-ignore` — o typecheck já é frouxo; não o enfraqueça mais

### Acessibilidade

**O que clica é `<button>`.** Nunca `<div onClick>`, `role="button"` ou `tabIndex` em
contêiner: o elemento nativo entrega foco, Enter/Espaço e leitor de tela de graça. Se
precisa parecer um card, use `<button>` com as classes do card.

### Segurança de rotina

Regex sem quantificador aninhado (`(a+)+` trava o navegador); `Math.random()` não serve
para id nem token — use os utilitários de `src/lib/`.

---

## 5 · Testes

Teste ao lado do arquivo, mesmo nome base. Vitest + Testing Library + jsdom, com
`globals: true`.

- teste **comportamento visível**: consulte por texto, papel e label — nunca por classe CSS
- contexto pelos helpers de `src/test/providers.tsx`; rede pelos de `src/test/transport.ts`
- stub de ambiente que falta vai para `src/test/setup.ts`, não para o teste
- correção de bug começa pelo teste que **falha antes** do conserto
- nunca `it.skip` nem assertion apagada para a suíte passar

`src/test/setup.ts` e `vitest.config.ts` têm comentários longos sobre acidentes já pagos
(instância duplicada de Vitest, timeouts, lacunas do jsdom). **Leia antes de "simplificar"
qualquer coisa neles** — cada linha estranha ali está pagando um bug real.

---

## 6 · Texto de interface

Skill `aira-ux-writing` — invoque-a. Em resumo: sentence case sempre, nunca CAPSLOCK, erro
no formato `[o que falhou]. [o que fazer].`, botão destrutivo nomeia o objeto, reticências
`…`, e string repetida vai para `src/lib/ui/copy.ts`.

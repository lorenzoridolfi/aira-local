# Spec — Detalhe da persona por id no modal

## Contexto

Na página `/personas`, o usuário clica em um grupo, abre o `PersonaExplorerModal` e, ao
clicar numa persona na sidebar, deve ver os detalhes completos dela. Hoje o detalhe é
montado a partir da lista inteira (`GET /personas`) filtrada client-side, e o tipo
`PersonaProfile` é alimentado por **mocks** — com dado real o modal renderiza vazio.

O pedido: ao clicar numa persona, buscar os detalhes em **api-gateway → api-personas pelo
id** (`GET /personas/{id}`) e garantir que o endpoint retorne **a mesma estrutura que o
front consome**.

## Achado central (estado atual)

Três shapes diferentes, nenhum deles igual ao que a UI renderiza:

| Origem | Estrutura |
|---|---|
| `GET /personas` (lista) | resumo achatado snake_case (`_resumo_fields`): `id, nome, criado_em, grupo, genero, idade, ocupacao, cidade, bairro, estado_civil, tem_filhos, numero_filhos, classe_social, escolaridade` |
| `GET /personas/{id}` | **cru**: `{id, nome, criado_em, dados:{ identidade_completa, demografia, narrativa, personalidade, axiomas, conhecimento, perfil_basico, resumo_persona, calibracao, prompt_simulacao, ... }}` — snake_case profundamente aninhado |
| `PersonaProfile` (UI) | camelCase achatado: `sexo, profissao, badges, ocean, narrativa.timeline, psicologia.tensaoCentral, ...` |

Fatos:
- O gateway é **proxy puro** (`/personas` → upstream, sem transformação) → o conserto **não** é no gateway.
- `obter_persona` (api-personas) hoje devolve o JSON **cru** (`dados`), ≠ do `PersonaProfile`.
- O front faz **cast direto** (`(res) => res`) — **não há mapper** em lugar nenhum.
- Mismatch adicional de tipo: `PersonaProfile.id: number`, mas o id real é **UUID string** (`String(36)`).
- O modal seleciona da lista em memória (`users` prop) — **não** faz fetch por id.

## Decisões (ver context.md)

- **D1 — Local do mapeamento:** contrato compartilhado. O **backend (api-personas)** define
  um DTO formal de resposta para `GET /personas/{id}` e passa a ser a fonte única da verdade;
  o front alinha `PersonaProfile` a esse contrato.
- **D2 — Escopo:** somente o **modal de detalhes**. Lista/mini-cards (resumo) ficam como estão.

## Requisitos

### Funcionais

- **RF-01** — Ao clicar numa persona na sidebar do `PersonaExplorerModal`, o sistema busca os
  detalhes via `GET /personas/{id}` (id = UUID da persona) através do gateway.
- **RF-02** — O endpoint `GET /personas/{id}` retorna um payload no **contrato compartilhado**
  que corresponde campo-a-campo ao que o `ProfileContent`/`PersonaProfileSections` renderiza
  (ver tabela de mapeamento em design.md).
- **RF-03** — O mapeamento `dados` (snake_case aninhado) → contrato é feito no **backend**
  (api-personas), de forma defensiva (campos ausentes não quebram a resposta).
- **RF-04** — Enquanto a busca por id está em andamento, o painel principal do modal mostra
  estado de **carregando**; em erro, mostra estado de **erro** com possibilidade de tentar de novo.
- **RF-05** — A sidebar continua listando as personas do grupo (nome/avatar/idade) como hoje;
  só o **painel de detalhe** passa a ser por id.

### Não-funcionais / Contrato

- **RNF-01** — `PersonaProfile.id` passa a ser **string** (UUID), alinhado ao backend.
- **RNF-02** — O contrato é documentado nos dois lados: `response_model` Pydantic no backend e
  `interface` TS no front, com os mesmos nomes de campo.
- **RNF-03** — Sem regressão na lista/mini-cards e no restante do fluxo de personas.
- **RNF-04** — Campos cujo caminho na origem (`dados`) é incerto (ver design.md) são tratados como
  **opcionais**; não inventar dado nem caminho.

## Fora de escopo

- Corrigir o resumo da lista (`_resumo_fields`: `genero→sexo`, `ocupacao→profissao`) e os mini-cards.
- Migração/seed de dados reais; validar o conteúdo real de `dados` no RDS (exige VPN — ver riscos).
- Qualquer alteração no gateway além do que já roteia hoje.

## Critérios de aceite

- Clicar numa persona dispara `GET /personas/{id}` (verificável na aba Network / log do gateway).
- A resposta do endpoint bate com o contrato e o modal renderiza header, badges, demografia,
  ganhos/dores/necessidades, narrativa, personalidade (OCEAN), valores, conhecimento, consumo e
  B2B (quando aplicável) sem campos quebrados.
- `pnpm typecheck` e `pytest` (api-personas) verdes; testes do web verdes.

## Riscos / Incertezas

- **R1** — Não dá para inspecionar o conteúdo real de `dados` no RDS dev sem VPN. O mapeamento
  assume o shape descrito em `schemas_personas.py`/`camada_psicografica.py`. Campos incertos
  ficam opcionais (RNF-04).
- **R2** — `PersonaProfile.id: number → string` tem ripple fora do modal (qualquer consumidor que
  trate id como número). Mapear e ajustar os usos durante a execução.
- **R3** — `badges`, `idadeFilhos`, `conhecimento.pontos`, `axiomas.resumo` não têm origem óbvia
  em `dados` — ver design.md (marcados como incertos / fallback existente na UI).
</content>
</invoke>

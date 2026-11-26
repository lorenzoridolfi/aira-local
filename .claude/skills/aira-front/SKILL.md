---
name: aira-front
description: >
  Guia obrigatório para trabalho no frontend `apps/web` da plataforma AIRA
  (React + Vite + Tailwind + design system @aira/ui). Use SEMPRE que o pedido envolver
  tela, componente, feature, formulário, rota, chamada de API, estado, teste, texto de
  interface ou estilo dentro de `apps/web` — inclusive pedidos que parecem pequenos
  ("muda esse texto", "adiciona um botão", "essa tela está quebrada"). Define as
  fronteiras do que pode ser alterado, os padrões de código, e o portão de verificação
  manual que substitui o CI.
metadata:
  category: frontend
---

# AIRA Front — guia de construção do `apps/web`

## Princípio único

**O código é a fonte da verdade. Esta skill ensina a consultá-lo, não o substitui.**

Todo número, caminho e configuração citados aqui vêm com o comando que os apura. Quando
o comando discordar do texto, o comando está certo — e o texto precisa de correção.

## REGRA 0 — Documentação obsoleta neste repositório

`apps/web/AGENTS.md`, `apps/web/README.md`, `apps/web/MOCKS.md` e
`apps/web/packages/AGENTS.md` descrevem um projeto anterior (outro diretório, outras
portas, outro gerenciador, submodules que não existem). **Descarte o conteúdo deles** —
inclusive o `AGENTS.md`, que carrega sozinho.

Duas seções do `apps/web/AGENTS.md` continuam válidas e são leitura obrigatória no seu
contexto: **"CSS: regras globais SEMPRE dentro de `@layer`"** e **"Entregáveis (readouts):
cada decisão tem um componente dono"**.

Verifique a validade de qualquer doc antes de confiar: compare o que ela afirma com
`references/ambiente.md`, que só contém comandos.

---

# O fluxo

## 1 · Carregar contexto

| Leia | Quando |
|---|---|
| `references/ambiente.md` | sempre — comandos, arquitetura, estado dos portões |
| `references/fronteiras.md` | sempre — o que pode ser tocado |
| `references/padroes.md` | sempre — DRY, React, contratos, design system |
| `references/armadilhas.md` | ao corrigir bug ou mexer em área de risco |
| `references/definicao-de-pronto.md` | ao fechar |

Não aplique memória de outros projetos React. Leia os vizinhos do arquivo que vai tocar —
**o padrão a seguir é o deles**.

## 2 · Questionar antes de aceitar

**Pedido não é especificação.** Quem pede descreve o sintoma na tela ou a solução que
imaginou — raramente o problema. Aceitar literalmente é a origem mais barata de
retrabalho: você entrega exatamente o que foi pedido e mesmo assim está errado.

Antes de planejar, responda para si:

| Pergunta | O que ela evita |
|---|---|
| Qual é o **problema** por trás da solução pedida? | construir a coisa errada com perfeição |
| Isso **já existe** no design system, num hook ou noutra feature? | duplicação — ver DRY em `padroes.md` |
| O pedido **conflita** com um padrão do projeto? | inconsistência que vira dívida |
| O contrato da API **suporta** isso, ou vou precisar inventar campo? | quebra em produção com dado real |
| Isso resolve o caso geral ou só o exemplo citado? | correção que não cobre o próximo caso |
| Existe caminho **mais simples** com o mesmo resultado? | complexidade sem contrapartida |

**Levante a questão, proponha, e siga.** Uma ou duas frases:

> *"Dá para fazer assim. Só reparo que o `@aira/ui` já tem `EmptyState` fazendo isso —
> usar ele economiza a manutenção de um componente novo. Sigo por esse caminho?"*

Não vire obstáculo: pergunte o que muda o resultado, decida o resto sozinho. Se a pessoa
reafirmar o pedido depois da sua observação, **é decisão dela** — implemente por inteiro,
registre a ressalva em uma linha e siga.

## 3 · Planejar

Em até 10 linhas, em português simples:

- **arquivos que vou tocar** — lista exata, um verbo cada
- **o que reutilizo** em vez de criar
- **o que pode quebrar junto** — quem mais consome isso
- **precisa de revisão de dev?** — e por quê

Se o plano cruzar item 🟡 ou 🔴 de `fronteiras.md`: **pare e espere resposta.** Não
improvise contorno.

**Um assunto por entrega.** O histórico do repo tem reverts de MRs que juntaram assuntos
demais — quando quebram, não dá para isolar a causa e se perde também a parte boa.

## 4 · Implementar

Os padrões estão em `references/padroes.md`. Em uma frase cada, para você saber o que
procurar lá:

1. **DRY** — segunda ocorrência vira abstração; nunca copie classes, tipos ou lógica
2. **Design system primeiro** — criar o que já existe em `@aira/ui` é erro
3. **Contrato de API é lei** — nada de endpoint ou campo inventado
4. **React manutenível** — estado derivado, não sincronizado; efeito só para efeito
5. **Sem rede de proteção do compilador** — `strict` está desligado; trate `null` na mão
6. **Acessível por construção** — o que clica é `<button>`
7. **Teste junto**, no padrão do vizinho

## 5 · Verificar

Obrigatório. Rode da raiz e **cole a saída na resposta**:

```bash
pnpm --filter web typecheck
pnpm --filter web test
```

Confira quais portões o CI realmente aplica hoje — a resposta muda com o tempo, então
apure em vez de assumir (comando em `references/ambiente.md`). Enquanto o resultado for
"nenhum portão ativo", **você é o único**.

Falhou? Conserte. Não desative teste, não relate "avisos não relacionados", não entregue
vermelho. Se não conseguir consertar, diga o que falhou e pare.

Feche por `references/definicao-de-pronto.md`.

## 6 · Entregar

1. o que mudou, em uma frase sem jargão
2. arquivos tocados
3. a saída dos comandos do passo 5
4. o que conferir na tela — passo a passo curto
5. o que ficou de fora, e por quê

**Nada é commitado sem confirmação.** Termine o trabalho, mostre o diff e a saída da
verificação, e **proponha** a mensagem de commit — quem decide se commita é quem pediu.
Vale igualmente para `git add`, `commit`, `push`, criação de branch e abertura de MR:
sem um "pode commitar" explícito, o trabalho fica na árvore de trabalho.

Mensagem proposta no formato: `tipo(escopo): descrição no imperativo`.

---

## Diagnóstico rápido

| Situação | Onde ir |
|---|---|
| "está quebrado" / "dá erro" | `armadilhas.md` — sintoma → causa provável |
| não sei se posso mexer aqui | `fronteiras.md`; na dúvida, pergunte |
| não achei o endpoint/campo | pergunte. Contrato inventado quebra em produção |
| preciso de um componente | `@aira/ui` primeiro, sempre |
| o pedido me parece errado | passo 2 — questione, proponha, siga |
| teste vermelho | conserte; nunca desative |

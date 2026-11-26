# Criar squad sem backend; persistir no "Sugerir squad"

**Data:** 2026-10-07 · **Escopo:** Medium (apps/web, Squad Studio) · **Substitui:** "banco primeiro" de 06/10 (`use-create-squad.ts`)

## Problema

Hoje o "Montar do zero" do diálogo de criar faz `GET /squad/v1/squads` + `POST /squad/v1/squads`
antes de navegar, com um slug `squad-novo-N` e o nome "Novo squad". Na etapa seguinte (Workflows),
o `Sugerir squad` faz GET → PUT do bloco Sobre — um UPDATE num squad que a pessoa acabou de criar.

## Requisitos

| ID | Requisito |
|----|-----------|
| CSP-01 | Em `/canvas/studio/squads`, "Criar squad" abre o modal que pede o desafio (decisão) do squad. (já existe) |
| CSP-02 | O botão "Montar do zero" do modal NÃO faz requisição ao backend: cria o squad só na loja (slug provisório `squad-novo[-N]`, livre na loja) e navega para o Workflows dele. A rota `/canvas/studio/squads/new` segue o mesmo caminho. |
| CSP-03 | No Workflows de um squad que ainda não está no banco, nada é gravado por UPDATE (PUT): o `Sugerir squad` não chama `salvarSobreV3`. |
| CSP-04 | Ao clicar `Sugerir squad` num squad que ainda não está no banco, o sistema PERSISTE o squad (`POST /squad/v1/squads`) com os dados informados pelo usuário (nome, decisão/objetivo/verdade, contexto, descrição, mesa) ANTES de pedir a sugestão. Falhou → toast com o motivo, e não sugere. |
| CSP-05 | O slug persistido é o nome do squad em forma de slug (`Comitê 2027` → `comite-2027`). 409 (slug tomado/arquivado) → tenta `-2`, `-3`… |
| CSP-06 | Persistido, o squad troca o slug provisório pelo do banco na loja (e a receita própria acompanha: `<slug>-receita`), a URL é trocada (replace) e a tela não remonta nem recarrega: o compor passa a gravar via PUT nos `Continuar` seguintes, e a sugestão é aplicada ao squad já com o slug novo. |
| CSP-07 | Squad que já veio do banco mantém o comportamento atual (o `Sugerir` grava o Sobre por PUT). |

## Fora de escopo

- O `Continuar` de Agentes/Processo antes do primeiro `Sugerir` (squad ainda local) segue sem gravar, como já era para squad local.
- Duplicar ("Copiar e adaptar") não muda.

# Expert em /canvas/library/squads não carrega como no aira-demo-febraban

**Relato**: ao abrir um expert na página de Squads, ele não carrega como no
projeto `aira-demo-febraban`.

## Diagnóstico

O caminho de render é **idêntico** nas duas bases — comparação byte a byte, com
os finais de linha normalizados:

| Arquivo | Estado |
| --- | --- |
| `ExpertCard.tsx` | **idêntico** |
| `SquadDetail.tsx` | **idêntico** |
| `lib/squad-tree.ts` | **idêntico** |
| `SquadsExplorer.tsx` | difere só por refatoração (web extraiu os renderers) |

Os dois montam exatamente
`<ExpertCard expert={expert} variant="detail" className="w-full max-w-2xl" />`.

**A diferença é o DADO, não o componente.**

| | febraban | apps/web |
| --- | --- | --- |
| Origem | `useState<Expert[]>(MOCK_EXPERTS)` | `useState<Expert[]>([])`, semeado do backend |
| Conteúdo | mock completo: `avatarUrl`, `traits`, `group`, `tone`… | união de seed + corpus + orquestradores |

### A cadeia

1. `ExpertCard variant="detail"` só mostra a **imagem de corpo inteiro** quando
   `expertBodySrc(expert)` devolve algo — e ele devolve `null` quando
   `expert.avatarUrl` é ausente. Sem avatar, o card cai num círculo pequeno com
   o DiceBear determinístico (`ExpertCard.tsx:289-302`).

2. O corpus (`crew_data/library/agents/*.md`) **não modela** avatar, traços nem
   grupo. Esses campos vivem na vitrine (`crew.experts`) e o backend os junta ao
   perfil em `catalog_profiles._to_expert_dict` — `avatarUrl`, `group`,
   `traits`, `role`, `tone`, `sexo`, `idade` saem todos de `v` (a vitrine).

3. Em `CREW_CORPUS_SOURCE=files` **a vitrine não é consultada** — decisão
   explícita, documentada no próprio `catalog_profiles.list_profiles`: *"os
   perfis saem sem `role`/`traits`/`group`/`avatarUrl` da vitrine (…) e o avatar
   no DiceBear determinístico"*. Alguns agentes do corpus também não têm linha na
   vitrine, e ficam sem esses campos em qualquer modo.

4. `squadExpertPool` fazia o perfil do corpus **sobrescrever inteiro** o expert
   homônimo do seed:
   ```ts
   for (const profile of profiles) porId.set(profile.id, profile);
   ```
   O seed **tem** a ilustração — `alembic/catalog_seed.py` traz `avatar_url` para
   os 48 experts. Então o registro mais pobre vencia o mais rico.

5. **16 ids colidem** entre as duas coleções (23 agentes no corpus × 48 experts
   com avatar no seed): `analisador-de-padroes`, `analista-de-mercado`,
   `antropologo-especulativo`, `arquiteto-de-dados-ia`, `avaliador-critico`,
   `catalisador-criativo`, `cientista-de-sistemas-complexos`, `design-thinker`,
   `especialista-de-setor-financeiro`, `especialista-de-viabilidade`,
   `estrategista-de-negocio`, `expert-em-tecnologia`, `ficcionista-especulativo`,
   `gestora-de-risco-e-compliance`, `historiador-de-longa-duracao`,
   `pesquisador-de-design`.

O febraban nunca sofre disso: lê uma coleção só, completa.

## Correção

`withSeedPresentation(profile, seed)` — o perfil do corpus continua vencendo no
que ele de fato modela (identidade, descrição, habilidades), e o seed preenche
só o que chega **ausente ou vazio**: `avatarUrl`, `group`, `traits`,
`knowledgeIds`.

Aplicado nas duas abas. A de Perfis entrou junto de propósito: sem isso o MESMO
agente apareceria com ilustração em Times e sem ilustração em Perfis. O
preenchimento não acrescenta ninguém à lista — a aba segue listando só os
agentes do corpus.

## Limite conhecido

Só dá para restaurar o que chega ausente ou vazio. `role`, `tone`, `sexo` e
`idade` o backend **sempre** preenche — com o valor da vitrine quando a consulta
acontece, ou com um derivado do slug quando não acontece. Do front os dois casos
são indistinguíveis, então esses quatro ficam como vieram: um expert pode
aparecer com a ilustração certa e ainda assim com `role` genérico
("Especialista") e tom de cor derivado do hash.

Fechar essa parte é rodar o serviço em `CREW_CORPUS_SOURCE=db` (ou semear a
vitrine no ambiente), não mexer no front.

## Não verificado

O modo em que o `api-ai-squad` roda neste ambiente. `CREW_CORPUS_SOURCE` não tem
default (`_required_one_of`) e não está em `apps/api-ai-squad/.env` — vem do
processo ou do Secret Manager. **Se o serviço estiver em `db` e a vitrine
semeada, o sintoma relatado tem outra causa** e esta correção é um no-op (os
campos já chegam preenchidos, e o perfil vence como antes).

## Arquivos

| Arquivo | Mudança |
| --- | --- |
| `features/aira-squad/LibraryView.tsx` | `withSeedPresentation` + uso em `squadExpertPool` e na nova `profilesForDisplay` |
| `features/aira-squad/LibraryView.test.tsx` | 5 casos novos; stub do `SquadsExplorer` passa a despejar os experts inteiros (antes só os ids, o que não permitia afirmar sobre apresentação) |

## Verificação

- `pnpm exec tsc --noEmit` limpo
- Suíte completa: 256 arquivos / 2894 testes, 0 falhas
- **Mutação**: neutralizar o preenchimento (`if (seed) return profile`) reprova
  11 testes, incluindo casos que já existiam

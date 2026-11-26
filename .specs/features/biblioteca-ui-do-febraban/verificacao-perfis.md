# T12 — Verificação: Perfis e detalhe de Perfil (R-14)

**Data**: 2026-08-12
**Escopo**: provar ou refutar que resta divergência visual entre
`aira-demo-febraban/frontend` e `Plataform/apps/web` nas páginas de Perfis e de
detalhe de Perfil, depois das ondas 1–4.

**Método**: comparação arquivo a arquivo do código que compõe as duas páginas,
byte a byte, com os finais de linha normalizados. **Não** é uma UAT visual — as
duas bases não foram subidas lado a lado. Ver "Limite deste relatório".

---

## Resultado

| Arquivo | Estado |
| --- | --- |
| `components/ExpertCard.tsx` | **Byte-idêntico** |
| `components/PersonaProfilePreview.tsx` | **Byte-idêntico** |
| `components/SkillView.tsx` | **Byte-idêntico** |
| `components/ArtifactPreview.tsx` | **Byte-idêntico** |
| `lib/persona-profile.ts` | **Byte-idêntico** |
| `components/ExpertsExplorer.tsx` | Difere — web à frente (só refatoração) |
| `components/ExpertsExplorerPanel.tsx` | Difere — web à frente (só documentação) |
| `components/PersonaUserPreview.tsx` | Difere — web à frente (1 linha) |
| `components/ProfileHelpers.tsx` | Difere — web à frente (1 linha) + CRLF |
| `shared/PersonaProfileSections.tsx` | Difere — web à frente (firmográficos) |

**Nenhuma divergência é do febraban para o web.** Em todos os arquivos que
divergem, o `apps/web` é quem tem o código mais novo.

### Detalhe das divergências

**`ExpertsExplorer.tsx` — 350 linhas de diff, zero diferença visual.**
O web extraiu os renderers de preview (`renderProfilePreview`,
`renderExpertProfile`, `renderPersonaFile`, `renderPersonaUser`,
`renderExpertGallery`, `renderPersonaGallery`) e o núcleo compartilhado com o
`SquadsExplorer` (`findExpert`, `resolveExpertSkill`, `renderArtifactPreview`,
`renderSkillView`). A origem mantém tudo numa cascata ternária dentro do JSX. A
árvore renderizada é a mesma; o que mudou foi a complexidade cognitiva.

**`ExpertsExplorerPanel.tsx` — 19 linhas.** O web documenta `onResetSelection`,
`searchable` e `onCreateExpert` como props **reservadas** (recebidas, ainda não
consumidas) e as descarta explicitamente com `void`. A origem apenas as
desestrutura sem usar. Sem efeito de renderização.

**`PersonaUserPreview.tsx` e `ProfileHelpers.tsx` — 1 linha cada.** O web trocou
`key={i}` por uma chave derivada do conteúdo (`key={`${item}-${i}`}`). Endurece
a reconciliação do React quando a lista reordena. Regredir isso reintroduziria
um bug latente.

**`ProfileHelpers.tsx` — CRLF.** O arquivo do web tem terminadores CRLF (herança
da troca pelo web-mock, MR !274); o do febraban, LF. O `diff` cru marca as 63
linhas como diferentes e **mente**: normalizando os finais de linha, resta
exatamente a linha da chave acima.

**`PersonaProfileSections.tsx` — 41 linhas. ⭐ A regressão mais provável desta
feature, e ela não aconteceu.** O web delega os dados básicos da persona ao
`PersonaCoreDataAccordions`, que renderiza **Comportamentais, Demográficos e
Firmográficos (B2B)**. O febraban tem os campos demográficos inline e **não tem
o componente** — `PersonaCoreDataAccordions.tsx` não existe naquela base.
Copiar o arquivo da origem, como uma leitura literal do pedido sugeriria,
apagaria os acordeões firmográficos. Confirmado presente no web:
`PersonaCoreDataAccordions.tsx:72-77`.

---

## Conclusão

R-14 fechado com o resultado **negativo**: não há acabamento do
`aira-demo-febraban` faltando nas páginas de Perfis e de detalhe de Perfil. O
que essas páginas ganharam nesta feature veio das outras histórias —

- o aside novo (P1), que emoldura as duas telas;
- a resolução de avatar do Especialista em Parcerias & Ecossistema e dos
  apelidos do motor (P2), que alcança o `ExpertCard variant="detail"` pelo
  `expertBodySrc` e os membros do readout pelo `avatarSrcByName`.

Nenhuma linha de `ExpertsExplorer.tsx`, `ExpertCard.tsx`,
`PersonaProfilePreview.tsx` ou `PersonaProfileSections.tsx` foi tocada, e é
assim que deve permanecer enquanto o web estiver à frente.

## Limite deste relatório

A comparação é de **código**, não de pixels. Duas coisas que ela não cobre:

1. Divergência que venha de fora desses arquivos — tema, tokens do `@aira/ui`,
   versão de dependência. Improvável (os dois consomem o mesmo `@aira/ui`), mas
   não verificado.
2. O efeito dos **dados**: a aba Perfis do web serve os 22 agentes do corpus
   pelo backend; a do febraban serve 48 do mock. As telas podem parecer
   diferentes por conteúdo sem nenhuma diferença de componente — e isso é
   esperado, não defeito.

Uma UAT visual com as duas bases no ar continua valendo a pena antes da MR, e é
o que fecharia o critério 4 de P3 com evidência de tela.

# O entregável mora no squad: abas declaradas, sem template exclusivo

Data: 2026-10-26. Estado: proposta para o v4. No motor antigo desta branch a primeira
metade já existe desde o mesmo dia (`5fb1ea21c..27d6247f1`): `entregavel.abas` no squad,
a síntese montada pelas abas, `meta.forma` na sessão, a sala desenhando por ela e o PUT do
Studio gravando as abas, ainda sobre um template. O que é como ficou lá está na nota de
handoff 38 (`docs/handoff-backend/38-entregavel-abas-do-squad.md`); esta spec segue sendo o
alvo, com o passo que falta: o entregável sem template.
Motor: **o v4** (`apps/api-ai-squad` na develop, lido em `mjv-origin/develop` `dbcd8c34d`).
O deepagents não entra no v4. Continua a spec `2026-09-04-plano-do-squad-o-que-o-motor-precisa.md`
§9.3, que em 10/09 previu `entregavel.abas` no motor antigo e parou na loja do estúdio.

## 1. Decisão

Template exclusivo sai da biblioteca. O entregável de cada squad é uma combinação de
componentes (módulos), e essa combinação mora no squad: cabeçalho, abas, os módulos de
cada aba e os rótulos próprios. O template continua existindo só como **ponto de partida
reutilizável**, quando mais de um squad o usa (hoje, o comitê de crise).

O que sustenta a decisão, medido no acervo em 26/10:

- dos 14 squads, 10 usam um template que só eles usam; o único compartilhado é
  `readout-crisis-committee` (os três comitês de crise e a simulação de impactos);
- os 7 squads criados desde 28/09 nasceram cada um com um template novo, porque a skill
  `create-squad` gera um por squad. É costume do processo, não regra do produto;
- nenhum squad diverge do seu template, e os templates de outubro já se montam quase só
  com módulos existentes (fontes consultadas, lacunas, premissas, fora do escopo,
  veredito, validações humanas). O que se reaproveita é o módulo, não o template.

## 2. O que existe hoje no v4

Caminhos sob `apps/api-ai-squad/app/modules/` na develop.

| Camada | Comportamento | Onde |
|---|---|---|
| Squad | o entregável é só `readout_template` (um caminho) e `recipe_origin`; não há abas, módulos nem formato | `admin/domain/entities.py:206-227` (`SquadBody`) |
| Squad | o template é ligação `squad_visual_artifact` (`link_kind = readout_template`) para `visual_artifact` de categoria `readout` | `admin/infrastructure/persistence/tables.py:177`, `:271`, `:318` |
| Escrita | `SquadIn` (admin) e `PanelSquadIn` (estúdio) são `extra="forbid"`: chave nova é 422 | `admin/interfaces/http/schemas.py:539-561`, `compat/schemas.py:338-400` |
| Escrita | o admin não escreve `visual_artifact` nem a versão dele (decisão AD-25) | `docs/decisions.md:239` |
| Motor | o contrato da síntese é um JSON único, já montado, em `visual_artifact_version.context_schema`; **não há contrato por módulo nem `layout.json`** | `orchestration/infrastructure/persistence/deliverable_catalog.py:98-129`, `domain/readout_bundle.py:40-55` |
| Motor | sem template, `load` devolve `None`, o entregável não é montado e a sessão termina na síntese em markdown | `deliverable_catalog.py:113-117`, `application/engine/deliverable/service.py:184-186`, `domain/session_stream.py:449-466` |
| Motor | o HTML é o Jinja do template; `html=None` é tratado como falha de render, e aí `data` também se perde | `service.py:329-341`, `domain/deliverable_artifact.py:34-37` |
| Motor | `meta.recipe` ainda sai quando há `recipe_origin`, mas a rota de detalhe grava `"recipe": ""` fixo | `domain/deliverable/contexto.py:30-59`, `interfaces/http/compat_session_run_router.py:129` |
| Motor | a fase "Entregável" do plano só existe quando há template | `use_cases/session_stream.py:213-232` |
| Motor | **não há Apresentação** | (ausente) |
| Sala | adivinha a forma pela chave do JSON (`deliverableKind`) e pega as abas de `LAYOUTS[forma]`, escrito à mão | `apps/web/.../lib/readout.ts:342`, `readout-modules/layouts.ts:477` |
| Sala | `LAYOUTS` tem extras só de tela: `rotulos` por módulo (6 formas), `grupos: "lista"` (6 abas), `className` (1 aba, o mural) | `readout-modules/types.ts:107-127` |
| Estúdio | o bloco 4 e a aba Entregável gravam `deliverableTabs` no squad, só na loja; o PUT descarta | `studio/lib/deliverable-tabs.ts`, `studio/lib/studio-payload.ts:26` |

Os contratos por módulo (`library/visual-artifacts/modulos/<slug>/contrato.json`) e o
`layout.json` de cada template **só existem no motor antigo da `ai-squad-admin`**: nem o v4
nem o `api-ai-squad-old` da develop os têm.

Consequência que hoje ninguém vê como custo: **cada template novo exige código novo no
front** (uma regra no `kindByShape` e um layout no `LAYOUTS`), e esquecer isso não dá erro:
o entregável cai no HTML do motor dentro de um iframe.

## 3. O alvo

### 3.1 A declaração no squad

Um campo `deliverable` no squad (JSON), escrito pelo estúdio e pelo admin:

```json
{
  "template": "readout-crisis-committee",
  "cabecalho": "cabecalho-da-voz",
  "abas": [
    { "valor": "voz", "rotulo": "Voz do devedor",
      "modulos": [["numeros-do-problema", "leitura-da-voz"]] },
    { "valor": "processo", "rotulo": "Processo", "grupos": "lista",
      "modulos": ["desafio-da-sessao", ["premissas-da-estimativa", "fontes-consultadas"]] }
  ],
  "rotulos": { "matriz-de-impacto": { "linha": "Ação" } }
}
```

- As abas têm a forma do `layout.json` do motor antigo (`valor`, `rotulo`, `modulos`;
  lista dentro da lista é grupo), mais `grupos` e `rotulos`, que hoje só existem no
  `LAYOUTS` do front.
- `template` é opcional e só diz de onde a forma veio. Com abas, mandam as abas.
- `className` do mural deixa de ser da aba: vira propriedade do módulo no registro
  (`MODULOS[slug]`), que é de quem ele é.

### 3.2 Motor v4

1. **Contratos por módulo chegam ao v4.** É o pré-requisito: sem template, o motor precisa
   montar o exemplo da síntese pelos módulos, e o v4 não os tem. Proposta: cada módulo vira
   um `visual_artifact` de categoria nova `modulo`, com o `contrato.json` em
   `context_schema`, semeado por migration a partir de `crew_data/library/visual-artifacts/modulos/`
   da `ai-squad-admin`. Fica fora da escrita do admin, como os templates (AD-25).
2. **Guardar a declaração.** Uma migration com `deliverable` (JSONB) por versão do squad,
   no padrão de `migrations/versions/20261021_v4_0009_phase_inject_methods.py`; o campo
   entra em `SquadBody`, `SquadIn`/`fields_of`, `PanelSquadIn`/`merged_into`, `reader.py` e
   `writer.py`. A referência confere que todo slug das abas existe como módulo.
3. **Entregável sem template.** `ReadoutBundle` ganha a forma e passa a ter `entry` e
   `templates` opcionais. `deliverable_catalog.load` monta o `context_example` juntando os
   contratos dos módulos das abas, na ordem das abas, quando o squad declara `deliverable`;
   sem declaração, segue o template, como hoje. A estruturação por seção, o juiz e o reparo
   não mudam: já trabalham sobre o `context_example`.
4. **Sem Jinja quando não há template.** `service.py` pula o `renderer.render`; `html` vazio
   deixa de ser falha (`DeliverableArtifactContent.rendered` e `_graph_ended`), e o
   `readout_format` ganha o valor `modulos` (entregável estruturado sem HTML).
5. **A forma viaja no dado.** `build_meta` grava `meta.forma = {cabecalho, abas, rotulos}`,
   copiada da declaração no momento da sessão: mudar o squad depois não reescreve sessão
   antiga. Sobe o `DELIVERABLE_CODEC_VERSION` (`infrastructure/cache/deliverable_codec.py:13`).
6. **Plano da sessão.** A fase "Entregável" aparece com declaração ou template
   (`_deliverable_tail`).

### 3.3 Sala

1. `ReadoutComposto` recebe o layout de `data.meta.forma` quando vier, e de
   `LAYOUTS[deliverableKind(data)]` quando não vier (sessões antigas e squads de template).
2. `SquadSessionCanvas` passa a considerar "tela" todo `data` com `meta.forma`, mesmo de
   forma não reconhecida. O iframe fica só para sessão antiga sem forma reconhecida.
3. Baixar em `.md`: com a forma vindo do squad, a exportação passa a percorrer
   `meta.forma` (as abas e os módulos), cada módulo escrevendo a sua parte. O conserto das
   formas que hoje baixam só o título (voz, case, consulta, quali) foi feito à parte, em
   26/10, no padrão atual por forma.

### 3.4 Estúdio

1. O PUT do squad passa a levar `deliverable` (`studio-payload.ts` deixa de descartar
   `deliverableTabs`). O bloco 4 e a aba Entregável já gravam na loja; a tela não muda.
2. Escolher um template na biblioteca **copia** cabeçalho, abas e rótulos para o squad.
   Depois disso a edição é do squad, e o template não muda. A troca é prospectiva: sessão
   já gerada não muda.
3. A biblioteca de templates mostra só os reutilizáveis.

### 3.5 Apresentação

O v4 não tem Apresentação. Quando ela chegar ao v4, os slides entram na mesma declaração
(`deliverable.apresentacao.slides`, a forma do `layout.json` antigo), e não num template.
Fora desta spec.

## 4. Migração do acervo

1. Para cada squad de template exclusivo que existir no v4, gravar `deliverable` com as
   abas do `layout.json` do template (motor antigo) mais os `rotulos` e `grupos` do
   `LAYOUTS` do front. Um script, conferido pelo teste de paridade do front
   (`paridade.test.tsx`): o documento de cada sessão de exemplo tem de sair idêntico.
2. Desligar o `readout_template` desses squads e tirar os templates exclusivos do
   `visual_artifact`, no mesmo passo.
3. `LAYOUTS` e `kindByShape` ficam para as sessões antigas, que não têm `meta.forma`.
4. A skill `create-squad` (`aira-v1`) deixa de gerar template: grava a declaração.

Ficam como template: `readout-crisis-committee` (4 squads) e
`readout-qualitative-research` (a Pesquisa Quali o usa pela tela).

## 5. Em aberto

1. **Quais dos 14 squads existem no v4.** Os squads de outubro nasceram na `ai-squad-admin`;
   o porte para o v4 (envio 9, `flint-squad-completo`) precisa ser conferido antes do
   script do §4.
2. **Onde os contratos por módulo moram no v4** (§3.2, item 1): categoria nova no
   `visual_artifact` ou tabela própria. A proposta reaproveita a tabela e o cache que já
   existem; decidir com quem cuida do v4.
3. **Rótulos por módulo**: confirmar que nenhum precisa ir ao prompt (hoje o Jinja os
   escreve direto no HTML; sem template, só a tela os usa).

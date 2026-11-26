# Item 11: renda e investimento como número, com molde fixo

Base: mac-origin/develop fac80615f

## Sintoma

O campo "Renda Familiar" muda de formato a cada geração ("R$ 8.200 por mês; investimentos de R$ 28.000", "R$ 13.900 por mês; R$ 44.000 investidos", "Investimentos: R$ X"). Qualquer leitor do texto quebra. A causa apontada: o texto sai da LLM, sem molde. A proposta: renda e investimento como números no dado da persona e o texto montado por molde; melhor ainda, "Investimento" como linha própria na Demografia.

## O que o código mostra

- **Não existe campo de investimento.** O schema da Fase 2 tem um só campo de dinheiro: `renda_familiar: str`, "Valor exato da renda familiar." (`apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/application/geracao/schemas_v3.py:414`; cópia na layer em `apps/microservices/layers/aira-persona-domain-layer/python/gerador_personas.py:61`). O investimento só aparece porque o briefing do grupo fala dele, e a LLM o enfia no único campo que tem. A proposta fala em "converter para número"; na verdade é um campo novo.
- O texto vai direto da LLM para o perfil, sem tratamento: `model_dump()` em `_perfil_v3_para_flat` (`application/geracao/gerador_personas.py:996-1012`, linha `:998`); na layer, o mesmo achatamento em linha em `python/gerador_personas.py:628-646`. Causa confirmada.
- A correção de aderência não toca na renda (`gerador_personas.py:390-399`; teste `tests/unit/test_briefing_na_geracao.py:268`).
- Os dois schemas da Fase 2 já divergem nas descrições (`AtributoPersonaV3.chave` e `.valor`: `schemas_v3.py:437-439` × layer `python/gerador_personas.py:84-87`). Não há teste que compare os schemas; os testes de paridade comparam prompt, cotas e faixa etária (`test_briefing_na_geracao.py:548`, `:554`, `:561`, `:606`), nunca os schemas.

Quem lê `renda_familiar` hoje.

Backend (API):
- `application/geracao/camada_psicografica.py:682`, `_cabecalho_identidade`, a primeira linha do prompt de simulação (chamado em `:1319`): "renda familiar {renda}".
- `camada_psicografica.py:1065` e `:1074`, `_id_block`, que entra em todos os prompts psicográficos.
- `camada_psicografica.py:2574`, `_perfil_para_demografia`: copia para `demografia.socioeconomico.renda_familiar`.
- `camada_psicografica.py:1826`, texto de prompt da linha do tempo ("como a renda_familiar e a classe_social flutuaram").
- `application/roteiro.py:261`, prompt da entrevista: "Renda Familiar: ...".
- `domain/persona_dados.py:545`, campo `rendaFamiliar` da ficha (`socio.renda_familiar` ou `perfil_basico.renda_familiar`); `:266`, rótulo "renda familiar" na lista de deduplicação.
- `schemas_v3.py:794`, `PersonaDetalheResponse.rendaFamiliar: Optional[str]`.
- `adapters/http/routes/personas.py:336-376`, `bulk-export`: devolve o JSON `dados` inteiro, então qualquer campo novo sai no export.
- `adapters/http/routes/personas.py:121`, `PUT /preview/{id}`: grava o perfil editado do preview.

Backend (layer): `python/camada_psicografica.py:1086` (prompt de simulação) e `:531` (texto de prompt).

Não lê: `adapters/pdf/pdf_export.py`. É o PDF da entrevista, e a linha da persona só tem gênero, idade, ocupação, cidade e classe (`:39-66`). O PDF das fichas é o do grupo, gerado no front.

Front `apps/web` (só onde é lido):
- `src/features/users/types.ts:40` (`rendaFamiliar: string`).
- `src/components/shared/PersonaCoreDataAccordions.tsx:59` (card, "Renda Familiar").
- `src/lib/export-persona.ts:72` (PDF do grupo).
- `src/lib/export-research-pdf.ts:409` (PDF da pesquisa).
- `src/components/shared/PersonaSectionEditModal.tsx:129` e `src/hooks/use-persona-editing.ts:76` (edição).
- `src/features/workspaces/services/artifact-service.ts:107` e `src/features/research/lib/entrevista-persona.ts:23`.
- `src/features/review/lib/map-atributos-to-chips.ts:12` cita `renda_familiar`, mas é o chip do grupo (faixa da Fase 1), não o campo da persona.

## Crítica

- A direção está certa: número no dado, texto pelo molde.
- "Investimento como linha própria" exige mudar o contrato da ficha e o front ao mesmo tempo. Se o backend tirar o investimento do texto antes do front ter a linha, o investimento some do card e do PDF, e quem lê o texto perde o valor de vez. Fazer em dois passos:
  - **Passo 1, só backend:** números no perfil e `renda_familiar` montado por um molde só, com o investimento no fim. Nada muda no contrato nem no front. Quem lê o texto passa a achar sempre o mesmo formato.
  - **Passo 2, com o front:** a ficha expõe os números e o front ganha a linha "Investimento", que só aparece quando houver valor. Só então o molde tira o sufixo.
- O gerador serve a qualquer briefing, de qualquer tema. O investimento tem de ser opcional e só preenchido quando o briefing do grupo falar de investimento ou patrimônio. Nos outros grupos, o card não muda.
- Número no structured output tem risco: a LLM pode mandar `"R$ 8.200"`, `8200.0` ou `8.2`. Com `int` puro, o lote inteiro falha na validação e cai no retry e no top-up (`gerador_personas.py:1094-1103`). Um validador que aceite o texto e o float inteiro evita perder o lote por um deslize.
- Edição no preview: se alguém editar o texto da renda, os números ficam velhos. Ao salvar o preview, reler o texto ou apagar os números.
- O item 5 depende deste: com o número no perfil, a conferência classe × renda não precisa ler texto. Fazer o 11 antes do 5, ou pôr o leitor de texto do 5 como plano B.

## Correção

### Passo 1 (backend)

1. Schema da Fase 2, nas duas cópias:
   - `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/application/geracao/schemas_v3.py:414`
   - `apps/microservices/layers/aira-persona-domain-layer/python/gerador_personas.py:61`

   Trocar `renda_familiar: str` por:

   ```python
   renda_familiar_mensal: int = Field(..., description="Renda familiar mensal em reais, só o número inteiro, sem R$ e sem ponto (ex.: 8200).")
   investimentos: Optional[int] = Field(None, description="Total aplicado em investimentos, em reais, só o número inteiro (ex.: 120000). Preencha só se o briefing do grupo falar de investimentos, aplicações ou patrimônio; senão null.")

   @field_validator("renda_familiar_mensal", "investimentos", mode="before")
   @classmethod
   def _reais(cls, v):
       return coerencia_perfil.para_reais(v)   # "R$ 8.200" → 8200; 8200.0 → 8200; None → None
   ```

   Mesmo texto de descrição nas duas cópias.

2. Molde em `coerencia_perfil.py` (arquivo idêntico nas duas cópias, guardado por `tests/unit/test_coerencia_local_ocupacao.py:279` `test_modulo_identico_na_layer`):

   ```python
   def formatar_reais(n: int) -> str:
       return "R$ " + f"{n:,}".replace(",", ".")

   def montar_renda(d: dict) -> None:
       """`renda_familiar` (texto do card) a partir dos números, por molde fixo.
       Sem número, o texto fica como veio (personas antigas, fixtures)."""
       renda = d.get("renda_familiar_mensal")
       if not isinstance(renda, int) or renda <= 0:
           return
       texto = f"{formatar_reais(renda)} por mês"
       inv = d.get("investimentos")
       if isinstance(inv, int) and inv > 0:
           texto += f"; investimentos de {formatar_reais(inv)}"
       d["renda_familiar"] = texto
   ```

   `para_reais` usa o mesmo leitor do item 5 (`ler_renda_mensal`) para texto; float com parte inteira vira `int`; o resto vira `None` (e o campo obrigatório falha, como hoje).

3. Chamar o molde no achatamento, logo depois do `model_dump()`:
   - API: `gerador_personas.py:998`, em `_perfil_v3_para_flat`: `coerencia_perfil.montar_renda(d)`.
   - Layer: `python/gerador_personas.py:631`, mesma linha.

   O campo `renda_familiar` continua existindo no perfil, com o texto do molde. Todos os leitores da lista acima seguem funcionando sem mudança, e os prompts psicográficos passam a ver sempre o mesmo formato.

4. Preview: em `application/preview_service.py:61` (`atualizar`), se o perfil editado trouxer `renda_familiar` diferente do molde dos números, reler com `ler_renda_mensal` e regravar `renda_familiar_mensal`; o investimento editado à mão sai do número (`investimentos = None`) e fica só no texto.

### Passo 2 (com o front)

- `schemas_v3.py:779-810`, `PersonaDetalheResponse`: `rendaFamiliarMensal: Optional[int] = None` e `investimentos: Optional[int] = None`.
- `persona_dados.py:545`, `_bloco_identificacao`: preencher os dois a partir de `perfil_basico`.
- Os goldens `tests/unit/goldens/detalhe_*.json` ganham as duas chaves. É mudança de contrato, não refatoração: regravar com essa justificativa no commit (a regra de não regravar, `tests/unit/test_gerador_personas_caracterizacao.py:13`, vale para refatoração).
- O front lê os campos nos pontos listados acima (tipo, card, PDF do grupo, PDF da pesquisa). A linha "Investimento" só aparece com `investimentos` preenchido; num grupo cujo briefing não fala de investimento, o card não ganha linha nova. Quando a linha existir lá, tirar o sufixo `; investimentos de ...` de `montar_renda`.

## Testes

Em `tests/unit/test_coerencia_local_ocupacao.py` (ou num `test_coerencia_renda.py` novo no mesmo padrão, `cp.` direto):

| Nome | Entrada | Esperado |
|---|---|---|
| `test_formatar_reais` (parametrize) | 950; 8200; 1250000 | `"R$ 950"`; `"R$ 8.200"`; `"R$ 1.250.000"` |
| `test_montar_renda_com_investimento` | `{"renda_familiar_mensal": 8200, "investimentos": 28000}` | `renda_familiar == "R$ 8.200 por mês; investimentos de R$ 28.000"` |
| `test_montar_renda_sem_investimento` | `{"renda_familiar_mensal": 13900, "investimentos": None}` | `"R$ 13.900 por mês"` |
| `test_montar_renda_sem_numero_mantem_o_texto` | `{"renda_familiar": "R$ 5.000"}` | dict igual |
| `test_para_reais` (parametrize) | `"R$ 8.200"`; `8200.0`; `8200`; `None`; `"sem dado"` | 8200; 8200; 8200; `None`; `None` |

Achatamento, no padrão de `_persona_v3` de `tests/unit/test_gerador_perfis_retry.py:24`:
- `test_perfil_v3_para_flat_monta_renda_pelo_molde`: persona com `renda_familiar_mensal=8200, investimentos=28000`; `GeradorPersonas._perfil_v3_para_flat(p, "B2C", False)` tem `renda_familiar == "R$ 8.200 por mês; investimentos de R$ 28.000"`, `renda_familiar_mensal == 8200` e `investimentos == 28000`.
- `test_schema_da_fase2_aceita_renda_em_texto`: `sc.DemografiaIndividualV3(..., renda_familiar_mensal="R$ 8.200")` valida com 8200.

Paridade com a layer, em `tests/unit/test_briefing_na_geracao.py`, ao lado de `test_layer_e_api_chamam_a_llm_com_o_mesmo_prompt` (`:561`), usando a mesma fixture `layer` (`:521`):
- `test_schema_da_fase2_tem_os_mesmos_campos_na_layer`: `sc.DemografiaIndividualV3.model_fields.keys() == layer.DemografiaIndividualV3.model_fields.keys()`. Só nomes, porque as descrições já divergem em outro modelo.
- `test_layer_e_api_montam_a_mesma_renda`: o mesmo LLM falso dos dois lados (como em `:561-583`), com números na persona; `renda_familiar` igual nas duas listas de perfis.

Fixtures que constroem `DemografiaIndividualV3` e precisam do campo novo (sem ele, `ValidationError`; o `renda_familiar=` antigo é ignorado em silêncio, porque o modelo aceita campo extra):
- `tests/unit/test_gerador_perfis_retry.py:27-37`
- `tests/unit/test_briefing_na_geracao.py:289-292`
- `apps/microservices/layers/aira-persona-domain-layer/tests/test_gerador_personas.py:30-41`

As fixtures em dict com `renda_familiar` em texto (`test_persona_count_reconciliation.py:27`, `test_camada_engine.py:131`, `test_roteiro_caracterizacao.py:104`, `test_prompt_simulacao_caracterizacao.py:60`, `test_persona_detalhe_caracterizacao.py:48`) seguem verdes: sem número, o molde não mexe no texto.

## Aceite

- `pytest tests/unit` verde em `apps/api-personas-sinteticas-quali`, e os testes da layer em `apps/microservices/layers/aira-persona-domain-layer/tests`.
- Layer publicada (a geração assíncrona usa o achatamento da layer).
- Regerar um grupo cujo briefing fala de investimento e exportar o PDF: "Renda Familiar" sai no molde exato em todas as personas ("R$ X por mês; investimentos de R$ Y").
- Regerar um grupo de outro tema: "Renda Familiar" sai como "R$ X por mês" e nenhuma persona traz investimento.
- `bulk-export` de uma persona nova traz `renda_familiar_mensal` e `investimentos` como inteiros.
- Personas antigas abrem com o texto de antes.
- Grupo de outro tema (sem investimento no briefing): `investimentos` nulo e o card igual ao de hoje.

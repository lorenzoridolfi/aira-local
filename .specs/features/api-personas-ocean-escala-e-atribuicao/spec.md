# Personalidade (OCEAN): escala certa e número coerente com o texto

Pedido (11/11/2026), item 2 da revisão da geração de personas.
Branch `fix/api-personas-ocean-escala-e-atribuicao` (sobre `develop`).

## Problema (comprovado no código e no banco)

1. **Escala (prioridade).** O sorteio (`generate_psychological_profile`) grava inteiros 1–10.
   `normalize_ocean` (persona_dados.py:147) e `_nivel_ocean` (camada_psicografica.py:438) decidem a
   escala por `v > 1.0`; o inteiro `1` cai na escala 0–1 e vira **1.0 = 100%** na ficha e "alto" na
   entrevista. O traço mínimo vira máximo.
   - Banco local (11/11): `personas.dados` é `text` (JSON); `json.loads` devolve `1` como `int` e
     `1.0` como `float` — **a distinção existe**. Em 5 170 valores de `ocean_big_five`: 502 são o
     inteiro `1` (todos exibidos como 100%), 2 são o float `1.0` (legado 0–1, máximo legítimo).
2. **Número contradiz o texto.** O OCEAN é sorteado depois da narrativa e o prompt de
   `gerar_personalidade_e_axiomas` manda copiá-lo como "fato imutável" (Eduardo, que confere tudo na
   calculadora, sai com Conscienciosidade 3/10).

## Requisitos

### (a) Escala
- **OC-01** `normalize_ocean`: `int` (não `bool`) → escala 1–10 (`v/10`); `float` ≤ 1 → escala 0–1
  (como está); `float` > 1 → 1–10 (legado). String numérica segue a mesma regra pela forma
  (`"1"` → 1–10, `"1.0"`/`"0.3"` → 0–1). Inválido/None → 0.5 (como está).
- **OC-02** `_nivel_ocean` e `_descricao_ocean` usam a mesma regra: `1` → "baixo (1/10)";
  `1.0` → "alto (1.00)".
- **OC-03** Idem na layer `aira-persona-domain-layer` (`_ocean_descr` / `_nivel`).
- **OC-04** Vale para personas já criadas (a ficha e a entrevista leem o valor a cada vez) — sem
  migração de dados.

### (b) Atribuição pelo modelo
- **OC-05** O prompt de `gerar_personalidade_e_axiomas` (API e layer) deixa de enviar o sorteio e
  manda o modelo **atribuir** cada traço de 1 a 10 a partir da narrativa e dos atributos, usando a
  escala inteira (1–4 baixo, 5–6 médio, 7–10 alto) quando o texto sustentar.
- **OC-06** Para cada traço, `analise_sintese` cita entre aspas um trecho da narrativa/atributos que
  justifica o número (formato `Traço (n/10): "trecho" — por quê`).
- **OC-07** Sucesso do modelo grava `personalidade.ocean_origem = "atribuido_llm_v1"`; no fallback
  (erro do LLM) o sorteio continua valendo e grava `ocean_origem = "sorteio"`.
- **OC-08** Iguais: narrativa, estrutura do schema (`PersonalidadeEAxiomasV3` — só o texto de
  descrição "copiados do input" passa a "atribuídos"), assinatura `gerar_personalidade_e_axiomas(
  perfil_acc, big_five)`, número de chamadas LLM (o `big_five` sorteado vira só fallback).

## Fora de escopo
Cotas, `coerencia_perfil.py`, narrativa, front, prompt da entrevista (`roteiro.py`, `_bloco_*`).

## Aceite (nova geração de 8 personas)
- Percentual da ficha = valor gravado (`n/10`).
- ≤ 2 contradições número × texto em 40 traços (hoje 8).
- Cada traço com um trecho que o justifique.
- Casos atuais de `test_normalize_ocean` continuam iguais.

## Resultado do aceite (11/11, local, LLM real, prompt novo)
8 personas mais recentes do banco local (grupo 60+), passo `gerar_personalidade_e_axiomas` rodado
de novo sem gravar (script no scratchpad da sessão):
- 40/40 traços: número na linha da justificativa = valor gravado = % da ficha.
- 40/40 com trecho citado; 38/40 literais na narrativa/atributos (2 parafraseados com "...").
- 0 contradições claras número × texto na leitura (o sorteio antigo tinha várias, ex. Conscienciosidade
  1–3 em quem "confere tudo").
- Atenção: distribuição 3–9 (nenhum 1, 2, 8, 10) e Conscienciosidade 9 nas 8 — reflete narrativas
  homogêneas do grupo; diversidade de OCEAN agora depende da diversidade da narrativa.

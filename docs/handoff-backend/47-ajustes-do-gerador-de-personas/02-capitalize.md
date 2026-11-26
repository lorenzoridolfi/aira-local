# Item 2: o valor comportamental perde a caixa das siglas

Base: mac-origin/develop fac80615f

## Sintoma

Na ficha da persona, o valor comportamental perde a caixa das siglas. `domain/persona_dados.py:252` usa `str.capitalize()`, que põe em minúscula tudo depois da primeira letra. "Prefere PIX" vira "Prefere pix" na ficha. A proposta é trocar por `v[:1].upper() + v[1:]`.

## O que o código mostra

- `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/domain/persona_dados.py:252`, dentro de `atributos_comportamentais_frontend` (`:231`):
  `"valor": str(a["valor"]).replace("_", " ").capitalize(),`
  A linha e a causa conferem.
- O valor gravado já vem com a caixa do chip. `_corrigir_comportamentais` recopia a tag do grupo quando o valor da LLM é válido (`application/geracao/gerador_personas.py:881-884`; na layer, `python/gerador_personas.py:538-540`). Então "Compra pelo app e confere no SAC" está certo no banco de dados e só se perde na leitura.
- A transformação é feita na leitura, não na gravação. Quem chama `atributos_comportamentais_frontend`:
  - `persona_dados.py:611`, campo `atributosComportamentais` do `perfil_detalhe` (ficha da persona, `GET /personas/{id}`).
  - `application/entrevista_service.py:722` e `:1312`, fichas das personas no resultado da entrevista.
- No front, esse campo é só exibido, sem outra transformação: `components/shared/PersonaCoreDataAccordions.tsx:35`, `lib/export-persona.ts:45` (PDF do grupo) e `lib/export-research-pdf.ts:417`.
- Os atributos demográficos e firmográficos custom já preservam o valor exato (`persona_dados.py:281-298`, comentário em `:284-287`). O comportamental é o único que mexe na caixa.
- A layer `aira-persona-domain-layer` não tem `persona_dados.py` nem `.capitalize()` (git grep vazio). Esta correção é só na API. Não há teste de paridade a mexer.

## Crítica

- A proposta está certa e é a menor possível.
- Vantagem: como a transformação é na leitura, a correção vale para todas as personas já gravadas. Não precisa regerar nem regravar grupos por causa deste item (se houver regravação, é por causa do item 1).
- Efeito colateral único: valor gravado todo em maiúscula ou em Title Case passa a sair como veio. Hoje "ALTA" sai "Alta"; depois, "ALTA". Como o valor é recópia da tag do chip, isso só aparece se o próprio chip estiver assim. É o comportamento desejado (o chip manda), mas muda a saída, e o teste deve dizer isso.
- `nome` continua com `titlecase_ptbr` (`:251`), sem mudança.
- Vale proteger espaço no começo: `" pix"` com `v[:1].upper()` não muda nada. Um `strip()` antes resolve.

## Correção

Arquivo único: `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/domain/persona_dados.py`.

1. Função auxiliar perto de `titlecase_ptbr` (`:129`):

```python
def primeira_maiuscula(texto: str) -> str:
    """Só a primeira letra em maiúscula; o resto fica como veio (siglas: SAC, INSS, PIX)."""
    t = str(texto).strip()
    return t[:1].upper() + t[1:]
```

2. Na linha `:252`:

```python
"valor": primeira_maiuscula(str(a["valor"]).replace("_", " ")),
```

3. Atualizar a docstring de `atributos_comportamentais_frontend` (`:233-236`): "`valor` fica em sentence case" vira "`valor` ganha só a primeira letra em maiúscula, o resto como veio".

## Testes

Em `apps/api-personas-sinteticas-quali/tests/unit/test_persona_dados.py`, perto de `test_perfil_detalhe_atributos_comportamentais_pairs` (`:167`), no mesmo padrão (`dados` em dict, compara a lista de pares):

| Nome | Entrada (`valor`) | Saída esperada |
|---|---|---|
| `test_atributos_comportamentais_frontend_preserva_sigla` | `"Compra pelo app e confere no SAC"` | igual à entrada |
| `test_atributos_comportamentais_frontend_so_a_primeira_letra` | `"prefere PIX ao cartão"` | `"Prefere PIX ao cartão"` |
| `test_atributos_comportamentais_frontend_nao_rebaixa_maiusculas` | `"ALTA"` | `"ALTA"` (documenta a mudança) |
| `test_atributos_comportamentais_frontend_tira_espaco_da_ponta` | `"  usa PIX"` | `"Usa PIX"` |

Os testes existentes continuam verdes sem mudança: `compra_frequente` ainda vira `"Compra frequente"` (`:185`) e `"Alta"` fica `"Alta"`. O golden `tests/unit/goldens/detalhe_b2c_completo.json` tem `"Planejadora"`, que não muda.

Rodar: `pytest tests/unit/test_persona_dados.py tests/unit/test_persona_detalhe_caracterizacao.py` dentro de `apps/api-personas-sinteticas-quali`.

## Aceite

- Abrir uma persona já gerada (sem regerar) cujo valor comportamental tenha sigla: "Dados comportamentais" mostra a sigla em maiúscula.
- Exportar o PDF do mesmo grupo: a sigla sai igual ao chip em todas as personas que a têm.
- `git grep -n 'capitalize()' -- apps/api-personas-sinteticas-quali/src` não acha mais nada em `persona_dados.py`.

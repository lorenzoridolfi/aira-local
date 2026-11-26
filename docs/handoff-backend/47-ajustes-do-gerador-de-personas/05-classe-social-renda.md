# Item 5: classe social que a renda contradiz

Base: mac-origin/develop fac80615f

## Sintoma

Pela tabela do gerador (`gerador_personas.py:541`), numa amostra de 16 personas, 6 têm classe errada para a renda; em outra, 3 de 16 (amostras geradas em hml em 12/11). A causa provável é `_corrigir_classe_social` (`:799`), que só confere a classe contra as tags do grupo. A proposta: com renda numérica, a classe sai da renda; a tag do grupo só limita o conjunto; fora do permitido, registrar no relatório.

## O que o código mostra

- A tabela existe em `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/application/geracao/gerador_personas.py:541-545`:
  A acima de R$ 25,2 mil; B de R$ 8,1 mil a R$ 25,2 mil; C de R$ 3,4 mil a R$ 8,1 mil; D/E até R$ 3,4 mil.
  Ela está no prompt da **Fase 1** (`_gerar_atributos`, `:468`), que monta os chips do grupo. Não fala de unidade (familiar ou per capita) nem de fonte. Os limites se sobrepõem em 8,1 mil e 3,4 mil.
- A **Fase 2**, que escreve a renda de cada persona, não recebe essa tabela. O prompt `montar_prompt_perfis` (`:264-337`) só pede, na diretriz 2 (`:323`), que "a profissão, o cargo, a renda e a localização [...] devem ser compatíveis com a classe social e a escolaridade". Na layer, a mesma frase está em `python/gerador_personas.py:351`. É metade da causa: a LLM nunca viu os cortes.
- `_corrigir_classe_social` (`gerador_personas.py:799-803`) compara só tokens de classe (`_classe_tokens`, `:78-85`) com os das tags. Não olha a renda. A linha e a causa conferem.
- Na layer não há método com esse nome. A mesma regra está em linha dentro de `_validar_e_corrigir_perfis`: `apps/microservices/layers/aira-persona-domain-layer/python/gerador_personas.py:461-469`.
- A renda **nunca é número**. O schema da Fase 2 é `renda_familiar: str`, "Valor exato da renda familiar" (`application/geracao/schemas_v3.py:414`; layer `python/gerador_personas.py:61`). O que chega é texto como "R$ 8.200 por mês; aluguel de R$ 1.900". A regra não pode ser "quando a renda é número"; tem de ser "quando a renda se deixa ler como um valor".
- Unidade: o único dado de renda da persona é a renda familiar mensal. Fase 1 descreve o chip como "renda mensal total da unidade familiar" (`schemas_v3.py:379`), Fase 2 como "renda familiar" (`:414`) e o card diz "por mês". Não há tamanho do domicílio no perfil (só `numero_filhos`), então per capita nem é calculável. A comparação tem de ser com renda familiar mensal.
- A renda do grupo (chip "R$ 8,1 mil a R$ 15 mil") é só informativa e nunca vira a renda da persona (`gerador_personas.py:390-399`, teste `tests/unit/test_briefing_na_geracao.py:268` `test_correcao_nao_sobrescreve_renda_nem_vira_custom`).
- Em B2C, `classe_social` sempre está nos chips: quando a Fase 1 não traz, entra o default `["B1", "B2", "C1"]` (`gerador_personas.py:381`, `:614`). A regra nova roda em todo grupo B2C. Em B2B não há classe.
- A correção roda logo depois da Fase 2 e antes das etapas psicográficas (`gerador_personas.py:1130-1131`; layer `:673`). O que for corrigido aqui chega às etapas seguintes: `_id_block` em `camada_psicografica.py:1074` e `perfil_voz(..., classe)` em `:1080`.

## Crítica

- Direção certa: a correção tem de cruzar classe e renda, de forma determinística.
- A proposta simplifica três pontos:
  1. A renda é texto. Precisa de um leitor, e de uma regra para o que ele não lê.
  2. A Fase 2 não vê a tabela. Sem pôr os cortes no prompt, a correção vai trabalhar em quase toda geração.
  3. "Classe sai da renda" quebra a cota. Se o chip de classe tem porcentagem, a Fase 2 recebe a DISTRIBUIÇÃO-ALVO (`gerador_personas.py:228-248`) e o mix do grupo é desenho do usuário. Trocar a classe pela renda muda o mix. Na amostra com 6 erros, as trocas tiram 2 personas da A. Num grupo com A em 13%, a A some.
- "Registrar no relatório em vez de trocar" deixa a contradição na ficha. O aceite (16/16) não fecha com isso.
- Proposta: regra única, com dois ramos.
  - **Chip de classe sem porcentagem e classe da renda permitida pelo grupo:** troca a classe (como na proposta). A renda da LLM fica.
  - **Chip com porcentagem, ou classe da renda fora dos chips:** a classe fica e a renda vai para dentro da faixa da classe. É o mesmo padrão de `_corrigir_idade` (`gerador_personas.py:805-825`), que puxa a idade para a faixa em vez de trocar a faixa.
  - Assim o caso "fora do permitido" sempre se resolve, e a cota do usuário nunca é tocada.
- Risco do segundo ramo: rendas empilhadas na borda (R$ 8.000, R$ 8.100, R$ 25.300). Para não piorar, o ponto dentro da faixa varia pelo índice da persona (passos de R$ 100), como o rodízio já faz nos outros campos.
- Texto do relatório: a `descricao` da Fase 2 é escrita antes da correção. Se citar o valor da renda, fica o valor antigo. É raro (1 a 2 frases sobre o perfil), mas vale olhar no aceite.
- Unidade e fonte: escrever "renda familiar mensal" na linha da tabela (`:541`) e confirmar a fonte com quem escreveu o prompt. Se a fonte for per capita, os cortes inteiros estão errados para este uso.

## Correção

Pôr a lógica em `coerencia_perfil.py`, que é o mesmo arquivo nas duas cópias e já tem teste de igualdade byte a byte (`tests/unit/test_coerencia_local_ocupacao.py:279` `test_modulo_identico_na_layer`). Assim a API e a layer não divergem.

Arquivos:
- `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/application/geracao/coerencia_perfil.py`
- `apps/microservices/layers/aira-persona-domain-layer/python/coerencia_perfil.py` (cópia idêntica; copiar o arquivo, não editar duas vezes)

1. Em `coerencia_perfil.py`, uma seção nova "Renda × classe", depois de "Ocupação" (`:279-383`). Só stdlib, como o resto do arquivo (`:16`).

```python
# R$/mês, renda familiar. Mesma tabela do prompt da Fase 1
# (gerador_personas.py:541-545), com as bordas resolvidas:
# D/E até 3.400; C de 3.401 a 8.099; B de 8.100 a 25.200; A acima de 25.200.
FAIXAS_RENDA = {"A": (25_201, None), "B": (8_100, 25_200), "C": (3_401, 8_099), "D": (0, 3_400)}

def letra_da_classe(valor) -> Optional[str]:
    """'B1' → 'B'; 'Classe C' → 'C'; 'D/E' e 'E' → 'D' (mesma faixa). Sem letra → None."""

def classe_da_renda(reais: int) -> str:
    """Letra da faixa em FAIXAS_RENDA."""

def ler_renda_mensal(texto) -> Optional[int]:
    """Primeiro valor em reais do primeiro trecho que não fala de investimento.
    Trechos separados por ';' ou quebra de linha; trecho com 'invest', 'aplica'
    ou 'patrim' é pulado. Aceita 'R$ 8.200', 'R$ 8.200,00', 'R$ 8,2 mil'.
    Faixa ('R$ 8.000 a R$ 15.000', 'R$ 8.000 - R$ 15.000'), salário mínimo,
    'Não informado' ou sem número → None."""

def corrigir_renda_e_classe(p, i, tags, relatorio, nome) -> None:
    texto = p.get("renda_familiar")
    letra = letra_da_classe(p.get("classe_social"))
    if not str(texto or "").strip() or letra is None:
        return                                   # sem renda: nada a conferir, nada no relatório
    reais = ler_renda_mensal(texto)
    if reais is None:
        relatorio.append(f"{nome}: renda '{texto}' sem valor legível; classe {letra} não conferida")
        return
    da_renda = classe_da_renda(reais)
    if da_renda == letra:
        return
    permitidas = [t for t in tags if letra_da_classe(t) == da_renda]
    if permitidas and not getattr(tags, "distribuicao", None):
        nova = permitidas[i % len(permitidas)]
        relatorio.append(f"{nome}: classe '{p.get('classe_social')}' → '{nova}' (renda R$ {reais})")
        p["classe_social"] = nova
        return
    novo = _para_dentro(reais, FAIXAS_RENDA[letra], i)   # passos de R$ 100, varia por i
    relatorio.append(f"{nome}: renda R$ {reais} → R$ {novo} (classe {letra})")
    p["renda_familiar"] = _trocar_primeiro_valor(texto, novo)
```

`_para_dentro`: abaixo da faixa, sobe para o primeiro múltiplo de 100 dentro dela mais `100 * (i % 5)`; acima, desce para o último múltiplo de 100 dentro dela menos `100 * (i % 5)`. Para A não há teto. `_trocar_primeiro_valor` reescreve só o primeiro valor do texto no formato "R$ 8.000" e mantém o resto ("por mês; aluguel de R$ 1.900"). Se o item 11 já estiver feito, grava o campo numérico e remonta o texto pelo molde.

2. Chamar logo depois da correção de classe, para usar a classe final.
   - API, `gerador_personas.py:919-920`, em `_corrigir_perfil`:
     ```python
     if "classe_social" in demo:
         self._corrigir_classe_social(p, i, demo["classe_social"], relatorio, nome)
         coerencia_perfil.corrigir_renda_e_classe(p, i, demo["classe_social"], relatorio, nome)
     ```
   - Layer, `python/gerador_personas.py:462-469`: a mesma chamada no fim do bloco `if "classe_social" in demo:`.
   - `demo["classe_social"]` já chega como `_TagsComCota` (`gerador_personas.py:972`; layer `:442`), então `distribuicao` diz se há cota.

3. Recomendado, para a correção trabalhar menos: pôr os cortes na diretriz 2 da Fase 2 (`gerador_personas.py:323`), por exemplo "Classe pela renda familiar mensal: A acima de R$ 25,2 mil; B de R$ 8,1 mil a R$ 25,2 mil; C de R$ 3,4 mil a R$ 8,1 mil; D/E até R$ 3,4 mil." Mudar igual na layer (`python/gerador_personas.py:351`). O teste de paridade do prompt falha se as duas cópias divergirem: `tests/unit/test_briefing_na_geracao.py:548` `test_paridade_do_prompt_da_fase2_com_a_layer` e `:561` `test_layer_e_api_chamam_a_llm_com_o_mesmo_prompt`. Os dois carregam `gerador_personas.py` da layer pelo caminho (`:514-533`) e comparam system e user.

4. Na Fase 1 (`gerador_personas.py:541`), trocar "_Classes (Brasil - 2024):" por "_Classes por renda familiar mensal (Brasil - 2024):". Fase 1 só existe na API.

## Testes

Arquivo novo `apps/api-personas-sinteticas-quali/tests/unit/test_coerencia_renda_classe.py`, no padrão de `test_coerencia_local_ocupacao.py`: `from personas_sinteticas_quali.application.geracao import coerencia_perfil as cp`, fixture `gerador` com `GeradorPersonas(camada=SimpleNamespace(model="dummy"))` e um `_atributos(...)` que monta a categoria demográfica.

Funções puras (`cp.`):

| Nome | Entrada | Saída |
|---|---|---|
| `test_ler_renda_mensal` (parametrize) | `"R$ 8.200 por mês; aluguel de R$ 1.900"` | `8200` |
| | `"R$ 13.900 por mês; patrimônio de R$ 300.000"` | `13900` |
| | `"Aplicações: R$ 50.000; renda de R$ 8.000"` | `8000` |
| | `"R$ 8,2 mil"` / `"R$ 8.200,00"` | `8200` |
| | `"R$ 8.000 a R$ 15.000"`, `"8 salários mínimos"`, `"Não informado"`, `""`, `None` | `None` |
| `test_classe_da_renda_nas_bordas` | 3400, 3401, 8099, 8100, 25200, 25201 | D, C, C, B, B, A |
| `test_letra_da_classe` | `"B1"`, `"Classe C"`, `"D/E"`, `"E"`, `"média"` | B, C, D, D, `None` |

Correção (`cp.corrigir_renda_e_classe(p, i, tags, rel, nome)`; para cota, montar as tags com `gerador_personas._tags_para_correcao([...], n)`):

| Nome | Tags | Perfil | Esperado |
|---|---|---|---|
| `test_sem_cota_classe_segue_a_renda` | `["A", "B", "C"]` | Ana Souza, C, `"R$ 8.200 por mês"` | classe `"B"`, renda igual, 1 linha no relatório |
| `test_sem_cota_escolhe_subclasse_do_chip` | `["B1", "B2", "C1"]` | C1, `"R$ 9.000 por mês"`, i=0 | classe `"B1"` |
| `test_com_cota_renda_entra_na_faixa` | `["A (25%)", "B (50%)", "C (25%)"]`, n=4 | Pedro Lima, A, `"R$ 22.300 por mês"`, i=0 | classe `"A"`, renda `"R$ 25.300 por mês"` |
| `test_classe_da_renda_fora_dos_chips_mexe_so_no_primeiro_valor` | `["A", "C"]` | C, `"R$ 8.900 por mês; aluguel de R$ 2.500"`, i=0 | classe `"C"`, renda `"R$ 8.000 por mês; aluguel de R$ 2.500"` |
| `test_ponto_dentro_da_faixa_varia_pelo_indice` | `["C"]` | C, `"R$ 8.900 por mês"`, i=0 e i=1 | `"R$ 8.000..."` e `"R$ 7.900..."` |
| `test_renda_coerente_nao_muda` | `["B"]` | B, `"R$ 14.200 por mês"` | nada muda, relatório vazio |
| `test_renda_ilegivel_avisa_e_nao_muda` | `["B"]` | B, `"Não informado"` | nada muda, 1 linha de aviso |
| `test_sem_renda_nao_mexe_nem_avisa` | `["B"]` | sem `renda_familiar` | nada muda, relatório vazio |

Pelo gerador (`gerador._validar_e_corrigir_perfis(perfis, _atributos(...))`): 9 casos numa lista, com chip `["A", "B", "C"]` sem cota. Ana Souza (C, R$ 9.500), Sofia Costa (C, R$ 12.000) e Carla Dias (C, R$ 8.600) viram B; Pedro Lima (B, R$ 6.800), Rafael Alves (B, R$ 5.200) e Júlia Rocha (B, R$ 7.400) viram C; Marcos Teixeira (A, R$ 22.300), Paula Nunes (A, R$ 18.000) e Lucas Moreira (A, R$ 24.500) viram B; nenhuma renda muda. A mesma lista com cota `["A (20%)", "B (50%)", "C (30%)"]`: nenhuma classe muda; rendas entram na faixa.

Paridade com a layer: no mesmo arquivo, a fixture `layer` de `test_coerencia_local_ocupacao.py:283-292` (carrega `python/gerador_personas.py` pelo caminho) e um `test_layer_corrige_renda_igual_a_api`, que roda os 9 casos nas duas cópias e compara os perfis, como `test_layer_corrige_igual_a_api` (`:295`).

Testes existentes que precisam continuar verdes sem mudança:
- `tests/unit/test_gerador_personas_caracterizacao.py` (goldens `valida_*`): os perfis não têm `renda_familiar`, então a regra não faz nada. Os goldens não se regravam (`:13`).
- `tests/unit/test_briefing_na_geracao.py:268`: R$ 9.800 com chips B1/B2 já está em B.
- `test_modulo_identico_na_layer` (`test_coerencia_local_ocupacao.py:279`).

## Aceite

- `pytest tests/unit/test_coerencia_renda_classe.py tests/unit/test_coerencia_local_ocupacao.py tests/unit/test_briefing_na_geracao.py tests/unit/test_gerador_personas_caracterizacao.py` verde, em `apps/api-personas-sinteticas-quali`.
- Layer publicada (o fluxo assíncrono da geração roda na lambda, pela layer; só a API não basta).
- Regerar um grupo B2C de 16 com chip de classe social: classe × renda 16/16 pela tabela.
- Quando o chip tem porcentagem, a distribuição de classe do grupo bate com a DISTRIBUIÇÃO-ALVO.
- O log "Validação de aderência" lista cada troca de classe ou de renda, com o valor.
- Nenhuma `descricao` cita uma renda diferente da ficha.

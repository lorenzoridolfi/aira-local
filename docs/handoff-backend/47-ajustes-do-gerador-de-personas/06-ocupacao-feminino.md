# Item 6: ocupação no masculino quando casa com o chip

Base: mac-origin/develop fac80615f

## Sintoma

Uma persona feminina sai com Ocupação "Consultor" e Cargo "Consultora independente". `corrigir_ocupacao` sai cedo quando o valor casa com o chip (`coerencia_perfil.py:353`, mesma linha na layer) e não flexiona. A proposta: no retorno antecipado, se `feminino`, gravar `flexionar_feminino(antiga)`.

## O que o código mostra

- `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/application/geracao/coerencia_perfil.py:352-354`:
  ```python
  antiga = p.get("profissao")
  if any(casa_texto(antiga, t) for t in tags):
      return
  ```
  `casa_texto` (`:298-301`) ignora a flexão: "Consultor" e "Consultora" casam com o chip "Consultor". O valor fica como a LLM escreveu, no gênero que ela escreveu.
- Os outros dois caminhos já flexionam: pelo cargo (`:359-365`) e pelo rodízio (`:367-372`), os dois por `_gravar` (`:356-357`). Só a saída antecipada não flexiona. A linha e a causa apontadas estão certas.
- A layer tem o arquivo idêntico: `apps/microservices/layers/aira-persona-domain-layer/python/coerencia_perfil.py:353`. A docstring exige isso (`:13-17`) e o teste confere byte a byte: `apps/api-personas-sinteticas-quali/tests/unit/test_coerencia_local_ocupacao.py:279` `test_modulo_identico_na_layer` (`read_text()` dos dois, então CRLF × LF não quebra).
- Quem chama: API `gerador_personas.py:850-853` (`_corrigir_ocupacao`, chamado em `:937-938`); layer `python/gerador_personas.py:516-519`. Os dois calculam `feminino = _genero_norm(p.get("genero", "")) == "f"`, depois da correção de gênero, então a flexão segue o gênero final.
- Só roda em B2C: `ocupacao` só está nos chips B2C (`gerador_personas.py:360-365`, default `["Profissional liberal", "Autônomo"]` em `:378`). Em B2B não há `ocupacao`.
- O que a ficha chama de Ocupação é `profissao`: `persona_dados.py:534` (`perfil_basico.profissao`), e no front `PersonaCoreDataAccordions.tsx:60` e `lib/export-persona.ts:69`. Cargo é `cargo` (`persona_dados.py:535`).
- **Teste existente que a proposta quebra:** `test_coerencia_local_ocupacao.py:204-208` `test_aposentada_casa_com_o_chip_e_fica_como_veio`. Um dos casos é `profissao="Aposentado"` com `genero="Feminino"` e espera `"Aposentado"`. A regra "fica como veio" foi escolha explícita (docstring `:348-350`). A mudança inverte essa decisão, e o teste precisa mudar junto.

## Crítica

- A proposta está certa e é pequena. O dev deve saber que ela reverte uma decisão registrada em teste e docstring, não só corrige um esquecimento.
- `flexionar_feminino` (`:320-335`) foi escrito para os chips, que são curtos. Agora vai receber texto livre da LLM. Dois defeitos de `_feminino_da_palavra` (`:307-317`) passam a aparecer:
  - Sigla: "CEO" vira "CEA" (termina em "o", tem mais de 2 letras).
  - Palavra em "ão": "Tabelião" vira "Tabeliãa", "Capitão" vira "Capitãa".
  Os dois já existem no rodízio, mas lá o valor é chip. Com texto livre, a chance cresce. Corrigir junto.
- O aceite pede "Ocupação e Cargo no mesmo gênero, 16/16". A proposta não toca no cargo. No caso do sintoma o cargo já estava certo, mas a LLM pode escrever "Diretor" para uma mulher, e o aceite falha. Duas saídas: flexionar também o `cargo` aqui (só B2C, porque esta função só roda em B2C), ou estreitar o aceite para Ocupação. Recomendo flexionar o cargo: mesmo texto livre, mesma função, uma linha.
- Fora do escopo, mas vale registrar: o caso inverso (homem com "Aposentada") não tem tratamento. Não existe `flexionar_masculino`.
- Gênero não binário: `feminino` é falso, nada muda. Correto.

## Correção

Mesmo arquivo, nas duas cópias (copiar o arquivo inteiro da API para a layer depois de editar):
- `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/application/geracao/coerencia_perfil.py`
- `apps/microservices/layers/aira-persona-domain-layer/python/coerencia_perfil.py`

1. Saída antecipada (`:352-354`):

```python
antiga = p.get("profissao")
if any(casa_texto(antiga, t) for t in tags):
    if feminino:
        _flexionar_campo(p, "profissao", relatorio, nome)
        _flexionar_campo(p, "cargo", relatorio, nome)
    return
```

com, logo acima de `corrigir_ocupacao`:

```python
def _flexionar_campo(p, campo, relatorio, nome) -> None:
    atual = p.get(campo)
    nova = flexionar_feminino(atual)
    if nova != atual:
        relatorio.append(f"{nome}: {campo} '{atual}' → '{nova}' (gênero)")
        p[campo] = nova
```

2. Nos outros dois caminhos, o cargo que não acompanha a profissão também passa por `_flexionar_campo(p, "cargo", ...)` quando `feminino` (só se for adotada a flexão do cargo).

3. `_feminino_da_palavra` (`:307-317`), duas guardas no começo:

```python
if palavra.isupper() and len(palavra) <= 5:   # sigla: CEO, TI, RH, INSS
    return palavra
if baixa.endswith("ão"):                        # Tabelião, Capitão: sem regra segura
    return palavra
```

4. Docstring de `corrigir_ocupacao` (`:346-351`): trocar "e fica como a LLM escreveu" por "e fica como a LLM escreveu, flexionada no feminino quando a persona é mulher".

Nada muda em `gerador_personas.py` (nem API nem layer): a assinatura de `corrigir_ocupacao` é a mesma.

## Testes

Em `apps/api-personas-sinteticas-quali/tests/unit/test_coerencia_local_ocupacao.py`, seção "CL-05..08: ocupação" (`:199-255`), no padrão de `test_rodizio_flexiona_no_feminino_e_cargo_acompanha` (`:217`), chamando `cp.corrigir_ocupacao(p, 0, tags, feminino, rel, nome)`:

| Nome | Entrada | Esperado |
|---|---|---|
| `test_ocupacao_que_casa_com_o_chip_sai_no_feminino` | `{"genero": "Feminino", "profissao": "Consultor", "cargo": "Consultora independente"}`, tags `["Consultor", "Aposentado"]`, `feminino=True` | `profissao == "Consultora"`, cargo igual, 1 linha no relatório |
| `test_ocupacao_que_casa_no_masculino_fica` | mesmo perfil com `"genero": "Masculino"`, `"cargo": "Consultor independente"`, `feminino=False` | nada muda, relatório vazio |
| `test_cargo_masculino_de_mulher_e_flexionado` | `{"profissao": "Aposentada", "cargo": "Diretor comercial"}`, tags `["Aposentado"]`, `feminino=True` | `cargo == "Diretora comercial"` |
| `test_ja_no_feminino_nao_entra_no_relatorio` | `{"profissao": "Aposentada do INSS", "cargo": "Aposentada do INSS"}`, tags `["Aposentado"]`, `feminino=True` | nada muda, relatório vazio |

Ajustar o teste existente `test_aposentada_casa_com_o_chip_e_fica_como_veio` (`:204-208`): renomear para `test_ocupacao_que_casa_com_o_chip_fica_no_feminino` e esperar `"Aposentada"` no caso `"Aposentado"`. Os outros três casos (`"Aposentada do INSS"`, `"aposentada"`, `"Servidora pública aposentada"`) seguem iguais.

Acrescentar ao `parametrize` de `test_flexionar_feminino` (`:231-243`):

| Entrada | Saída |
|---|---|
| `"Consultor"` | `"Consultora"` |
| `"CEO de startup"` | `"CEO de startup"` |
| `"Tabelião aposentado"` | `"Tabelião aposentada"` |
| `"Analista de TI"` | `"Analista de TI"` |

Paridade: `test_modulo_identico_na_layer` (`:279`) garante o arquivo igual; `test_layer_corrige_igual_a_api` (`:295`) já roda a correção completa nas duas cópias. Acrescentar ao `base` desse teste uma persona feminina com `profissao="Aposentado"`, para o caminho novo entrar na comparação.

## Aceite

- `pytest tests/unit/test_coerencia_local_ocupacao.py` verde, em `apps/api-personas-sinteticas-quali`.
- Layer publicada (a geração assíncrona usa `python/coerencia_perfil.py` da layer).
- Regerar um grupo com personas femininas cuja ocupação casa com o chip: Ocupação e Cargo no gênero da persona, 16/16.
- Nenhuma ocupação com sigla quebrada ("CEA") nem "ãa".
- O log "Validação de aderência" mostra a linha "(gênero)" para cada flexão.

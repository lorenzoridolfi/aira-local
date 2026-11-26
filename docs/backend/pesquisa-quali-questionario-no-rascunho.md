# Pesquisa quali: o questionário fica no banco desde o setup

Antes, o questionário só existia na memória do front até "Iniciar pesquisa". Agora a
pesquisa nasce como **rascunho** em `personas.entrevistas` no começo do setup, e o
questionário fica gravado nela, numa coluna nova, desde a primeira geração. Cada
geração ou edição **sobrescreve** a anterior: não há histórico.

"Usar questionário salvo" (passo Objetivo do `/quali/setup`) lista o questionário das
outras pesquisas do tenant, e escolher um pula a geração pelo LLM. A biblioteca de
questionários com nome (`personas.questionarios_salvos`, `GET/POST
/personas/questionarios` e o "Salvar questionário" da tela do questionário) saiu: o
reaproveitamento é só por esta coluna.

## Ciclo de vida

| Momento | O que acontece no banco |
|---|---|
| `POST /personas/pesquisas/setup` | INSERT do rascunho: o id cunhado, `status='rascunho'`, `tenant_id`, `user_id`, `grupo_id` do body |
| `POST /personas/questionarios/gerar` e `/gerar/stream` com `pesquisa_id` | o roteiro gerado sobrescreve `questionario` do rascunho |
| `PUT /personas/pesquisas/{id}/questionario` | o front grava a edição (autosave) ou o questionário reaproveitado |
| `POST /personas/entrevistas/v2/iniciar` e `/v2/gerar` | o rascunho é **promovido** (UPDATE na mesma linha); sem rascunho, INSERT como antes |
| `DELETE /personas/pesquisas/setup/{id}` | soft delete (`deletado_em`) do rascunho, junto do descarte da chave no Redis |
| `PUT /personas/entrevistas/{id}` com `roteiro` | `questionario` acompanha o roteiro editado |

Tudo que grava o rascunho é best-effort: falha de banco no setup, na geração ou no
descarte só loga. O setup devolve o id, a geração devolve o roteiro, e sem rascunho a
pesquisa nasce no INSERT de sempre.

O rascunho fica fora de `GET /entrevistas` e da lista de questionários. A adoção do
`pesquisa_id` (`_motivo_de_rejeicao`) não trata o rascunho do próprio tenant como PK
ocupada; o de outro tenant, ou um descartado, continua ocupando.

## Contrato novo

**`PUT /personas/pesquisas/{pesquisa_id}/questionario`**, corpo `{ blocos: [{ titulo_bloco, perguntas }] }`
(o `RoteiroEstruturadoInput` da v2).

| Caso | Resposta |
|---|---|
| rascunho vivo do tenant | **204** |
| já iniciada, descartada, de outro tenant ou inexistente | **404** `{"detail": "Rascunho não encontrado"}` |
| `blocos` vazio, título vazio ou bloco sem pergunta | **422** |

**`GET /personas/pesquisas/questionarios`** → 200

```json
[{ "id": "uuid", "nome": "Ouvintes de rádio", "criado_em": "2026-10-08T10:00:00",
   "grupo": { "id": "uuid", "label": "Rádio", "tipo": "B2C" },
   "blocos": [{ "titulo_bloco": "Empatização", "perguntas": ["..."] }] }]
```

Pesquisas iniciadas do tenant, não deletadas, da mais recente à mais antiga, até 50.
Pesquisa antiga sem `questionario` usa o `roteiro` convertido (`blocos_do_roteiro`, que
aceita a lista achatada da v2 e o `{blocos}` do PUT); a que não render bloco fica fora.
`grupo` é `None` quando a pesquisa não tem respostas para dizer o grupo.

O tenant é resolvido como nas outras rotas (`Depends(get_resolved_tenant_id)`).

## Banco

Migration `v2o3q4r5s6t7_add_questionario_to_entrevistas.py` (descende da
`u1n2i3d4e5f6`), idempotente. SQL equivalente:

```sql
ALTER TABLE personas.entrevistas ADD COLUMN IF NOT EXISTS questionario jsonb;
ALTER TABLE personas.entrevistas ADD COLUMN IF NOT EXISTS grupo_id varchar(36);
-- downgrade
ALTER TABLE personas.entrevistas DROP COLUMN IF EXISTS grupo_id;
ALTER TABLE personas.entrevistas DROP COLUMN IF EXISTS questionario;
```

Sem backfill. `grupo_id` existe porque o grupo da pesquisa sai das respostas, e o
rascunho ainda não tem nenhuma.

Migration `w3p4q5r6s7t8_drop_questionarios_salvos.py` (descende da `v2o3q4r5s6t7`),
idempotente, apaga a biblioteca. Os itens salvos nela se perdem; o downgrade recria a
tabela vazia.

```sql
DROP INDEX IF EXISTS personas.ix_questionarios_salvos_tenant_id;
DROP TABLE IF EXISTS personas.questionarios_salvos;
```

## Onde mexer

- `domain/entities.py`: `STATUS_RASCUNHO`; `Entrevista.questionario` e `grupo_id`.
- `adapters/persistence/models.py` e `mappers.py`: as duas colunas.
- `adapters/persistence/repositories.py` (e o Protocol em `ports/repositories.py`):
  `promover_ou_criar`, `salvar_questionario_rascunho`, `descartar_rascunho`,
  `listar_com_questionario`; `existe(id, tenant_id)`; `listar` sem rascunho;
  `atualizar(..., questionario=)`.
- `application/roteiro.py`: `blocos_do_roteiro`.
- `application/entrevista_service.py`: `abrir_rascunho`, `salvar_questionario_rascunho`,
  `descartar_rascunho`, `listar_questionarios_de_pesquisas`; a v2 promove.
- `adapters/http/routes/pesquisas.py`: setup abre/descarta o rascunho; PUT e GET novos.
- `adapters/http/routes/questionarios.py`: `_gravar_no_rascunho` depois da geração.
- `dependencies.py`: `get_entrevista_service_factory`.

## Testes

- Unit: `test_rotas_pesquisas_rascunho.py`, `test_questionario_no_rascunho.py`,
  `test_questionario_da_pesquisa.py`, `test_adocao_pesquisa_id.py` (rascunho próprio e
  alheio), `test_models.py`.
- `-m pg`: `test_entrevista_repositories.py` (rascunho, promoção, descarte, listagem) e
  `test_migrations.py` (colunas).

## Fora desta entrega

Rascunho abandonado sem descarte fica no banco, invisível; não há limpeza periódica.

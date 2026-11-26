# Pesquisa quali: o grupo entrevistado na lista

O card e a linha da pesquisa na home da Quali (`/quali`) passam a mostrar o grupo de
personas entrevistado, embaixo de "Quali", e o público dele na contagem ("B2B · 12"),
como o card do grupo de personas já fazia. A lista de pesquisas não dizia de que grupo
cada uma era.

O front que consome isto está no commit seguinte da branch (`QualiCard.tsx`,
`entrevistas-api.ts`).

## Contrato

`GET /personas/entrevistas`: cada item ganha

```json
"grupo": { "id": "uuid", "label": "Ouvintes Mundo Livre", "tipo": "b2c" }
```

ou `"grupo": null` quando não há de onde tirá-lo (personas apagadas ou sem grupo). O
`tipo` é o do grupo (`b2b` ou `b2c`); a tela trata `tipo` ausente como "sem público" e
mostra só o número. Detalhe (`GET /personas/entrevistas/{id}`) e `PUT` não mudam.

## De onde vem o grupo

A entrevista não guarda o grupo. Ele sai das personas entrevistadas:
`entrevista_persona_status` → `personas` → `grupos_persona`. Uma pesquisa é de um grupo
só; se as personas apontarem para mais de um, fica o de menor `label`, para o card não
trocar de grupo entre uma carga e outra.

A consulta é **uma só para a lista inteira**, não uma por pesquisa:

```sql
SELECT DISTINCT s.entrevista_id, g.id, g.label, g.tipo
FROM personas.entrevista_persona_status s
JOIN personas.personas p        ON p.id = s.persona_id
JOIN personas.grupos_persona g  ON g.id = p.grupo_id
WHERE s.entrevista_id = ANY(:entrevista_ids)
ORDER BY s.entrevista_id, g.label;
```

O primeiro grupo de cada `entrevista_id` é o que vai para a lista.

## Banco

Sem migration: só leitura de tabelas que já existem.

## Onde mexer, para quem não usar os arquivos

- `ports/repositories.py`: `EntrevistaRepository.grupos_das_entrevistas(entrevista_ids: list[str]) -> dict[str, dict]`.
- `adapters/persistence/repositories.py`: a implementação em `SQLAlchemyEntrevistaRepository`,
  com a consulta acima; lista vazia devolve `{}` sem ir ao banco.
- `application/entrevista_service.py`: `listar_entrevistas` chama
  `grupos_das_entrevistas([e.id for e in entrevistas])` dentro do mesmo unit of work e
  acrescenta `"grupo": grupos.get(e.id)` a cada item.

## Testes

- `tests/integration/test_entrevista_repositories.py`: o grupo de cada entrevista, a regra
  do menor `label` e a entrevista sem grupo fora do mapa.
- `tests/integration/test_entrevista_service.py`: a lista devolve a chave `grupo`.

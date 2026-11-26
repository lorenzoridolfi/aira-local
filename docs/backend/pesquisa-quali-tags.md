# Pesquisa quali: tags na entrevista

O card da pesquisa na home da Quali (`/quali`) ganhou o mesmo menu do card do grupo
de personas: **Baixar**, **Trocar tag** e **Apagar**. O grupo já gravava a tag em
`personas.grupos_persona.tags`; a entrevista não tinha onde gravar. Esta mudança dá a
ela a mesma coluna, no mesmo formato, e expõe o campo na lista, no detalhe e no `PUT`.

O front que consome isto está no commit seguinte da branch (`QualiCard.tsx`,
`HomeQualiView.tsx`, `entrevistas-api.ts`).

## Contrato

| Rota | O que muda |
|---|---|
| `GET /personas/entrevistas` | cada item ganha `tags: string[] \| null` |
| `GET /personas/entrevistas/{id}` | ganha `tags: string[] \| null` |
| `PUT /personas/entrevistas/{id}` | o corpo aceita `tags?: string[]` |

Regras do `PUT`:

- mandar **só** `tags` é válido (antes era preciso `nome` ou `roteiro`);
- `tags: []` limpa: grava `[]` e a resposta devolve `[]`;
- sem `tags`, as tags atuais ficam como estão;
- corpo `{}` continua recusado com **400** (`PayloadVazio`);
- a normalização é a mesma do grupo, ou seja, nenhuma: a lista é gravada como chega.

Pesquisas antigas ficam com `tags = null`. A tela trata `null` como "sem tag".

## Banco

Migration `t0m1h2c3d4e5_add_tags_to_entrevistas.py`, idempotente nas duas direções
(confere a coluna antes, como a `m3f4a5b6c7d8`). SQL equivalente:

```sql
ALTER TABLE personas.entrevistas ADD COLUMN IF NOT EXISTS tags text[];
-- downgrade
ALTER TABLE personas.entrevistas DROP COLUMN IF EXISTS tags;
```

**Encadeamento:** nesta branch ela descende da `q7j8e9f0a1b2`, a ponta da develop.
Se as migrations do UX lab (`r8k9f0a1b2c3`, `s9l0g1b2c3d4`) entrarem antes, troque o
`down_revision` desta para `s9l0g1b2c3d4`, senão o alembic fica com duas cabeças.

## Onde mexer, para quem não usar os arquivos

- `adapters/persistence/models.py`: `Entrevista.tags = mapped_column(ARRAY(sa.Text), nullable=True)`.
- `domain/entities.py`: `tags: Optional[list] = None` na entidade `Entrevista`.
- `adapters/persistence/mappers.py`: levar `tags` nos dois sentidos.
- `ports/repositories.py` e `adapters/persistence/repositories.py`: o `atualizar` do
  repositório de entrevistas recebe `tags: Optional[list] = None`; `None` não mexe, lista
  (inclusive vazia) substitui.
- `application/entrevista_service.py`: `atualizar_entrevista(..., tags=None)`; a guarda
  de payload vazio passa a ser `nome is None and roteiro is None and tags is None`; a
  lista e o detalhe devolvem `"tags"`.
- `adapters/http/schemas.py`: `tags: Optional[List[str]] = None` no payload de atualizar
  e no detalhe.
- `adapters/http/routes/entrevistas.py`: o `PUT` repassa `tags=payload.tags`.

## Testes

- `tests/integration/test_entrevista_service.py`: as chaves da lista e do detalhe
  incluem `tags`; `test_atualizar_so_tags_grava_e_lista_vazia_limpa`.
- `tests/integration/test_routes_entrevistas.py`: `PUT` só com tags, lista e detalhe
  devolvendo, `[]` limpando, `{}` dando 400.
- `tests/unit/test_models.py`: `test_entrevistas_tags_is_array_nullable`.

# Fix: SQLite "unable to open database file" — api-personas-sinteticas-quali

## Problema

Ao acessar a tela de personas no frontend (`/api/personas/grupos`), o backend retorna **503 Service Unavailable** com o erro:

```
sqlalchemy.exc.OperationalError: (sqlite3.OperationalError) unable to open database file
```

## Análise de Causa Raiz

### Fluxo que causa o erro

1. Frontend chama `GET /api/personas/grupos`
2. O gateway proxeia para `api-personas-sinteticas-quali`
3. `auth_dependency.get_current_user_id()` chama `db.get_user_by_sub(sub)`
4. `db.get_user_by_sub()` abre uma sessão SQLAlchemy via `database.get_session()`
5. A engine tenta conectar ao banco SQLite cujo path é `dados/settings.db`
6. **O diretório `dados/` não existe** → SQLite não consegue criar/abrir o arquivo → `OperationalError`

### Por que o `dados/` não existe?

O `.env` local está configurado com:
```
AWS_SECRET_NAME=arn:aws:secretsmanager:us-east-1:286776650372:secret:dev/aira/apps-B4phW1
```

O `config.py` (linha 59) tenta carregar secrets do AWS Secrets Manager. Dois cenários de falha:

**Cenário A** — AWS credentials ausentes/expiradas no ambiente local: `_load_aws_secret()` levanta `RuntimeError`, crashando o módulo no import. Porém, se o app subiu, é porque o secret foi carregado com sucesso.

**Cenário B (mais provável)** — O secret retorna um JSON que **não contém a chave `DATABASE_URL`** (ou contém uma URL de MySQL do ambiente dev AWS). Se não contém, o fallback na linha 63 é:
```python
DATABASE_URL = _secret.get("DATABASE_URL", f"sqlite:///{DB_PATH}")
```
Onde `DB_PATH = os.path.join(DADOS_DIR, "settings.db")` → `<app_root>/dados/settings.db`.

O diretório `dados/` não existe no repo (não está versionado, não é criado automaticamente), então o SQLite falha ao tentar criar o arquivo.

### Confirmação

- `ls dados/` → **No such file or directory**
- O `.env.example` documenta que o SQLite é o "padrão", mas nunca instrui a criar o diretório
- Não há `mkdir` no startup do app nem no script de setup

## Escopo

| ID | Requisito | Prioridade |
|----|-----------|-----------|
| DB-01 | Garantir que o diretório `dados/` seja criado automaticamente ao iniciar o app (antes de instanciar a engine SQLAlchemy) | Must |
| DB-02 | Quando `DATABASE_URL` resolve para SQLite, criar o diretório pai do arquivo `.db` se não existir | Must |
| DB-03 | Não quebrar quando `DATABASE_URL` aponta para MySQL (sem operações de filesystem desnecessárias) | Must |
| DB-04 | Para dev local, documentar que `AWS_SECRET_NAME` deve ser comentado/removido do `.env` caso não se tenha credenciais AWS válidas | Should |
| DB-05 | No script de setup (`scripts/setup.mjs`), garantir que `dados/` seja criado | Should |

## Arquivo afetado

- `apps/api-personas-sinteticas-quali/config.py` — adicionar `os.makedirs()` para `DADOS_DIR`
- `apps/api-personas-sinteticas-quali/database.py` — (alternativa) criar dir antes de instanciar engine

## Solução proposta

Na `config.py`, logo após definir `DADOS_DIR` (linha 12), garantir que o diretório existe:

```python
DADOS_DIR = os.path.abspath(DADOS_DIR)
os.makedirs(DADOS_DIR, exist_ok=True)  # ← adicionar
```

Isso é suficiente porque:
1. É executado antes de `DB_PATH` ser usado para montar `DATABASE_URL`
2. `exist_ok=True` é idempotente — não falha se já existir
3. Não afeta MySQL (o `DADOS_DIR` só é relevante para o fallback SQLite)
4. Resolve o problema para qualquer cenário onde o diretório não exista (clone fresco, CI, etc.)

## Solução complementar (dev local)

Atualizar o `.env` local para comentar `AWS_SECRET_NAME` e usar SQLite direto:

```env
# AWS_SECRET_NAME=arn:aws:secretsmanager:...
DATABASE_URL=sqlite:///./dados/settings.db
```

Isso elimina a dependência de credenciais AWS para desenvolvimento local.

## Critérios de aceite

- App inicia sem erro mesmo com `dados/` inexistente
- `GET /api/personas/grupos` retorna 200 (ou lista vazia) em vez de 503
- MySQL continua funcionando normalmente quando `DATABASE_URL` aponta para MySQL
- Clone fresco do repo + `pip install` + `python main.py` funciona sem intervenção manual

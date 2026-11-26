"""T16 — acrescenta `AI_CREW_DB_SCHEMA` ao secret compartilhado da plataforma.

Sem esta chave, `alembic upgrade head` do serviço NÃO SOBE — para migration nenhuma. O
`alembic/env.py` importa `ai_crew.models` (fail-loud) e o Alembic importa todos os
arquivos de `versions/` para montar o grafo de revisões, então nem um no-op passa.

Rode com `--apply`. Sem a flag é dry-run e só relata.

    apps/api-personas-sinteticas-quali/.venv/bin/python \
        apps/api-ai-squad-old/scripts/add_ai_crew_schema_ao_secret.py --apply

Para homolog/produção, troque o `ARN` pelo secret do ambiente — e confira antes que
`ai_crew` não colida com um schema local de lá (só o `airadb` de dev foi inspecionado).


Read-modify-write, aditivo e idempotente. Nada do conteúdo do secret vai para o stdout —
só contagem de chaves e o nome da que entrou.
"""
import json, sys
import boto3

ARN = "arn:aws:secretsmanager:us-east-1:546494700342:secret:dev/aira/app-CyRVet"
CHAVE, VALOR = "AI_CREW_DB_SCHEMA", "ai_crew"
aplicar = "--apply" in sys.argv

sm = boto3.Session(profile_name="aws_aira_plataform", region_name="us-east-1").client("secretsmanager")
atual = sm.get_secret_value(SecretId=ARN)
dados = json.loads(atual["SecretString"])

print(f"versão atual: {atual['VersionId']}  ({len(dados)} chaves)")
if CHAVE in dados:
    print(f"{CHAVE} JÁ existe no secret (valor inalterado). Nada a fazer.")
    raise SystemExit(0)
print(f"{CHAVE} AUSENTE — seria acrescentado com valor '{VALOR}'")

if not aplicar:
    print("(dry-run; use --apply para gravar)")
    raise SystemExit(0)

dados[CHAVE] = VALOR
nova = sm.put_secret_value(SecretId=ARN, SecretString=json.dumps(dados))
print(f"gravado. nova versão: {nova['VersionId']}  ({len(dados)} chaves)")
print("rollback, se preciso: promover o stage AWSPREVIOUS de volta para AWSCURRENT")

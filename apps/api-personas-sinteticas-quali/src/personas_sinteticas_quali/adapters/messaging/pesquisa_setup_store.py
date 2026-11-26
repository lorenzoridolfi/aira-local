"""Store Redis da sessão de setup da pesquisa qualitativa (async).

Guarda `pesquisa_setup:{pesquisa_id} -> tenant_id`: a prova de que o id foi
cunhado pelo servidor, para aquele tenant, e ainda não virou pesquisa. É o que
permite `/entrevistas/v2/*` adotar um id que trafegou pelo cliente sem entregar
a PK de `personas.entrevistas` ao controle dele.

Ciclo de vida da chave (D-05):

    POST /pesquisas/setup      registrar  ->  tenant_id
    início da pesquisa         adotar     ->  adotado:{tenant_id}   (CAS, TTL renovado)
    fim da síntese geral       encerrar   ->  (apagada)
    descarte da review         descartar  ->  (apagada, só se não adotada)
    nenhum dos dois            TTL de 7 dias como rede de segurança

O TTL **não** é o prazo de uso do id — ver `pesquisa_setup_ttl_seconds` em
`config.py`. O fim de vida normal é o `DEL` explícito.

O mesmo store guarda o LOTE do setup — `pesquisa_lote:{lote_id} -> tenant_id`,
cunhado no clique em "Criar questionário"/"Usar questionário salvo". É a prova
de que o lote é do servidor e deste tenant: sem ela, um cliente reaproveitaria
um lote antigo e o teto de pesquisas quali (1 por lote) nunca subiria. Vive até
o TTL; não há fim explícito, porque o lote só agrupa, não autoriza.

Nenhuma operação levanta: erro de Redis vira log + `False`/no-op. O registro
serve à auditoria, não à autorização, e não pode bloquear nem o setup nem a
pesquisa (Goal 5 da spec).
"""

from __future__ import annotations

import logging

logger = logging.getLogger(__name__)

PREFIXO_ADOTADO = "adotado:"

# Compare-and-set de operação única: troca `tenant_id` por `adotado:{tenant_id}`
# e renova o TTL SOMENTE quando o valor corrente é exatamente o tenant da
# requisição. `GET` seguido de `SET` não serve — entre os dois cabe um segundo
# início concorrente, e os dois reivindicariam o mesmo id (violação de PK).
_LUA_ADOTAR = """
if redis.call('GET', KEYS[1]) == ARGV[1] then
  redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
  return 1
end
return 0
"""

# Apaga a chave só quando ela ainda vale o `tenant_id` cru — isto é, setup
# abandonado. Chave já `adotado:*` é de uma pesquisa em curso, e quem a encerra
# é o `finally` do stream (RN-020), não o descarte da review.
_LUA_DESCARTAR = """
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
"""


def chave(pesquisa_id: str) -> str:
    return f"pesquisa_setup:{pesquisa_id}"


def chave_lote(lote_id: str) -> str:
    return f"pesquisa_lote:{lote_id}"


class PesquisaSetupStore:
    """Registro do vínculo setup ↔ pesquisa. Fail-safe em todas as operações."""

    def __init__(self, redis_client, *, ttl_seconds: int) -> None:
        self._r = redis_client
        self._ttl = ttl_seconds

    async def registrar(self, pesquisa_id: str, tenant_id: str) -> bool:
        """Grava o id recém-cunhado. `False` quando o Redis não respondeu."""
        try:
            await self._r.set(chave(pesquisa_id), tenant_id, ex=self._ttl)
            return True
        except Exception:
            logger.warning(
                "pesquisa_setup_registro_falhou pesquisa_id=%s", pesquisa_id, exc_info=True
            )
            return False

    async def adotar(self, pesquisa_id: str, tenant_id: str) -> bool:
        """Marca o id como adotado por este tenant, atomicamente.

        `True` só na primeira adoção válida. `False` quando a chave não existe,
        é de outro tenant, já está `adotado:*` ou o Redis falhou — todos os
        casos caem no `uuid4()` de fallback da rota (RN-009).

        A chave **sobrevive** à adoção: quem a apaga é o fim da pesquisa.
        """
        try:
            resultado = await self._r.eval(
                _LUA_ADOTAR,
                1,
                chave(pesquisa_id),
                tenant_id,
                f"{PREFIXO_ADOTADO}{tenant_id}",
                str(self._ttl),
            )
            return bool(resultado)
        except Exception:
            logger.warning(
                "pesquisa_setup_adocao_falhou pesquisa_id=%s", pesquisa_id, exc_info=True
            )
            return False

    async def encerrar(self, pesquisa_id: str) -> None:
        """Apaga a chave no fim da pesquisa (RN-020). Incondicional e silencioso."""
        try:
            await self._r.delete(chave(pesquisa_id))
        except Exception:
            logger.warning(
                "pesquisa_setup_encerramento_falhou pesquisa_id=%s",
                pesquisa_id,
                exc_info=True,
            )

    async def descartar(self, pesquisa_id: str, tenant_id: str) -> bool:
        """Apaga o setup abandonado deste tenant (RN-022).

        No-op — devolvendo `False` — em chave inexistente, de outro tenant ou já
        adotada. Nunca erro para o usuário.
        """
        try:
            resultado = await self._r.eval(
                _LUA_DESCARTAR, 1, chave(pesquisa_id), tenant_id
            )
            return bool(resultado)
        except Exception:
            logger.warning(
                "pesquisa_setup_descarte_falhou pesquisa_id=%s", pesquisa_id, exc_info=True
            )
            return False

    async def registrar_lote(self, lote_id: str, tenant_id: str) -> bool:
        """Grava o lote recém-cunhado. `False` quando o Redis não respondeu."""
        try:
            await self._r.set(chave_lote(lote_id), tenant_id, ex=self._ttl)
            return True
        except Exception:
            logger.warning("pesquisa_lote_registro_falhou lote_id=%s", lote_id, exc_info=True)
            return False

    async def lote_do_tenant(self, lote_id: str, tenant_id: str) -> bool:
        """O lote foi cunhado para este tenant e ainda vale? Erro de Redis vale
        `False`: o rascunho fica sem lote e conta sozinho (mais restritivo)."""
        try:
            valor = await self._r.get(chave_lote(lote_id))
            # O cliente não usa `decode_responses`: o GET devolve bytes.
            if isinstance(valor, bytes):
                valor = valor.decode()
            return valor == tenant_id
        except Exception:
            logger.warning("pesquisa_lote_leitura_falhou lote_id=%s", lote_id, exc_info=True)
            return False

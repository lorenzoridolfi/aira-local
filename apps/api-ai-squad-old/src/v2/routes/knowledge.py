"""Leitura de dossiê para o LEITOR do entregável — a quarta rota da v2.

Por que existe: o entregável cita as fontes com `[fonte: dossie/arquivo.md]`, o
render tira a tag da prosa (é caminho interno, tem cara de debug) e o motor
publica em `deliverable_data.fontes` a lista de referências navegáveis. Sem esta
rota o chip de procedência do front (`SourceChips`) não teria para onde levar: a
trilha existiria inteira no dado e morreria sem destino — o mesmo desfecho do
"Baixar log de auditoria", entregue inerte na onda da biblioteca porque
`/squad/sessions/{id}/logs.md` não existia.

Só leitura, e só de dossiê. Escrita de conhecimento é a biblioteca, que é outro
assunto e tem dono de UI próprio.

⚠ Esta rota FAZ a `.specs/features/squad-endpoints-v2/` deixar de ser "três rotas
e só três". A conta em `tests/v2/test_boot.py` foi atualizada junto, de propósito:
é ali que uma rota nova sob `/squad/v2` fora de spec aparece.
Ver `.specs/features/readout-do-febraban/` (R-12).

⚠ Travessia de caminho: os dois segmentos vêm da URL e viram caminho em disco.
O controle é a lista de permissão de FORMA dentro de `read_slice_for_reader`
(recusa `/`, `\\` e nome começando em `.`), não sanitização aqui — sanitizar é
sempre uma rodada atrás. Segmento recusado sai como 404, não 400: para quem
chama, "não existe" e "não pode" são a mesma resposta, e distinguir os dois
entregaria de graça a informação de que o caminho existe.
"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException

from v2.engine import dossier

router = APIRouter()


@router.get("/knowledge/{dossier_slug}/{arquivo}")
def get_knowledge_slice(dossier_slug: str, arquivo: str) -> dict[str, str]:
    """O conteúdo de uma slice de dossiê, como o leitor deve vê-la.

    Inteira, sem o cap de prompt: quem clicou no chip quer o documento, não a
    fatia que coube na janela do modelo. O `ref` volta montado para o chamador
    casar com a entrada de `deliverable_data.fontes` sem remontar string.
    """
    lido = dossier.read_slice_for_reader(dossier_slug, arquivo)
    if lido is None:
        raise HTTPException(
            status_code=404,
            detail=f"slice '{dossier_slug}/{arquivo}' não encontrada",
        )
    titulo, markdown = lido
    return {
        "ref": f"{dossier_slug}/{arquivo}",
        "dossie": dossier_slug,
        "arquivo": arquivo,
        "titulo": titulo,
        "markdown": markdown,
    }

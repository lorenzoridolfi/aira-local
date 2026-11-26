"""As invariantes que nem `CHECK` nem FK alcançam.

O que ficou no banco como constraint (e por isso NÃO está aqui):

- **INV-05** — papel do membro no elenco da versão: FK composta `squad_expert → squad_role`;
- **INV-08** — um rascunho por identidade: índice único parcial `WHERE status='draft'`.

O que ficou de fora dos dois é sempre por um destes motivos: é CONTAGEM (`CHECK` só
enxerga a própria linha), ou compara colunas de TABELAS DIFERENTES. As consultas abaixo
dizem qual é o caso em cada uma.
"""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import text


@dataclass(frozen=True)
class Violation:
    invariante: str
    detalhe: str

    def __str__(self) -> str:  # pragma: no cover — formatação de relatório
        return f"{self.invariante}: {self.detalhe}"


# Cada entrada: (id, motivo de não ser constraint, SQL que devolve as linhas ofensoras).
# O SQL recebe `:s` = schema.
_CHECAGENS: tuple[tuple[str, str, str], ...] = (
    (
        "INV-01",
        "contagem — um método não pode ter dois visuais",
        """
        SELECT mv.slug || ' tem ' || count(*)::text || ' visuais'
          FROM {s}.method_visual_artifact a
          JOIN {s}.method_version v ON v.id = a.method_version_id
          JOIN {s}.method mv ON mv.id = v.method_id
         GROUP BY v.id, mv.slug HAVING count(*) > 1
        """,
    ),
    (
        "INV-02",
        "contagem — um visual de método tem UM dono (o nome do arquivo bate com o do método)",
        """
        SELECT va.path || ' é apontado por ' || count(*)::text || ' métodos'
          FROM {s}.method_visual_artifact a
          JOIN {s}.visual_artifact va ON va.id = a.visual_artifact_id
         GROUP BY va.id, va.path HAVING count(*) > 1
        """,
    ),
    (
        "INV-03",
        "coluna de outra tabela — `kind` mora em method_version, a aresta não o vê",
        """
        SELECT mv.slug || ' é kind=' || v.kind || ' e tem visual'
          FROM {s}.method_visual_artifact a
          JOIN {s}.method_version v ON v.id = a.method_version_id
          JOIN {s}.method mv ON mv.id = v.method_id
         WHERE v.kind IN ('rubric', 'framework')
        """,
    ),
    (
        "INV-04",
        "coluna de outra tabela — `category` mora em visual_artifact",
        """
        SELECT 'method_visual_artifact aponta ' || va.path || ' (category=' || va.category || ')'
          FROM {s}.method_visual_artifact a
          JOIN {s}.visual_artifact va ON va.id = a.visual_artifact_id
         WHERE va.category <> 'method'
        UNION ALL
        SELECT 'squad_visual_artifact aponta ' || va.path || ' (category=' || va.category || ')'
          FROM {s}.squad_visual_artifact a
          JOIN {s}.visual_artifact va ON va.id = a.visual_artifact_id
         WHERE va.category <> 'readout'
        """,
    ),
    (
        "INV-06",
        "coluna de outra tabela — a FK garante que o dossiê existe, não que seja DAQUELE expert",
        """
        SELECT 'squad ' || s.slug || ': membro ' || e.slug || ' ancorado num dossiê que não declara'
          FROM {s}.squad_expert se
          JOIN {s}.squad_version sv ON sv.id = se.squad_version_id
          JOIN {s}.squad s ON s.id = sv.squad_id
          JOIN {s}.expert e ON e.id = se.expert_id
         WHERE se.dossier_id IS NOT NULL
           AND NOT EXISTS (
                 SELECT 1 FROM {s}.expert_dossier ed
                   JOIN {s}.expert_version ev ON ev.id = ed.expert_version_id
                  WHERE ev.expert_id = se.expert_id AND ed.dossier_id = se.dossier_id)
        """,
    ),
    (
        "INV-07",
        "contagem de filhos — só `recipe-template` e rascunho do painel podem ter elenco vazio",
        # O RASCUNHO DO PAINEL é exceção desde 23/09/2026, e não por conveniência: o fluxo
        # de autoria do Estúdio começa por um squad em branco. A pessoa responde qual
        # decisão o squad ajuda a tomar, o squad é GRAVADO, e só então ela pede a sugestão
        # de elenco. Exigir mesa cheia na gravação tornaria impossível salvar antes de
        # montar — que é justamente o que faz o trabalho sobreviver ao F5.
        #
        # A exceção é estreita de propósito: `origin='panel'` E `status='draft'`. Squad do
        # painel PUBLICADO continua preso à regra, porque publicado é o que o motor roda, e
        # rodar sem elenco não produz nada.
        """
        SELECT s.slug || ' (origin=' || sv.origin || ') não tem membro nenhum'
          FROM {s}.squad_version sv
          JOIN {s}.squad s ON s.id = sv.squad_id
         WHERE sv.origin <> 'recipe-template'
           AND NOT (sv.origin = 'panel' AND sv.status = 'draft')
           AND NOT EXISTS (SELECT 1 FROM {s}.squad_expert se WHERE se.squad_version_id = sv.id)
        """,
    ),
    (
        "INV-09",
        "status do OUTRO lado da FK — a FK composta garante a identidade, não o status",
        """
        SELECT 'expert ' || i.slug || ': ponteiro aponta versão status=' || v.status
          FROM {s}.expert i JOIN {s}.expert_version v ON v.id = i.published_version_id
         WHERE v.status <> 'published'
        UNION ALL
        SELECT 'method ' || i.slug || ': ponteiro aponta versão status=' || v.status
          FROM {s}.method i JOIN {s}.method_version v ON v.id = i.published_version_id
         WHERE v.status <> 'published'
        UNION ALL
        SELECT 'squad ' || i.slug || ': ponteiro aponta versão status=' || v.status
          FROM {s}.squad i JOIN {s}.squad_version v ON v.id = i.published_version_id
         WHERE v.status <> 'published'
        """,
    ),
    (
        "INV-13",
        # A condição compara `tenant_id` de DUAS tabelas (a dona da aresta e a apontada),
        # e as FKs destas associações são por `id` — nada nelas enxerga o dono. `CHECK`
        # também não: só lê a própria linha. Daí ser consulta.
        #
        # A regra: uma entidade de um cliente só aponta para entidade DO MESMO cliente ou
        # do acervo compartilhado (`tenant_id IS NULL`). O contrário — compartilhada
        # apontando para a de um cliente — também é violação, e é a mais perigosa: tornaria
        # o acervo da MJV dependente do conteúdo de um cliente, e o mostraria a todos.
        #
        # EXCEÇÃO, no ramo `squad_expert`: squad de um cliente PODE sentar agente de outro
        # — um agente pode ser usado em squad de um ou mais tenants (D-5 de
        # `.specs/features/studio-suggest-experts-compose/context.md`). O que segue
        # violação ali é só o sentido perigoso acima: squad compartilhado sentando agente
        # de cliente.
        #
        # `squad_visual_artifact` e `method_visual_artifact` ficam DE FORA, e não por
        # esquecimento: `visual_artifact` não tem `tenant_id` (é template de renderização,
        # não conteúdo de cliente), então todo artefato é compartilhado e a comparação
        # seria vazia. Se um dia ele ganhar dono, as duas arestas entram aqui.
        "coluna de outra tabela — posse mora na identidade, a aresta não a vê",
        """
        SELECT 'squad_expert: squad ' || s.slug || ' (tenant '
               || coalesce(s.tenant_id, '—') || ') senta expert ' || e.slug
               || ' (tenant ' || coalesce(e.tenant_id, '—') || ')'
          FROM {s}.squad_expert a
          JOIN {s}.squad_version sv ON sv.id = a.squad_version_id
          JOIN {s}.squad s ON s.id = sv.squad_id
          JOIN {s}.expert e ON e.id = a.expert_id
         WHERE e.tenant_id IS NOT NULL AND s.tenant_id IS NULL
        UNION ALL
        SELECT 'squad_method: squad ' || s.slug || ' (tenant '
               || coalesce(s.tenant_id, '—') || ') usa method ' || m.slug
               || ' (tenant ' || coalesce(m.tenant_id, '—') || ')'
          FROM {s}.squad_method a
          JOIN {s}.squad_version sv ON sv.id = a.squad_version_id
          JOIN {s}.squad s ON s.id = sv.squad_id
          JOIN {s}.method m ON m.id = a.method_id
         WHERE m.tenant_id IS NOT NULL AND m.tenant_id IS DISTINCT FROM s.tenant_id
        UNION ALL
        SELECT 'expert_method: expert ' || e.slug || ' (tenant '
               || coalesce(e.tenant_id, '—') || ') usa method ' || m.slug
               || ' (tenant ' || coalesce(m.tenant_id, '—') || ')'
          FROM {s}.expert_method a
          JOIN {s}.expert_version ev ON ev.id = a.expert_version_id
          JOIN {s}.expert e ON e.id = ev.expert_id
          JOIN {s}.method m ON m.id = a.method_id
         WHERE m.tenant_id IS NOT NULL AND m.tenant_id IS DISTINCT FROM e.tenant_id
        UNION ALL
        SELECT 'expert_dossier: expert ' || e.slug || ' (tenant '
               || coalesce(e.tenant_id, '—') || ') abre dossiê ' || d.slug
               || ' (tenant ' || coalesce(d.tenant_id, '—') || ')'
          FROM {s}.expert_dossier a
          JOIN {s}.expert_version ev ON ev.id = a.expert_version_id
          JOIN {s}.expert e ON e.id = ev.expert_id
          JOIN {s}.dossier d ON d.id = a.dossier_id
         WHERE d.tenant_id IS NOT NULL AND d.tenant_id IS DISTINCT FROM e.tenant_id
        UNION ALL
        -- A fatia não tem dono próprio: herda o do dossiê pai (composição).
        SELECT 'expert_dossier_slice: expert ' || e.slug || ' (tenant '
               || coalesce(e.tenant_id, '—') || ') abre fatia de dossiê '
               || d.slug || ' (tenant ' || coalesce(d.tenant_id, '—') || ')'
          FROM {s}.expert_dossier_slice a
          JOIN {s}.expert_version ev ON ev.id = a.expert_version_id
          JOIN {s}.expert e ON e.id = ev.expert_id
          JOIN {s}.dossier_slice ds ON ds.id = a.dossier_slice_id
          JOIN {s}.dossier d ON d.id = ds.dossier_id
         WHERE d.tenant_id IS NOT NULL AND d.tenant_id IS DISTINCT FROM e.tenant_id
        """,
    ),
)


def check(conn, schema: str) -> list[Violation]:
    """Roda todas as invariantes de estado. Lista vazia = corpus íntegro."""
    achados: list[Violation] = []
    for inv, _motivo, sql in _CHECAGENS:
        for (linha,) in conn.execute(text(sql.format(s=schema))):
            achados.append(Violation(inv, linha))
    return achados


def publish_gate(conn, schema: str, entidade: str, version_id: int) -> list[Violation]:
    """INV-11 — publicar exige que todo alvo referenciado já esteja publicado.

    Sem isto, um squad publicado poderia apontar um expert que só existe como rascunho:
    quem lesse o publicado veria uma referência a algo que não está no ar.
    """
    if entidade != "squad":
        return []
    sql = """
    SELECT 'expert ' || e.slug || ' não tem versão publicada'
      FROM {s}.squad_expert se JOIN {s}.expert e ON e.id = se.expert_id
     WHERE se.squad_version_id = :v AND e.published_version_id IS NULL
    UNION ALL
    SELECT 'método ' || m.slug || ' (rubrica do gate) não tem versão publicada'
      FROM {s}.squad_method sm JOIN {s}.method m ON m.id = sm.method_id
     WHERE sm.squad_version_id = :v AND m.published_version_id IS NULL
    UNION ALL
    SELECT 'artefato ' || va.path || ' (readout) não tem versão publicada'
      FROM {s}.squad_visual_artifact sa JOIN {s}.visual_artifact va ON va.id = sa.visual_artifact_id
     WHERE sa.squad_version_id = :v AND va.published_version_id IS NULL
    """
    return [
        Violation("INV-11", linha)
        for (linha,) in conn.execute(text(sql.format(s=schema)), {"v": version_id})
    ]

"""Validação determinística de hierarquia e dependências."""

from collections import defaultdict
from copy import deepcopy

from .contracts import (
    Dependency,
    PlannedQuery,
    QuestionNode,
    Requirement,
    ResearchPlan,
)
from .evidence import stable_hash


def children_by_parent(questions: dict[str, QuestionNode]) -> dict[str, list[str]]:
    """Deriva filhos sem armazenar uma segunda autoridade estrutural."""
    children: dict[str, list[str]] = defaultdict(list)
    for question in questions.values():
        if question.parent_id is not None:
            children[question.parent_id].append(question.id)
    return dict(children)


def ancestors(question_id: str, questions: dict[str, QuestionNode]) -> list[str]:
    """Retorna ancestrais e detecta ciclos de parentesco."""
    result: list[str] = []
    seen = {question_id}
    current = questions[question_id]
    while current.parent_id is not None:
        if current.parent_id not in questions:
            raise ValueError(f"Pai inexistente: {current.parent_id}")
        if current.parent_id in seen:
            raise ValueError("Ciclo na hierarquia de perguntas.")
        seen.add(current.parent_id)
        result.append(current.parent_id)
        current = questions[current.parent_id]
    return result


def effective_dependencies(
    question_id: str, questions: dict[str, QuestionNode]
) -> list[Dependency]:
    """Deriva a união das dependências do nó e de seus ancestrais."""
    result: dict[tuple[str, tuple[str, ...]], Dependency] = {}
    for node_id in [question_id, *ancestors(question_id, questions)]:
        for dependency in questions[node_id].depends_on:
            key = (dependency.question_id, tuple(dependency.required_requirement_ids))
            result[key] = dependency
    return list(result.values())


def validate_structure(
    questions: dict[str, QuestionNode], requirements: dict[str, Requirement]
) -> None:
    """Rejeita órfãos, vínculos inválidos e ciclos combinados."""
    for question in questions.values():
        chain = ancestors(question.id, questions)
        expected_root = chain[-1] if chain else question.id
        if question.root_id != expected_root:
            raise ValueError(f"Raiz inconsistente em {question.id}.")
        for criterion_id in question.criterion_ids:
            criterion = requirements.get(criterion_id)
            if criterion is None or criterion.question_id != question.id:
                raise ValueError(f"Critério inválido em {question.id}: {criterion_id}")
        for dependency in question.depends_on:
            if dependency.question_id == question.id:
                raise ValueError("Autodependência não é permitida.")
            if dependency.question_id not in questions:
                raise ValueError(f"Dependência inexistente: {dependency.question_id}")
            if dependency.question_id in chain or question.id in ancestors(
                dependency.question_id, questions
            ):
                raise ValueError("Dependência entre ancestral e descendente.")
            for requirement_id in dependency.required_requirement_ids:
                requirement = requirements.get(requirement_id)
                if (
                    requirement is None
                    or requirement.question_id != dependency.question_id
                ):
                    raise ValueError(
                        f"Critério de dependência inválido: {requirement_id}"
                    )

    edges: dict[str, set[str]] = defaultdict(set)
    for question in questions.values():
        if question.parent_id is not None:
            edges[question.id].add(question.parent_id)
        for dependency in effective_dependencies(question.id, questions):
            edges[dependency.question_id].add(question.id)
    visiting: set[str] = set()
    visited: set[str] = set()

    def visit(node: str) -> None:
        if node in visiting:
            raise ValueError("Ciclo no grafo combinado de precedência.")
        if node in visited:
            return
        visiting.add(node)
        for target in edges[node]:
            visit(target)
        visiting.remove(node)
        visited.add(node)

    for question_id in questions:
        visit(question_id)


def apply_plan(
    plan: ResearchPlan,
    questions: dict[str, QuestionNode],
    requirements: dict[str, Requirement],
    *,
    plan_id: str,
    round_index: int,
    tree_revision: int,
) -> tuple[dict[str, QuestionNode], dict[str, Requirement], list[PlannedQuery]]:
    """Resolve referências locais e aplica um plano atomicamente.

    Args:
        plan: Plano estruturado a aplicar.
        questions: Estado atual das perguntas.
        requirements: Estado atual dos critérios.
        plan_id: Identificador estável do plano.
        round_index: Rodada que produziu o plano.
        tree_revision: Revisão estrutural usada pelo planejador.

    Returns:
        Cópias validadas das perguntas e critérios e consultas normalizadas.

    Raises:
        ValueError: Se o plano estiver obsoleto ou contiver referências inválidas.
    """
    if plan.based_on_tree_revision != tree_revision:
        raise ValueError("Plano baseado em revisão obsoleta da árvore.")
    if plan.target_question_id not in questions:
        raise ValueError("Pergunta-alvo inexistente.")
    proposed_refs = [proposal.local_ref for proposal in plan.new_questions]
    if len(proposed_refs) != len(set(proposed_refs)):
        raise ValueError("Referências locais de perguntas devem ser únicas.")

    candidate_questions = deepcopy(questions)
    candidate_requirements = deepcopy(requirements)
    question_refs: dict[str, str] = {
        question_id: question_id for question_id in questions
    }
    requirement_refs: dict[str, str] = {
        requirement_id: requirement_id for requirement_id in requirements
    }
    target = questions[plan.target_question_id]

    def validate_root_requirements(root_requirement_ids: list[str]) -> None:
        """Confirma que referências derivadas pertencem à raiz do alvo.

        Args:
            root_requirement_ids: Critérios originais declarados pela proposta.

        Raises:
            ValueError: Se um critério não pertencer à raiz do alvo.
        """
        for requirement_id in root_requirement_ids:
            requirement = requirements.get(requirement_id)
            if (
                requirement is None
                or requirement.origin != "original"
                or requirement.root_question_id != target.root_id
            ):
                raise ValueError(
                    f"Critério-raiz fora do escopo do alvo: {requirement_id}"
                )

    pending = list(plan.new_questions)
    created_question_ids: set[str] = set()
    while pending:
        progressed = False
        for proposal in pending[:]:
            parent_id = question_refs.get(proposal.parent_ref)
            if parent_id is None:
                continue
            if (
                parent_id != plan.target_question_id
                and parent_id not in created_question_ids
            ):
                raise ValueError("Plano só pode criar descendentes de seu alvo.")
            validate_root_requirements(proposal.root_requirement_ids)
            question_id = f"q-{stable_hash(f'{plan_id}:{proposal.local_ref}')[:16]}"
            question_refs[proposal.local_ref] = question_id
            created_question_ids.add(question_id)
            criterion_ids: list[str] = []
            for criterion in proposal.local_criteria:
                validate_root_requirements(criterion.root_requirement_ids)
                if criterion.local_ref in requirement_refs:
                    raise ValueError("Referência local de critério duplicada.")
                criterion_id = (
                    f"req-{stable_hash(f'{plan_id}:{criterion.local_ref}')[:16]}"
                )
                requirement_refs[criterion.local_ref] = criterion_id
                criterion_ids.append(criterion_id)
                candidate_requirements[criterion_id] = Requirement(
                    id=criterion_id,
                    question_id=question_id,
                    root_question_id=target.root_id,
                    origin="derived",
                    root_requirement_ids=criterion.root_requirement_ids,
                    description=criterion.description,
                    acceptance_rule=criterion.acceptance_rule,
                    source_policy=criterion.source_policy,
                    required=criterion.required,
                )
            candidate_questions[question_id] = QuestionNode(
                id=question_id,
                parent_id=parent_id,
                root_id=target.root_id,
                text=proposal.text,
                origin_kind="decomposition",
                created_round=round_index,
                created_by_plan_id=plan_id,
                decomposition_reason=proposal.decomposition_reason,
                required_for_parent=proposal.required_for_parent,
                criterion_ids=criterion_ids,
                root_requirement_ids=proposal.root_requirement_ids,
                structure_revision=tree_revision + 1,
            )
            pending.remove(proposal)
            progressed = True
        if not progressed:
            raise ValueError("Pai local inexistente ou ciclo entre propostas.")

    for dependency_proposal in plan.new_dependencies:
        dependent_id = question_refs.get(dependency_proposal.dependent_question_ref)
        prerequisite_id = question_refs.get(
            dependency_proposal.prerequisite_question_ref
        )
        if dependent_id is None or prerequisite_id is None:
            raise ValueError("Referência de dependência inexistente.")
        requirement_ids = []
        for reference in dependency_proposal.required_requirement_refs:
            requirement_id = requirement_refs.get(reference)
            if requirement_id is None:
                raise ValueError("Referência de critério da dependência inexistente.")
            requirement_ids.append(requirement_id)
        dependency = Dependency(
            question_id=prerequisite_id,
            required_requirement_ids=requirement_ids,
            reason=dependency_proposal.reason,
        )
        if dependency not in candidate_questions[dependent_id].depends_on:
            dependent = candidate_questions[dependent_id]
            candidate_questions[dependent_id] = dependent.model_copy(
                update={
                    "depends_on": [*dependent.depends_on, dependency],
                    "structure_revision": dependent.structure_revision + 1,
                }
            )

    normalized_queries: list[PlannedQuery] = []
    for query in plan.queries:
        try:
            normalized_queries.append(
                query.model_copy(
                    update={
                        "question_refs": [
                            question_refs[ref] for ref in query.question_refs
                        ],
                        "requirement_refs": [
                            requirement_refs[ref] for ref in query.requirement_refs
                        ],
                    }
                )
            )
        except KeyError as exc:
            raise ValueError(f"Referência inexistente em query: {exc.args[0]}") from exc

    validate_structure(candidate_questions, candidate_requirements)
    return candidate_questions, candidate_requirements, normalized_queries

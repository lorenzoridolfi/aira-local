"""Validate the supported phase operations without prescribing their sequence."""

from domain.models import ProcessOperation, SquadDefinition

# The implemented revision operation creates one new version, without cycles.
SUPPORTED_MAX_REVISION_ROUNDS = 1

# These are operation contracts, not transitions. The squad supplies every edge.
OPERATION_INPUTS: dict[ProcessOperation, frozenset[str]] = {
    "alternatives": frozenset(),
    "evaluation": frozenset({"initial_alternatives"}),
    "facilitation": frozenset({"initial_alternatives", "initial_assessments"}),
    "revision": frozenset({"initial_alternatives", "facilitator_movement"}),
    "reevaluation": frozenset({"frozen_alternatives"}),
    "selection": frozenset(
        {
            "initial_alternatives",
            "initial_assessments",
            "frozen_alternatives",
            "final_assessments",
        }
    ),
    "end": frozenset({"facilitator_movement"}),
}
OPERATION_OUTPUTS: dict[ProcessOperation, frozenset[str]] = {
    "alternatives": frozenset({"initial_alternatives"}),
    "evaluation": frozenset({"initial_assessments"}),
    "facilitation": frozenset({"facilitator_movement"}),
    "revision": frozenset({"frozen_alternatives"}),
    "reevaluation": frozenset({"final_assessments"}),
    "selection": frozenset(),
    "end": frozenset(),
}


def validate_process(
    squad: SquadDefinition, specialist_ids: tuple[str, ...], facilitator_id: str
) -> None:
    """Reject invalid graphs and unavailable inputs before any session/model call.

    The POC supports one execution of each operation and one revision segment.
    Every reachable path is checked; optional inputs must also exist on that path.
    A selection may authorize both matrices to join advance and review paths,
    but must consume the revised matrix whenever revision has occurred.

    Args:
        squad: Composition containing the process declaration.
        specialist_ids: Fixed technical roster used by the minimax matrix.
        facilitator_id: Selected process facilitator.

    Raises:
        ValueError: If the process cannot execute under these operation contracts.
    """
    if squad.max_revision_rounds > SUPPORTED_MAX_REVISION_ROUNDS:
        raise ValueError(
            "Squad revision limit exceeds the workflow capability: "
            f"configured={squad.max_revision_rounds}, "
            f"supported={SUPPORTED_MAX_REVISION_ROUNDS}."
        )
    phases = {phase.id: phase for phase in squad.process.phases}
    if len(phases) != len(squad.process.phases) or "start" in phases:
        raise ValueError("Process phase IDs must be unique and cannot be 'start'.")
    if squad.process.entry not in phases:
        raise ValueError("Process entry must reference a declared phase.")
    operations = [phase.operation for phase in phases.values()]
    if len(operations) != len(set(operations)):
        raise ValueError("This POC supports one phase per operation, without cycles.")
    for phase in phases.values():
        expected = (
            (facilitator_id,)
            if phase.operation == "facilitation"
            else ()
            if phase.operation in {"selection", "end"}
            else specialist_ids
        )
        if phase.participant_ids != expected:
            raise ValueError(f"Phase {phase.id}: participants must be {expected}.")
        if len(phase.inputs) != len(set(phase.inputs)):
            raise ValueError(f"Phase {phase.id}: duplicate inputs.")
        if not set(phase.inputs) <= OPERATION_INPUTS[phase.operation]:
            raise ValueError(f"Phase {phase.id}: unauthorized operation inputs.")
        if phase.operation == "facilitation":
            if phase.next is not None or not {"advance", "end"} <= phase.on.keys():
                raise ValueError("Facilitation requires explicit advance/end routes.")
            if (
                "review" in phase.on
                and squad.max_revision_rounds != SUPPORTED_MAX_REVISION_ROUNDS
            ):
                raise ValueError(
                    "A review route requires one authorized revision round."
                )
            for action, destination in phase.on.items():
                if destination not in phases:
                    raise ValueError(
                        f"Phase {phase.id}: unknown destination {destination}."
                    )
                target = phases[destination].operation
                if (
                    (action == "review" and target != "revision")
                    or (action == "end" and target != "end")
                    or (action == "advance" and target in {"revision", "end"})
                ):
                    raise ValueError(f"Phase {phase.id}: invalid {action} destination.")
        elif phase.on:
            raise ValueError(
                f"Phase {phase.id}: only facilitation accepts action routes."
            )
        elif phase.operation in {"selection", "end"}:
            if phase.next is not None:
                raise ValueError(
                    f"Phase {phase.id}: terminal operations cannot continue."
                )
        elif phase.next not in phases:
            raise ValueError(f"Phase {phase.id}: next must reference a declared phase.")
    visited: set[str] = set()

    def visit(phase_id: str, available: frozenset[str], path: tuple[str, ...]) -> None:
        """Check input availability separately on every route into a phase."""
        if phase_id in path:
            raise ValueError(
                "Process cycles are unsupported; declare a finite revision segment."
            )
        phase = phases[phase_id]
        inputs = set(phase.inputs)
        if phase.operation == "selection":
            required = (
                {"frozen_alternatives", "final_assessments"}
                if "frozen_alternatives" in available
                else {"initial_alternatives", "initial_assessments"}
            )
            if not required <= inputs & available:
                raise ValueError(
                    f"Phase {phase.id}: selection requires the current matrix."
                )
        else:
            required = OPERATION_INPUTS[phase.operation]
            if phase.operation == "facilitation":
                required = frozenset({"initial_alternatives"})
            if not required <= inputs or not inputs <= available:
                raise ValueError(f"Phase {phase.id}: required inputs are unavailable.")
        if phase.operation == "revision" and (
            not path or phases[path[-1]].on.get("review") != phase_id
        ):
            raise ValueError(
                "Revision must be entered through an explicit review route."
            )
        if phase.operation == "end" and (
            not path or phases[path[-1]].on.get("end") != phase_id
        ):
            raise ValueError("Early end must be entered through an explicit end route.")
        visited.add(phase_id)
        for destination in (*phase.on.values(), *((phase.next,) if phase.next else ())):
            visit(
                destination,
                available | OPERATION_OUTPUTS[phase.operation],
                (*path, phase_id),
            )

    visit(squad.process.entry, frozenset(), ())
    if visited != phases.keys():
        raise ValueError("Every declared process phase must be reachable from entry.")

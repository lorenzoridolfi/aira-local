"""Pure core of the template deliverable and of the quality-gate verdict (wave 2, W2).

Literal port of the deterministic parts of the legacy v2
``apps/api-ai-squad/src/v2/engine/deliverable.py`` (``D``) and
``apps/api-ai-squad/src/v2/engine/verification.py`` (``V``): same outputs for the same
inputs, quirks included (``pesquisa.md`` §3). Nothing here calls an LLM, reads a file, a
clock or a setting: disk reads became parameters (source titles, dossier refs), the clock
is passed in and the legacy ``config.*`` caps are keyword arguments with the v2 defaults.

Modules (legacy line numbers in each docstring):

- ``comum``         ``MISSING`` and the provenance tag regexes (quirk 1 lives here);
- ``json_tolerante`` lenient JSON extraction of LLM answers;
- ``cap``           ``cap`` / ``cap_prior`` of the synthesis prior;
- ``coercao``       skeleton, merge, coercion to the example shape, normalization, optional paths;
- ``lint``          surface lint of the structured analysis;
- ``reconcilia``    winner, the three reconciliations, name matching;
- ``legenda``       cluster legend (``G<n>`` → name) read from the phase artifacts;
- ``dentes``        deterministic teeth (matrix, crisis map, parity, sources) and sizing warnings;
- ``claims``        claims for grounding, the judge projection and the matrix legend;
- ``fontes``        navigable source inventory (titles and dossier refs passed in);
- ``contexto``      meta, degradation, template context, fragments of the example;
- ``montagem``      ``finaliza``, prior focus and the pure halves of the ``_ensure_*`` repairs;
- ``reparo``        repair instructions and the gate failure reason;
- ``veredito``      the verdict model and its deterministic rules (``derive_verdict`` & co.);
- ``filtros``       the Jinja filters ``clean_refs`` and ``committee_order`` as plain functions;
- ``artefatos``     the phase record the deliverable reads (legacy ``PhaseArtifact``).

The analysis is free-form JSON produced by an LLM, so it travels as plain ``dict``/``list``
values typed ``Any`` (the legacy shape), and the reconciliations mutate it in place exactly as
the legacy did.
"""

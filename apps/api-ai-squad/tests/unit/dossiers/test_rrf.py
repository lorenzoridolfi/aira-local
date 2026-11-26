from app.modules.dossiers.application.rrf import reciprocal_rank_fusion


def test_items_in_both_rankings_win() -> None:
    fused = reciprocal_rank_fusion([["a", "b", "c"], ["c", "a", "d"]], k=60, limit=10)
    keys = [key for key, _ in fused]
    assert keys[:2] == ["a", "c"]
    assert set(keys) == {"a", "b", "c", "d"}
    score_a = dict(fused)["a"]
    assert abs(score_a - (1 / 61 + 1 / 62)) < 1e-12


def test_limit_and_deterministic_ties() -> None:
    fused = reciprocal_rank_fusion([["x", "y"], ["z", "w"]], k=60, limit=3)
    # x and z tie (rank 1 in each list); first-seen order breaks the tie.
    assert [key for key, _ in fused] == ["x", "z", "y"]


def test_empty_rankings() -> None:
    assert reciprocal_rank_fusion([[], []], k=60, limit=40) == []

from memvault.embeddings import HashEmbedder, cosine


def test_hash_embedder_is_deterministic_and_normalized():
    e = HashEmbedder(64)
    [a] = e.embed(["The backend uses PostgreSQL"])
    [b] = e.embed(["The backend uses PostgreSQL"])
    assert a == b
    assert len(a) == 64
    assert abs(sum(x * x for x in a) - 1.0) < 1e-9


def test_hash_embedder_similar_text_scores_higher():
    e = HashEmbedder(384)
    base, similar, unrelated = e.embed(
        [
            "The backend database is MySQL 8",
            "The backend database is PostgreSQL 16",
            "User prefers dark mode in the editor",
        ]
    )
    assert cosine(base, similar) > cosine(base, unrelated)


def test_empty_text_does_not_crash():
    [v] = HashEmbedder(16).embed([""])
    assert v == [0.0] * 16

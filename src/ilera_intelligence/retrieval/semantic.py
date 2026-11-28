"""Lightweight CPU-friendly character n-gram TF-IDF semantic similarity."""

from __future__ import annotations

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from ilera_intelligence.terminology.normalizer import clean_test_text


class CharNgramSemanticRetriever:
    """Stateless character n-gram TF-IDF similarity helper for unresolved test labels."""

    def __init__(self, reference_texts: list[str] | None = None) -> None:
        self._vectorizer = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), min_df=1)
        self._fitted = False
        if reference_texts:
            cleaned = [clean_test_text(t) for t in reference_texts if clean_test_text(t)]
            if cleaned:
                self._vectorizer.fit(cleaned)
                self._fitted = True

    def similarity(self, query_text: str, candidate_text: str) -> float:
        """Compute cosine similarity in [0, 1] between two clinical test names."""
        q = clean_test_text(query_text)
        c = clean_test_text(candidate_text)
        if not q or not c:
            return 0.0
        if q == c:
            return 1.0
        if not self._fitted:
            vec = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), min_df=1)
            matrix = vec.fit_transform([q, c])
        else:
            matrix = self._vectorizer.transform([q, c])
        score = float(cosine_similarity(matrix[0:1], matrix[1:2])[0][0])
        return round(max(0.0, min(1.0, score)), 4)

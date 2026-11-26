"""Seleção BM25 com a mesma política portuguesa para consultas e documentos."""

from __future__ import annotations

import math
import unicodedata
from collections import Counter
from collections.abc import Callable, Sequence

from langchain_text_splitters import RecursiveCharacterTextSplitter
from omegaconf import DictConfig
from spacy.lang.pt.stop_words import STOP_WORDS
from spacy.language import Language

from .sources import PreparedDocument, SelectedChunk


def tokenize_portuguese(
    text: str, *, language: Language, negations: frozenset[str]
) -> list[str]:
    """Aplica a política lexical do modelo português instalado.

    Args:
        text: Consulta ou trecho, com a mesma normalização em ambos os casos.
        language: Instância spaCy composta por D8.
        negations: Termos preservados da configuração Hydra.

    Returns:
        Lemas normalizados, com acentos, frequência e negações preservados.
    """
    tokens = []
    for token in language(unicodedata.normalize("NFC", text)):
        if token.is_space or token.is_punct or not any(c.isalnum() for c in token.text):
            continue
        surface = unicodedata.normalize("NFC", token.text).lower()
        if surface in STOP_WORDS and surface not in negations:
            continue
        lemma = surface if surface in negations else token.lemma_ or token.text
        tokens.append(unicodedata.normalize("NFC", lemma).lower())
    return tokens


def bm25_scores(
    query: str,
    passages: Sequence[str],
    tokenize: Callable[[str], list[str]],
    config: DictConfig,
) -> list[float]:
    """Calcula BM25 sobre o corpus de trechos do grupo.

    Args:
        query: Consulta do grupo.
        passages: Textos dos trechos na ordem documental.
        tokenize: Política lexical compartilhada com a consulta.
        config: Parâmetros centrais de saturação e normalização.

    Returns:
        Um score por trecho, na ordem recebida.
    """
    frequencies = [Counter(tokenize(passage)) for passage in passages]
    if not frequencies:
        return []
    lengths = [sum(frequency.values()) for frequency in frequencies]
    average_length = sum(lengths) / len(lengths) or 1.0
    terms = sorted(set(tokenize(query)))
    inverse_frequencies = {}
    for term in terms:
        document_frequency = sum(term in frequency for frequency in frequencies)
        inverse_frequencies[term] = math.log(
            1 + (len(frequencies) - document_frequency + 0.5)
            / (document_frequency + 0.5)
        )
    scores = []
    for frequency, length in zip(frequencies, lengths, strict=True):
        normalization = config.k1 * (
            1 - config.b + config.b * length / average_length
        )
        scores.append(math.fsum(
            inverse_frequency * frequency[term] * (config.k1 + 1)
            / (frequency[term] + normalization)
            for term, inverse_frequency in inverse_frequencies.items()
            if frequency[term]
        ))
    return scores


def select_chunks(
    query: str,
    documents: Sequence[PreparedDocument],
    tokenize: Callable[[str], list[str]],
    config: DictConfig,
) -> tuple[SelectedChunk, ...]:
    """Seleciona trechos sem modificar os textos integrais das fontes.

    Args:
        query: Consulta proprietária dos documentos.
        documents: Documentos exclusivos deste grupo, em ordem de descoberta.
        tokenize: Política portuguesa já composta.
        config: Configuração central do splitter e BM25.

    Returns:
        Trechos na ordem de seleção, com desempate documental estável.
    """
    if (
        len(documents) <= config.bypass_documents
        and sum(len(doc.raw_content) for doc in documents)
        < config.compression_threshold
    ):
        return tuple(
            SelectedChunk(
                doc.candidate.key, doc.raw_content[:config.document_prefix], 0
            )
            for doc in documents
        )
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=config.chunk_size, chunk_overlap=config.chunk_overlap
    )
    chunks = [
        SelectedChunk(document.candidate.key, text, index)
        for document in documents
        for index, text in enumerate(
            splitter.split_text(document.raw_content[:config.document_prefix])
        )
        if text.strip()
    ]
    scores = bm25_scores(query, [chunk.content for chunk in chunks], tokenize, config)
    best = max(scores, default=0.0)
    if best <= 0:
        return tuple(chunks[:config.selected_chunks])
    ranked = sorted(range(len(chunks)), key=lambda index: (-scores[index], index))
    return tuple(
        SelectedChunk(
            chunks[index].key, chunks[index].content, chunks[index].index, scores[index]
        )
        for index in ranked
        if scores[index] > 0 and scores[index] >= config.relative_threshold * best
    )[:config.selected_chunks]

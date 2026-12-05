"""CPU-friendly InLegalBERT feature extraction with head+tail windowing and TruncatedSVD."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Iterable

import joblib
import numpy as np
import pandas as pd
import torch
from sklearn.decomposition import TruncatedSVD
from transformers import AutoModel, AutoTokenizer

ROOT = Path(__file__).resolve().parents[2]
MODEL_DIR = ROOT / "models" / "inlegalbert"
TRAINED_DIR = ROOT / "models" / "trained"
SVD_ARTIFACT_PATH = TRAINED_DIR / "inlegalbert_svd.joblib"

# Keyword banks for deterministic Indian legal severity/complexity & domain scoring
HIGH_SEVERITY_TERMS = {
    "murder": 0.22,
    "302": 0.22,
    "103": 0.20,
    "rape": 0.22,
    "376": 0.22,
    "pocso": 0.24,
    "ndps": 0.20,
    "sc/st": 0.18,
    "atrocities": 0.18,
    "custody": 0.16,
    "detention": 0.16,
    "undertrial": 0.16,
    "jail": 0.14,
    "bail": 0.12,
    "439": 0.12,
    "438": 0.12,
    "sessions": 0.12,
    "evidence": 0.10,
    "witness": 0.10,
    "cross-examination": 0.12,
    "charge": 0.08,
    "domestic violence": 0.14,
    "dowry": 0.14,
    "maintenance": 0.08,
    "medical": 0.12,
    "juvenile": 0.15,
    "minor": 0.12,
    "disability": 0.14,
    "injunction": 0.09,
    "appeal": 0.10,
    "supreme court": 0.10,
    "high court": 0.08,
}

DOMAIN_KEYWORDS: dict[str, tuple[str, ...]] = {
    "BAIL": ("bail", "439", "438", "blapl", "custody", "undertrial", "anticipatory bail"),
    "CRIMINAL": (
        "ipc", "bns", "crpc", "bnss", "murder", "302", "307", "376", "pocso", "ndps",
        "sessions", "chargesheet", "accused", "magistrate", "g.r.", "gr_criminal",
        "criminal_trial", "ui_investigation", "excise", "prosecution",
    ),
    "COMPLAINT_NI": ("138", "negotiable instruments", "cheque", "complaint_case", "1c.c", "icc"),
    "FAMILY_MISC": ("hindu marriage", "divorce", "maintenance", "125", "domestic violence", "guardian", "family"),
    "CIVIL": ("civil", "cpc", "injunction", "partition", "decree", "execution", "suit", "property", "motor"),
}


def compute_legal_heuristics(text: str) -> tuple[float, str]:
    """Return deterministic (text_complexity_score in [0, 1], detected_domain)."""
    low = (text or "").lower()
    score = 0.15  # baseline prior
    for term, weight in HIGH_SEVERITY_TERMS.items():
        if term in low:
            score += weight

    # Length / statutory density factor
    n_words = len(low.split())
    score += min(0.20, n_words / 1200.0 * 0.20)
    section_mentions = len(re.findall(r"\b(?:section|sec\.|s\.|ipc|bns|crpc|cpc)\b", low))
    score += min(0.15, section_mentions * 0.03)

    complexity = float(np.clip(score, 0.0, 1.0))

    best_domain = "CIVIL"
    best_hits = -1
    for domain, kws in DOMAIN_KEYWORDS.items():
        hits = sum(1 for kw in kws if kw in low)
        if hits > best_hits:
            best_hits = hits
            best_domain = domain

    return round(complexity, 4), best_domain


class InLegalBertFeatureExtractor:
    """Offline InLegalBERT encoder using head+tail 512-token windowing + TruncatedSVD."""

    def __init__(self, model_dir: Path | str = MODEL_DIR, batch_size: int = 32) -> None:
        self.model_dir = Path(model_dir)
        self.batch_size = batch_size
        self._tokenizer = None
        self._model = None
        self.svd: TruncatedSVD | None = None

    def _ensure_loaded(self) -> None:
        if self._tokenizer is not None and self._model is not None:
            return
        if not self.model_dir.exists():
            raise FileNotFoundError(f"Offline InLegalBERT directory missing: {self.model_dir}")
        self._tokenizer = AutoTokenizer.from_pretrained(str(self.model_dir), local_files_only=True)
        self._model = AutoModel.from_pretrained(str(self.model_dir), local_files_only=True)
        self._model.eval()

    def _tokenize_head_tail(self, texts: list[str], head_tokens: int = 384, tail_tokens: int = 128) -> dict[str, torch.Tensor]:
        """Encode texts using head (384) + tail (128) = 512 max tokens including [CLS]/[SEP]."""
        self._ensure_loaded()
        assert self._tokenizer is not None
        cls_id = self._tokenizer.cls_token_id
        sep_id = self._tokenizer.sep_token_id
        pad_id = self._tokenizer.pad_token_id if self._tokenizer.pad_token_id is not None else 0

        max_body = (head_tokens - 1) + (tail_tokens - 1)  # 383 + 127 = 510 content tokens
        sequences: list[list[int]] = []
        for txt in texts:
            clean = (txt or "").strip() or "legal case record"
            ids = self._tokenizer.encode(clean, add_special_tokens=False)
            if len(ids) > max_body:
                ids = ids[: head_tokens - 1] + ids[-(tail_tokens - 1) :]
            seq = [cls_id, *ids, sep_id]
            sequences.append(seq)

        max_len = max(len(s) for s in sequences)
        input_ids = np.full((len(sequences), max_len), pad_id, dtype=np.int64)
        attention_mask = np.zeros((len(sequences), max_len), dtype=np.int64)
        for i, seq in enumerate(sequences):
            input_ids[i, : len(seq)] = seq
            attention_mask[i, : len(seq)] = 1

        return {
            "input_ids": torch.tensor(input_ids, dtype=torch.long),
            "attention_mask": torch.tensor(attention_mask, dtype=torch.long),
        }

    def encode_embeddings(self, texts: Iterable[str], verbose: bool = False) -> np.ndarray:
        """Return [N, 768] float32 mean-pooled InLegalBERT embeddings on CPU."""
        text_list = list(texts)
        if not text_list:
            return np.zeros((0, 768), dtype=np.float32)

        self._ensure_loaded()
        assert self._model is not None

        chunks: list[np.ndarray] = []
        total_batches = (len(text_list) + self.batch_size - 1) // self.batch_size
        for b_idx, start in enumerate(range(0, len(text_list), self.batch_size), start=1):
            batch_texts = text_list[start : start + self.batch_size]
            inputs = self._tokenize_head_tail(batch_texts, head_tokens=384, tail_tokens=128)
            with torch.no_grad():
                outputs = self._model(**inputs)
                mask = inputs["attention_mask"].unsqueeze(-1).expand(outputs.last_hidden_state.size()).float()
                sum_emb = torch.sum(outputs.last_hidden_state * mask, dim=1)
                sum_mask = torch.clamp(mask.sum(dim=1), min=1e-9)
                emb = (sum_emb / sum_mask).cpu().numpy().astype(np.float32)
            chunks.append(emb)
            if verbose and (b_idx % 5 == 0 or b_idx == total_batches):
                print(f"[InLegalBERT] Batch {b_idx}/{total_batches} complete ({start + len(batch_texts)}/{len(text_list)})", flush=True)

        return np.vstack(chunks)

    def fit_svd_on_legal_corpus(
        self,
        legal_csv_path: Path | str,
        save_path: Path | str = SVD_ARTIFACT_PATH,
        n_components: int = 16,
        max_rows: int = 320,
    ) -> tuple[pd.DataFrame, np.ndarray]:
        """Encode Indian legal texts with InLegalBERT, fit 16-d TruncatedSVD, and persist artifact."""
        df = pd.read_csv(legal_csv_path, low_memory=False)
        df["effective_text"] = df["Summary"].fillna(df["Text"]).fillna("").astype(str)

        if max_rows is not None and len(df) > max_rows:
            # Deterministic evenly-spaced stratified sample across entire 7,030-row corpus
            idx = np.linspace(0, len(df) - 1, num=max_rows, dtype=int)
            sample_df = df.iloc[idx].copy().reset_index(drop=True)
        else:
            sample_df = df.copy().reset_index(drop=True)

        embeddings = self.encode_embeddings(sample_df["effective_text"].tolist(), verbose=True)
        self.svd = TruncatedSVD(n_components=n_components, random_state=42)
        svd_features = self.svd.fit_transform(embeddings).astype(np.float32)

        heuristics = [compute_legal_heuristics(t) for t in sample_df["effective_text"].tolist()]
        sample_df["text_complexity_score"] = [h[0] for h in heuristics]
        sample_df["detected_domain"] = [h[1] for h in heuristics]
        for k in range(n_components):
            sample_df[f"bert_svd_{k}"] = svd_features[:, k]

        save_path = Path(save_path)
        save_path.parent.mkdir(parents=True, exist_ok=True)
        joblib.dump(
            {
                "svd": self.svd,
                "n_components": n_components,
                "explained_variance_ratio_sum": float(self.svd.explained_variance_ratio_.sum()),
                "corpus_sample_size": len(sample_df),
            },
            save_path,
        )
        return sample_df, svd_features

    def load_svd(self, artifact_path: Path | str = SVD_ARTIFACT_PATH) -> None:
        payload = joblib.load(artifact_path)
        self.svd = payload["svd"]

    def transform_texts(self, texts: list[str], verbose: bool = False) -> pd.DataFrame:
        """Compute exact 16-d SVD features + complexity + domain for any list of texts."""
        if self.svd is None:
            self.load_svd()
        assert self.svd is not None

        embeddings = self.encode_embeddings(texts, verbose=verbose)
        svd_vecs = self.svd.transform(embeddings).astype(np.float32)
        heuristics = [compute_legal_heuristics(t) for t in texts]

        data: dict[str, object] = {
            "text_complexity_score": [h[0] for h in heuristics],
            "detected_domain": [h[1] for h in heuristics],
        }
        for k in range(svd_vecs.shape[1]):
            data[f"bert_svd_{k}"] = svd_vecs[:, k]
        return pd.DataFrame(data)

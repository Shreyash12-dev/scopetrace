"""
Fast classical ML baseline: TF-IDF + Calibrated LinearSVC / LogisticRegression
for FR vs. NFR & risk-category classification (PROMISE / PURE / SecReq style).

Designed to run in <2 seconds even on 7.8 GB RAM laptops and serve as an
honest ablation baseline against DistilBERT (ml/train/train_nfr_distilbert.py).
"""

from __future__ import annotations

import json
from pathlib import Path

import joblib
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report, f1_score
from sklearn.model_selection import StratifiedKFold, cross_val_predict
from sklearn.pipeline import Pipeline


def load_jsonl(path: Path) -> tuple[list[str], list[str], list[int]]:
    texts: list[str] = []
    labels: list[str] = []
    is_nfr: list[int] = []
    with path.open("r", encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            row = json.loads(line)
            texts.append(row["text"])
            labels.append(row["label"])
            is_nfr.append(1 if row.get("is_nfr") else 0)
    return texts, labels, is_nfr


def main() -> None:
    data_path = Path("ml/data/processed/nfr_seed.jsonl")
    if not data_path.exists():
        raise FileNotFoundError(
            "Run `python ml/data/prepare_datasets.py` first to generate training data."
        )

    texts, labels, is_nfr = load_jsonl(data_path)
    out_dir = Path("ml/artifacts")
    out_dir.mkdir(parents=True, exist_ok=True)

    # 1. Binary FR vs NFR classifier with cross-validation
    binary_pipe = Pipeline(
        [
            ("tfidf", TfidfVectorizer(ngram_range=(1, 2), min_df=1, sublinear_tf=True)),
            ("clf", LogisticRegression(max_iter=1000, C=2.0, class_weight="balanced")),
        ]
    )
    cv = StratifiedKFold(n_splits=min(5, int(np.bincount(is_nfr).min())), shuffle=True, random_state=42)
    oof_bin = cross_val_predict(binary_pipe, texts, is_nfr, cv=cv)
    macro_f1 = f1_score(is_nfr, oof_bin, average="macro")
    print("=== Binary FR/NFR Baseline (CV) ===")
    print(classification_report(is_nfr, oof_bin, target_names=["FR", "NFR"], zero_division=0))

    binary_pipe.fit(texts, is_nfr)
    joblib.dump(binary_pipe, out_dir / "fr_nfr_baseline.joblib")

    # 2. Multi-class NFR risk-tag classifier
    tag_pipe = Pipeline(
        [
            ("tfidf", TfidfVectorizer(ngram_range=(1, 2), min_df=1, sublinear_tf=True)),
            ("clf", LogisticRegression(max_iter=1000, C=3.0, class_weight="balanced")),
        ]
    )
    tag_pipe.fit(texts, labels)
    joblib.dump(tag_pipe, out_dir / "nfr_tag_baseline.joblib")

    report = {
        "model": "tfidf-bigram-logistic-regression",
        "samples": len(texts),
        "cv_macro_f1_fr_nfr": round(float(macro_f1), 4),
        "classes": sorted(set(labels)),
    }
    (out_dir / "baseline_metrics.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("Saved artifacts to ml/artifacts/")


if __name__ == "__main__":
    main()

"""
Trains & rigorously 5-fold CV-evaluates ScopeTrace v1.0 ML models on REAL public data:
1. FR vs. NFR Classifier (PROMISE_exp + tera-PROMISE deduplicated)
   - Compares TF-IDF + LogisticRegression vs. TF-IDF + Calibrated LinearSVC
2. Multi-class NFR Risk Classifier (top classes with sufficient support)
3. Industrial Security Risk Detector (SecReq: GPS + CPN + ePurse)
   - Computes Precision, Recall, Macro-F1, ROC-AUC, PR-AUC, Confusion Matrix

Exports honest JSON metrics directly to:
- ml/artifacts/real_eval_report.json
- src/lib/demo/real-ml-report.json (displayed in ScopeTrace /eval Real ML tab!)
"""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any

import joblib
import numpy as np
from sklearn.calibration import CalibratedClassifierCV
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    average_precision_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import StratifiedKFold, cross_val_predict
from sklearn.pipeline import Pipeline
from sklearn.svm import LinearSVC

PROCESSED = Path("ml/data/processed")
ARTIFACTS = Path("ml/artifacts")
FRONTEND_REPORT = Path("src/lib/demo/real-ml-report.json")


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    return [
        json.loads(line)
        for line in path.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]


def eval_binary_pipeline(
    name: str,
    pipe: Pipeline,
    texts: list[str],
    y: np.ndarray,
    cv: StratifiedKFold,
) -> dict[str, Any]:
    t0 = time.perf_counter()
    probs = cross_val_predict(pipe, texts, y, cv=cv, method="predict_proba")[:, 1]
    preds = (probs >= 0.5).astype(int)
    elapsed_ms = round((time.perf_counter() - t0) * 1000)

    cm = confusion_matrix(y, preds)
    tn, fp, fn, tp = (int(cm[0, 0]), int(cm[0, 1]), int(cm[1, 0]), int(cm[1, 1]))
    return {
        "model": name,
        "samples": int(len(y)),
        "positives": int(y.sum()),
        "negatives": int(len(y) - y.sum()),
        "precision": round(float(precision_score(y, preds, zero_division=0)), 4),
        "recall": round(float(recall_score(y, preds, zero_division=0)), 4),
        "macroF1": round(float(f1_score(y, preds, average="macro", zero_division=0)), 4),
        "binaryF1": round(float(f1_score(y, preds, zero_division=0)), 4),
        "rocAuc": round(float(roc_auc_score(y, probs)), 4),
        "prAuc": round(float(average_precision_score(y, probs)), 4),
        "accuracy": round(float((preds == y).mean()), 4),
        "tp": tp,
        "tn": tn,
        "fp": fp,
        "fn": fn,
        "cvTimeMs": elapsed_ms,
    }


def main() -> None:
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    promise = load_jsonl(PROCESSED / "promise_real.jsonl")
    secreq = load_jsonl(PROCESSED / "secreq_real.jsonl")
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)

    # --- Task 1: FR vs NFR (PROMISE_exp + tera-PROMISE deduped) ---
    p_texts = [r["text"] for r in promise]
    p_y = np.array([1 if r["is_nfr"] else 0 for r in promise])

    fr_lr = Pipeline(
        [
            ("tfidf", TfidfVectorizer(ngram_range=(1, 2), min_df=2, sublinear_tf=True)),
            ("clf", LogisticRegression(max_iter=1000, C=2.5, class_weight="balanced")),
        ]
    )
    fr_svc = Pipeline(
        [
            ("tfidf", TfidfVectorizer(ngram_range=(1, 2), min_df=2, sublinear_tf=True)),
            ("clf", CalibratedClassifierCV(LinearSVC(C=1.0, class_weight="balanced"), cv=3)),
        ]
    )
    res_fr_lr = eval_binary_pipeline("TF-IDF + LogisticRegression", fr_lr, p_texts, p_y, cv)
    res_fr_svc = eval_binary_pipeline("TF-IDF + Calibrated LinearSVC", fr_svc, p_texts, p_y, cv)

    best_fr = fr_svc if res_fr_svc["macroF1"] >= res_fr_lr["macroF1"] else fr_lr
    best_fr.fit(p_texts, p_y)
    joblib.dump(best_fr, ARTIFACTS / "fr_nfr_baseline.joblib")

    # --- Task 2: Multi-class NFR Risk Tagging (classes with >= 25 rows) ---
    from collections import Counter

    counts = Counter(r["label"] for r in promise)
    keep_classes = {k for k, v in counts.items() if v >= 25}
    mc_rows = [r for r in promise if r["label"] in keep_classes]
    mc_texts = [r["text"] for r in mc_rows]
    mc_labels = [r["label"] for r in mc_rows]

    tag_pipe = Pipeline(
        [
            ("tfidf", TfidfVectorizer(ngram_range=(1, 2), min_df=2, sublinear_tf=True)),
            ("clf", LogisticRegression(max_iter=1500, C=3.5, class_weight="balanced")),
        ]
    )
    mc_preds = cross_val_predict(tag_pipe, mc_texts, mc_labels, cv=cv)
    mc_macro_f1 = round(float(f1_score(mc_labels, mc_preds, average="macro", zero_division=0)), 4)
    mc_weighted_f1 = round(float(f1_score(mc_labels, mc_preds, average="weighted", zero_division=0)), 4)
    mc_acc = round(float(np.mean([a == b for a, b in zip(mc_labels, mc_preds)])), 4)
    tag_pipe.fit(mc_texts, mc_labels)
    joblib.dump(tag_pipe, ARTIFACTS / "nfr_tag_baseline.joblib")

    # --- Task 3: SecReq Industrial Security Risk Detector ---
    s_texts = [r["text"] for r in secreq]
    s_y = np.array([1 if r["is_security"] else 0 for r in secreq])

    sec_lr = Pipeline(
        [
            ("tfidf", TfidfVectorizer(ngram_range=(1, 2), min_df=2, sublinear_tf=True)),
            ("clf", LogisticRegression(max_iter=1000, C=2.0, class_weight="balanced")),
        ]
    )
    sec_svc = Pipeline(
        [
            ("tfidf", TfidfVectorizer(ngram_range=(1, 2), min_df=2, sublinear_tf=True)),
            ("clf", CalibratedClassifierCV(LinearSVC(C=0.9, class_weight="balanced"), cv=3)),
        ]
    )
    res_sec_lr = eval_binary_pipeline("TF-IDF + LogisticRegression", sec_lr, s_texts, s_y, cv)
    res_sec_svc = eval_binary_pipeline("TF-IDF + Calibrated LinearSVC", sec_svc, s_texts, s_y, cv)

    best_sec = sec_svc if res_sec_svc["macroF1"] >= res_sec_lr["macroF1"] else sec_lr
    best_sec.fit(s_texts, s_y)
    joblib.dump(best_sec, ARTIFACTS / "secreq_security.joblib")

    # Save honest unified report
    report = {
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "cvStrategy": "5-Fold Stratified Cross-Validation (deduplicated)",
        "corpora": {
            "promiseDedupRows": len(promise),
            "promiseClassCounts": dict(counts.most_common()),
            "secreqDedupRows": len(secreq),
            "secreqSecurityCount": int(s_y.sum()),
        },
        "tasks": {
            "frVsNfr": {
                "title": "FR vs. NFR Classification (PROMISE_exp + tera-PROMISE)",
                "models": [res_fr_lr, res_fr_svc],
            },
            "multiclassNfr": {
                "title": f"Multi-Class NFR Risk Tagging ({len(keep_classes)} classes, ≥25 samples)",
                "model": "TF-IDF (1-2 gram) + Balanced LogisticRegression",
                "samples": len(mc_rows),
                "classes": sorted(keep_classes),
                "macroF1": mc_macro_f1,
                "weightedF1": mc_weighted_f1,
                "accuracy": mc_acc,
            },
            "securityRisk": {
                "title": "Industrial Security Risk Detection (SecReq: GPS + CPN + ePurse)",
                "models": [res_sec_lr, res_sec_svc],
            },
        },
    }

    (ARTIFACTS / "real_eval_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    FRONTEND_REPORT.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print("=== REAL DATA 5-FOLD CV RESULTS ===")
    print(f"FR/NFR ({len(promise)} rows) | LR macro-F1={res_fr_lr['macroF1']} AUC={res_fr_lr['rocAuc']} | SVC macro-F1={res_fr_svc['macroF1']} AUC={res_fr_svc['rocAuc']}")
    print(f"Multi-class NFR ({len(mc_rows)} rows, {len(keep_classes)} classes) | macro-F1={mc_macro_f1} weighted-F1={mc_weighted_f1} acc={mc_acc}")
    print(f"SecReq ({len(secreq)} rows) | LR macro-F1={res_sec_lr['macroF1']} AUC={res_sec_lr['rocAuc']} | SVC macro-F1={res_sec_svc['macroF1']} AUC={res_sec_svc['rocAuc']}")


if __name__ == "__main__":
    main()

"""
Fine-tuning script for DistilBERT FR/NFR & risk-category classifier.
Optimized for NVIDIA GeForce GTX 1650 (4 GB VRAM, FP16, small batch size).

Requires optional DL deps:
  pip install torch transformers datasets scikit-learn accelerate
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default="ml/data/processed/nfr_seed.jsonl")
    parser.add_argument("--model-name", default="distilbert-base-uncased")
    parser.add_argument("--epochs", type=int, default=4)
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--out", default="ml/artifacts/distilbert-nfr")
    args = parser.parse_args()

    try:
        import torch
        from transformers import (
            AutoModelForSequenceClassification,
            AutoTokenizer,
            Trainer,
            TrainingArguments,
        )
    except ImportError as exc:
        raise SystemExit(
            f"Optional DL dependencies not installed ({exc}). "
            "Install `torch transformers` to fine-tune DistilBERT on GPU/CPU."
        )

    rows = [json.loads(line) for line in Path(args.data).read_text(encoding="utf-8").splitlines() if line.strip()]
    labels_vocab = sorted({r["label"] for r in rows})
    label2id = {lbl: idx for idx, lbl in enumerate(labels_vocab)}
    id2label = {idx: lbl for lbl, idx in label2id.items()}

    tokenizer = AutoTokenizer.from_pretrained(args.model_name)
    encodings = tokenizer(
        [r["text"] for r in rows],
        truncation=True,
        padding=True,
        max_length=128,
        return_tensors="pt",
    )

    class ReqDataset(torch.utils.data.Dataset):
        def __len__(self) -> int:
            return len(rows)

        def __getitem__(self, idx: int) -> dict:
            item = {k: v[idx] for k, v in encodings.items()}
            item["labels"] = torch.tensor(label2id[rows[idx]["label"]], dtype=torch.long)
            return item

    model = AutoModelForSequenceClassification.from_pretrained(
        args.model_name,
        num_labels=len(labels_vocab),
        id2label=id2label,
        label2id=label2id,
    )

    training_args = TrainingArguments(
        output_dir=args.out,
        num_train_epochs=args.epochs,
        per_device_train_batch_size=args.batch_size,
        learning_rate=3e-5,
        weight_decay=0.01,
        fp16=torch.cuda.is_available(),
        logging_steps=5,
        save_strategy="no",
        report_to=[],
    )

    trainer = Trainer(model=model, args=training_args, train_dataset=ReqDataset())
    trainer.train()

    out_path = Path(args.out)
    out_path.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(out_path)
    tokenizer.save_pretrained(out_path)
    print(f"Saved fine-tuned DistilBERT model to {out_path}")


if __name__ == "__main__":
    main()

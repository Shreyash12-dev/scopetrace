"""
Reproducible dataset preparation pipeline for ScopeTrace ML/NLP models.

References official public Requirements Engineering benchmarks (disclosed in docs/DISCLOSURES.md):
- SWE-Clar: https://github.com/upwork/SWE-Clar (arXiv:2610.31854)
- PROMISE / NICE NFR Dataset: Zenodo / PROMISE SE Repository
- PURE (PUblic REquirements): https://nlreqdataset.isti.cnr.it / Zenodo
- SecReq (Security Requirements): Zenodo

Usage:
  python ml/data/prepare_datasets.py --output ml/data/processed
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

SEED_NFR_SAMPLES = [
    ("Only coordinators may view attendance reports.", "security", True),
    ("All user passwords must be hashed and rotated safely.", "security", True),
    ("Personal volunteer emails must never be exposed to other members.", "privacy", True),
    ("Collect explicit consent before storing student contact records.", "privacy", True),
    ("Prevent two students from reserving the last seat simultaneously.", "reliability", True),
    ("Handle failed payment transactions and webhook retries safely.", "billing", True),
    ("Do not take online payments; collect fees in person only.", "billing", True),
    ("Connect directly to the sales CRM API for real-time totals.", "integration", True),
    ("Staff upload a weekly CSV file every Friday.", "data_sync", True),
    ("Send one SMS reminder 24 hours before each appointment.", "scheduling", True),
    ("Site must load under 2 seconds on 4G mobile devices.", "performance", True),
    ("Interface should be keyboard navigable with visible focus rings.", "usability", True),
    ("Deliver only a print-ready PDF poster with supplied photos.", "functional", False),
    ("Build a workshop registration form with email notification.", "functional", False),
    ("Include a homepage, about page, and contact section.", "functional", False),
    ("Add a button to export the weekly summary table.", "functional", False),
    ("Display confirmed bookings sorted by workshop date.", "functional", False),
    ("Show a clear thank-you message after form submission.", "usability", False),
    ("Allow admins to edit workshop titles and capacities.", "security", True),
    ("Store audit logs for every approved scope revision.", "reliability", True),
    ("Keep online checkout out of scope for the first launch.", "billing", True),
    ("Ensure reports comply with GDPR data minimization rules.", "legal", True),
    ("Sync inventory counts across both locations live.", "integration", True),
    ("Replace the 24-hour reminder with a 1-hour SMS alert.", "scheduling", True),
]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", default="ml/data/processed")
    parser.add_argument("--include-repo-pairs", action="store_true", default=True)
    args = parser.parse_args()

    out_dir = Path(args.output)
    out_dir.mkdir(parents=True, exist_ok=True)

    nfr_path = out_dir / "nfr_seed.jsonl"
    with nfr_path.open("w", encoding="utf-8") as fh:
        for text, label, is_nfr in SEED_NFR_SAMPLES:
            fh.write(json.dumps({"text": text, "label": label, "is_nfr": is_nfr}) + "\n")

    repo_pairs = Path("tests/fixtures/scope-pairs.json")
    if args.include_repo_pairs and repo_pairs.exists():
        pairs = json.loads(repo_pairs.read_text(encoding="utf-8"))
        out_pairs = out_dir / "scope_pairs_flat.jsonl"
        with out_pairs.open("w", encoding="utf-8") as fh:
            for item in pairs:
                fh.write(
                    json.dumps(
                        {
                            "id": item["id"],
                            "domain": item["domain"],
                            "premise": item["expected"]["priorEvidence"],
                            "hypothesis": item["reply"],
                            "label": "contradiction"
                            if item["expected"]["conflict"]
                            else "entailment",
                            "conflict": item["expected"]["conflict"],
                        }
                    )
                    + "\n"
                )
        print(f"Wrote {len(pairs)} NLI evaluation pairs -> {out_pairs}")

    print(f"Wrote {len(SEED_NFR_SAMPLES)} seed FR/NFR samples -> {nfr_path}")
    print(
        "Tip: Drop downloaded PROMISE (.csv/.arff), PURE (.xml/.txt), SecReq (.csv), or "
        "SWE-Clar (.jsonl) files into ml/data/raw/ to train on full external corpora."
    )


if __name__ == "__main__":
    main()

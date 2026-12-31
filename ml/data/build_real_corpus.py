"""
Builds ScopeTrace v1.0's REAL, deduplicated Requirements Engineering corpora
from downloaded public benchmarks (zero dummy data):
1. PROMISE_exp.arff (969 rows, 12 classes: F, SE, US, O, PE, LF, A, MN, SC, FT, L, PO)
2. tera_PROMISE_nfr.arff (625 rows, classic IEEE RE'07 corpus — deduplicated)
3. SecReq (GPS.csv + CPN.csv + ePurse-selective.csv — 512 industrial security rows)
4. Real SWE-Clar Upwork tasks (fetched from github.com/upwork/SWE-Clar)
"""

from __future__ import annotations

import hashlib
import json
import re
import urllib.request
from pathlib import Path
from typing import Any

RAW_DIR = Path("ml/data/raw")
OUT_DIR = Path("ml/data/processed")
PUBLIC_SWE_CLAR_JSON = Path("src/lib/demo/swe-clar-real.json")

NFR_CODE_MAP = {
    "F": "functional",
    "FR": "functional",
    "SE": "security",
    "US": "usability",
    "O": "operational",
    "PE": "performance",
    "LF": "look_and_feel",
    "A": "availability",
    "MN": "maintainability",
    "SC": "scalability",
    "FT": "fault_tolerance",
    "L": "legal",
    "PO": "portability",
}


def norm_hash(text: str) -> str:
    cleaned = re.sub(r"\s+", " ", text.strip().lower())
    return hashlib.sha1(cleaned.encode("utf-8")).hexdigest()[:16]


def parse_arff(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    if not path.exists():
        return rows
    for line in path.read_text(encoding="utf-8", errors="ignore").splitlines():
        s = line.strip()
        if not s or s.startswith("%") or s.startswith("@"):
            continue
        # Format: projectId,'text',CLASS  or  projectId,"text",CLASS
        m = re.match(r"^(\d+),\s*(['\"])(.*)\2,\s*([A-Za-z]+)\s*$", s)
        if not m:
            continue
        proj_id, _, req_text, cls_code = m.groups()
        req_text = req_text.replace("\\'", "'").replace('\\"', '"').strip()
        cls_code = cls_code.upper()
        if not req_text or cls_code not in NFR_CODE_MAP:
            continue
        rows.append(
            {
                "project_id": int(proj_id),
                "text": req_text,
                "code": cls_code,
                "label": NFR_CODE_MAP[cls_code],
                "is_nfr": cls_code != "F",
                "source": path.name,
            }
        )
    return rows


def parse_secreq_csv(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    if not path.exists():
        return rows
    for line in path.read_text(encoding="utf-8", errors="ignore").splitlines():
        s = line.strip()
        if not s or ";" not in s:
            continue
        text, label = s.rsplit(";", 1)
        text = text.strip().strip('"').strip()
        lbl = label.strip().lower()
        if not text or lbl not in {"sec", "nonsec"}:
            continue
        rows.append(
            {
                "text": text,
                "is_security": lbl == "sec",
                "label": "security" if lbl == "sec" else "non_security",
                "source": f"SecReq/{path.stem}",
            }
        )
    return rows


def fetch_swe_clar_subset(max_tasks: int = 12) -> list[dict[str, Any]]:
    tasks: list[dict[str, Any]] = []
    base = "https://raw.githubusercontent.com/upwork/SWE-Clar/master/SWE-Clar/tasks"
    for i in range(1, max_tasks + 1):
        tid = f"SWECLAR-{i:03d}"
        try:
            with urllib.request.urlopen(f"{base}/{tid}/request.md", timeout=10) as r:
                req_md = r.read().decode("utf-8", errors="ignore").strip()
            with urllib.request.urlopen(f"{base}/{tid}/evaluation/requirement_units.yaml", timeout=10) as r:
                ru_yaml = r.read().decode("utf-8", errors="ignore")
        except Exception as exc:
            print(f"Skipping {tid}: {exc}")
            continue

        # Parse title from first markdown heading
        title_m = re.search(r"^#\s+(.+)$", req_md, re.M)
        title = title_m.group(1).strip() if title_m else tid
        body = re.sub(r"^#\s+.+\n*", "", req_md).strip()

        # Lightweight regex YAML extraction for ru_id + name + content snippet
        units: list[dict[str, str]] = []
        blocks = re.split(r"(?m)^-\s+ru_id:\s*", ru_yaml)[1:]
        for blk in blocks:
            ru_id = blk.splitlines()[0].strip()
            name_m = re.search(r"(?m)^\s+name:\s*(.+)$", blk)
            if name_m:
                units.append({"ruId": ru_id, "name": name_m.group(1).strip()})

        # Heuristic keywords from hidden requirement unit names for recall testing
        hidden_decisions = [u["name"] for u in units if u["name"]][:8]
        tasks.append(
            {
                "id": tid,
                "title": title,
                "request": body[:1600],
                "hiddenUnitCount": len(units),
                "hiddenDecisions": hidden_decisions,
                "sourceUrl": f"https://github.com/upwork/SWE-Clar/tree/master/SWE-Clar/tasks/{tid}",
            }
        )
        print(f"Fetched {tid}: {title} ({len(units)} ground-truth units)")
    return tasks


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Combine & deduplicate PROMISE_exp + tera-PROMISE
    raw_promise = parse_arff(RAW_DIR / "PROMISE_exp.arff")
    raw_tera = parse_arff(RAW_DIR / "tera_PROMISE_nfr.arff")
    seen_hashes: set[str] = set()
    promise_dedup: list[dict[str, Any]] = []
    for row in raw_promise + raw_tera:
        h = norm_hash(row["text"])
        if h in seen_hashes:
            continue
        seen_hashes.add(h)
        promise_dedup.append(row)

    promise_out = OUT_DIR / "promise_real.jsonl"
    with promise_out.open("w", encoding="utf-8") as fh:
        for row in promise_dedup:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")

    # 2. Combine & deduplicate SecReq (GPS, CPN, ePurse)
    secreq_all: list[dict[str, Any]] = []
    seen_sec: set[str] = set()
    for csv_name in ["GPS.csv", "CPN.csv", "ePurse-selective.csv"]:
        for row in parse_secreq_csv(RAW_DIR / "secreq" / csv_name):
            h = norm_hash(row["text"])
            if h in seen_sec:
                continue
            seen_sec.add(h)
            secreq_all.append(row)

    secreq_out = OUT_DIR / "secreq_real.jsonl"
    with secreq_out.open("w", encoding="utf-8") as fh:
        for row in secreq_all:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")

    # 3. Fetch real SWE-Clar Upwork benchmark tasks (12 real client briefs)
    swe_tasks = fetch_swe_clar_subset(12)
    if swe_tasks:
        swe_out = OUT_DIR / "swe_clar_real.json"
        swe_out.write_text(json.dumps(swe_tasks, indent=2, ensure_ascii=False), encoding="utf-8")
        PUBLIC_SWE_CLAR_JSON.write_text(json.dumps(swe_tasks, indent=2, ensure_ascii=False), encoding="utf-8")

    summary = {
        "promise_exp_raw": len(raw_promise),
        "tera_promise_raw": len(raw_tera),
        "promise_dedup_total": len(promise_dedup),
        "secreq_dedup_total": len(secreq_all),
        "swe_clar_fetched": len(swe_tasks),
    }
    (OUT_DIR / "corpus_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print("CORPUS SUMMARY:", json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()

"""
Export data for the static click-through demo of the dashboard.

Reads alerts from the local database (nothing is written to it), runs their flows through
the models and writes JSON to frontend/src/demo/fixtures/. The output is published, so IP
addresses are replaced with documentation addresses and no user records are read.

Usage (from backend/):
    python -m scripts.export_demo_data [--since "2026-12-23 09:00"]

--since keeps only alerts from a particular capture session (local time).
"""

import argparse
import ipaddress
import json
import re
from datetime import datetime
from itertools import count
from pathlib import Path

import numpy as np

from database.db import db
from database.models import Alert
from ml.models.explain import explain_binary
from ml.models.loader import ARTIFACTS_DIR, MODEL_BUNDLE
from ml.models.predict import predict_full_report, run_robustness_demo_experiment
from utils.constants import BENIGN_LABELS
from utils.enums import AlertStatus

ROOT = Path(__file__).resolve().parents[2]
OUTPUT_DIR = ROOT / "frontend" / "src" / "demo" / "fixtures"
EXAMPLES_FILE = ROOT / "frontend" / "src" / "lib" / "constants" / "exampleFlows.json"

IPV4_PATTERN = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")
# Address blocks reserved for documentation (RFC 5737)
DOC_ADDRESSES = (f"{net}.{host}" for net in ("192.0.2", "198.51.100", "203.0.113") for host in range(1, 255))
_ip_map: dict[str, str] = {}


def _replace_ip(match: re.Match) -> str:
    address = match.group(0)
    try:
        parsed = ipaddress.ip_address(address)
    except ValueError:
        return address
    # Broadcast and multicast addresses identify nobody
    if parsed.is_multicast or address == "255.255.255.255":
        return address
    if address not in _ip_map:
        _ip_map[address] = next(DOC_ADDRESSES)
    return _ip_map[address]


def sanitize(value):
    """Recursively convert to JSON-safe types and replace IP addresses."""
    if isinstance(value, dict):
        return {key: sanitize(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [sanitize(item) for item in value]
    if isinstance(value, np.generic):
        value = value.item()
    if isinstance(value, str):
        return IPV4_PATTERN.sub(_replace_ip, str(value))
    return value


def analyse(features: dict) -> dict:
    """Run every analysis the dashboard offers on one flow."""
    return {
        "features": features,
        "prediction": predict_full_report(features),
        "explanation": explain_binary(features),
        "robustness": run_robustness_demo_experiment(features).model_dump(),
    }


def triage(alert: Alert) -> str | None:
    """
    Analyst note for an alert that is most likely noise, otherwise None.
    Applies only when the binary model called the flow benign; model outputs are never changed.
    """
    if alert.model_output["binary"]["is_malicious"]:
        return None
    destination = ipaddress.ip_address(alert.dst_ip)
    if destination.is_multicast or alert.dst_ip == "255.255.255.255":
        return "Likely false positive: device discovery broadcast. The binary model rated it benign."
    if alert.category in BENIGN_LABELS:
        return "Likely false positive: ordinary traffic flagged by the anomaly detector alone."
    return None


def to_record(number: int, row: Alert) -> dict:
    status, description = row.status, None
    note = triage(row)
    if note and status == AlertStatus.ACTIVE:
        status, description = AlertStatus.RESOLVED, note
    elif status == AlertStatus.RESOLVED:
        # Real resolution notes are replaced, and assignees are invented by the demo
        description = "Reviewed and closed by the analyst on duty."
    return {
        "id": number,
        "title": row.title,
        "severity": row.severity.value,
        "category": row.category,
        "src_ip": row.src_ip,
        "dst_ip": row.dst_ip,
        "dst_port": row.dst_port,
        "flow_timestamp": row.flow_timestamp.isoformat(),
        "status": status.value,
        "description": description,
        "model_output": row.model_output,
        "flow_data": row.flow_data,
        "created_at": row.created_at.isoformat(),
        "updated_at": row.updated_at.isoformat(),
    }


def load_alerts(since: datetime | None) -> list[dict]:
    with db.get_session() as session:
        query = session.query(Alert)
        if since:
            query = query.filter(Alert.flow_timestamp >= since.astimezone())
        rows = query.order_by(Alert.flow_timestamp).all()
        return [to_record(number, row) for number, row in zip(count(1), rows)]


def write(name: str, data) -> None:
    path = OUTPUT_DIR / f"{name}.json"
    path.write_text(json.dumps(data, separators=(",", ":"), allow_nan=False) + "\n")
    print(f"Wrote {path.relative_to(ROOT)} ({path.stat().st_size / 1024:.0f} KB)")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[1])
    parser.add_argument("--since", type=datetime.fromisoformat, help="only alerts from this time on")
    args = parser.parse_args()

    MODEL_BUNDLE.load_all()
    if not MODEL_BUNDLE.loaded:
        raise SystemExit(f"Models failed to load: {MODEL_BUNDLE.meta}")

    alerts = load_alerts(args.since)
    if not alerts:
        raise SystemExit("No matching alerts, nothing to export.")

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    # The pages send these flows back unchanged, so analyse them in their sanitized form.
    # IP addresses are not model features, so predictions are unaffected.
    alerts = sanitize(alerts)
    examples = json.loads(EXAMPLES_FILE.read_text())
    flows = [examples["normal"], examples["adversarial"]] + [a["flow_data"] for a in alerts if a["flow_data"]]

    write("alerts", alerts)
    # Example flows are matched on their original values, so only results are sanitized for them
    write(
        "analyses",
        [
            {**{k: sanitize(v) for k, v in analyse(flow).items() if k != "features"}, "features": flow}
            for flow in flows
        ],
    )
    experiment = json.loads((Path(ARTIFACTS_DIR) / "adversarial_experiment.json").read_text())
    robust, baseline = experiment["robust_results"], experiment["baseline_results"]
    write(
        "robustness",
        {
            "baseline_normal": experiment["baseline_clean_acc"],
            "baseline_adversarial": baseline["epsilons"]["0.1"]["fgsm"]["acc"],
            "robust_normal": experiment["robust_clean_acc"],
            "robust_adversarial": robust["epsilons"]["0.1"]["fgsm"]["acc"],
        },
    )


if __name__ == "__main__":
    main()

"""
PahaadSafe Experimental ML Pipeline
Evaluates Logistic Regression and Random Forest baselines on the 58 ECMWF IFS 9km
corridor-day records in data/historical_rainfall_event_windows.csv using
Leave-One-Year-Out cross-validation (2023-2026) to avoid temporal leakage.
"""

import json
from pathlib import Path
import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import LeaveOneGroupOut
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

DATA_DIR = Path(__file__).resolve().parents[1] / "data"
ARTIFACTS_DIR = Path(__file__).resolve().parent / "artifacts"
ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)

FEATURES = [
    "rain_1h_mm",
    "rain_3h_mm",
    "rain_6h_mm",
    "rain_24h_mm",
    "rain_72h_mm",
    "antecedent_48h_mm",
    "peak_concentration_ratio",
    "monsoon_peak_indicator",
]


def prepare_dataset() -> pd.DataFrame:
    df = pd.read_csv(DATA_DIR / "historical_rainfall_event_windows.csv")
    ifs = df[df["source"].str.contains("ECMWF IFS", na=False)].copy()
    ifs["y"] = (ifs["record_type"] == "landslide_or_disruption_event").astype(int)
    ifs["year"] = pd.to_datetime(ifs["date"]).dt.year
    ifs["month"] = pd.to_datetime(ifs["date"]).dt.month

    for col in ("rain_1h_mm", "rain_3h_mm", "rain_6h_mm", "rain_24h_mm", "rain_72h_mm"):
        ifs[col] = pd.to_numeric(ifs[col], errors="coerce").fillna(0.0)

    ifs["antecedent_48h_mm"] = np.maximum(0.0, ifs["rain_72h_mm"] - ifs["rain_24h_mm"])
    ifs["peak_concentration_ratio"] = ifs["rain_6h_mm"] / (ifs["rain_24h_mm"] + 1.0)
    ifs["monsoon_peak_indicator"] = np.cos(((ifs["month"] - 8) / 12.0) * 2.0 * np.pi)
    return ifs


def run_loyo_evaluation() -> dict:
    df = prepare_dataset()
    X = df[FEATURES].values
    y = df["y"].values
    groups = df["year"].values

    logo = LeaveOneGroupOut()
    models = {
        "logistic_regression": Pipeline(
            [("scaler", StandardScaler()), ("clf", LogisticRegression(C=0.5, max_iter=1000, random_state=42))]
        ),
        "random_forest": RandomForestClassifier(
            n_estimators=100, max_depth=3, min_samples_leaf=3, random_state=42
        ),
    }

    report = {"dataset_size": int(len(df)), "positives": int(y.sum()), "models": {}}

    for name, model in models.items():
        y_true_all, y_prob_all = [], []
        for train_idx, test_idx in logo.split(X, y, groups):
            model.fit(X[train_idx], y[train_idx])
            probs = model.predict_proba(X[test_idx])[:, 1]
            y_true_all.extend(y[test_idx].tolist())
            y_prob_all.extend(probs.tolist())

        y_true_arr = np.array(y_true_all)
        y_pred_arr = (np.array(y_prob_all) >= 0.5).astype(int)
        cm = confusion_matrix(y_true_arr, y_pred_arr)

        # Fit final model on full n=58 for artifact export
        model.fit(X, y)
        joblib.dump(model, ARTIFACTS_DIR / f"{name}_pipeline.joblib")

        report["models"][name] = {
            "accuracy": round(float(accuracy_score(y_true_arr, y_pred_arr)), 3),
            "precision": round(float(precision_score(y_true_arr, y_pred_arr, zero_division=0)), 3),
            "recall": round(float(recall_score(y_true_arr, y_pred_arr, zero_division=0)), 3),
            "f1_score": round(float(f1_score(y_true_arr, y_pred_arr, zero_division=0)), 3),
            "roc_auc": round(float(roc_auc_score(y_true_arr, y_prob_all)), 3),
            "confusion_matrix": cm.tolist(),
        }

    with open(ARTIFACTS_DIR / "loyo_evaluation_report.json", "w", encoding="utf-8") as fp:
        json.dump(report, fp, indent=2)

    return report


if __name__ == "__main__":
    summary = run_loyo_evaluation()
    print(json.dumps(summary, indent=2))

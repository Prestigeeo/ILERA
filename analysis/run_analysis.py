"""Reproducible cross-country analysis of the 10Alytics Global Hackathon 2026 Health Track dataset.

All metrics are computed directly from the 5 synthetic star-schema CSVs in data/organizer/.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd
from scipy import stats

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data" / "organizer"
RESULTS_DIR = Path(__file__).resolve().parent / "results"
RESULTS_DIR.mkdir(parents=True, exist_ok=True)


def load_data() -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    date_df = pd.read_csv(DATA_DIR / "date.csv", encoding="utf-8-sig")
    country_df = pd.read_csv(DATA_DIR / "country.csv", encoding="utf-8-sig")
    hs_df = pd.read_csv(DATA_DIR / "health_system.csv", encoding="utf-8-sig")
    wf_df = pd.read_csv(DATA_DIR / "workforce.csv", encoding="utf-8-sig")
    perf_df = pd.read_csv(DATA_DIR / "fact_health_performance.csv", encoding="utf-8-sig")

    # Normalize booleans
    for col in ("is_oecd_member", "is_eu_member"):
        country_df[col] = country_df[col].astype(str).str.upper() == "TRUE"
    date_df["is_acute_pandemic"] = date_df["is_acute_pandemic"].astype(str).str.upper() == "TRUE"

    # Build star-schema joined tables (avoid duplicate country_id path via health_system)
    hs_clean = hs_df.drop(columns=["country_id"])
    perf = (
        perf_df.merge(date_df, on="date_id", how="left")
        .merge(country_df, on="country_id", how="left")
        .merge(hs_clean, on="system_id", how="left")
    )
    wf = (
        wf_df.merge(date_df, on="date_id", how="left")
        .merge(country_df, on="country_id", how="left")
        .merge(hs_clean, on="system_id", how="left")
    )
    return date_df, country_df, hs_df, perf, wf


def weighted_country_quarter(perf: pd.DataFrame, metric: str) -> pd.DataFrame:
    """Population-weighted country-quarter mean using region population_thousands."""
    df = perf.copy()
    df["_w"] = df["population_thousands"]
    df["_wx"] = df[metric] * df["_w"]
    grouped = (
        df.groupby(["country_id", "iso3", "country_name", "who_region", "income_group", "is_eu_member", "healthcare_model", "date_id", "year", "quarter", "year_quarter", "pandemic_phase"], as_index=False)[["_wx", "_w"]]
        .sum()
    )
    grouped[metric] = grouped["_wx"] / grouped["_w"]
    return grouped.drop(columns=["_wx", "_w"])


def main() -> None:
    date_df, country_df, hs_df, perf, wf = load_data()

    # Integrity checks
    assert len(date_df) == 28
    assert len(country_df) == 32
    assert len(hs_df) == 212
    assert len(perf) == 5936
    assert len(wf) == 1484

    # Verify health_system.country_id matches fact.country_id 100%
    hs_map = hs_df.set_index("system_id")["country_id"].to_dict()
    assert (perf["system_id"].map(hs_map) == perf["country_id"]).all()
    assert (wf["system_id"].map(hs_map) == wf["country_id"]).all()

    summary: dict[str, object] = {
        "schema": {
            "countries": int(len(country_df)),
            "regions": int(len(hs_df)),
            "quarters": int(len(date_df)),
            "perf_rows": int(len(perf)),
            "workforce_rows": int(len(wf)),
            "income_groups": country_df["income_group"].value_counts().to_dict(),
            "who_regions": country_df["who_region"].value_counts().to_dict(),
            "eu_members": int(country_df["is_eu_member"].sum()),
        }
    }

    # =========================================================================
    # AREA 1: The pandemic shock in acute care
    # =========================================================================
    icu_phase = (
        perf.groupby(["country_name", "iso3", "income_group", "pandemic_phase"])["icu_occupancy_pct"]
        .mean()
        .unstack("pandemic_phase")
    )
    icu_phase["acute_vs_pre_pp"] = icu_phase["Acute Pandemic"] - icu_phase["Pre-Pandemic"]
    icu_phase_sorted = icu_phase.sort_values("acute_vs_pre_pp", ascending=False)

    ed_q = (
        perf.groupby(["date_id", "year_quarter", "pandemic_phase"])["ed_4hr_pct"]
        .mean()
        .reset_index()
        .sort_values("date_id")
    )
    ed_min_row = ed_q.loc[ed_q["ed_4hr_pct"].idxmin()]
    ed_max_row = ed_q.loc[ed_q["ed_4hr_pct"].idxmax()]

    resp_q = (
        perf.groupby(["date_id", "year_quarter", "pandemic_phase"])["respiratory_illness_pct"]
        .mean()
        .reset_index()
        .sort_values("date_id")
    )
    resp_phase = perf.groupby("pandemic_phase")["respiratory_illness_pct"].mean().to_dict()
    resp_pre = resp_phase["Pre-Pandemic"]
    resp_post_vs_pre = resp_q[resp_q["pandemic_phase"].isin(["Recovery", "Post-Pandemic"])].copy()
    resp_returned = resp_post_vs_pre[resp_post_vs_pre["respiratory_illness_pct"] <= resp_pre]

    summary["area1_acute_care"] = {
        "icu_global_pre": round(float(perf[perf["pandemic_phase"] == "Pre-Pandemic"]["icu_occupancy_pct"].mean()), 2),
        "icu_global_acute": round(float(perf[perf["pandemic_phase"] == "Acute Pandemic"]["icu_occupancy_pct"].mean()), 2),
        "icu_global_recovery": round(float(perf[perf["pandemic_phase"] == "Recovery"]["icu_occupancy_pct"].mean()), 2),
        "icu_global_post": round(float(perf[perf["pandemic_phase"] == "Post-Pandemic"]["icu_occupancy_pct"].mean()), 2),
        "icu_top5_surge": icu_phase_sorted.reset_index().set_index("country_name").head(5)[["iso3", "income_group", "Pre-Pandemic", "Acute Pandemic", "acute_vs_pre_pp"]].round(2).to_dict("index"),
        "icu_bottom5_surge": icu_phase_sorted.reset_index().set_index("country_name").tail(5)[["iso3", "income_group", "Pre-Pandemic", "Acute Pandemic", "acute_vs_pre_pp"]].round(2).to_dict("index"),
        "icu_nigeria": icu_phase.xs("Nigeria", level="country_name")[["Pre-Pandemic", "Acute Pandemic", "Recovery", "Post-Pandemic", "acute_vs_pre_pp"]].iloc[0].round(2).to_dict(),
        "ed_4hr_peak": {"year_quarter": str(ed_max_row["year_quarter"]), "pct": round(float(ed_max_row["ed_4hr_pct"]), 2)},
        "ed_4hr_trough": {"year_quarter": str(ed_min_row["year_quarter"]), "pct": round(float(ed_min_row["ed_4hr_pct"]), 2), "phase": str(ed_min_row["pandemic_phase"])},
        "ed_4hr_by_phase": perf.groupby("pandemic_phase")["ed_4hr_pct"].mean().round(2).to_dict(),
        "respiratory_by_phase": {k: round(float(v), 2) for k, v in resp_phase.items()},
        "respiratory_peak_q": {
            "year_quarter": str(resp_q.loc[resp_q["respiratory_illness_pct"].idxmax(), "year_quarter"]),
            "pct": round(float(resp_q["respiratory_illness_pct"].max()), 2),
        },
        "respiratory_first_return_to_pre_or_below": str(resp_returned.iloc[0]["year_quarter"]) if len(resp_returned) > 0 else "Never returned to pre-pandemic mean",
    }

    # =========================================================================
    # AREA 2: The elective backlog and who recovered
    # =========================================================================
    ew_2019_2021 = (
        perf[perf["year"].isin([2019, 2021])]
        .groupby(["country_name", "year"])["elective_wait_weeks"]
        .mean()
        .unstack("year")
    )
    ew_2019_2021["diff_weeks"] = ew_2019_2021[2021] - ew_2019_2019 if False else ew_2019_2021[2021] - ew_2019_2021[2019]
    ew_2019_2021["pct_change"] = (ew_2019_2021["diff_weeks"] / ew_2019_2021[2019]) * 100

    # Bucket countries by wait change
    bins = [-999, 0, 2, 5, 10, 999]
    labels = ["Decreased (<=0w)", "Small (+0 to +2w)", "Moderate (+2 to +5w)", "Large (+5 to +10w)", "Severe (>+10w)"]
    ew_buckets = pd.cut(ew_2019_2021["diff_weeks"], bins=bins, labels=labels).value_counts().to_dict()

    nordic_de = ["Sweden", "Norway", "Denmark", "Finland", "Germany"]
    ew_nordic_de_post21 = (
        perf[(perf["country_name"].isin(nordic_de)) & (perf["year"] >= 2021)]
        .groupby(["country_name", "date_id", "year_quarter"])["elective_wait_weeks"]
        .mean()
        .reset_index()
        .sort_values(["country_name", "date_id"])
    )
    nordic_summary = {}
    for c in nordic_de:
        sub = ew_nordic_de_post21[ew_nordic_de_post21["country_name"] == c]
        pre19 = float(ew_2019_2021.loc[c, 2019])
        y21_q4 = float(sub[sub["year_quarter"] == "2021 Q4"]["elective_wait_weeks"].iloc[0])
        peak_row = sub.loc[sub["elective_wait_weeks"].idxmax()]
        end24 = float(sub[sub["year_quarter"] == "2024 Q4"]["elective_wait_weeks"].iloc[0])
        nordic_summary[c] = {
            "2019_mean": round(pre19, 2),
            "2021_Q4": round(y21_q4, 2),
            "post21_peak_q": str(peak_row["year_quarter"]),
            "post21_peak_weeks": round(float(peak_row["elective_wait_weeks"]), 2),
            "2024_Q4": round(end24, 2),
            "change_2021Q4_to_2024Q4": round(end24 - y21_q4, 2),
        }

    uk_ew_yr = perf[perf["country_name"] == "United Kingdom"].groupby("year")["elective_wait_weeks"].mean()
    eu_ew_yr = perf[perf["is_eu_member"]].groupby("year")["elective_wait_weeks"].mean()
    uk_vs_eu_ew = {
        int(y): {
            "uk_weeks": round(float(uk_ew_yr.loc[y]), 2),
            "eu_weeks": round(float(eu_ew_yr.loc[y]), 2),
            "uk_vs_2019_diff": round(float(uk_ew_yr.loc[y] - uk_ew_yr.loc[2019]), 2),
            "uk_minus_eu": round(float(uk_ew_yr.loc[y] - eu_ew_yr.loc[y]), 2),
        }
        for y in sorted(perf["year"].unique())
    }

    summary["area2_elective_backlog"] = {
        "overall_2019_mean": round(float(perf[perf["year"] == 2019]["elective_wait_weeks"].mean()), 2),
        "overall_2021_mean": round(float(perf[perf["year"] == 2021]["elective_wait_weeks"].mean()), 2),
        "overall_diff_2019_2021": round(float(perf[perf["year"] == 2021]["elective_wait_weeks"].mean() - perf[perf["year"] == 2019]["elective_wait_weeks"].mean()), 2),
        "country_change_buckets": {str(k): int(v) for k, v in ew_buckets.items()},
        "top5_wait_increase_2019_2021": ew_2019_2021.sort_values("diff_weeks", ascending=False).head(5).round(2).to_dict("index"),
        "nordic_germany_post2021": nordic_summary,
        "uk_vs_eu_yearly": uk_vs_eu_ew,
    }

    # =========================================================================
    # AREA 3: Health spending
    # =========================================================================
    uk_spend_all = float(perf[perf["country_name"] == "United Kingdom"]["health_spend_per_capita_usd"].mean())
    eu_spend_all = float(perf[perf["is_eu_member"]]["health_spend_per_capita_usd"].mean())
    uk_spend_yr = perf[perf["country_name"] == "United Kingdom"].groupby("year")["health_spend_per_capita_usd"].mean()
    eu_spend_yr = perf[perf["is_eu_member"]].groupby("year")["health_spend_per_capita_usd"].mean()

    spend_by_income = perf.groupby("income_group")["health_spend_per_capita_usd"].mean().round(2).to_dict()
    nga_perf = perf[perf["country_name"] == "Nigeria"]
    lmi_perf = perf[perf["income_group"] == "Lower middle income"]

    summary["area3_health_spending"] = {
        "uk_avg_spend_2018_2024": round(uk_spend_all, 2),
        "eu_avg_spend_2018_2024": round(eu_spend_all, 2),
        "uk_vs_eu_pct_diff": round(((uk_spend_all - eu_spend_all) / eu_spend_all) * 100, 2),
        "uk_vs_eu_yearly": {
            int(y): {
                "uk_usd": round(float(uk_spend_yr.loc[y]), 2),
                "eu_usd": round(float(eu_spend_yr.loc[y]), 2),
                "diff_usd": round(float(uk_spend_yr.loc[y] - eu_spend_yr.loc[y]), 2),
            }
            for y in sorted(perf["year"].unique())
        },
        "spend_by_income_group_usd": spend_by_income,
        "nigeria_profile": {
            "spend_min_usd": round(float(nga_perf["health_spend_per_capita_usd"].min()), 2),
            "spend_max_usd": round(float(nga_perf["health_spend_per_capita_usd"].max()), 2),
            "spend_mean_usd": round(float(nga_perf["health_spend_per_capita_usd"].mean()), 2),
            "lmi_mean_usd": round(float(lmi_perf["health_spend_per_capita_usd"].mean()), 2),
            "beds_per_1000_mean": round(float(nga_perf["beds_per_1000"].mean()), 2),
            "readmission_30d_pct_mean": round(float(nga_perf["readmission_30d_pct"].mean()), 2),
            "ed_4hr_pct_mean": round(float(nga_perf["ed_4hr_pct"].mean()), 2),
            "elective_wait_weeks_mean": round(float(nga_perf["elective_wait_weeks"].mean()), 2),
            "healthcare_model": str(nga_perf["healthcare_model"].iloc[0]),
        },
    }

    # =========================================================================
    # AREA 4: Workforce under strain
    # =========================================================================
    burnout_yr = wf.groupby("survey_year")["burnout_index"].mean()
    r_vac_burn, p_vac_burn = stats.pearsonr(wf["vacancy_rate_pct"], wf["burnout_index"])
    rho_vac_burn, p_rho = stats.spearmanr(wf["vacancy_rate_pct"], wf["burnout_index"])
    slope, intercept, _, _, _ = stats.linregress(wf["vacancy_rate_pct"], wf["burnout_index"])

    uk_vac_yr = wf[wf["country_name"] == "United Kingdom"].groupby("survey_year")["vacancy_rate_pct"].mean()
    eu_vac_yr = wf[wf["is_eu_member"]].groupby("survey_year")["vacancy_rate_pct"].mean()

    uk_burn_yr = wf[wf["country_name"] == "United Kingdom"].groupby("survey_year")["burnout_index"].mean()
    other_hi_burn_yr = wf[(wf["income_group"] == "High income") & (wf["country_name"] != "United Kingdom")].groupby("survey_year")["burnout_index"].mean()

    nga_wf = wf[wf["country_name"] == "Nigeria"]

    summary["area4_workforce"] = {
        "burnout_by_year": {int(k): round(float(v), 2) for k, v in burnout_yr.items()},
        "burnout_peak_year": int(burnout_yr.idxmax()),
        "burnout_peak_value": round(float(burnout_yr.max()), 2),
        "vacancy_vs_burnout_n": int(len(wf)),
        "vacancy_vs_burnout_pearson_r": round(float(r_vac_burn), 4),
        "vacancy_vs_burnout_p_value": float(p_vac_burn),
        "vacancy_vs_burnout_spearman_rho": round(float(rho_vac_burn), 4),
        "vacancy_vs_burnout_r2": round(float(r_vac_burn**2), 4),
        "vacancy_vs_burnout_slope": round(float(slope), 3),
        "vacancy_vs_burnout_intercept": round(float(intercept), 3),
        "uk_vs_eu_vacancy_yearly": {
            int(y): {
                "uk_vacancy_pct": round(float(uk_vac_yr.loc[y]), 2),
                "eu_vacancy_pct": round(float(eu_vac_yr.loc[y]), 2),
            }
            for y in sorted(wf["survey_year"].unique())
        },
        "uk_vs_other_hi_burnout_post2022": {
            int(y): {
                "uk_burnout": round(float(uk_burn_yr.loc[y]), 2),
                "other_hi_burnout": round(float(other_hi_burn_yr.loc[y]), 2),
            }
            for y in [2022, 2023, 2024]
        },
        "uk_burnout_change_2022_to_2024": round(float(uk_burn_yr.loc[2024] - uk_burn_yr.loc[2022]), 2),
        "other_hi_burnout_change_2022_to_2024": round(float(other_hi_burn_yr.loc[2024] - other_hi_burn_yr.loc[2022]), 2),
        "nigeria_workforce_2024": {
            "doctors_per_1000": round(float(nga_wf[nga_wf["survey_year"] == 2024]["doctors_per_1000"].mean()), 2),
            "nurses_per_1000": round(float(nga_wf[nga_wf["survey_year"] == 2024]["nurses_per_1000"].mean()), 2),
            "vacancy_rate_pct": round(float(nga_wf[nga_wf["survey_year"] == 2024]["vacancy_rate_pct"].mean()), 2),
            "burnout_index": round(float(nga_wf[nga_wf["survey_year"] == 2024]["burnout_index"].mean()), 2),
        },
    }

    # =========================================================================
    # AREA 5: Long-running disease trends
    # =========================================================================
    cvd_who = perf.groupby(["who_region", "year"])["cardiovascular_prevalence_pct"].mean().unstack("year")
    diab_who = perf.groupby(["who_region", "year"])["diabetes_prevalence_pct"].mean().unstack("year")
    cancer_inc = perf.groupby(["income_group", "year"])["cancer_incidence_per_100k"].mean().unstack("year")

    summary["area5_disease_trends"] = {
        "cvd_by_who_2018_vs_2024": {
            reg: {
                "2018": round(float(cvd_who.loc[reg, 2018]), 2),
                "2024": round(float(cvd_who.loc[reg, 2024]), 2),
                "change_pp": round(float(cvd_who.loc[reg, 2024] - cvd_who.loc[reg, 2018]), 2),
            }
            for reg in cvd_who.index
        },
        "diabetes_by_who_2018_vs_2024": {
            reg: {
                "2018": round(float(diab_who.loc[reg, 2018]), 2),
                "2024": round(float(diab_who.loc[reg, 2024]), 2),
                "change_pp": round(float(diab_who.loc[reg, 2024] - diab_who.loc[reg, 2018]), 2),
            }
            for reg in diab_who.index
        },
        "cancer_by_income_2018_vs_2024": {
            inc: {
                "2018": round(float(cancer_inc.loc[inc, 2018]), 2),
                "2020": round(float(cancer_inc.loc[inc, 2020]), 2),
                "2021": round(float(cancer_inc.loc[inc, 2021]), 2),
                "2024": round(float(cancer_inc.loc[inc, 2024]), 2),
                "change_2018_to_2024": round(float(cancer_inc.loc[inc, 2024] - cancer_inc.loc[inc, 2018]), 2),
            }
            for inc in cancer_inc.index
        },
    }

    out_path = RESULTS_DIR / "summary_metrics.json"
    out_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()

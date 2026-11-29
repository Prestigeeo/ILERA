"""Generate publication-quality visualizations for the 10Alytics Global Hackathon 2026 report."""

from __future__ import annotations

from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from scipy import stats

from analysis.run_analysis import load_data

FIG_DIR = Path(__file__).resolve().parent / "figures"
FIG_DIR.mkdir(parents=True, exist_ok=True)

FOOTER = "Source: Synthetic dataset provided for 10Alytics Global Hackathon 2026 (2018 Q1–2024 Q4, 32 countries, 212 regions)."

plt.rcParams.update(
    {
        "font.family": "sans-serif",
        "font.sans-serif": ["DejaVu Sans", "Arial", "Helvetica"],
        "axes.spines.top": False,
        "axes.spines.right": False,
        "axes.grid": True,
        "grid.alpha": 0.25,
        "grid.linestyle": "--",
        "figure.facecolor": "white",
        "axes.facecolor": "white",
        "axes.titlesize": 12,
        "axes.titleweight": "bold",
        "axes.labelsize": 10,
        "xtick.labelsize": 9,
        "ytick.labelsize": 9,
        "legend.fontsize": 8.5,
    }
)


def add_footer(fig: plt.Figure, text: str = FOOTER) -> None:
    fig.text(
        0.01,
        0.01,
        text,
        fontsize=8,
        color="#555555",
        style="italic",
        ha="left",
        va="bottom",
    )


def fig1_acute_care_shock(perf: pd.DataFrame) -> None:
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(14, 5.8))

    # Left: ICU surge (Acute vs Pre-Pandemic) Top 5 and Bottom 5
    icu = perf.groupby(["country_name", "pandemic_phase"])["icu_occupancy_pct"].mean().unstack("pandemic_phase")
    icu["surge"] = icu["Acute Pandemic"] - icu["Pre-Pandemic"]
    selected = pd.concat([icu.nlargest(5, "surge"), icu.nsmallest(5, "surge")]).sort_values("surge")

    colors = ["#c0392b" if c == "Nigeria" else ("#e67e22" if v > 10 else "#2980b9") for c, v in zip(selected.index, selected["surge"])]
    bars = ax1.barh(selected.index, selected["surge"], color=colors, edgecolor="none", height=0.65)
    ax1.set_title("A. ICU Occupancy Surge: Acute Pandemic vs. Pre-Pandemic")
    ax1.set_xlabel("Change in Mean ICU Occupancy (percentage points)")
    for bar, (_, row) in zip(bars, selected.iterrows()):
        w = bar.get_width()
        ax1.text(w + 0.3, bar.get_y() + bar.get_height() / 2, f"+{w:.1f} pp ({row['Acute Pandemic']:.1f}%)", va="center", fontsize=8)
    ax1.set_xlim(0, 26)

    # Right: Quarterly ED 4-hr % & Respiratory Illness %
    q_df = (
        perf.groupby(["date_id", "year_quarter", "pandemic_phase"])[["ed_4hr_pct", "respiratory_illness_pct"]]
        .mean()
        .reset_index()
        .sort_values("date_id")
    )
    x = np.arange(len(q_df))
    ax2_r = ax2.twinx()
    ax2_r.spines["top"].set_visible(False)

    # Shade Acute Pandemic (2020 Q2 = idx 9 to 2021 Q3 = idx 14)
    acute_idx = q_df.index[q_df["pandemic_phase"] == "Acute Pandemic"]
    x_acute_start = list(q_df.index).index(acute_idx[0])
    x_acute_end = list(q_df.index).index(acute_idx[-1])
    ax2.axvspan(x_acute_start - 0.5, x_acute_end + 0.5, color="#f9ebea", alpha=0.8, label="Acute Pandemic")

    l1 = ax2.plot(x, q_df["ed_4hr_pct"], color="#1f618d", marker="o", markersize=4, linewidth=2, label="ED 4-hr Target (%) [Left]")
    l2 = ax2_r.plot(x, q_df["respiratory_illness_pct"], color="#d35400", marker="s", markersize=4, linewidth=2, linestyle="--", label="Respiratory Illness (%) [Right]")

    # Annotations
    ed_min_i = int(q_df["ed_4hr_pct"].idxmin())
    ed_min_x = list(q_df.index).index(ed_min_i)
    ax2.annotate(
        f"Trough: {q_df.loc[ed_min_i, 'year_quarter']}\n({q_df.loc[ed_min_i, 'ed_4hr_pct']:.1f}%)",
        xy=(ed_min_x, q_df.loc[ed_min_i, "ed_4hr_pct"]),
        xytext=(ed_min_x - 5, 62),
        arrowprops={"arrowstyle": "->", "color": "#1f618d"},
        fontsize=8,
        color="#1f618d",
        fontweight="bold",
    )
    resp_max_i = int(q_df["respiratory_illness_pct"].idxmax())
    resp_max_x = list(q_df.index).index(resp_max_i)
    ax2_r.annotate(
        f"Peak: {q_df.loc[resp_max_i, 'year_quarter']} ({q_df.loc[resp_max_i, 'respiratory_illness_pct']:.1f}%)",
        xy=(resp_max_x, q_df.loc[resp_max_i, "respiratory_illness_pct"]),
        xytext=(resp_max_x + 1.5, 11.4),
        arrowprops={"arrowstyle": "->", "color": "#d35400"},
        fontsize=8,
        color="#d35400",
        fontweight="bold",
    )

    ax2.set_title("B. Quarterly ED 4-Hour Performance & Respiratory Illness")
    ax2.set_ylabel("ED 4-Hour Target (%)", color="#1f618d")
    ax2_r.set_ylabel("Respiratory Illness Consultation (%)", color="#d35400")
    ax2.set_xticks(x[::4])
    ax2.set_xticklabels(q_df["year_quarter"].iloc[::4], rotation=25)
    ax2.set_ylim(60, 88)
    ax2_r.set_ylim(7.5, 12.2)

    lines = l1 + l2
    labels = [l.get_label() for l in lines]
    ax2.legend(lines, labels, loc="lower left", frameon=True, facecolor="white")

    fig.suptitle("Acute Care Shock & Recovery Across 32 Health Systems (2018–2024)", fontsize=14, fontweight="bold", y=0.98)
    add_footer(fig)
    fig.tight_layout(rect=[0, 0.04, 1, 0.94])
    fig.savefig(FIG_DIR / "fig1_acute_care_shock.png", dpi=300)
    plt.close(fig)


def fig2_elective_backlog_recovery(perf: pd.DataFrame) -> None:
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(14, 5.8))

    # Left: Nordics + Germany post-2021 quarterly
    targets = ["Sweden", "Norway", "Denmark", "Finland", "Germany"]
    palette = {"Sweden": "#1b4f72", "Norway": "#2874a6", "Denmark": "#117864", "Finland": "#7d3c98", "Germany": "#ca6f1e"}
    sub = (
        perf[(perf["country_name"].isin(targets)) & (perf["year"] >= 2021)]
        .groupby(["country_name", "date_id", "year_quarter"])["elective_wait_weeks"]
        .mean()
        .reset_index()
        .sort_values("date_id")
    )
    quarters = sub["year_quarter"].unique()
    x = np.arange(len(quarters))
    for c in targets:
        c_df = sub[sub["country_name"] == c].sort_values("date_id")
        ax1.plot(x, c_df["elective_wait_weeks"], marker="o", markersize=3.5, linewidth=2, color=palette[c], label=c)

    ax1.set_title("A. Post-2021 Elective Wait Recovery: Nordics & Germany")
    ax1.set_ylabel("Median Elective Wait (weeks)")
    ax1.set_xticks(x[::2])
    ax1.set_xticklabels(quarters[::2], rotation=25)
    ax1.legend(loc="upper right", frameon=True, facecolor="white")

    # Right: UK vs EU yearly elective waits
    uk_yr = perf[perf["country_name"] == "United Kingdom"].groupby("year")["elective_wait_weeks"].mean()
    eu_yr = perf[perf["is_eu_member"]].groupby("year")["elective_wait_weeks"].mean()
    years = uk_yr.index.values

    ax2.plot(years, uk_yr.values, marker="o", linewidth=2.5, color="#c0392b", label="United Kingdom")
    ax2.plot(years, eu_yr.values, marker="s", linewidth=2.5, color="#2471a3", label="EU Members (Mean, n=10)")
    ax2.axhline(uk_yr.loc[2019], color="#c0392b", linestyle=":", alpha=0.6, label=f"UK 2019 Baseline ({uk_yr.loc[2019]:.1f}w)")

    for y in [2019, 2021, 2024]:
        ax2.text(y, uk_yr.loc[y] + 0.45, f"{uk_yr.loc[y]:.1f}w", ha="center", fontsize=8.5, color="#c0392b", fontweight="bold")
        ax2.text(y, eu_yr.loc[y] - 1.0, f"{eu_yr.loc[y]:.1f}w", ha="center", fontsize=8.5, color="#2471a3", fontweight="bold")

    ax2.set_title("B. UK vs. EU Elective Wait Trajectory (2018–2024)")
    ax2.set_ylabel("Median Elective Wait (weeks)")
    ax2.set_ylim(5, 21.5)
    ax2.legend(loc="upper left", frameon=True, facecolor="white")

    fig.suptitle("Elective Backlog Surge and Post-Pandemic Divergence", fontsize=14, fontweight="bold", y=0.98)
    add_footer(fig)
    fig.tight_layout(rect=[0, 0.04, 1, 0.94])
    fig.savefig(FIG_DIR / "fig2_elective_backlog_recovery.png", dpi=300)
    plt.close(fig)


def fig3_health_spending_efficiency(perf: pd.DataFrame) -> None:
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(14, 5.8))

    # Left: UK vs EU spending per capita
    uk_sp = perf[perf["country_name"] == "United Kingdom"].groupby("year")["health_spend_per_capita_usd"].mean()
    eu_sp = perf[perf["is_eu_member"]].groupby("year")["health_spend_per_capita_usd"].mean()
    years = uk_sp.index.values
    w = 0.35
    ax1.bar(years - w / 2, uk_sp.values, width=w, color="#c0392b", alpha=0.88, label="United Kingdom (Avg: $4,781)")
    ax1.bar(years + w / 2, eu_sp.values, width=w, color="#2471a3", alpha=0.88, label="EU Members (Avg: $5,537)")
    ax1.set_title("A. Annual Health Spend per Capita: UK vs. EU (-13.7% Gap)")
    ax1.set_ylabel("Current Health Spend per Capita (USD)")
    ax1.set_xticks(years)
    ax1.legend(loc="upper left", frameon=True, facecolor="white")

    # Right: Country-level Spend (log) vs ED 4-hr %
    c_df = perf.groupby(["country_name", "iso3", "income_group"])[["health_spend_per_capita_usd", "ed_4hr_pct"]].mean().reset_index()
    inc_colors = {
        "High income": "#1f618d",
        "Upper middle income": "#27ae60",
        "Lower middle income": "#e67e22",
        "Low income": "#8e44ad",
    }
    for inc, grp in c_df.groupby("income_group"):
        ax2.scatter(grp["health_spend_per_capita_usd"], grp["ed_4hr_pct"], s=65, alpha=0.85, color=inc_colors[inc], label=inc)

    for iso in ["NGA", "GBR", "USA", "DEU", "JPN", "EGY"]:
        row = c_df[c_df["iso3"] == iso].iloc[0]
        ax2.annotate(
            row["country_name"],
            (row["health_spend_per_capita_usd"], row["ed_4hr_pct"]),
            xytext=(6, 4),
            textcoords="offset points",
            fontsize=8.5,
            fontweight="bold" if iso in ("NGA", "GBR") else "normal",
        )

    ax2.set_xscale("log")
    ax2.set_title("B. Per-Capita Health Spend vs. ED 4-Hour Performance (r = 0.58)")
    ax2.set_xlabel("Health Spend per Capita (USD, log scale)")
    ax2.set_ylabel("ED 4-Hour Target (%)")
    ax2.legend(loc="lower right", frameon=True, facecolor="white")

    fig.suptitle("Health Spending Gap & Resource Efficiency Across Income Groups", fontsize=14, fontweight="bold", y=0.98)
    add_footer(fig)
    fig.tight_layout(rect=[0, 0.04, 1, 0.94])
    fig.savefig(FIG_DIR / "fig3_health_spending_efficiency.png", dpi=300)
    plt.close(fig)


def fig4_workforce_strain(wf: pd.DataFrame) -> None:
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(14, 5.8))

    # Left: Vacancy vs Burnout scatter (all 1,484 region-year observations)
    x = wf["vacancy_rate_pct"].values
    y = wf["burnout_index"].values
    slope, intercept, r_val, _, _ = stats.linregress(x, y)
    ax1.scatter(x, y, s=14, alpha=0.35, color="#2e86c1", edgecolors="none", label="Region-Year Obs (n=1,484)")
    xs = np.linspace(x.min(), x.max(), 100)
    ax1.plot(xs, intercept + slope * xs, color="#c0392b", linewidth=2.2, label=f"OLS Fit (r={r_val:.2f}, R²={r_val**2:.2f})")
    ax1.set_title("A. Clinical Vacancy Rate vs. Staff Burnout Index")
    ax1.set_xlabel("Funded Clinical Vacancy Rate (%)")
    ax1.set_ylabel("Staff Burnout Index (0–100)")
    ax1.legend(loc="lower right", frameon=True, facecolor="white")

    # Right: UK vs EU vacancy & UK vs Other High-Income burnout
    uk_vac = wf[wf["country_name"] == "United Kingdom"].groupby("survey_year")["vacancy_rate_pct"].mean()
    eu_vac = wf[wf["is_eu_member"]].groupby("survey_year")["vacancy_rate_pct"].mean()
    uk_burn = wf[wf["country_name"] == "United Kingdom"].groupby("survey_year")["burnout_index"].mean()
    hi_burn = wf[(wf["income_group"] == "High income") & (wf["country_name"] != "United Kingdom")].groupby("survey_year")["burnout_index"].mean()

    yrs = uk_vac.index.values
    ax2_r = ax2.twinx()
    ax2_r.spines["top"].set_visible(False)

    l1 = ax2.plot(yrs, uk_vac.values, marker="o", color="#c0392b", linewidth=2.2, label="UK Vacancy % [Left]")
    l2 = ax2.plot(yrs, eu_vac.values, marker="s", color="#2471a3", linewidth=2.2, label="EU Vacancy % [Left]")
    l3 = ax2_r.plot(yrs, uk_burn.values, marker="^", linestyle="--", color="#922b21", linewidth=1.8, label="UK Burnout [Right]")
    l4 = ax2_r.plot(yrs, hi_burn.values, marker="v", linestyle="--", color="#1b4f72", linewidth=1.8, label="Other High-Inc Burnout [Right]")

    ax2.set_title("B. UK vs. Peers: Vacancy Rates & Post-2022 Burnout")
    ax2.set_ylabel("Vacancy Rate (%)")
    ax2_r.set_ylabel("Burnout Index (0–100)")
    ax2.set_xticks(yrs)

    lines = l1 + l2 + l3 + l4
    ax2.legend(lines, [l.get_label() for l in lines], loc="upper left", fontsize=8, frameon=True, facecolor="white")

    fig.suptitle("Workforce Strain: Vacancies Drive Burnout & Delay UK Recovery", fontsize=14, fontweight="bold", y=0.98)
    add_footer(fig)
    fig.tight_layout(rect=[0, 0.04, 1, 0.94])
    fig.savefig(FIG_DIR / "fig4_workforce_strain.png", dpi=300)
    plt.close(fig)


def fig5_chronic_disease_trends(perf: pd.DataFrame) -> None:
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(14, 5.8))

    # Left: CVD & Diabetes by WHO Region (2018 vs 2024 grouped)
    cvd = perf[perf["year"].isin([2018, 2024])].groupby(["who_region", "year"])["cardiovascular_prevalence_pct"].mean().unstack("year")
    diab = perf[perf["year"].isin([2018, 2024])].groupby(["who_region", "year"])["diabetes_prevalence_pct"].mean().unstack("year")
    short_names = {
        "African Region": "Africa",
        "Eastern Mediterranean Region": "E. Med",
        "European Region": "Europe",
        "Region of the Americas": "Americas",
        "South-East Asia Region": "SE Asia",
        "Western Pacific Region": "W. Pacific",
    }
    regions = [short_names[r] for r in cvd.index]
    x = np.arange(len(regions))
    w = 0.2
    ax1.bar(x - 1.5 * w, cvd[2018], width=w, color="#5499c7", label="CVD 2018 (%)")
    ax1.bar(x - 0.5 * w, cvd[2024], width=w, color="#1f618d", label="CVD 2024 (%)")
    ax1.bar(x + 0.5 * w, diab[2018], width=w, color="#f5b041", label="Diabetes 2018 (%)")
    ax1.bar(x + 1.5 * w, diab[2024], width=w, color="#d35400", label="Diabetes 2024 (%)")
    ax1.set_title("A. Recorded Chronic Disease by WHO Region (2018 vs. 2024)")
    ax1.set_ylabel("Prevalence (%)")
    ax1.set_xticks(x)
    ax1.set_xticklabels(regions, rotation=15)
    ax1.legend(loc="upper right", frameon=True, facecolor="white")

    # Right: Recorded Cancer Incidence by Income Group
    cancer = perf.groupby(["income_group", "year"])["cancer_incidence_per_100k"].mean().unstack("year")
    order = ["High income", "Upper middle income", "Lower middle income", "Low income"]
    c_pal = {"High income": "#1f618d", "Upper middle income": "#27ae60", "Lower middle income": "#e67e22", "Low income": "#8e44ad"}
    years = cancer.columns.values
    for inc in order:
        ax2.plot(years, cancer.loc[inc].values, marker="o", linewidth=2.2, color=c_pal[inc], label=f"{inc} ({cancer.loc[inc, 2024]:.0f}/100k in 2024)")
    ax2.set_title("B. Recorded Cancer Incidence by Income Group (2018–2024)")
    ax2.set_ylabel("Recorded New Diagnoses per 100,000")
    ax2.set_xticks(years)
    ax2.legend(loc="center right", frameon=True, facecolor="white")

    fig.suptitle("Long-Running Chronic Disease Burden & Diagnostic Recording Gap", fontsize=14, fontweight="bold", y=0.98)
    add_footer(fig)
    fig.tight_layout(rect=[0, 0.04, 1, 0.94])
    fig.savefig(FIG_DIR / "fig5_chronic_disease_trends.png", dpi=300)
    plt.close(fig)


def fig6_nigeria_capacity_ilera_bridge(perf: pd.DataFrame) -> None:
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(14, 5.8))

    # Left: Nigeria vs LMIC vs High Income Capacity & Efficiency
    metrics = ["beds_per_1000", "ed_4hr_pct", "elective_wait_weeks", "readmission_30d_pct"]
    labels = ["Beds per 1,000\n(Capacity)", "ED 4-hr Target %\n(Acute Flow)", "Elective Wait (wks)\n(Backlog)", "30d Readmission %\n(Fragmentation)"]
    nga = perf[perf["country_name"] == "Nigeria"][metrics].mean()
    lmi = perf[perf["income_group"] == "Lower middle income"][metrics].mean()
    hi = perf[perf["income_group"] == "High income"][metrics].mean()

    # Normalize each metric to High Income = 100 for clean multi-unit comparison, annotate raw values
    x = np.arange(len(metrics))
    w = 0.25
    nga_norm = [(nga[m] / hi[m]) * 100 for m in metrics]
    lmi_norm = [(lmi[m] / hi[m]) * 100 for m in metrics]
    hi_norm = [100.0 for _ in metrics]

    b1 = ax1.bar(x - w, nga_norm, width=w, color="#c0392b", label="Nigeria (Out-of-Pocket Led)")
    b2 = ax1.bar(x, lmi_norm, width=w, color="#e67e22", label="Lower-Middle Income Mean")
    b3 = ax1.bar(x + w, hi_norm, width=w, color="#1f618d", label="High Income Mean (Index=100)")

    for bars, raw_s in [(b1, nga), (b2, lmi), (b3, hi)]:
        for bar, m in zip(bars, metrics):
            val = raw_s[m]
            ax1.text(bar.get_x() + bar.get_width() / 2, bar.get_height() + 2, f"{val:.1f}", ha="center", va="bottom", fontsize=7.5)

    ax1.set_title("A. Nigeria Capacity & Fragmentation vs. Benchmarks (Index: High Income=100)")
    ax1.set_ylabel("Relative Index (High Income = 100)")
    ax1.set_xticks(x)
    ax1.set_xticklabels(labels)
    ax1.set_ylim(0, 145)
    ax1.legend(loc="upper left", frameon=True, facecolor="white")

    # Right: ILERA Verified SDG 12 & Intelligence Impact (from benchmark_report.json)
    cats = ["Retrieval\nPrecision", "Retrieval\nRecall", "Terminology\nAccuracy", "1 - False Match\n(Safety)"]
    vals = [1.00, 1.00, 1.00, 1.00]
    bars = ax2.bar(cats, vals, color=["#117864", "#117864", "#1f618d", "#27ae60"], width=0.52)
    for b in bars:
        ax2.text(b.get_x() + b.get_width() / 2, 1.02, "1.00", ha="center", fontweight="bold", fontsize=10)
    ax2.set_ylim(0, 1.25)
    ax2.set_ylabel("Score (Held-out Synthetic Eval, n=40 pairs)")
    ax2.set_title("B. ILERA Intelligence Service: Verified Accuracy & SDG 12 Impact")

    callout = (
        "Verified Per Avoided Duplicate CBC (Synthetic LCA Proxy):\n"
        "• Carbon Saved: 116.0 g CO₂e\n"
        "• Patient OOP Saved: ₦4,500 (critical in OOP-led systems)\n"
        "• p95 Retrieval Latency: 0.053 ms | Prompt Injection: Quarantined"
    )
    ax2.text(
        0.5,
        0.42,
        callout,
        transform=ax2.transAxes,
        ha="center",
        va="center",
        fontsize=9,
        bbox={"boxstyle": "round,pad=0.6", "facecolor": "#eafaf1", "edgecolor": "#117864", "linewidth": 1.2},
    )

    fig.suptitle("From Macro Strain to Actionable Prototype: Nigeria & ILERA SDG 12 Impact", fontsize=14, fontweight="bold", y=0.98)
    add_footer(fig, FOOTER + " | Panel B: ILERA synthetic evaluation (seed=20261128).")
    fig.tight_layout(rect=[0, 0.04, 1, 0.94])
    fig.savefig(FIG_DIR / "fig6_nigeria_capacity_ilera_bridge.png", dpi=300)
    plt.close(fig)


def main() -> None:
    _, _, _, perf, wf = load_data()
    fig1_acute_care_shock(perf)
    fig2_elective_backlog_recovery(perf)
    fig3_health_spending_efficiency(perf)
    fig4_workforce_strain(wf)
    fig5_chronic_disease_trends(perf)
    fig6_nigeria_capacity_ilera_bridge(perf)
    print(f"Generated 6 figures in {FIG_DIR}")


if __name__ == "__main__":
    main()

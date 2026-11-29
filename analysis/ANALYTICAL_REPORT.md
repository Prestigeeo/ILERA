# Analytical Report: Health System Capacity, Resource Efficiency, and the ILERA SDG 12 Implementation Bridge

**Prepared for:** Regional Health Authority Board  
**Role:** Healthcare Operations & Intelligence Analysis (10Alytics Global Hackathon 2026 · Health Track · SDG 12)  
**Scope:** 32 countries, 212 health system regions, 28 quarters (`2018 Q1`–`2024 Q4`, `n = 5,936` performance rows; `n = 1,484` annual workforce rows)  
**Data Notice:** *All performance, workforce, and spending figures in the organizer dataset are synthetic/simulated for this scenario; country metadata reflects real reference attributes.*

---

## 1. Summary of Key Findings & Headline Recommendation

1. **Acute Care Shock Hit Capacity-Constrained Systems Hardest:** Global mean ICU occupancy jumped from **72.31%** (Pre-Pandemic) to **81.81%** (Acute Pandemic, `+9.50 pp`). **Nigeria** experienced the second-largest surge among all 32 countries (**+18.35 pp**, rising from `66.54%` to `84.89%`) despite operating with just **0.49 hospital beds per 1,000 people** (vs. `4.49` in high-income systems). Emergency department (ED) 4-hour performance hit its trough later, in **2022 Q3** (**64.64%**, down from `81.09%` pre-pandemic), showing that acute flow strain persisted well into the Recovery phase even after respiratory illness consultations returned to pre-pandemic baseline (`8.88%`) in **2023 Q1**.
2. **Elective Recovery Diverged Sharply Between Peer Systems:** Median elective waits nearly doubled globally from **9.02 weeks** (2019) to **16.98 weeks** (2021), with **26 of 32 countries** experiencing increases exceeding `+5` weeks. While **Sweden, Norway, Denmark, Finland, and Germany** all cleared their backlogs back to ~2019 baselines by `2024 Q4` (e.g., Germany fell `-9.45` weeks from `18.50w` in `2021 Q4` to `9.05w` in `2024 Q4`), the **United Kingdom** continued to climb—reaching **15.49 weeks** in 2024 (**+7.70w** above its 2019 baseline of `7.80w` and `+4.00w` above the EU average of `11.49w`).
3. **Spending Gaps & Out-of-Pocket Fragmentation Drive Operational Waste:** Across 2018–2024, UK per-capita health spending averaged **\$4,781.20**, trailing the EU member average of **\$5,537.09** by **-13.65%** (`-\$755.89/person/year`). Across all 32 countries, higher per-capita spending strongly correlates with better ED 4-hour flow (**r = 0.582, p = 0.0005**), though spending alone does not linearly reduce 30-day readmissions (**r = -0.084, p = 0.65**—a null finding pointing to care-coordination gaps). In **Nigeria's Out-of-Pocket Led** system (`\$71.66/capita/year`), 30-day readmissions average **14.91%** (above both lower-middle-income `13.68%` and high-income `13.23%` benchmarks).
4. **Clinical Vacancies Explain One-Third of Workforce Burnout:** Staff burnout peaked in **2022** at **72.26** (0–100 scale). Across all `1,484` region-year observations, funded clinical vacancy rate strongly correlates with burnout (**r = 0.580, R² = 0.336, p < 10⁻¹³³**; `+1.17` burnout points per `+1 pp` vacancy). UK vacancy rates (`13.59%` in 2024 vs. EU `7.16%`) help explain why UK burnout recovered only **-4.25** points between 2022 and 2024, compared with **-8.80** points in other high-income countries.
5. **The "Recorded" Chronic & Diagnostic Gap:** Recorded cardiovascular disease and diabetes prevalence rose across every WHO region between 2018 and 2024. Meanwhile, recorded cancer incidence shows an **~10× gap** between high-income (**688.49 per 100k** in 2024) and low-income (**68.45 per 100k**, down `-8.69` since 2018) systems—reflecting **diagnostic, screening, and record-capture capacity gaps** rather than lower biological disease burden.

> **Headline Recommendation for the Board:**  
> Pair upstream **workforce retention and elective-capacity protection** with **interoperable diagnostic record exchange (ILERA)**. In fragmented, capacity-constrained, and out-of-pocket-led settings like Nigeria, eliminating avoidable duplicate laboratory testing reduces patient expenditure (`₦4,500` synthetic proxy per CBC), lowers clinical consumable waste (`116.0 g CO₂e` per avoided CBC), and frees clinician time without requiring new hospital beds.

---

## 2. Detailed Analysis

### 2.1 Pandemic Shock in Acute Care (Area 1)

- **ICU Occupancy Surge:** Global mean ICU occupancy climbed from **72.31%** (Pre-Pandemic: `2018 Q1`–`2020 Q1`) to **81.81%** (Acute Pandemic: `2020 Q2`–`2021 Q3`), before easing to **76.28%** (Recovery) and **72.15%** (Post-Pandemic). Country impact varied sharply: **Egypt (+19.86 pp)**, **Nigeria (+18.35 pp, 66.54% → 84.89%)**, **Netherlands (+17.05 pp)**, **Ethiopia (+17.02 pp)**, and **Rwanda (+16.32 pp)** absorbed the steepest surges, while **Australia (+0.49 pp)**, **New Zealand (+3.16 pp)**, **China (+3.49 pp)**, **Japan (+3.88 pp)**, and **South Korea (+4.35 pp)** experienced the smallest shifts.
- **ED 4-Hour Flow & Respiratory Illness Lag:** Respiratory illness consultations peaked in **2021 Q1** at **11.20%** (up from `8.88%` Pre-Pandemic) and returned to pre-pandemic baseline (`8.86%` Post-Pandemic mean) in **2023 Q1**. Crucially, ED 4-hour target compliance did **not** bottom out during the acute respiratory peak—it continued deteriorating through 2021 and hit its trough in **2022 Q3** (**64.64%**), demonstrating delayed operational congestion from deferred care, staffing strain, and discharge bottlenecks.

![Acute Care Shock & Recovery Across 32 Health Systems](./figures/fig1_acute_care_shock.png)

---

### 2.2 Elective Backlog & Recovery Divergence (Area 2)

- **2019 vs. 2021 Surge:** Across all 32 countries, median elective wait times rose from **9.02 weeks** (2019) to **16.98 weeks** (2021, `+7.96w`). Every single country saw waits increase (`0` decreased): `1` country rose `+0–2w`, `5` rose `+2–5w`, `15` rose `+5–10w`, and `11` rose **more than `+10w`** (led by **France +21.58w**, **Netherlands +13.68w**, **Germany +13.46w**, **South Africa +13.44w**, and **Türkiye +12.92w**).
- **Nordics & Germany vs. United Kingdom:** Following 2021, **Sweden, Norway, Denmark, Finland, and Germany** achieved sustained quarterly reductions—all five returned to or near their 2019 baselines by `2024 Q4` (Germany dropped `-9.45w` from `2021 Q4` to `9.05w`; Sweden `-4.81w` to `8.45w`; Denmark `-4.80w` to `8.88w`; Norway `-4.58w` to `7.51w`; Finland `-3.80w` to `8.59w`). By contrast, the **UK** diverged from EU peers: UK waits were lower than the EU average in 2019 (`7.80w` vs. `8.92w`) and 2021 (`13.85w` vs. `19.20w`), but while EU waits fell to `11.49w` by 2024, UK waits climbed to `15.08w` (2022), `15.76w` (2023), and **15.49w** (2024)—a **+7.70w** overhang above 2019.

![Elective Backlog Surge and Post-Pandemic Divergence](./figures/fig2_elective_backlog_recovery.png)

---

### 2.3 Health Spending & Resource Efficiency (Area 3)

- **UK vs. EU Spending Gap:** Across 2018–2024, the UK spent **\$4,781.20/capita** on average compared with **\$5,537.09/capita** across the 10 EU member countries (**-13.65%**). The annual gap widened from `-\$679.50` in 2018 (`\$4,295` vs. `\$4,975`) to `-\$819.74` in 2024 (`\$5,307` vs. `\$6,126`).
- **Spending vs. Outcomes Across Income Groups:** High-income systems averaged **\$6,217.14/capita**, upper-middle-income **\$634.70**, lower-middle-income **\$86.56**, and low-income **\$38.22**. Per-capita spending (log scale) correlates positively with ED 4-hour compliance (**r = 0.582, p = 0.0005**), but shows **no statistically significant linear correlation** with 30-day readmissions (**r = -0.084, p = 0.6485**) or bed density vs. ICU occupancy (**r = 0.252, p = 0.1637**). This indicates that reducing readmissions and fragmentation depends on **information continuity and care coordination**, not spending volume alone.

![Health Spending Gap & Resource Efficiency Across Income Groups](./figures/fig3_health_spending_efficiency.png)

---

### 2.4 Workforce Under Strain (Area 4)

- **Burnout Peak & Vacancy-Burnout Link:** Mean staff burnout climbed steadily from **58.06** (2018) to a peak of **72.26** in **2022**, easing to **67.60** (2023) and **63.68** (2024). Across all `1,484` region-year survey rows, funded clinical vacancy rates explain **33.6%** of burnout variance (**Pearson r = 0.580, Spearman ρ = 0.595, p < 10⁻¹³³**; OLS slope `= +1.17` burnout points per `1%` vacancy).
- **UK vs. Peers:** UK clinical vacancy rates remained consistently above the EU average every year (`9.22%` vs. `6.29%` in 2018; peaking at `16.68%` vs. `9.68%` in 2022; `13.59%` vs. `7.16%` in 2024). Consequently, post-2022 burnout declined much more slowly in the UK (`74.10` → `69.85`, **-4.25 pts**) than in other high-income countries (`72.22` → `63.42`, **-8.80 pts**).

![Workforce Strain: Vacancies Drive Burnout & Delay UK Recovery](./figures/fig4_workforce_strain.png)

---

### 2.5 Long-Running Chronic Disease Trends & "Recorded" Incidence (Area 5)

- **Universal Rise in Recorded CVD & Diabetes:** Between 2018 and 2024, recorded cardiovascular disease prevalence increased in every WHO region (e.g., Europe `10.32%` → `11.21%`, Americas `8.20%` → `9.10%`, South-East Asia `4.45%` → `5.60%`, Africa `2.59%` → `3.43%`). Age-adjusted diabetes prevalence (ages 20–79) rose similarly across all regions (`+0.66 pp` to `+0.77 pp`), led in absolute level by Eastern Mediterranean (`20.82%` → `21.48%`).
- **What "Recorded" Means in Cancer Incidence:** High-income countries recorded **688.49** new cancer diagnoses per 100k in 2024 (`+23.56` since 2018), compared with **254.26** in upper-middle-income, **89.94** in lower-middle-income, and **68.45** in low-income countries (**-8.69** since 2018). Because `cancer_incidence_per_100k` is a crude, unstandardized *recorded* rate, this ~10× gap reflects **younger population age structures plus unequal diagnostic, pathology, and cancer-registry capacity**—and the `-8.69` drop in low-income countries likely signals **pandemic-era diagnostic disruption and under-recording**, not falling true cancer risk.

![Long-Running Chronic Disease Burden & Diagnostic Recording Gap](./figures/fig5_chronic_disease_trends.png)

---

### 2.6 Nigeria Deep Dive & the ILERA SDG 12 Implementation Bridge

In the organizer dataset, **Nigeria (`NGA`)** exemplifies the compounding pressure of structural scarcity and care fragmentation:
- **0.49 beds/1,000** (less than half the lower-middle-income mean of `1.12` and one-ninth of high-income `4.49`)
- **\$71.66/capita/year** health spending in an **Out-of-Pocket Led** financing model
- **0.41 doctors/1,000** and **0.92 nurses/1,000** (2024)
- **14.91%** 30-day emergency readmission rate (exceeding both LMIC `13.68%` and high-income `13.23%` benchmarks)

When records are fragmented across facilities in an out-of-pocket system, patients bear the direct financial cost of repeat diagnostics while clinics waste scarce reagents, phlebotomy consumables, and clinician minutes. **ILERA** directly operationalizes this finding at the facility level:
- **Card-based portable identity & interoperable intelligence:** `ilera-intelligence` standardizes test names to LOINC/UCUM (`1.00` hybrid accuracy and `1.00` abstention accuracy on ambiguous shorthands), retrieves compatible historical results (`1.00` precision/recall, `0.00` hard-negative false-match rate, `0.053 ms` p95 latency), and quarantines untrusted PDFs/prompt injections.
- **Measured SDG 12 impact (synthetic evaluation):** Each avoided duplicate Complete Blood Count (CBC) saves **116.0 g CO₂e** (McAlister et al., 2020 LCA coefficient) and **₦4,500** in synthetic Nigerian out-of-pocket proxy costs—with clinicians retaining full clinical authority and every metric explicitly classified (`Observed`, `Estimated`, `Simulated`, or `Unavailable`).

![From Macro Strain to Actionable Prototype: Nigeria & ILERA SDG 12 Impact](./figures/fig6_nigeria_capacity_ilera_bridge.png)

---

## 3. Method Notes

- **Data Model & Joins:** Star schema joining `fact_health_performance.csv` (`5,936` rows) and `workforce.csv` (`1,484` rows, Q4 annual fieldwork) to `date.csv` (`date_id`), `country.csv` (`country_id`), and `health_system.csv` (`system_id`, dropping `health_system.country_id` to prevent ambiguous dual paths after verifying 100% key agreement). Zero missing values were found across all five tables.
- **Phase Definitions (`date[pandemic_phase]`):** Pre-Pandemic (`2018 Q1`–`2020 Q1`), Acute Pandemic (`2020 Q2`–`2021 Q3`), Recovery (`2021 Q4`–`2022 Q4`), Post-Pandemic (`2023 Q1`–`2024 Q4`).
- **Statistical Methods:** Regional means within groups were computed via `groupby` aggregations in [run_analysis.py](./run_analysis.py). Vacancy-burnout association was evaluated using Pearson $r$, Spearman $\rho$, and ordinary least-squares regression via `scipy.stats`. Cross-country spending/outcome relationships were tested on 2018–2024 country-level means (`n = 32`).
- **Key Caveats:**
  1. All performance, workforce, and spending values are **synthetic**; findings validate analytical workflows rather than empirical national policy claims.
  2. Crude all-age metrics (`mortality_per_1000`, `cardiovascular_prevalence_pct`, `cancer_incidence_per_100k`) are influenced by demographic age structure and diagnostic recording capacity; only `diabetes_prevalence_pct` is age-adjusted.
  3. Cross-sectional correlations (e.g., spending vs. ED 4-hr flow, vacancy vs. burnout) show strong statistical association but cannot establish sole causality without longitudinal quasi-experimental controls.

---

## 4. Actionable Recommendations for the Board

| Priority | Board Action | Evidence Anchor | Operational Caveat |
| :--- | :--- | :--- | :--- |
| **1. Protect Workforce & Retain Clinical Staff** | Target funded vacancy reduction in high-strain regions before expanding physical bed counts. | Every `+1 pp` vacancy associates with `+1.17` burnout points ($R^2 = 0.336$); UK's `13.59%` vacancy rate stalled post-2022 burnout recovery (`-4.25` vs. `-8.80` pts). | Correlation across regions does not isolate shift-design or pay factors. |
| **2. Ring-Fence Elective Capacity During Respiratory Surges** | Establish dedicated elective pathways and discharge-flow triggers to prevent multi-year backlog compounding. | Nordics & Germany cleared post-2021 backlogs by `2024 Q4`; UK waits stayed `+7.70w` above 2019; ED 4-hr trough lagged until `2022 Q3`. | Ring-fencing requires staffing buffers to avoid cannibalizing acute coverage. |
| **3. Deploy Interoperable Diagnostic Exchange (ILERA) in OOP-Led & High-Readmission Settings** | Adopt card-linked, LOINC-normalized diagnostic history lookup at triage and outpatient ordering to curb avoidable repeat testing. | Higher spend alone does not lower 30-day readmissions ($r = -0.084$); Nigeria faces `14.91%` readmissions and `0.49` beds/1k on `\$71.66/capita` OOP-led spend; ILERA saves `116 g CO₂e` + `₦4,500` proxy per avoided CBC. | ILERA surfaces prior results for clinician review only; clinical validation and NDPA 2023 DPIA/DPO sign-off are required prior to live patient deployment. |
| **4. Strengthen Diagnostic & Registry Capture for Chronic & Cancer Care** | Invest in primary-care screening and structured digital recording (e.g., FHIR/IPS-aligned summaries) alongside acute capacity. | Low-income recorded cancer incidence fell `-8.69/100k` (2018–2024) to ~1/10th of high-income rates, indicating under-detection rather than lower risk. | Recorded incidence increases initially as screening improves—board KPIs should separate detection gains from true incidence rises. |

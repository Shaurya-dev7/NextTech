"""Google OR-Tools Constrained DLSA Panel Lawyer Matcher for Odisha District Courts."""

from __future__ import annotations

from typing import Any

from ortools.sat.python import cp_model

CASE_TYPE_TO_DOMAIN = {
    "CRIMINAL_SESSIONS": "CRIMINAL",
    "CRIMINAL_MAGISTRATE": "CRIMINAL",
    "GR_CRIMINAL": "CRIMINAL",
    "CRIMINAL_TRIAL": "CRIMINAL",
    "UI_INVESTIGATION": "CRIMINAL",
    "SESSIONS_TRIAL": "CRIMINAL",
    "EXCISE_COMPLAINT": "CRIMINAL",
    "PROSECUTION_REPORT": "CRIMINAL",
    "CRIMINAL_MISC": "CRIMINAL",
    "BAIL": "BAIL",
    "BAIL_APPLICATION": "BAIL",
    "CIVIL": "CIVIL",
    "CIVIL_SUIT": "CIVIL",
    "EXECUTION": "CIVIL",
    "EXECUTION_PETITION": "CIVIL",
    "MOTOR_ACCIDENT_CLAIM": "CIVIL",
    "INTERLOCUTORY_APPLN": "CIVIL",
    "FAMILY": "FAMILY_MISC",
    "FAMILY_MATRIMONIAL": "FAMILY_MISC",
    "DOMESTIC_VIOLENCE": "FAMILY_MISC",
    "COMPLAINT_CASE": "COMPLAINT_NI",
    "COMPLAINT_NI": "COMPLAINT_NI",
}


def _resolve_case_domain(case: dict[str, Any]) -> str:
    dom = str(case.get("case_domain") or "").upper()
    if dom in ("CRIMINAL", "BAIL", "CIVIL", "FAMILY_MISC", "COMPLAINT_NI"):
        return dom
    ct = str(case.get("canonical_case_type") or case.get("case_type") or "").upper()
    return CASE_TYPE_TO_DOMAIN.get(ct, "CRIMINAL")


def _parse_specializations(raw: Any) -> list[str]:
    if isinstance(raw, list):
        return [str(x).upper() for x in raw]
    return [s.strip().upper() for s in str(raw or "").split("|") if s.strip()]


def _score_pair(case: dict[str, Any], lawyer: dict[str, Any]) -> tuple[float, dict[str, Any]] | None:
    """Return (match_score in [0, 100], metadata) if lawyer passes all hard constraints, else None."""
    c_dist = str(case.get("district_code") or "").upper()
    l_dist = str(lawyer.get("district_code") or "").upper()
    if c_dist and l_dist and c_dist != l_dist:
        return None

    status = str(lawyer.get("availability_status") or "AVAILABLE").upper()
    active = int(lawyer.get("current_active_cases", 0))
    cap = int(lawyer.get("max_caseload", 15))
    if status == "ON_LEAVE" or active >= cap:
        return None

    # Complexity vs seniority hard rule: text_complexity_score >= 0.65 requires experience >= 5 years
    comp = float(case.get("text_complexity_score") or 0.4)
    if comp > 1.0:
        comp = comp / 100.0
    exp_years = int(lawyer.get("years_experience", 0))
    if comp >= 0.65 and exp_years < 5:
        return None

    case_dom = _resolve_case_domain(case)
    specs = _parse_specializations(lawyer.get("specializations"))
    spec_domains = {CASE_TYPE_TO_DOMAIN.get(s, s) for s in specs}
    spec_match = case_dom in spec_domains or case_dom in specs

    # Scoring components: Specialization (45) + Workload Balance (35) + Seniority Fit (20)
    spec_pts = 45.0 if spec_match else 12.0
    load_ratio = active / max(1, cap)
    balance_pts = max(0.0, (1.0 - load_ratio) * 35.0)
    req_exp = 5 if comp >= 0.65 else 2
    exp_margin = exp_years - req_exp
    exp_pts = min(20.0, 8.0 + max(0, exp_margin) * 1.5)

    total_score = round(min(100.0, spec_pts + balance_pts + exp_pts), 1)
    return total_score, {
        "specialization_match": spec_match,
        "case_domain": case_dom,
        "experience_margin": exp_margin,
        "active_caseload_ratio": round(load_ratio, 3),
    }


def match_lawyers_for_case(
    case: dict[str, Any],
    lawyers: list[dict[str, Any]],
    top_n: int = 3,
) -> list[dict[str, Any]]:
    """Use OR-Tools CP-SAT optimization to pick the top-N qualified panel advocates for one case."""
    eligible: list[tuple[dict[str, Any], float, dict[str, Any]]] = []
    for lw in lawyers:
        scored = _score_pair(case, lw)
        if scored is not None:
            eligible.append((lw, scored[0], scored[1]))

    if not eligible:
        return []

    k = min(top_n, len(eligible))
    model = cp_model.CpModel()
    x = [model.NewBoolVar(f"select_{i}") for i in range(len(eligible))]
    model.Add(sum(x) == k)
    model.Maximize(sum(int(round(eligible[i][1] * 10)) * x[i] for i in range(len(eligible))))

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 1.0
    status = solver.Solve(model)

    chosen: list[tuple[dict[str, Any], float, dict[str, Any]]] = []
    if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        for i, item in enumerate(eligible):
            if solver.Value(x[i]) == 1:
                chosen.append(item)
    else:
        chosen = sorted(eligible, key=lambda t: t[1], reverse=True)[:k]

    chosen.sort(key=lambda t: t[1], reverse=True)
    results: list[dict[str, Any]] = []
    for lw, score, meta in chosen:
        specs = _parse_specializations(lw.get("specializations"))
        results.append({
            "lawyer_id": str(lw.get("id") or lw.get("bar_enrollment_no")),
            "bar_enrollment_no": str(lw.get("bar_enrollment_no")),
            "full_name": str(lw.get("full_name")),
            "district_code": str(lw.get("district_code")),
            "specializations": specs,
            "years_experience": int(lw.get("years_experience", 0)),
            "current_active_cases": int(lw.get("current_active_cases", 0)),
            "max_caseload": int(lw.get("max_caseload", 15)),
            "active_caseload_ratio": meta["active_caseload_ratio"],
            "match_score": score,
            "specialization_match": meta["specialization_match"],
            "experience_margin": meta["experience_margin"],
        })
    return results


def batch_match_lawyers(
    cases: list[dict[str, Any]],
    lawyers: list[dict[str, Any]],
) -> dict[str, str]:
    """Optional multi-case OR-Tools assignment respecting remaining lawyer capacities."""
    model = cp_model.CpModel()
    pairs: dict[tuple[int, int], tuple[cp_model.IntVar, int]] = {}

    for ci, c in enumerate(cases):
        for li, lw in enumerate(lawyers):
            scored = _score_pair(c, lw)
            if scored is not None:
                pairs[(ci, li)] = (model.NewBoolVar(f"a_{ci}_{li}"), int(round(scored[0] * 10)))

    for ci in range(len(cases)):
        vars_c = [pairs[(ci, li)][0] for li in range(len(lawyers)) if (ci, li) in pairs]
        if vars_c:
            model.Add(sum(vars_c) <= 1)

    for li, lw in enumerate(lawyers):
        rem_cap = max(0, int(lw.get("max_caseload", 15)) - int(lw.get("current_active_cases", 0)))
        vars_l = [pairs[(ci, li)][0] for ci in range(len(cases)) if (ci, li) in pairs]
        if vars_l:
            model.Add(sum(vars_l) <= rem_cap)

    if pairs:
        model.Maximize(sum(var * wt for var, wt in pairs.values()))

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 2.0
    status = solver.Solve(model)
    assignments: dict[str, str] = {}
    if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        for (ci, li), (var, _) in pairs.items():
            if solver.Value(var) == 1:
                cid = str(cases[ci].get("case_id") or cases[ci].get("id"))
                lid = str(lawyers[li].get("id") or lawyers[li].get("bar_enrollment_no"))
                assignments[cid] = lid
    return assignments

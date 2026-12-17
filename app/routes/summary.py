"""Summary page for the family "manager": totals, budgets, charts and advice."""
from datetime import date
from decimal import Decimal

from flask import Blueprint, flash, redirect, render_template, request, url_for
from sqlalchemy import select

from .. import db
from ..models import CATEGORIES, Budget
from ..stats import build_summary, parse_month, shift_month
from ..validators import FormValidator

bp = Blueprint("summary", __name__, url_prefix="/summary")


@bp.get("/")
def index():
    today = date.today()
    raw = request.args.get("month")
    month = parse_month(raw)
    if raw and month is None:
        flash("That month is not valid, showing the current month instead.", "error")
    year, mon = month or (today.year, today.month)
    data = build_summary(year, mon)
    chart_data = {
        "categories": [c["name"] for c in data["categories"] if c["spent"] > 0],
        "categoryTotals": [float(c["spent"]) for c in data["categories"] if c["spent"] > 0],
        "members": [m.name for m, _ in data["members"]],
        "memberTotals": [float(total) for _, total in data["members"]],
        "memberColors": [m.color for m, _ in data["members"]],
        "days": list(range(1, len(data["cumulative"]) + 1)),
        "cumulative": data["cumulative"],
        "pace": data["pace"],
        "history": data["history"],
        "taskMembers": [row["member"].name for row in data["tasks"]],
        "taskOpen": [row["open"] - row["overdue"] for row in data["tasks"]],
        "taskOverdue": [row["overdue"] for row in data["tasks"]],
        "taskDone": [row["done"] for row in data["tasks"]],
    }
    return render_template(
        "summary.html", s=data, chart_data=chart_data,
        month_value=f"{year:04d}-{mon:02d}",
        prev_month="{:04d}-{:02d}".format(*shift_month(year, mon, -1)),
        next_month="{:04d}-{:02d}".format(*shift_month(year, mon, 1)),
        month_title=date(year, mon, 1).strftime("%B %Y"),
    )


@bp.post("/budgets")
def save_budgets():
    """One form with a limit for every category. Empty means: no limit."""
    v = FormValidator(request.form)
    limits = {}
    for category in CATEGORIES:
        field = f"limit_{category}"
        if (request.form.get(field) or "").strip():
            limits[category] = v.amount(field, f"{category} limit", allow_zero=True)
        else:
            limits[category] = None
    back = url_for("summary.index", month=request.form.get("month") or None)
    if not v.ok:
        for message in v.errors.values():
            flash(message, "error")
        return redirect(back + "#budgets")

    existing = {b.category: b for b in db.session.scalars(select(Budget))}
    for category, limit in limits.items():
        budget = existing.get(category)
        if limit is None:
            if budget:
                db.session.delete(budget)
        elif budget:
            budget.monthly_limit = limit
        else:
            db.session.add(Budget(category=category, monthly_limit=Decimal(limit)))
    db.session.commit()
    flash("Budgets saved.", "success")
    return redirect(back + "#budgets")

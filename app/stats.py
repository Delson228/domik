"""Numbers for the summary page, calculated with SQL (SUM, COUNT, GROUP BY)."""
import calendar
from datetime import date
from decimal import Decimal

from sqlalchemy import func, select

from . import db
from .models import CATEGORIES, Budget, Expense, Member, ShoppingItem, Task


def month_bounds(year: int, month: int) -> tuple[date, date]:
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, 1), date(year, month, last_day)


def parse_month(raw: str | None) -> tuple[int, int] | None:
    """'2026-12' -> (2026, 12); anything else -> None."""
    try:
        year, month = (int(x) for x in (raw or "").split("-"))
        date(year, month, 1)
    except (ValueError, TypeError):
        return None
    if not 2000 <= year <= 2100:
        return None
    return year, month


def shift_month(year: int, month: int, delta: int) -> tuple[int, int]:
    index = year * 12 + (month - 1) + delta
    return index // 12, index % 12 + 1


def total_spent(start: date, end: date) -> Decimal:
    stmt = select(func.coalesce(func.sum(Expense.amount), 0)).where(Expense.spent_on.between(start, end))
    return Decimal(db.session.scalar(stmt))


def spent_by_category(start: date, end: date) -> dict[str, Decimal]:
    stmt = (
        select(Expense.category, func.sum(Expense.amount))
        .where(Expense.spent_on.between(start, end))
        .group_by(Expense.category)
    )
    return {category: Decimal(total) for category, total in db.session.execute(stmt)}


def spent_by_member(start: date, end: date) -> list[tuple[Member, Decimal]]:
    stmt = (
        select(Member, func.coalesce(func.sum(Expense.amount), 0))
        .outerjoin(Expense, (Expense.member_id == Member.id) & Expense.spent_on.between(start, end))
        .group_by(Member.id)
        .order_by(Member.name)
    )
    return [(member, Decimal(total)) for member, total in db.session.execute(stmt)]


def daily_totals(start: date, end: date) -> dict[date, Decimal]:
    stmt = (
        select(Expense.spent_on, func.sum(Expense.amount))
        .where(Expense.spent_on.between(start, end))
        .group_by(Expense.spent_on)
    )
    return {day: Decimal(total) for day, total in db.session.execute(stmt)}


def budgets() -> dict[str, Decimal]:
    return {b.category: Decimal(b.monthly_limit) for b in db.session.scalars(select(Budget))}


def task_counts_by_member(start: date, end: date) -> list[dict]:
    """For each member: open tasks, overdue tasks and tasks finished in the month."""
    today = date.today()
    rows = []
    for member in db.session.scalars(select(Member).order_by(Member.name)):
        open_q = select(func.count(Task.id)).where(Task.member_id == member.id, Task.status != "done")
        rows.append({
            "member": member,
            "open": db.session.scalar(open_q),
            "overdue": db.session.scalar(open_q.where(Task.due_date < today)),
            "done": db.session.scalar(
                select(func.count(Task.id)).where(
                    Task.member_id == member.id,
                    Task.status == "done",
                    func.date(Task.completed_at).between(start, end),
                )
            ),
        })
    return rows


def build_summary(year: int, month: int) -> dict:
    start, end = month_bounds(year, month)
    today = date.today()
    prev_start, prev_end = month_bounds(*shift_month(year, month, -1))

    spent = total_spent(start, end)
    prev_spent = total_spent(prev_start, prev_end)
    by_category = spent_by_category(start, end)
    limits = budgets()
    total_budget = sum(limits.values(), Decimal(0))

    # How far into the month we are, to predict the month-end total
    if start <= today <= end:
        days_passed, is_current = today.day, True
    elif end < today:
        days_passed, is_current = end.day, False
    else:
        days_passed, is_current = 0, False
    forecast = (spent / days_passed * end.day) if (is_current and days_passed) else spent

    categories = []
    for name in CATEGORIES:
        amount = by_category.get(name, Decimal(0))
        limit = limits.get(name)
        percent = float(amount / limit * 100) if limit else None
        categories.append({"name": name, "spent": amount, "limit": limit, "percent": percent})

    tasks = task_counts_by_member(start, end)
    open_tasks = sum(row["open"] for row in tasks)
    overdue = sum(row["overdue"] for row in tasks)
    done_in_month = sum(row["done"] for row in tasks)
    to_buy = db.session.scalar(select(func.count(ShoppingItem.id)).where(ShoppingItem.bought.is_(False)))

    # Cumulative spending for the line chart, next to an even "budget pace" line
    daily = daily_totals(start, end)
    running, cumulative, pace = Decimal(0), [], []
    last_day = days_passed if is_current else end.day
    for day in range(1, end.day + 1):
        running += daily.get(date(year, month, day), Decimal(0))
        cumulative.append(float(running) if day <= last_day else None)
        pace.append(round(float(total_budget) * day / end.day, 2) if total_budget else None)

    # Totals for the last six months
    history = []
    for delta in range(-5, 1):
        y, m = shift_month(year, month, delta)
        history.append({"label": date(y, m, 1).strftime("%b"), "total": float(total_spent(*month_bounds(y, m)))})

    return {
        "start": start,
        "end": end,
        "is_current": is_current,
        "spent": spent,
        "prev_spent": prev_spent,
        "change_percent": float((spent - prev_spent) / prev_spent * 100) if prev_spent else None,
        "total_budget": total_budget,
        "budget_used": float(spent / total_budget * 100) if total_budget else None,
        "forecast": forecast,
        "categories": categories,
        "members": spent_by_member(start, end),
        "tasks": tasks,
        "open_tasks": open_tasks,
        "overdue": overdue,
        "done_in_month": done_in_month,
        "to_buy": to_buy,
        "cumulative": cumulative,
        "pace": pace,
        "history": history,
        "insights": build_insights(categories, tasks, spent, forecast, total_budget, is_current, to_buy),
    }


def build_insights(categories, tasks, spent, forecast, total_budget, is_current, to_buy) -> list[dict]:
    """Plain-language advice for the person who manages the family budget."""
    tips = []
    over = [c for c in categories if c["percent"] is not None and c["percent"] > 100]
    for c in sorted(over, key=lambda c: -c["percent"]):
        tips.append({"level": "bad", "text": f"{c['name']} is over budget by "
                     f"{c['percent'] - 100:.0f}%. Cut back or raise the limit."})
    near = [c for c in categories if c["percent"] is not None and 85 <= c["percent"] <= 100]
    for c in near:
        tips.append({"level": "warn", "text": f"{c['name']} has used {c['percent']:.0f}% of its budget."})
    if is_current and total_budget and forecast > total_budget:
        tips.append({"level": "bad", "text": f"At this pace the month will end at {forecast:,.0f}, "
                     f"which is {forecast - total_budget:,.0f} above the total budget."})
    elif is_current and total_budget:
        tips.append({"level": "good", "text": f"On track: the forecast for the month is {forecast:,.0f} "
                     f"of {total_budget:,.0f} budgeted."})
    busiest = max(tasks, key=lambda r: r["overdue"], default=None)
    if busiest and busiest["overdue"] >= 2:
        idle = min(tasks, key=lambda r: r["open"])
        tip = f"{busiest['member'].name} has {busiest['overdue']} overdue tasks."
        if idle["member"].id != busiest["member"].id:
            tip += f" {idle['member'].name} has the fewest open tasks: maybe hand some over."
        tips.append({"level": "warn", "text": tip})
    if to_buy >= 8:
        tips.append({"level": "warn", "text": f"{to_buy} items are waiting on the shopping list. Time for a trip?"})
    if not tips:
        tips.append({"level": "good", "text": "Everything looks calm this month. Nice!"})
    return tips


def landing_stats() -> dict:
    today = date.today()
    start, end = month_bounds(today.year, today.month)
    return {
        "members": db.session.scalar(select(func.count(Member.id))),
        "open_tasks": db.session.scalar(select(func.count(Task.id)).where(Task.status != "done")),
        "spent": float(total_spent(start, end)),
        "to_buy": db.session.scalar(select(func.count(ShoppingItem.id)).where(ShoppingItem.bought.is_(False))),
    }

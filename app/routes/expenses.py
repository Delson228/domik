"""Expenses: list with search and filters, add, edit, delete."""
from datetime import date
from decimal import Decimal

from flask import Blueprint, flash, redirect, render_template, request, url_for
from sqlalchemy import func, or_, select

from .. import db
from ..models import CATEGORIES, Expense, Member
from ..stats import month_bounds, parse_month
from ..validators import FormValidator

bp = Blueprint("expenses", __name__, url_prefix="/expenses")


def read_expense_form(form):
    v = FormValidator(form)
    member = v.member("member_id", "Paid by")
    data = {
        "title": v.text("title", "Description", min_len=2, max_len=120),
        "amount": v.amount("amount", "Amount"),
        "category": v.choice("category", "Category", CATEGORIES),
        "spent_on": v.date("spent_on", "Date", not_future=True),
        "member_id": member.id if member else None,
    }
    return data, v.errors


def filtered_expenses():
    today = date.today()
    raw_month = request.args.get("month")
    month = parse_month(raw_month)
    if raw_month and month is None:
        flash("That month is not valid, showing the current month instead.", "error")
    year, mon = month or (today.year, today.month)
    filters = {
        "q": (request.args.get("q") or "").strip()[:80],
        "member": request.args.get("member", type=int),
        "category": request.args.get("category") if request.args.get("category") in CATEGORIES else "",
        "month": f"{year:04d}-{mon:02d}",
    }
    start, end = month_bounds(year, mon)
    conditions = [Expense.spent_on.between(start, end)]
    if filters["q"]:
        conditions.append(or_(Expense.title.ilike(f"%{filters['q']}%"), Expense.category.ilike(f"%{filters['q']}%")))
    if filters["member"]:
        conditions.append(Expense.member_id == filters["member"])
    if filters["category"]:
        conditions.append(Expense.category == filters["category"])

    expenses = db.session.scalars(
        select(Expense).join(Expense.member).where(*conditions).order_by(Expense.spent_on.desc(), Expense.id.desc())
    ).all()
    total = Decimal(db.session.scalar(select(func.coalesce(func.sum(Expense.amount), 0)).where(*conditions)))
    return expenses, total, filters


def render_index(form=None, errors=None, status=200):
    expenses, total, filters = filtered_expenses()
    members = db.session.scalars(select(Member).order_by(Member.name)).all()
    if form is None:
        form = {"spent_on": date.today().isoformat()}
    return render_template(
        "expenses/index.html", expenses=expenses, total=total, filters=filters, members=members,
        categories=CATEGORIES, form=form, errors=errors or {}, open_form=bool(errors),
    ), status


@bp.get("/")
def index():
    return render_index()


@bp.post("/")
def create():
    data, errors = read_expense_form(request.form)
    if errors:
        flash("Please fix the highlighted fields.", "error")
        return render_index(request.form, errors, 400)
    db.session.add(Expense(**data))
    db.session.commit()
    flash(f"Expense \"{data['title']}\" saved.", "success")
    return redirect(url_for("expenses.index", month=data["spent_on"].strftime("%Y-%m")))


@bp.route("/<int:expense_id>/edit", methods=["GET", "POST"])
def edit(expense_id):
    expense = db.get_or_404(Expense, expense_id)
    members = db.session.scalars(select(Member).order_by(Member.name)).all()
    if request.method == "POST":
        data, errors = read_expense_form(request.form)
        if errors:
            flash("Please fix the highlighted fields.", "error")
            return render_template("expenses/edit.html", expense=expense, members=members, categories=CATEGORIES,
                                   form=request.form, errors=errors), 400
        for key, value in data.items():
            setattr(expense, key, value)
        db.session.commit()
        flash("Expense saved.", "success")
        return redirect(url_for("expenses.index", month=expense.spent_on.strftime("%Y-%m")))
    form = {
        "title": expense.title, "amount": f"{expense.amount:.2f}", "category": expense.category,
        "spent_on": expense.spent_on.isoformat(), "member_id": str(expense.member_id),
    }
    return render_template("expenses/edit.html", expense=expense, members=members, categories=CATEGORIES,
                           form=form, errors={})


@bp.post("/<int:expense_id>/delete")
def delete(expense_id):
    expense = db.get_or_404(Expense, expense_id)
    month = expense.spent_on.strftime("%Y-%m")
    db.session.delete(expense)
    db.session.commit()
    flash(f"Expense \"{expense.title}\" deleted.", "success")
    return redirect(url_for("expenses.index", month=month))

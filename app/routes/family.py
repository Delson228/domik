"""Family members: list, add, edit, delete."""
from datetime import date

from flask import Blueprint, flash, redirect, render_template, request, url_for
from sqlalchemy import func, select

from .. import db
from ..models import COLORS, ROLES, Expense, Member, Task
from ..stats import month_bounds
from ..validators import FormValidator

bp = Blueprint("family", __name__, url_prefix="/family")


def read_member_form(form, current: Member | None = None):
    v = FormValidator(form)
    data = {
        "name": v.text("name", "Name", min_len=2, max_len=40),
        "role": v.choice("role", "Role", ROLES, default="Parent"),
        "color": v.choice("color", "Color", COLORS, default=COLORS[0]),
    }
    if data["name"]:
        same_name = db.session.scalar(select(Member).where(func.lower(Member.name) == data["name"].lower()))
        if same_name and same_name is not current:
            v.errors["name"] = f"A family member named {same_name.name} already exists."
    return data, v.errors


def member_cards():
    today = date.today()
    start, end = month_bounds(today.year, today.month)
    cards = []
    for member in db.session.scalars(select(Member).order_by(Member.created_at, Member.id)):
        cards.append({
            "member": member,
            "open_tasks": db.session.scalar(
                select(func.count(Task.id)).where(Task.member_id == member.id, Task.status != "done")),
            "done_tasks": db.session.scalar(
                select(func.count(Task.id)).where(Task.member_id == member.id, Task.status == "done")),
            "spent": db.session.scalar(
                select(func.coalesce(func.sum(Expense.amount), 0))
                .where(Expense.member_id == member.id, Expense.spent_on.between(start, end))),
        })
    return cards


@bp.get("/")
def index():
    return render_template("family/index.html", cards=member_cards(), roles=ROLES, colors=COLORS,
                           form={}, errors={})


@bp.post("/")
def create():
    data, errors = read_member_form(request.form)
    if errors:
        flash("Please fix the highlighted fields.", "error")
        return render_template("family/index.html", cards=member_cards(), roles=ROLES, colors=COLORS,
                               form=request.form, errors=errors, open_form=True), 400
    db.session.add(Member(**data))
    db.session.commit()
    flash(f"{data['name']} joined the family.", "success")
    return redirect(url_for("family.index"))


@bp.route("/<int:member_id>/edit", methods=["GET", "POST"])
def edit(member_id):
    member = db.get_or_404(Member, member_id)
    if request.method == "POST":
        data, errors = read_member_form(request.form, current=member)
        if errors:
            flash("Please fix the highlighted fields.", "error")
            return render_template("family/edit.html", member=member, roles=ROLES, colors=COLORS,
                                   form=request.form, errors=errors), 400
        for key, value in data.items():
            setattr(member, key, value)
        db.session.commit()
        flash(f"{member.name} was updated.", "success")
        return redirect(url_for("family.index"))
    form = {"name": member.name, "role": member.role, "color": member.color}
    return render_template("family/edit.html", member=member, roles=ROLES, colors=COLORS, form=form, errors={})


@bp.post("/<int:member_id>/delete")
def delete(member_id):
    member = db.get_or_404(Member, member_id)
    task_count, expense_count = len(member.tasks), len(member.expenses)
    if task_count or expense_count:
        flash(f"{member.name} still has {task_count} task(s) and {expense_count} expense(s). "
              "Reassign or delete them first, so no history is lost.", "error")
        return redirect(url_for("family.index"))
    db.session.delete(member)
    db.session.commit()
    flash(f"{member.name} was removed.", "success")
    return redirect(url_for("family.index"))

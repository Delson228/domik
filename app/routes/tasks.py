"""Chores and tasks: list with search and filters, add, edit, change status, delete."""
from flask import Blueprint, flash, redirect, render_template, request, url_for
from sqlalchemy import case, or_, select

from .. import db
from ..models import PRIORITIES, STATUS_LABELS, TASK_STATUSES, Member, Task, utcnow
from ..validators import FormValidator

bp = Blueprint("tasks", __name__, url_prefix="/tasks")


def safe_next(target: str | None) -> str | None:
    """Only go back to a page of this site (never to another website)."""
    if target and target.startswith("/") and not target.startswith("//") and "\\" not in target:
        return target
    return None


def read_task_form(form):
    v = FormValidator(form)
    member = v.member("member_id", "Assigned to")
    data = {
        "title": v.text("title", "Title", min_len=2, max_len=120),
        "notes": v.text("notes", "Notes", required=False, max_len=500, multiline=True),
        "priority": v.choice("priority", "Priority", PRIORITIES, default="normal"),
        "due_date": v.date("due_date", "Due date", required=False),
        "member_id": member.id if member else None,
    }
    return data, v.errors


def filtered_tasks():
    """Read ?q=&member=&status= from the address and build the matching list."""
    filters = {
        "q": (request.args.get("q") or "").strip()[:80],
        "member": request.args.get("member", type=int),
        "status": request.args.get("status") if request.args.get("status") in TASK_STATUSES else "",
    }
    stmt = select(Task).join(Task.member)
    if filters["q"]:
        like = f"%{filters['q']}%"
        stmt = stmt.where(or_(Task.title.ilike(like), Task.notes.ilike(like)))
    if filters["member"]:
        stmt = stmt.where(Task.member_id == filters["member"])
    if filters["status"]:
        stmt = stmt.where(Task.status == filters["status"])
    status_order = case({"todo": 0, "doing": 1, "done": 2}, value=Task.status)
    priority_order = case({"high": 0, "normal": 1, "low": 2}, value=Task.priority)
    stmt = stmt.order_by(status_order, Task.due_date.is_(None), Task.due_date, priority_order, Task.id.desc())
    return db.session.scalars(stmt).all(), filters


def render_index(form=None, errors=None, status=200):
    tasks, filters = filtered_tasks()
    members = db.session.scalars(select(Member).order_by(Member.name)).all()
    return render_template(
        "tasks/index.html", tasks=tasks, filters=filters, members=members,
        statuses=STATUS_LABELS, priorities=PRIORITIES,
        form=form or {}, errors=errors or {}, open_form=bool(errors),
    ), status


@bp.get("/")
def index():
    return render_index()


@bp.post("/")
def create():
    data, errors = read_task_form(request.form)
    if errors:
        flash("Please fix the highlighted fields.", "error")
        return render_index(request.form, errors, 400)
    db.session.add(Task(**data))
    db.session.commit()
    flash(f"Task \"{data['title']}\" added.", "success")
    return redirect(url_for("tasks.index"))


@bp.route("/<int:task_id>/edit", methods=["GET", "POST"])
def edit(task_id):
    task = db.get_or_404(Task, task_id)
    members = db.session.scalars(select(Member).order_by(Member.name)).all()
    if request.method == "POST":
        data, errors = read_task_form(request.form)
        if errors:
            flash("Please fix the highlighted fields.", "error")
            return render_template("tasks/edit.html", task=task, members=members, priorities=PRIORITIES,
                                   form=request.form, errors=errors), 400
        for key, value in data.items():
            setattr(task, key, value)
        db.session.commit()
        flash("Task saved.", "success")
        return redirect(url_for("tasks.index"))
    form = {
        "title": task.title, "notes": task.notes, "priority": task.priority,
        "due_date": task.due_date.isoformat() if task.due_date else "", "member_id": str(task.member_id),
    }
    return render_template("tasks/edit.html", task=task, members=members, priorities=PRIORITIES,
                           form=form, errors={})


@bp.post("/<int:task_id>/status")
def change_status(task_id):
    task = db.get_or_404(Task, task_id)
    status = request.form.get("status")
    if status not in TASK_STATUSES:
        flash("Unknown status. Choose To do, In progress or Done.", "error")
    else:
        task.status = status
        task.completed_at = utcnow() if status == "done" else None
        db.session.commit()
        flash(f"\"{task.title}\" is now {STATUS_LABELS[status].lower()}.", "success")
    return redirect(safe_next(request.form.get("next")) or url_for("tasks.index"))


@bp.post("/<int:task_id>/delete")
def delete(task_id):
    task = db.get_or_404(Task, task_id)
    db.session.delete(task)
    db.session.commit()
    flash(f"Task \"{task.title}\" deleted.", "success")
    return redirect(url_for("tasks.index"))

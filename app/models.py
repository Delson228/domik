"""Database tables.

members ──< tasks            (a task is assigned to one family member)
members ──< expenses         (an expense was paid by one family member)
members ──< shopping_items   (who added the item; optional)
budgets                      (monthly spending limit per category)
"""
from datetime import date, datetime, timezone

from . import db

ROLES = ("Parent", "Child", "Grandparent", "Other")
# Deliberately loud, clashing colors (the Domik "chaos" palette)
COLORS = ("#c6ff00", "#ff00a8", "#0011ff", "#ff5e00", "#7b00ff", "#00ffd5", "#6b3e1f", "#fff200")

TASK_STATUSES = ("todo", "doing", "done")
STATUS_LABELS = {"todo": "To do", "doing": "In progress", "done": "Done"}
PRIORITIES = ("low", "normal", "high")

CATEGORIES = ("Groceries", "Utilities", "Transport", "Kids", "Health", "Fun", "Home", "Other")


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Member(db.Model):
    __tablename__ = "members"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(40), nullable=False, unique=True)
    role = db.Column(db.String(20), nullable=False, default="Parent")
    color = db.Column(db.String(7), nullable=False, default=COLORS[0])
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)

    tasks = db.relationship("Task", back_populates="member")
    expenses = db.relationship("Expense", back_populates="member")
    shopping_items = db.relationship("ShoppingItem", back_populates="added_by", passive_deletes=True)

    @property
    def initials(self) -> str:
        parts = self.name.split()
        return "".join(p[0] for p in parts[:2]).upper() if parts else "?"

    @property
    def text_color(self) -> str:
        """Black text on light colors, white text on dark ones, so names stay readable."""
        r, g, b = (int(self.color[i:i + 2], 16) for i in (1, 3, 5))
        return "#111111" if (0.299 * r + 0.587 * g + 0.114 * b) > 140 else "#ffffff"

    def __repr__(self) -> str:
        return f"<Member {self.name}>"


class Task(db.Model):
    __tablename__ = "tasks"

    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(120), nullable=False)
    notes = db.Column(db.Text, nullable=False, default="")
    status = db.Column(db.String(10), nullable=False, default="todo")
    priority = db.Column(db.String(10), nullable=False, default="normal")
    due_date = db.Column(db.Date)
    member_id = db.Column(db.Integer, db.ForeignKey("members.id", ondelete="RESTRICT"), nullable=False, index=True)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)
    completed_at = db.Column(db.DateTime)

    member = db.relationship("Member", back_populates="tasks")

    @property
    def is_overdue(self) -> bool:
        return self.status != "done" and self.due_date is not None and self.due_date < date.today()

    @property
    def status_label(self) -> str:
        return STATUS_LABELS.get(self.status, self.status)


class Expense(db.Model):
    __tablename__ = "expenses"

    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(120), nullable=False)
    amount = db.Column(db.Numeric(10, 2), nullable=False)
    category = db.Column(db.String(30), nullable=False, index=True)
    spent_on = db.Column(db.Date, nullable=False, default=date.today, index=True)
    member_id = db.Column(db.Integer, db.ForeignKey("members.id", ondelete="RESTRICT"), nullable=False, index=True)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)

    member = db.relationship("Member", back_populates="expenses")


class ShoppingItem(db.Model):
    __tablename__ = "shopping_items"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(80), nullable=False)
    quantity = db.Column(db.String(20), nullable=False, default="")
    bought = db.Column(db.Boolean, nullable=False, default=False)
    member_id = db.Column(db.Integer, db.ForeignKey("members.id", ondelete="SET NULL"), index=True)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)

    added_by = db.relationship("Member", back_populates="shopping_items")


class Budget(db.Model):
    __tablename__ = "budgets"

    id = db.Column(db.Integer, primary_key=True)
    category = db.Column(db.String(30), nullable=False, unique=True)
    monthly_limit = db.Column(db.Numeric(10, 2), nullable=False)

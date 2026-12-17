"""Invented demo data, so the app is not empty. No real people.

The data is placed around today's date, so the charts always look alive.
Commands:  flask --app run seed          (only fills an empty database)
           flask --app run seed --reset  (deletes everything and starts again)
"""
import random
from datetime import date, timedelta
from decimal import Decimal

import click
from sqlalchemy import func, select

from . import db
from .models import Budget, Expense, Member, ShoppingItem, Task, utcnow

MEMBERS = [
    ("Alex", "Parent", "#0011ff"),
    ("Maria", "Parent", "#ff00a8"),
    ("Tim", "Child", "#ff5e00"),
    ("Sofia", "Child", "#00ffd5"),
    ("Grandma Nina", "Grandparent", "#7b00ff"),
]

BUDGETS = {"Groceries": 420, "Utilities": 190, "Transport": 140, "Kids": 160,
           "Health": 80, "Fun": 110, "Home": 100, "Other": 50}

# (title, member, days from today for the due date or None, priority, status)
TASKS = [
    ("Take out the recycling", "Tim", -2, "normal", "todo"),
    ("Pay the electricity bill", "Alex", 1, "high", "todo"),
    ("Book dentist for Sofia", "Maria", 3, "high", "doing"),
    ("Water the balcony plants", "Sofia", 0, "low", "todo"),
    ("Fix the dripping kitchen tap", "Alex", -4, "high", "doing"),
    ("Vacuum the living room", "Tim", -1, "normal", "todo"),
    ("Bake a pie for Sunday", "Grandma Nina", 4, "normal", "todo"),
    ("Sort the winter clothes", "Maria", 9, "low", "todo"),
    ("Finish science project", "Tim", -3, "high", "todo"),
    ("Feed the cat", "Sofia", None, "normal", "done"),
    ("Clean the fridge", "Maria", -6, "normal", "done"),
    ("Change bed sheets", "Grandma Nina", -2, "low", "done"),
    ("Wash the car", "Alex", -8, "low", "done"),
    ("Buy a birthday gift for Grandma", "Maria", 6, "high", "todo"),
    ("Tidy up the toy box", "Sofia", 2, "low", "doing"),
    ("Renew the bus passes", "Alex", -10, "normal", "done"),
]

SHOPPING = [
    ("Milk", "2 l", "Maria", False), ("Bread", "1 loaf", "Grandma Nina", False),
    ("Bananas", "6", "Sofia", False), ("Coffee beans", "500 g", "Alex", False),
    ("Washing powder", "1 pack", "Maria", False), ("Eggs", "12", "Grandma Nina", False),
    ("Toothpaste", "", "Tim", False), ("Cheese", "300 g", "Alex", True),
    ("Apples", "1 kg", "Sofia", True),
]

# (title, category, low, high, who can pay, times per month)
SPENDING = [
    ("Supermarket", "Groceries", 35, 95, ["Maria", "Alex", "Grandma Nina"], 6),
    ("Farmers market", "Groceries", 12, 30, ["Grandma Nina"], 2),
    ("Bakery", "Groceries", 4, 12, ["Grandma Nina", "Sofia"], 3),
    ("Fuel", "Transport", 40, 60, ["Alex"], 2),
    ("Bus tickets", "Transport", 8, 15, ["Tim", "Maria"], 2),
    ("Football club", "Kids", 45, 45, ["Maria"], 1),
    ("School supplies", "Kids", 10, 35, ["Maria", "Tim"], 1),
    ("Pharmacy", "Health", 9, 30, ["Maria", "Grandma Nina"], 2),
    ("Cinema", "Fun", 28, 40, ["Alex"], 1),
    ("Pizza night", "Fun", 25, 38, ["Alex", "Maria"], 2),
    ("Board game", "Fun", 20, 35, ["Tim"], 1),
    ("Cleaning supplies", "Home", 12, 25, ["Maria"], 1),
    ("Light bulbs", "Home", 8, 18, ["Alex"], 1),
    ("Gift wrap", "Other", 5, 12, ["Sofia"], 1),
]
BILLS = [("Electricity", 78), ("Internet", 35), ("Water", 26), ("Phone plans", 40)]


def month_starts(today: date, count: int):
    year, month = today.year, today.month
    starts = []
    for _ in range(count):
        starts.append(date(year, month, 1))
        year, month = (year - 1, 12) if month == 1 else (year, month - 1)
    return list(reversed(starts))


def seed_demo_data():
    rng = random.Random(2026)
    today = date.today()

    members = {}
    for name, role, color in MEMBERS:
        members[name] = Member(name=name, role=role, color=color)
        db.session.add(members[name])

    for category, limit in BUDGETS.items():
        db.session.add(Budget(category=category, monthly_limit=Decimal(limit)))

    for title, who, due, priority, status in TASKS:
        due_date = today + timedelta(days=due) if due is not None else None
        done_at = utcnow() - timedelta(days=rng.randint(0, 6)) if status == "done" else None
        db.session.add(Task(title=title, member=members[who], due_date=due_date, priority=priority,
                            status=status, completed_at=done_at))

    for name, quantity, who, bought in SHOPPING:
        db.session.add(ShoppingItem(name=name, quantity=quantity, added_by=members[who], bought=bought))

    for start in month_starts(today, 6):
        last = (start.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
        last = min(last, today)
        days = (last - start).days + 1
        # The current month gets fewer purchases because it is not over yet
        share = days / 30
        for title, amount in BILLS:
            if start.replace(day=5) <= last:
                db.session.add(Expense(title=title, category="Utilities", spent_on=start.replace(day=5),
                                       amount=Decimal(amount + rng.randint(-6, 9)), member=members["Alex"]))
        for title, category, low, high, payers, per_month in SPENDING:
            count = max(0, round(per_month * share + rng.uniform(-0.4, 0.4)))
            for _ in range(count):
                day = start + timedelta(days=rng.randrange(days))
                amount = Decimal(rng.uniform(low, high)).quantize(Decimal("0.01"))
                db.session.add(Expense(title=title, category=category, amount=amount, spent_on=day,
                                       member=members[rng.choice(payers)]))
    db.session.commit()


def seed_if_empty():
    if db.session.scalar(select(func.count(Member.id))) == 0:
        seed_demo_data()


def register_cli(app):
    @app.cli.command("seed")
    @click.option("--reset", is_flag=True, help="Delete all data first.")
    def seed_command(reset):
        """Fill the database with invented demo data."""
        if reset:
            for model in (Task, Expense, ShoppingItem, Budget, Member):
                db.session.query(model).delete()
            db.session.commit()
        if db.session.scalar(select(func.count(Member.id))):
            click.echo("The database already has data. Use --reset to start again.")
            return
        seed_demo_data()
        click.echo("Demo data added.")

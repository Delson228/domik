"""Automatic checks: run with  python -m pytest"""
from datetime import date, timedelta

import pytest

from app import create_app, db
from app.models import Budget, Expense, Member, ShoppingItem, Task


@pytest.fixture()
def app():
    app = create_app({
        "TESTING": True,
        "SQLALCHEMY_DATABASE_URI": "sqlite://",   # a fresh database in memory for every test
        "WTF_CSRF_ENABLED": False,
        "SEED_DEMO_DATA": False,
    })
    with app.app_context():
        yield app
        db.session.remove()
        db.drop_all()


@pytest.fixture()
def client(app):
    return app.test_client()


@pytest.fixture()
def alex(app):
    member = Member(name="Alex", role="Parent")
    db.session.add(member)
    db.session.commit()
    return member


def test_every_page_opens(client, alex):
    for url in ["/", "/summary/", "/tasks/", "/expenses/", "/shopping/", "/family/", "/health"]:
        assert client.get(url).status_code == 200, url


def test_unknown_page_shows_friendly_404(client):
    response = client.get("/nothing-here")
    assert response.status_code == 404
    assert b"Page not found" in response.data


def test_add_edit_and_delete_task(client, alex):
    client.post("/tasks/", data={"title": "Wash the dishes", "member_id": alex.id, "priority": "high"})
    task = db.session.scalar(db.select(Task))
    assert task.title == "Wash the dishes" and task.member is alex

    client.post(f"/tasks/{task.id}/edit", data={"title": "Wash ALL the dishes", "member_id": alex.id, "priority": "low"})
    assert db.session.get(Task, task.id).title == "Wash ALL the dishes"

    client.post(f"/tasks/{task.id}/status", data={"status": "done"})
    assert db.session.get(Task, task.id).completed_at is not None

    client.post(f"/tasks/{task.id}/delete")
    assert db.session.get(Task, task.id) is None


def test_empty_task_form_shows_errors_and_saves_nothing(client, alex):
    response = client.post("/tasks/", data={"title": "  ", "member_id": ""})
    assert response.status_code == 400
    assert b"Title is required." in response.data
    assert b"Assigned to: choose a family member." in response.data
    assert db.session.scalar(db.select(db.func.count(Task.id))) == 0


def test_task_search_and_filter(client, alex):
    db.session.add_all([Task(title="Buy flowers", member=alex), Task(title="Fix the bike", member=alex, status="done")])
    db.session.commit()
    page = client.get("/tasks/?q=flowers").data
    assert b"Buy flowers" in page and b"Fix the bike" not in page
    page = client.get("/tasks/?status=done").data
    assert b"Fix the bike" in page and b"Buy flowers" not in page


@pytest.mark.parametrize("amount, message", [
    ("", b"Amount is required."),
    ("abc", b"Amount must be a number"),
    ("-5", b"Amount must be greater than zero."),
    ("0", b"Amount must be greater than zero."),
    ("12.345", b"at most 2 decimal places"),
    ("99999999", b"looks too large"),
])
def test_wrong_amounts_are_refused(client, alex, amount, message):
    response = client.post("/expenses/", data={
        "title": "Milk", "amount": amount, "category": "Groceries",
        "spent_on": date.today().isoformat(), "member_id": alex.id,
    })
    assert response.status_code == 400
    assert message in response.data


def test_expense_in_the_future_is_refused(client, alex):
    tomorrow = (date.today() + timedelta(days=1)).isoformat()
    response = client.post("/expenses/", data={
        "title": "Milk", "amount": "3", "category": "Groceries", "spent_on": tomorrow, "member_id": alex.id})
    assert b"Date cannot be in the future." in response.data


def test_expense_amount_accepts_comma(client, alex):
    client.post("/expenses/", data={"title": "Milk", "amount": "3,50", "category": "Groceries",
                                    "spent_on": date.today().isoformat(), "member_id": alex.id})
    assert str(db.session.scalar(db.select(Expense)).amount) == "3.50"


def test_member_with_history_cannot_be_deleted(client, alex):
    db.session.add(Task(title="Cook dinner", member=alex))
    db.session.commit()
    response = client.post(f"/family/{alex.id}/delete", follow_redirects=True)
    assert b"Reassign or delete them first" in response.data
    assert db.session.get(Member, alex.id) is not None


def test_duplicate_member_name_is_refused(client, alex):
    response = client.post("/family/", data={"name": "alex", "role": "Child", "color": "#ff00a8"})
    assert response.status_code == 400
    assert b"already exists" in response.data


def test_shopping_list_flow(client, alex):
    client.post("/shopping/", data={"name": "Bread", "quantity": "1", "member_id": alex.id})
    item = db.session.scalar(db.select(ShoppingItem))
    assert client.post("/shopping/", data={"name": "bread"}).status_code == 400   # already on the list
    client.post(f"/shopping/{item.id}/toggle")
    assert db.session.get(ShoppingItem, item.id).bought is True
    client.post("/shopping/clear-bought")
    assert db.session.get(ShoppingItem, item.id) is None


def test_summary_totals_and_budget_warning(client, alex):
    today = date.today()
    db.session.add_all([
        Budget(category="Fun", monthly_limit=50),
        Expense(title="Cinema", amount=40, category="Fun", spent_on=today, member=alex),
        Expense(title="Pizza", amount=20, category="Fun", spent_on=today, member=alex),
    ])
    db.session.commit()
    page = client.get("/summary/").data
    assert b"$60.00" in page
    assert b"Fun is over budget by 20%" in page


def test_save_budgets(client):
    client.post("/summary/budgets", data={"limit_Groceries": "300", "limit_Fun": ""})
    budgets = {b.category: b.monthly_limit for b in db.session.scalars(db.select(Budget))}
    assert budgets == {"Groceries": 300}


def test_demo_data_is_created(app):
    from app.seed import seed_demo_data
    seed_demo_data()
    assert db.session.scalar(db.select(db.func.count(Member.id))) == 5
    assert db.session.scalar(db.select(db.func.count(Expense.id))) > 50

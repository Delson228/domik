# Domik 🏠

**Domik** (Russian for "little house") is a web app where a family keeps its chores, expenses and
shopping list in one place, with a summary page that shows where the money goes and who is falling behind.

**Live demo:** https://domik-68yh.onrender.com (free plan: the first visit after a quiet period can take about a minute)

All people and numbers in the demo are invented.

---

## The problem

In many families the household runs on memory and chat messages: nobody knows who promised to take out
the trash, the shopping list lives on one person's phone, and at the end of the month nobody can say why
the money ran out. Domik puts these three things in one shared place and turns them into numbers that
help the person who runs the house decide what to change.

## Users

- **Parents / the family "manager"**: plan chores, track spending, set monthly budgets, read the summary.
- **Kids and grandparents**: see their chores, tick them off, add things to the shopping list.

## Features

| # | Feature | What you can do |
|---|---------|-----------------|
| 1 | **Chores** | Add, edit, delete; assign to a person; due date and priority; change status (To do / In progress / Done); search by text; filter by person and status; late chores are highlighted |
| 2 | **Expenses** | Add, edit, delete; who paid, category, date; search; filter by month, category and person; total for the filter |
| 3 | **Shopping list** | Add items with quantity, tick as bought, delete, clear all bought items; duplicates are refused |
| 4 | **Family** | Add, edit and remove family members with a role and a color; cards show open chores and money paid this month |
| 5 | **Summary (manager page)** | Spent this month vs last month, budget used and month-end forecast, chart of spending vs budget pace, spending by category and by person, last 6 months, chores per person, budget editor, and plain-language advice ("Fun is over budget by 20%", "Tim has 3 overdue tasks…") |
| 6 | **3D landing page** | A scroll-driven 3D story made with Three.js and animated CC0 models: dad walks home with the dog under the stars, makes coffee and sits down with the family. Scroll down and the story plays, scroll up and it plays backwards. At the start you can drag the house to spin it. The floating cards at the end show live numbers from the database |

**Error handling:** every form is checked on the server. Empty or wrong input (no title, a letter in the
amount, a negative amount, more than 2 decimals, a date in the future, a duplicate name...) shows a clear
message next to the field, nothing is saved and the typed values stay in the form. There are friendly pages for
404, 500 and expired forms. A family member who still has chores or expenses cannot be deleted, so no
history is lost. Forms are protected against cross-site requests (CSRF tokens).

**Design:** works on a computer and on a phone (on a phone the side menu becomes a bottom bar and tables turn
into cards). The colors are deliberately loud and clashing ("chaos" theme), but all text keeps high contrast.

## Database

Five tables. `members` is connected to three of them with foreign keys.

```
members (id, name UNIQUE, role, color, created_at)
   │
   ├──< tasks          (id, title, notes, status, priority, due_date, member_id → members.id, created_at, completed_at)
   ├──< expenses       (id, title, amount, category, spent_on, member_id → members.id, created_at)
   └──< shopping_items (id, name, quantity, bought, member_id → members.id NULL, created_at)

budgets (id, category UNIQUE, monthly_limit)
```

- One member has many tasks, many expenses and many shopping items (one-to-many).
- `tasks.member_id` and `expenses.member_id` use `ON DELETE RESTRICT`: the database itself refuses to delete
  a person who still has history. `shopping_items.member_id` uses `ON DELETE SET NULL`.
- Locally the data is stored in SQLite (`instance/domik.db`). Online it is stored in PostgreSQL, so it
  survives page refreshes and server restarts.
- The summary page uses SQL `SUM`, `COUNT` and `GROUP BY` (see `app/stats.py`).

## Tech

Python 3.12 · Flask · Flask-SQLAlchemy · Flask-WTF (CSRF) · SQLite / PostgreSQL · Jinja templates ·
plain CSS · Chart.js · Three.js · pytest · gunicorn on Render.

```
app/
  __init__.py      create_app(): settings, database, pages
  models.py        the database tables
  validators.py    form checks and error messages
  stats.py         numbers for the summary page
  seed.py          invented demo data
  routes/          one file per section: tasks, expenses, shopping, family, summary, main
  templates/       HTML pages
  static/          CSS, JavaScript (app.js, charts.js, scene.js for 3D), images
tests/test_app.py  automatic tests
```

## How to run it

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate      macOS/Linux: source .venv/bin/activate
pip install -r requirements-dev.txt
python run.py
```

Open http://127.0.0.1:5000. The first start creates the database and fills it with demo data.

- Run the tests: `python -m pytest`
- Reset the demo data: `flask --app run seed --reset`

Settings (environment variables, all optional locally):

| Variable | Meaning |
|----------|---------|
| `DATABASE_URL` | PostgreSQL connection string. Without it, SQLite is used |
| `SECRET_KEY` | Secret for sessions and CSRF tokens. **Must** be set online |
| `CURRENCY` | Currency sign, `$` by default |
| `SEED_DEMO_DATA` | `1` (default) fills an empty database with demo data |

## Deploying

The repository has a `render.yaml`. On [render.com](https://render.com): **New → Blueprint →** choose this
repository. Render creates the web service and a free PostgreSQL database, sets `DATABASE_URL` and generates
`SECRET_KEY`. No passwords or keys are stored in the code.

## Based on

The idea comes from the open-source project [HomeHub](https://github.com/surajverma/homehub) by Suraj Verma
(MIT license): a self-hosted family dashboard. Domik does **not** reuse its code. It was written from
scratch as a smaller app, keeping the idea of a shared family hub. Differences:

- family members are a real database table connected to chores, expenses and shopping (in HomeHub they are names in a config file);
- a new summary page with budgets, forecast, charts and advice;
- server-side validation with messages next to each field;
- PostgreSQL support for free hosting;
- a scroll-driven 3D landing page;
- its own name, logo and design.

## 3D models

The people, pets, furniture and garden in the 3D story are free models by [Kenney](https://kenney.nl)
(packs "Mini Characters", "Cube Pets", "Furniture Kit" and "Nature Kit"), released under the
[CC0 license](https://creativecommons.org/publicdomain/zero/1.0/). They live in `app/static/models/`.
The coffee stream, crema, steam, sky and stars are made in code with Three.js.

## AI tools used

- **Claude Code (Anthropic)** helped plan the app, write the code, tests and this README, and check the pages
  in a browser. I reviewed the code and can explain every part of it.

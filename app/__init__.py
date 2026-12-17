"""Domik: a small web app that helps a family share chores, expenses and a shopping list.

create_app() builds the Flask application: it reads settings, connects the database,
registers the pages (blueprints) and fills an empty database with demo data.
"""
import os

from flask import Flask
from flask_sqlalchemy import SQLAlchemy
from flask_wtf.csrf import CSRFProtect
from sqlalchemy import event
from sqlalchemy.engine import Engine

db = SQLAlchemy()
csrf = CSRFProtect()


def database_url(instance_path: str) -> str:
    """Use DATABASE_URL (PostgreSQL in production) or a local SQLite file."""
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        return "sqlite:///" + os.path.join(instance_path, "domik.db")
    # Hosting services give "postgres://..." or "postgresql://...";
    # SQLAlchemy needs to know we use the psycopg (version 3) driver.
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


@event.listens_for(Engine, "connect")
def _sqlite_foreign_keys(dbapi_connection, _record):
    """SQLite ignores foreign keys unless this is switched on for every connection."""
    if dbapi_connection.__class__.__module__.startswith("sqlite3"):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


def create_app(test_config: dict | None = None) -> Flask:
    app = Flask(__name__, instance_relative_config=True)
    os.makedirs(app.instance_path, exist_ok=True)

    app.config.from_mapping(
        SECRET_KEY=os.environ.get("SECRET_KEY", "dev-only-secret-change-me"),
        SQLALCHEMY_DATABASE_URI=database_url(app.instance_path),
        SQLALCHEMY_ENGINE_OPTIONS={"pool_pre_ping": True},
        CURRENCY=os.environ.get("CURRENCY", "$"),
        SEED_DEMO_DATA=os.environ.get("SEED_DEMO_DATA", "1") == "1",
    )
    if test_config:
        app.config.update(test_config)

    db.init_app(app)
    csrf.init_app(app)

    from . import filters, errors
    from .routes import register_blueprints
    from .seed import register_cli, seed_if_empty

    filters.init_app(app)
    errors.init_app(app)
    register_blueprints(app)
    register_cli(app)

    with app.app_context():
        from . import models  # noqa: F401  (registers the tables)

        db.create_all()
        if app.config["SEED_DEMO_DATA"]:
            seed_if_empty()

    return app

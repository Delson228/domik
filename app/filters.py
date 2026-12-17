"""Small helpers used inside the HTML templates."""
from datetime import date
from decimal import Decimal

from flask import current_app


def money(value) -> str:
    value = Decimal(value or 0)
    return f"{current_app.config['CURRENCY']}{value:,.2f}"


def short_date(value) -> str:
    if not value:
        return ""
    return value.strftime("%b %d").replace(" 0", " ")


def due_label(value) -> str:
    """Human words for a due date: Today, Tomorrow, 3 days late..."""
    if not value:
        return "No due date"
    days = (value - date.today()).days
    if days == 0:
        return "Today"
    if days == 1:
        return "Tomorrow"
    if days == -1:
        return "1 day late"
    if days < 0:
        return f"{-days} days late"
    if days < 7:
        return f"In {days} days"
    return short_date(value)


def attr_pair(obj, value_attr, text_attr):
    """Turn an object into a (value, text) pair for a <select> option."""
    return getattr(obj, value_attr), getattr(obj, text_attr)


def same_pair(value):
    return value, str(value).capitalize()


def init_app(app):
    app.jinja_env.globals["zip"] = zip
    app.add_template_filter(attr_pair)
    app.add_template_filter(same_pair)
    app.add_template_filter(money)
    app.add_template_filter(short_date)
    app.add_template_filter(due_label)

    @app.context_processor
    def inject_globals():
        return {"today": date.today(), "currency": app.config["CURRENCY"]}

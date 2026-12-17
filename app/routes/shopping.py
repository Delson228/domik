"""Shared shopping list: add, tick as bought, delete, clear bought items."""
from flask import Blueprint, flash, redirect, render_template, request, url_for
from sqlalchemy import delete as sql_delete, func, select

from .. import db
from ..models import Member, ShoppingItem
from ..validators import FormValidator

bp = Blueprint("shopping", __name__, url_prefix="/shopping")


def render_index(form=None, errors=None, status=200):
    items = db.session.scalars(
        select(ShoppingItem).order_by(ShoppingItem.bought, ShoppingItem.created_at.desc(), ShoppingItem.id.desc())
    ).all()
    members = db.session.scalars(select(Member).order_by(Member.name)).all()
    return render_template("shopping/index.html", items=items, members=members,
                           form=form or {}, errors=errors or {}), status


@bp.get("/")
def index():
    return render_index()


@bp.post("/")
def create():
    v = FormValidator(request.form)
    name = v.text("name", "Item", min_len=2, max_len=80)
    quantity = v.text("quantity", "Quantity", required=False, max_len=20)
    member = v.member("member_id", "Added by", required=False)
    if not v.ok:
        flash("Please fix the highlighted fields.", "error")
        return render_index(request.form, v.errors, 400)
    duplicate = db.session.scalar(
        select(ShoppingItem).where(ShoppingItem.bought.is_(False), func.lower(ShoppingItem.name) == name.lower()))
    if duplicate:
        flash(f"\"{duplicate.name}\" is already on the list.", "error")
        return render_index(request.form, {"name": "This item is already on the list."}, 400)
    db.session.add(ShoppingItem(name=name, quantity=quantity, added_by=member))
    db.session.commit()
    flash(f"{name} added to the list.", "success")
    return redirect(url_for("shopping.index"))


@bp.post("/<int:item_id>/toggle")
def toggle(item_id):
    item = db.get_or_404(ShoppingItem, item_id)
    item.bought = not item.bought
    db.session.commit()
    return redirect(url_for("shopping.index"))


@bp.post("/<int:item_id>/delete")
def delete(item_id):
    item = db.get_or_404(ShoppingItem, item_id)
    db.session.delete(item)
    db.session.commit()
    flash(f"{item.name} removed.", "success")
    return redirect(url_for("shopping.index"))


@bp.post("/clear-bought")
def clear_bought():
    result = db.session.execute(sql_delete(ShoppingItem).where(ShoppingItem.bought.is_(True)))
    db.session.commit()
    if result.rowcount:
        flash(f"Cleared {result.rowcount} bought item(s).", "success")
    else:
        flash("There are no bought items to clear.", "error")
    return redirect(url_for("shopping.index"))

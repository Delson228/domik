"""Landing page with the 3D scroll story, and a health check for the hosting service."""
from flask import Blueprint, render_template

from ..stats import landing_stats

bp = Blueprint("main", __name__)


@bp.get("/")
def landing():
    return render_template("landing.html", stats=landing_stats())


@bp.get("/health")
def health():
    return {"status": "ok"}

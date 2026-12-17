"""Friendly pages for errors instead of a blank crash."""
from flask import render_template
from flask_wtf.csrf import CSRFError

from . import db


def init_app(app):
    @app.errorhandler(404)
    def not_found(_err):
        return render_template("error.html", code=404, title="Page not found",
                               message="This page does not exist. Maybe it was deleted?"), 404

    @app.errorhandler(405)
    def wrong_method(_err):
        return render_template("error.html", code=405, title="Not allowed",
                               message="This action cannot be done this way. Use the buttons on the page."), 405

    @app.errorhandler(CSRFError)
    def csrf_error(_err):
        return render_template("error.html", code=400, title="Form expired",
                               message="The form was open for too long or came from another site. "
                                       "Go back, refresh the page and try again."), 400

    @app.errorhandler(500)
    def server_error(_err):
        db.session.rollback()
        return render_template("error.html", code=500, title="Something went wrong",
                               message="We could not finish that. Nothing was saved. Please try again."), 500

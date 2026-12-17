"""Each file in this folder is one section of the site (a Flask blueprint)."""


def register_blueprints(app):
    from . import main, family, tasks, expenses, shopping, summary

    for module in (main, family, tasks, expenses, shopping, summary):
        app.register_blueprint(module.bp)

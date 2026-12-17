"""Checks for what people type into forms.

Every check returns the cleaned value, or None and stores a clear message in
`errors` (field name -> message). The page then shows the message next to the field.
"""
from datetime import date
from decimal import Decimal, InvalidOperation

from . import db
from .models import Member

MAX_AMOUNT = Decimal("1000000")


class FormValidator:
    def __init__(self, form):
        self.form = form
        self.errors: dict[str, str] = {}

    @property
    def ok(self) -> bool:
        return not self.errors

    def _raw(self, field: str) -> str:
        return (self.form.get(field) or "").strip()

    def text(self, field, label, *, required=True, min_len=1, max_len=120, multiline=False):
        value = self._raw(field)
        if not multiline:
            value = " ".join(value.split())  # "  milk   2l " -> "milk 2l"
        if not value:
            if required:
                self.errors[field] = f"{label} is required."
                return None
            return ""
        if len(value) < min_len:
            self.errors[field] = f"{label} must be at least {min_len} characters."
            return None
        if len(value) > max_len:
            self.errors[field] = f"{label} must be {max_len} characters or fewer (you typed {len(value)})."
            return None
        return value

    def choice(self, field, label, options, *, default=None):
        value = self._raw(field) or default
        if value not in options:
            self.errors[field] = f"Choose a valid {label.lower()}."
            return None
        return value

    def amount(self, field, label, *, allow_zero=False):
        raw = self._raw(field).replace(",", ".").replace(" ", "")
        if not raw:
            self.errors[field] = f"{label} is required."
            return None
        try:
            value = Decimal(raw)
        except InvalidOperation:
            self.errors[field] = f"{label} must be a number, for example 12.50."
            return None
        if not value.is_finite():
            self.errors[field] = f"{label} must be a number, for example 12.50."
            return None
        if value < 0 or (value == 0 and not allow_zero):
            self.errors[field] = f"{label} must be greater than zero."
            return None
        if value >= MAX_AMOUNT:
            self.errors[field] = f"{label} looks too large. Use less than 1,000,000."
            return None
        if value.as_tuple().exponent < -2:
            self.errors[field] = f"{label} can have at most 2 decimal places."
            return None
        return value.quantize(Decimal("0.01"))

    def date(self, field, label, *, required=True, not_future=False):
        raw = self._raw(field)
        if not raw:
            if required:
                self.errors[field] = f"{label} is required."
            return None
        try:
            value = date.fromisoformat(raw)
        except ValueError:
            self.errors[field] = f"{label} must be a valid date (YYYY-MM-DD)."
            return None
        if not 2000 <= value.year <= 2100:
            self.errors[field] = f"{label} must be between the years 2000 and 2100."
            return None
        if not_future and value > date.today():
            self.errors[field] = f"{label} cannot be in the future."
            return None
        return value

    def member(self, field, label, *, required=True):
        raw = self._raw(field)
        if not raw:
            if required:
                self.errors[field] = f"{label}: choose a family member."
            return None
        member = db.session.get(Member, int(raw)) if raw.isdigit() else None
        if member is None:
            self.errors[field] = "Choose a family member from the list."
        return member

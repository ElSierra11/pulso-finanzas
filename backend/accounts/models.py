from django.conf import settings
from django.db import models


DEFAULT_PREFERENCES = {
    "theme": "dark",
    "currency": "COP",
    "privacy_mode": False,
    "min_available_threshold": "0.00",
    "default_auto_save_pct": 0,
    "ant_expense_threshold": "30000.00",
}


def default_preferences() -> dict:
    return dict(DEFAULT_PREFERENCES)


class UserProfile(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="profile",
    )
    preferences = models.JSONField(default=default_preferences)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self) -> str:
        return f"Profile<{self.user.email}>"

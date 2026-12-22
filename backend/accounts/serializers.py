from decimal import Decimal, InvalidOperation

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers

from .models import DEFAULT_PREFERENCES, UserProfile

User = get_user_model()


class UserSerializer(serializers.ModelSerializer):
    name = serializers.CharField(source="first_name", required=False, allow_blank=True)
    preferences = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ("id", "email", "name", "preferences")
        read_only_fields = ("id", "email")

    def get_preferences(self, obj) -> dict:
        profile, _ = UserProfile.objects.get_or_create(user=obj)
        merged = dict(DEFAULT_PREFERENCES)
        merged.update(profile.preferences or {})
        return merged


class RegisterSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120, trim_whitespace=True)
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, min_length=8)

    def validate_email(self, value: str) -> str:
        normalized = value.strip().lower()
        if User.objects.filter(email__iexact=normalized).exists() or User.objects.filter(username__iexact=normalized).exists():
            raise serializers.ValidationError("Ya existe una cuenta registrada con este correo.")
        return normalized

    def validate_password(self, value: str) -> str:
        validate_password(value)
        return value


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)


class ProfileUpdateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120, required=False, trim_whitespace=True)
    preferences = serializers.DictField(required=False)

    def validate_preferences(self, value: dict) -> dict:
        allowed_themes = {"dark", "light"}
        allowed_currencies = {"COP", "USD", "EUR", "MXN", "ARS", "PEN", "CLP"}
        cleaned = {}
        if "theme" in value:
            if value["theme"] not in allowed_themes:
                raise serializers.ValidationError("Tema inválido. Usa 'dark' o 'light'.")
            cleaned["theme"] = value["theme"]
        if "currency" in value:
            if value["currency"] not in allowed_currencies:
                raise serializers.ValidationError("Moneda no soportada.")
            cleaned["currency"] = value["currency"]
        if "privacy_mode" in value:
            cleaned["privacy_mode"] = bool(value["privacy_mode"])
        if "min_available_threshold" in value:
            try:
                dec = Decimal(str(value["min_available_threshold"]))
                if dec < Decimal("0.00"):
                    raise serializers.ValidationError("El mínimo de Disponible Real no puede ser negativo.")
                cleaned["min_available_threshold"] = str(dec.quantize(Decimal("0.01")))
            except (InvalidOperation, ValueError):
                raise serializers.ValidationError("Valor numérico inválido para min_available_threshold.")
        if "default_auto_save_pct" in value:
            try:
                pct = int(value["default_auto_save_pct"])
                if not (0 <= pct <= 90):
                    raise serializers.ValidationError("El porcentaje de ahorro automático debe estar entre 0 y 90.")
                cleaned["default_auto_save_pct"] = pct
            except (TypeError, ValueError):
                raise serializers.ValidationError("Porcentaje inválido para default_auto_save_pct.")
        if "ant_expense_threshold" in value:
            try:
                dec = Decimal(str(value["ant_expense_threshold"]))
                if dec <= Decimal("0.00"):
                    raise serializers.ValidationError("El umbral de gastos hormiga debe ser mayor a cero.")
                cleaned["ant_expense_threshold"] = str(dec.quantize(Decimal("0.01")))
            except (InvalidOperation, ValueError):
                raise serializers.ValidationError("Valor numérico inválido para ant_expense_threshold.")
        return cleaned

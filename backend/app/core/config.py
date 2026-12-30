"""
Application configuration and settings.
"""

from functools import lru_cache
from typing import List, Union

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """
    Application settings and environment variables.
    """

    # API Configuration
    PROJECT_NAME: str = "Media Manager API"
    VERSION: str = "0.1.0"
    API_V1_STR: str = "/api/v1"

    # Model configuration
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
        hide_input_in_errors=True,  # startup errors are logged; keep secrets out
    )

    ENVIRONMENT: str = "development"

    # CORS
    CORS_ORIGINS: Union[str, List[str]] = ["http://localhost:3000"]

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def parse_cors_origins(cls, v: Union[str, List[str]]) -> List[str]:
        """
        Parse CORS_ORIGINS from string or list.
        Example: "http://localhost:3000,http://localhost:8000"
        -> ["http://localhost:3000", "http://localhost:8000"]
        """
        if isinstance(v, str):
            return [origin.strip() for origin in v.split(",")]
        return v

    # Hostnames accepted in the Host header (comma-separated or list).
    # Behind a reverse proxy, set this to your public hostname.
    ALLOWED_HOSTS: Union[str, List[str]] = ["localhost", "127.0.0.1"]

    @field_validator("ALLOWED_HOSTS", mode="before")
    @classmethod
    def parse_allowed_hosts(cls, v: Union[str, List[str]]) -> List[str]:
        """Parse ALLOWED_HOSTS from a comma-separated string or list."""
        if isinstance(v, str):
            return [host.strip() for host in v.split(",") if host.strip()]
        return v

    # Redirect HTTP to HTTPS inside the app. Leave False when a reverse
    # proxy (Caddy) terminates TLS.
    HTTPS_REDIRECT: bool = False

    # Server Configuration
    HOST: str = "0.0.0.0"
    PORT: int = 8000
    RELOAD: bool = True

    # MongoDB Configuration
    MONGO_HOST: str = "mongodb"
    MONGO_PORT: int = 27017
    MONGO_DB: str = "media_manager"
    MONGO_USER: str
    MONGO_PASSWORD: str

    # TMDB Configuration
    TMDB_API_KEY: str
    TMDB_API_URL: str = "https://api.themoviedb.org/3"

    # Authentication
    SECRET_KEY: str = "change_me_in_production"  # Used for JWT signing

    @field_validator("SECRET_KEY")
    @classmethod
    def validate_secret_key(cls, v: str, info) -> str:
        # Get environment from the data being validated
        env = info.data.get("ENVIRONMENT", "development")

        if env in ("production", "staging"):
            # Ensure SECRET_KEY is not the default value on a deployed host
            if v == "change_me_in_production":
                raise ValueError("SECRET_KEY must be changed from default value")

            if len(v) < 32:
                raise ValueError("SECRET_KEY must be at least 32 characters long")
        return v

    # Email of the one account that is pre-approved as admin on registration.
    # Every other registration waits for approval by an admin. Leave empty to
    # disable the bootstrap (no one can then be approved until set).
    INITIAL_ADMIN_EMAIL: str = ""

    ALGORITHM: str = "HS256"  # JWT signing algorithm
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24  # 24 hours

    @property
    def mongodb_url(self) -> str:
        """
        Constructs MongoDB connection URL from settings.
        """
        return (
            f"mongodb://{self.MONGO_USER}:{self.MONGO_PASSWORD}"
            f"@{self.MONGO_HOST}:{self.MONGO_PORT}/{self.MONGO_DB}"
        )


# Settings instance factory
@lru_cache
def get_settings() -> Settings:
    """
    Create cached settings instance based on environment.
    For testing, override settings with test-specific values.
    """
    settings = Settings()

    if settings.ENVIRONMENT == "test":
        # Override settings for test environment
        settings.MONGO_HOST = "localhost"
        settings.MONGO_USER = "test_user"
        settings.MONGO_PASSWORD = "test_password"
        settings.MONGO_DB = "media_manager_test"
        settings.TMDB_API_KEY = "test_key"

    return settings


# Create global settings instance for non-test environments
settings = get_settings()

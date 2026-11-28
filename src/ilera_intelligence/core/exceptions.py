"""Domain exceptions mapped safely to structured API error responses."""


class IleraError(Exception):
    """Base exception for all ILERA Intelligence Service domain errors."""

    def __init__(
        self,
        code: str,
        message: str,
        status_code: int = 400,
        retryable: bool = False,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.retryable = retryable


class AuthenticationError(IleraError):
    """Raised when service-to-service credentials are missing, expired, or invalid."""

    def __init__(self, code: str = "TOKEN_INVALID", message: str = "Invalid credentials.") -> None:
        super().__init__(code=code, message=message, status_code=401, retryable=False)


class AuthorizationError(IleraError):
    """Raised when the caller lacks role, scope, or patient-level authorization."""

    def __init__(self, code: str = "INSUFFICIENT_SCOPE", message: str = "Access denied.") -> None:
        super().__init__(code=code, message=message, status_code=403, retryable=False)


class ConflictError(IleraError):
    """Raised on conflicting duplicate event payloads."""

    def __init__(self, code: str = "CONFLICT", message: str = "Conflicting request.") -> None:
        super().__init__(code=code, message=message, status_code=409, retryable=False)


class PayloadTooLargeError(IleraError):
    """Raised when request or uploaded file exceeds size limits."""

    def __init__(
        self,
        code: str = "PAYLOAD_TOO_LARGE",
        message: str = "Payload exceeds maximum allowed size.",
    ) -> None:
        super().__init__(code=code, message=message, status_code=413, retryable=False)


class DocumentValidationError(IleraError):
    """Raised when an uploaded document fails security or structural validation."""

    def __init__(self, code: str = "DOCUMENT_INVALID", message: str = "Invalid document.") -> None:
        super().__init__(code=code, message=message, status_code=422, retryable=False)


class ExternalProviderError(IleraError):
    """Raised when an optional model or backend provider fails."""

    def __init__(
        self,
        code: str = "SERVICE_UNAVAILABLE",
        message: str = "Upstream provider unavailable.",
    ) -> None:
        super().__init__(code=code, message=message, status_code=503, retryable=True)

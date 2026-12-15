"""Provider error classification and same-vendor backoff policy (Owner Choice 6, no failover)."""

from __future__ import annotations

import email.utils
import re
import time
from typing import Any

ERROR_CLASS_TRANSIENT = "transient"
ERROR_CLASS_ACCOUNT_BLOCK = "account_block"
REASON_UNKNOWN_TRANSIENT = "unknown_default_transient"

# Growing pause schedule (seconds): 30s, 1m, 2m, 5m, 10m, 15m, then every 15m up to 1h limit.
BACKOFF_SCHEDULE_SECONDS: tuple[int, ...] = (30, 60, 120, 300, 600, 900)
# Short initial backoff for HTTP 429 "concurrent connections" limits: 15s, 30s, 60s, then normal schedule.
CONCURRENT_CONNECTIONS_BACKOFF_SCHEDULE_SECONDS: tuple[int, ...] = (15, 30, 60, 120, 300, 600, 900)

REASON_CONCURRENT_CONNECTIONS_429 = "http_429_concurrent_connections"

_CONCURRENT_CONNECTIONS_RE = re.compile(
    r"\bconcurrent\s+connections?\b",
    re.IGNORECASE,
)

_STATUS_CODE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r'"(?:code|status|status_code)"\s*:\s*(\d{3})\b', re.IGNORECASE),
    re.compile(r'\b(?:http|status(?:\s+code)?)\s*[:=]?\s*(\d{3})\b', re.IGNORECASE),
    re.compile(r'\berror\s*[:=]?\s*(\d{3})\b', re.IGNORECASE),
)

# Account-level blocks: stop retrying immediately, pause model sequences, alert "TOP-UP NEEDED".
ACCOUNT_BLOCK_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "spend_cap_or_usage_limit",
        re.compile(
            r"\b(?:spend(?:ing)?\s*(?:cap|limit)|usage\s*limit(?:\s*(?:reached|exceeded))?|"
            r"monthly\s*(?:usage|spend(?:ing)?|credit|quota)\s*(?:limit|cap|exhausted|exceeded)|"
            r"credit\s*limit\s*(?:reached|exceeded)|budget\s*(?:cap|limit|exceeded|exhausted)|"
            r"hard\s+limit\s+(?:reached|has\s+been\s+reached))\b",
            re.IGNORECASE,
        ),
    ),
    (
        "quota_exhausted",
        re.compile(
            r"\b(?:insufficient[_\s]+quota|exceeded\s+your\s+current\s+quota|"
            r"quota\s+(?:exhausted|exceeded)|monthly\s+quota|"
            r"daily\s+quota\s+(?:exhausted|exceeded)|"
            r"free\s+tier\s+quota\s+exceeded)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "insufficient_balance_or_credit",
        re.compile(
            r"\b(?:insufficient[_\s]+(?:balance|credits?|funds)|"
            r"credit\s+balance\s+is\s+too\s+low|out\s+of\s+credits?|"
            r"no\s+(?:remaining\s+)?credits?|payment\s+required|"
            r"add\s+(?:more\s+)?credits?|top\s*up\s+(?:your\s+)?(?:account|balance|credits?)|"
            r"prepaid\s+credit[s]?\s+exhausted)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "invalid_or_revoked_key",
        re.compile(
            r"\b(?:invalid[_\s]+api[_\s]*key|api[_\s]*key[_\s]+(?:not\s+valid|invalid|expired|revoked|disabled)|"
            r"api_key_invalid|invalid[_\s]+x-api-key|authentication[_\s]+(?:error|failed)|"
            r"key\s+(?:has\s+been\s+)?revoked|unauthori[sz]ed|invalid\s+credentials?)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "billing_or_account_disabled",
        re.compile(
            r"\b(?:billing[_\s]+(?:disabled|not\s+enabled|not\s+active|inactive|suspended|required)|"
            r"account\s+(?:suspended|disabled|deactivated|delinquent|locked|terminated)|"
            r"organi[sz]ation\s+(?:disabled|suspended))\b",
            re.IGNORECASE,
        ),
    ),
)

_FORBIDDEN_ACCOUNT_CONTEXT_RE = re.compile(
    r"\b(?:api[_\s]*key|auth|permission|billing|account|credit|suspended|disabled|revoked|quota|forbidden|spend)\b",
    re.IGNORECASE,
)

# Transient errors: retry same vendor with growing backoff up to 1-hour limit.
TRANSIENT_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "rate_limit_transient",
        re.compile(
            r"\b(?:rate[_\s]*limit(?:_error|_exceeded)?|too\s+many\s+requests|"
            r"requests?\s+per\s+minute|tokens?\s+per\s+minute|\brpm\b|\btpm\b|"
            r"throttl(?:ed|ing))\b",
            re.IGNORECASE,
        ),
    ),
    (
        "overload_or_server_error",
        re.compile(
            r"\b(?:overloaded(?:_error)?|high\s+demand|temporar(?:y|ily)\s+unavailable|"
            r"service\s+unavailable|bad\s+gateway|gateway\s+timeout|"
            r"internal\s+server\s+error|server\s+error|try\s+again\s+later|"
            r"capacity\s+(?:exhausted|temporarily)|resource[_\s]+exhausted)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "timeout_or_network_reset",
        re.compile(
            r"\b(?:timed?\s*out|timeout|connection\s+reset|econnreset|econnrefused|"
            r"broken\s+pipe|socket\s+hang\s+up|network\s+error|dns|eof\s+occurred|"
            r"zero-token\s+reply|no\s+session\s+line)\b",
            re.IGNORECASE,
        ),
    ),
)

_RETRY_AFTER_NUM_PATTERNS: tuple[tuple[re.Pattern[str], float], ...] = (
    (re.compile(r"retry[-_\s]*after\s*[:=]\s*(\d+(?:\.\d+)?)\s*(?:s|sec|seconds?)?\b", re.IGNORECASE), 1.0),
    (re.compile(r'"retry_after"\s*:\s*(\d+(?:\.\d+)?)', re.IGNORECASE), 1.0),
    (re.compile(r"\btry\s+again\s+in\s+(\d+(?:\.\d+)?)\s*(?:s|sec|seconds?)\b", re.IGNORECASE), 1.0),
    (re.compile(r"\btry\s+again\s+in\s+(\d+(?:\.\d+)?)\s*(?:m|min|minutes?)\b", re.IGNORECASE), 60.0),
    (re.compile(r"\bretry\s+in\s+(\d+(?:\.\d+)?)\s*(?:s|sec|seconds?)\b", re.IGNORECASE), 1.0),
    (re.compile(r"\bretry\s+in\s+(\d+(?:\.\d+)?)\s*(?:m|min|minutes?)\b", re.IGNORECASE), 60.0),
)

_RETRY_AFTER_DATE_RE = re.compile(
    r"retry[-_\s]*after\s*[:=]\s*([A-Z][a-z]{2},\s+\d{1,2}\s+[A-Z][a-z]{2}\s+\d{4}\s+\d{2}:\d{2}:\d{2}\s+GMT)",
    re.IGNORECASE,
)


def extract_http_status_code(error_text: str) -> int | None:
    """Extract an HTTP status code from a provider error string if present."""
    for pat in _STATUS_CODE_PATTERNS:
        m = pat.search(error_text or "")
        if m:
            code = int(m.group(1))
            if 400 <= code <= 599:
                return code
    return None


def parse_retry_after_seconds(error_text: str, *, now_epoch: float | None = None) -> float | None:
    """Parse a Retry-After delay in seconds from error text (numeric or HTTP-date)."""
    text = error_text or ""
    for pat, mult in _RETRY_AFTER_NUM_PATTERNS:
        m = pat.search(text)
        if m:
            val = float(m.group(1)) * mult
            if val >= 0:
                return val
    m_date = _RETRY_AFTER_DATE_RE.search(text)
    if m_date:
        try:
            dt = email.utils.parsedate_to_datetime(m_date.group(1))
            ref = time.time() if now_epoch is None else float(now_epoch)
            delta = dt.timestamp() - ref
            if delta >= 0:
                return delta
        except (TypeError, ValueError):
            pass
    return None


def classify_provider_error(
    error_text: str,
    *,
    status_code: int | None = None,
    now_epoch: float | None = None,
) -> dict[str, Any]:
    """Classify a provider error into `account_block` vs `transient` (unknown -> `transient`)."""
    text = error_text or ""
    code = status_code if status_code is not None else extract_http_status_code(text)
    retry_after = parse_retry_after_seconds(text, now_epoch=now_epoch)

    if code in (401, 402):
        reason = "http_401_unauthorized" if code == 401 else "http_402_payment_required"
        return {
            "kind": ERROR_CLASS_ACCOUNT_BLOCK,
            "status_code": code,
            "reason": reason,
            "retry_after_seconds": retry_after,
        }

    for reason, pat in ACCOUNT_BLOCK_PATTERNS:
        if pat.search(text):
            return {
                "kind": ERROR_CLASS_ACCOUNT_BLOCK,
                "status_code": code,
                "reason": reason,
                "retry_after_seconds": retry_after,
            }

    if code == 403 and _FORBIDDEN_ACCOUNT_CONTEXT_RE.search(text):
        return {
            "kind": ERROR_CLASS_ACCOUNT_BLOCK,
            "status_code": code,
            "reason": "http_403_account_or_key_forbidden",
            "retry_after_seconds": retry_after,
        }

    if code in (408, 429, 500, 502, 503, 504, 529):
        reason = (
            REASON_CONCURRENT_CONNECTIONS_429
            if code == 429 and _CONCURRENT_CONNECTIONS_RE.search(text)
            else f"http_{code}_transient"
        )
        return {
            "kind": ERROR_CLASS_TRANSIENT,
            "status_code": code,
            "reason": reason,
            "retry_after_seconds": retry_after,
        }

    if _CONCURRENT_CONNECTIONS_RE.search(text):
        return {
            "kind": ERROR_CLASS_TRANSIENT,
            "status_code": code,
            "reason": REASON_CONCURRENT_CONNECTIONS_429,
            "retry_after_seconds": retry_after,
        }

    for reason, pat in TRANSIENT_PATTERNS:
        if pat.search(text):
            return {
                "kind": ERROR_CLASS_TRANSIENT,
                "status_code": code,
                "reason": reason,
                "retry_after_seconds": retry_after,
            }

    return {
        "kind": ERROR_CLASS_TRANSIENT,
        "status_code": code,
        "reason": REASON_UNKNOWN_TRANSIENT,
        "retry_after_seconds": retry_after,
    }


def compute_backoff_seconds(
    failed_attempts: int,
    *,
    retry_after_seconds: float | None = None,
    remaining_seconds: float | None = None,
    schedule: tuple[int, ...] | None = None,
    error_reason: str | None = None,
) -> float | None:
    """Return pause seconds before the next retry, or None when the stuck window is exhausted."""
    active_schedule = (
        schedule
        if schedule is not None
        else (
            CONCURRENT_CONNECTIONS_BACKOFF_SCHEDULE_SECONDS
            if error_reason == REASON_CONCURRENT_CONNECTIONS_429
            else BACKOFF_SCHEDULE_SECONDS
        )
    )
    idx = max(0, int(failed_attempts) - 1)
    base_delay = float(active_schedule[min(idx, len(active_schedule) - 1)])
    delay = max(base_delay, float(retry_after_seconds or 0.0))
    if remaining_seconds is not None:
        rem = float(remaining_seconds)
        if rem < 1.0:
            return None
        if delay >= rem:
            return None
    return delay

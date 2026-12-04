# minimal HTTP POST helper (stdlib only, no extra dependency)
# tests replace post() so no real network request is made
import base64
import json
import urllib.error
import urllib.parse
import urllib.request

from app.notifications.config import http_timeout_seconds


class ProviderError(Exception):
    """A provider rejected the request or could not be reached."""


def post(url: str, *, json_body=None, form_body=None, headers=None, basic_auth=None):
    headers = dict(headers or {})
    headers.setdefault("Accept", "application/json")
    headers.setdefault("User-Agent", "ReachMe-notifications/1.0")

    if json_body is not None:
        data = json.dumps(json_body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    else:
        data = urllib.parse.urlencode(form_body or {}).encode("utf-8")
        headers["Content-Type"] = "application/x-www-form-urlencoded"

    if basic_auth is not None:
        token = base64.b64encode(f"{basic_auth[0]}:{basic_auth[1]}".encode()).decode()
        headers["Authorization"] = f"Basic {token}"

    request = urllib.request.Request(url, data=data, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(request, timeout=http_timeout_seconds()) as response:
            raw = response.read().decode("utf-8") or "{}"
            return response.status, json.loads(raw)
    except urllib.error.HTTPError as error:
        # keep the provider's explanation but never echo request headers (keys)
        body = error.read().decode("utf-8", errors="replace")[:300]
        raise ProviderError(f"HTTP {error.code}: {body}") from None
    except (urllib.error.URLError, TimeoutError, ValueError) as error:
        raise ProviderError(f"Request failed: {error}") from None

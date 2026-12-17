"""Tiny stdlib client for the AB Jarvis hub agent API.

The voice ears pair with the hub like any other device (PIN once,
token after that) and send allowlisted commands to target "main-pc".
No third-party packages, no audio ever sent: only the parsed command.
"""

import json
import urllib.error
import urllib.request


class HubError(Exception):
    pass


def _request(hub_url, path, body=None, token=None, timeout=10):
    url = hub_url.rstrip("/") + path
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, method="POST" if data else "GET")
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return json.loads(res.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        detail = ""
        try:
            detail = json.loads(err.read().decode("utf-8")).get("error", "")
        except Exception:
            pass
        raise HubError("Hub said %s: %s" % (err.code, detail or err.reason))
    except urllib.error.URLError as err:
        raise HubError(
            "Cannot reach the hub at %s (%s). Is the hub window open on "
            "the main PC?" % (hub_url, err.reason))


def pair(hub_url, pin, device_name="Jarvis voice ears"):
    """Pair with the 6-digit PIN from the hub window. Returns token info."""
    result = _request(hub_url, "/api/pair", {
        "pin": str(pin).strip(),
        "deviceName": device_name,
        "platform": "voice-ears",
    })
    if not result.get("token"):
        raise HubError("Pairing reply had no token. Try again.")
    return result


def heartbeat(hub_url, token, device_name="Jarvis voice ears"):
    return _request(hub_url, "/api/heartbeat", {
        "deviceName": device_name,
        "platform": "voice-ears",
    }, token=token)


def send_command(hub_url, token, parsed, target="main-pc"):
    """Send one parsed allowlisted command. Returns the command record."""
    result = _request(hub_url, "/api/commands", {
        "targetDeviceId": target,
        "type": parsed["type"],
        "payload": parsed["payload"],
    }, token=token)
    return result.get("command") or {}


def result_sentence(command):
    """One short spoken sentence describing what the hub did."""
    if not command:
        return "Sent."
    status = command.get("status", "")
    result = command.get("result") or {}
    if status == "failed":
        return "That failed. " + str(result.get("error", ""))[:160]
    if command.get("type") == "system_status" and result.get("platform"):
        hours = round((result.get("uptimeSeconds") or 0) / 3600)
        return ("Main PC is up %d hours, %s megabytes of memory free."
                % (hours, result.get("freeMemoryMb", "?")))
    if status == "done":
        return "Done."
    if status in ("queued", "delivered"):
        return "Queued. It will run when that device wakes."
    return "Sent. Status: " + status + "."

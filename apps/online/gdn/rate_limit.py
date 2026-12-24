"""Limitation en mémoire des tentatives d'authentification échouées."""
from __future__ import annotations

import math
import threading
import time
from collections import deque


class AuthRateLimiter:
    """Fenêtre glissante par clé (adresse IP) et par processus.

    En déploiement multi-workers, chaque processus possède son propre compteur :
    compléter par une limitation au niveau du reverse proxy si nécessaire.
    """

    def __init__(self, clock=time.monotonic):
        self._clock = clock
        self._lock = threading.Lock()
        self._failures: dict[str, deque[float]] = {}

    def _prune(self, key: str, now: float, window_seconds: int) -> deque[float]:
        cutoff = now - window_seconds
        entries = self._failures.get(key)
        if entries is None:
            return deque()
        while entries and entries[0] <= cutoff:
            entries.popleft()
        if not entries:
            self._failures.pop(key, None)
            return deque()
        return entries

    def retry_after(self, key: str, max_attempts: int, window_seconds: int) -> int:
        """Retourne 0 si la clé n'est pas bloquée, sinon le délai en secondes."""
        if max_attempts <= 0:
            return 0
        with self._lock:
            now = self._clock()
            entries = self._prune(key, now, window_seconds)
            if len(entries) < max_attempts:
                return 0
            remaining = window_seconds - (now - entries[0])
            return max(1, math.ceil(remaining))

    def record_failure(self, key: str, window_seconds: int) -> None:
        with self._lock:
            now = self._clock()
            entries = self._prune(key, now, window_seconds)
            entries.append(now)
            self._failures[key] = entries
            if len(self._failures) > 1000:
                cutoff = now - window_seconds
                for stale_key in list(self._failures):
                    entries = self._failures[stale_key]
                    if not entries or entries[-1] <= cutoff:
                        self._failures.pop(stale_key, None)

    def reset(self, key: str | None = None) -> None:
        with self._lock:
            if key is None:
                self._failures.clear()
            else:
                self._failures.pop(key, None)

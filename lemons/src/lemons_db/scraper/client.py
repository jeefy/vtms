from __future__ import annotations

import asyncio
import logging

import httpx

logger = logging.getLogger(__name__)

_USER_AGENT = "LemonsDB/0.1 (+https://github.com/jeefy/vtms)"
_TIMEOUT = 30.0
_RATE_DELAY = 1.5
_MAX_RETRIES = 3


class LemonsClient:
    def __init__(self) -> None:
        self._client = httpx.AsyncClient(
            headers={"User-Agent": _USER_AGENT},
            timeout=_TIMEOUT,
            follow_redirects=True,
        )
        self._last_request: float = 0.0

    async def _wait_rate_limit(self) -> None:
        now = asyncio.get_event_loop().time()
        elapsed = now - self._last_request
        if elapsed < _RATE_DELAY:
            await asyncio.sleep(_RATE_DELAY - elapsed)
        self._last_request = asyncio.get_event_loop().time()

    async def get(self, url: str) -> str:
        await self._wait_rate_limit()
        backoff = 1.0
        for attempt in range(_MAX_RETRIES + 1):
            try:
                response = await self._client.get(url)
                if response.status_code in (429, 500, 502, 503, 504) and attempt < _MAX_RETRIES:
                    logger.warning(
                        "HTTP %s for %s, retrying in %.1fs",
                        response.status_code,
                        url,
                        backoff,
                    )
                    await asyncio.sleep(backoff)
                    backoff *= 2
                    continue
                response.raise_for_status()
                return response.text
            except httpx.HTTPStatusError:
                if attempt >= _MAX_RETRIES:
                    raise
                await asyncio.sleep(backoff)
                backoff *= 2
        msg = f"Failed to fetch {url} after {_MAX_RETRIES} retries"
        raise RuntimeError(msg)

    async def get_bytes(self, url: str) -> bytes:
        await self._wait_rate_limit()
        backoff = 1.0
        for attempt in range(_MAX_RETRIES + 1):
            try:
                response = await self._client.get(url)
                if response.status_code in (429, 500, 502, 503, 504) and attempt < _MAX_RETRIES:
                    logger.warning(
                        "HTTP %s for %s, retrying in %.1fs",
                        response.status_code,
                        url,
                        backoff,
                    )
                    await asyncio.sleep(backoff)
                    backoff *= 2
                    continue
                response.raise_for_status()
                return response.content
            except httpx.HTTPStatusError:
                if attempt >= _MAX_RETRIES:
                    raise
                await asyncio.sleep(backoff)
                backoff *= 2
        msg = f"Failed to fetch {url} after {_MAX_RETRIES} retries"
        raise RuntimeError(msg)

    async def aclose(self) -> None:
        await self._client.aclose()

    async def __aenter__(self) -> LemonsClient:
        return self

    async def __aexit__(self, *_: object) -> None:
        await self.aclose()

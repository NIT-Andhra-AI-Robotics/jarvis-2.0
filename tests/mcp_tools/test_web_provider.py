import gzip
import json
import unittest

from aiohttp import web

from tests.test_utils import LoopbackServer, ensure_mcp_path

ensure_mcp_path()
from tools.web_fetch import FetchError  # noqa: E402
from tools.web_provider import Hit, search_hits  # noqa: E402


class TestWebProvider(unittest.IsolatedAsyncioTestCase):
    async def test_demo_provider_ranks_by_tag_overlap_and_enforces_limit(self):
        hits = await search_hits("demo", "", "esp32 gpio datasheet", 1)
        self.assertEqual(len(hits), 1)
        self.assertEqual(hits[0].title, "ESP32 Series Datasheet")
        self.assertTrue(hits[0].url.endswith("esp32_datasheet_en.pdf"))

        all_coding_hits = await search_hits("demo", "", "python coding", 5)
        self.assertEqual(len(all_coding_hits), 3)
        self.assertEqual(
            [hit.title for hit in all_coding_hits],
            ["Python asyncio", "Python json", "MDN Fetch API"],
        )

        limited_hits = await search_hits("demo", "", "python coding", 2)
        self.assertEqual({hit.title for hit in limited_hits}, {"Python asyncio", "Python json"})

        self.assertEqual(await search_hits("demo", "", "unrelated-topic-xyz", 5), [])

    async def test_unconfigured_or_invalid_provider_url_raises_fetch_error(self):
        with self.assertRaisesRegex(FetchError, "provider_not_configured"):
            await search_hits("unknown", "http://127.0.0.1:8080", "query", 3)

        with self.assertRaisesRegex(FetchError, "provider_not_configured"):
            await search_hits("searxng", "", "query", 3)

        for bad_url in ("ftp://searx.local", "http://user@127.0.0.1:8080", "not-a-url"):
            with self.subTest(url=bad_url):
                with self.assertRaisesRegex(FetchError, "invalid_provider_url"):
                    await search_hits("searxng", bad_url, "query", 3)

    async def test_searxng_parses_gzip_json_deduplicates_urls_and_respects_limit(self):
        payload = {
            "results": [
                {"url": "   ", "title": "Blank URL"},
                {"url": 123, "title": "Non-string URL"},
                {
                    "url": " https://docs.example/a ",
                    "title": "First A",
                    "content": "First snippet",
                },
                {
                    "url": "https://docs.example/a",
                    "title": "Duplicate A",
                    "content": "Duplicate snippet",
                },
                {
                    "url": "https://docs.example/b",
                    "title": None,
                    "content": 42,
                },
                {
                    "url": "https://docs.example/c",
                    "title": "Third C",
                    "content": "Third snippet",
                },
            ]
        }

        async def handle_search(request):
            return web.Response(
                body=gzip.compress(json.dumps(payload).encode("utf-8")),
                content_type="application/json",
                headers={"Content-Encoding": "gzip"},
            )

        server = await self.enterAsyncContext(LoopbackServer({"/search": handle_search}))

        hits = await search_hits("searxng", f"{server.base_url}/", "esp32", 2)

        self.assertEqual(
            hits,
            [
                Hit("First A", "https://docs.example/a", "First snippet"),
                Hit("", "https://docs.example/b", ""),
            ],
        )
        self.assertEqual(len(server.requests), 1)
        recorded = server.requests[0]
        self.assertEqual(recorded.query, {"q": "esp32", "format": "json"})
        self.assertEqual(recorded.headers.get("Accept-Encoding"), "gzip, deflate, identity")

    async def test_searxng_maps_http_json_and_schema_errors(self):
        mode = {"kind": "status"}

        async def handle_search(request):
            if mode["kind"] == "status":
                return web.Response(status=503, text="busy")
            if mode["kind"] == "bad_json":
                return web.Response(text="{not-json", content_type="application/json")
            return web.json_response({"results": "not-a-list"})

        server = await self.enterAsyncContext(LoopbackServer({"/search": handle_search}))

        with self.assertRaisesRegex(FetchError, "provider_http_503"):
            await search_hits("searxng", server.base_url, "q", 2)

        mode["kind"] = "bad_json"
        with self.assertRaisesRegex(FetchError, "provider_unavailable"):
            await search_hits("searxng", server.base_url, "q", 2)

        mode["kind"] = "bad_schema"
        with self.assertRaisesRegex(FetchError, "invalid_provider_response"):
            await search_hits("searxng", server.base_url, "q", 2)

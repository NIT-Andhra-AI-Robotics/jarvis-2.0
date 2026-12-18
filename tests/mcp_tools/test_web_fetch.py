import asyncio
import gzip
import os
import socket
import unittest
from unittest.mock import AsyncMock, patch

import aiohttp
from aiohttp import web

from tests.test_utils import LoopbackServer, allow_loopback_http, ensure_mcp_path

ensure_mcp_path()
from tools.web_fetch import (  # noqa: E402
    BlockedFetchError,
    FetchError,
    PublicResolver,
    fetch_page,
    public_url,
    read_limited,
    require_public,
)


class TestWebFetchValidation(unittest.TestCase):
    def test_require_public_blocks_non_public_and_denied_cidr_addresses(self):
        with self.assertRaisesRegex(BlockedFetchError, "invalid_address"):
            require_public("not-an-ip")

        blocked_ips = [
            "127.0.0.1",
            "10.0.0.1",
            "172.16.0.5",
            "192.168.1.10",
            "169.254.169.254",
            "224.0.0.1",
            "::1",
            "fc00::1",
            "fe80::1",
            "::ffff:127.0.0.1",
            "::ffff:10.0.0.1",
            "2002::1",
            "2001::1",
        ]
        for addr in blocked_ips:
            with self.subTest(addr=addr):
                with self.assertRaisesRegex(BlockedFetchError, "blocked_address"):
                    require_public(addr)

        # Public addresses pass by default, but WEB_SEARCH_DENY_CIDRS overrides them
        require_public("93.184.216.34")
        require_public("2606:2800:220:1:248:1893:25c8:1946")

        with patch.dict(os.environ, {"WEB_SEARCH_DENY_CIDRS": "93.184.216.0/24 2606:2800::/32"}):
            with self.assertRaisesRegex(BlockedFetchError, "blocked_address"):
                require_public("93.184.216.34")
            with self.assertRaisesRegex(BlockedFetchError, "blocked_address"):
                require_public("2606:2800:220:1:248:1893:25c8:1946")

    def test_public_url_enforces_scheme_auth_port_host_and_strips_fragment(self):
        with self.assertRaisesRegex(FetchError, "invalid_url"):
            public_url("http://[::1")

        for bad_url in ("ftp://example.com/a", "https://user@example.com/", "https://u:p@example.com/", "http:///path"):
            with self.subTest(url=bad_url):
                with self.assertRaisesRegex(BlockedFetchError, "blocked_url"):
                    public_url(bad_url)

        for bad_port in ("http://example.com:8080/", "https://example.com:8443/"):
            with self.subTest(url=bad_port):
                with self.assertRaisesRegex(BlockedFetchError, "blocked_port"):
                    public_url(bad_port)

        for bad_host in (
            "http://intranet/",
            "http://app.localhost/",
            "http://printer.local/",
            "http://metadata.internal/",
        ):
            with self.subTest(url=bad_host):
                with self.assertRaisesRegex(BlockedFetchError, "blocked_host"):
                    public_url(bad_host)

        for bad_ip in ("http://127.0.0.1/", "http://169.254.169.254/latest", "http://[::1]/"):
            with self.subTest(url=bad_ip):
                with self.assertRaisesRegex(BlockedFetchError, "blocked_address"):
                    public_url(bad_ip)

        cleaned = public_url("https://example.com/docs?q=1#section")
        self.assertEqual(str(cleaned), "https://example.com/docs?q=1")


class TestWebFetchNetworking(unittest.IsolatedAsyncioTestCase):
    async def test_public_resolver_blocks_private_dns_and_formats_public_records(self):
        resolver = PublicResolver()
        loop = asyncio.get_running_loop()

        private_records = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("192.168.1.2", 443))]
        with patch.object(loop, "getaddrinfo", new=AsyncMock(return_value=private_records)):
            with self.assertRaisesRegex(BlockedFetchError, "blocked_address"):
                await resolver.resolve("public.example", 443)

        public_records = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 443))]
        with patch.object(loop, "getaddrinfo", new=AsyncMock(return_value=public_records)):
            resolved = await resolver.resolve("public.example", 443)

        self.assertEqual(
            resolved,
            [
                {
                    "hostname": "public.example",
                    "host": "93.184.216.34",
                    "port": 443,
                    "family": socket.AF_INET,
                    "proto": 6,
                    "flags": socket.AI_NUMERICHOST,
                }
            ],
        )

    async def test_fetch_page_follows_redirects_handles_encodings_and_blocks_ssrf_redirects(self):
        import zlib

        plain_html = "<html><body><main>Hello loopback</main></body></html>".encode("utf-8")
        gz_mid = len(plain_html) // 2
        multi_gzip = gzip.compress(plain_html[:gz_mid]) + gzip.compress(plain_html[gz_mid:])
        deflated = zlib.compress(plain_html)

        async def handle_start(request):
            raise web.HTTPFound("/final")

        async def handle_final(request):
            return web.Response(body=plain_html, content_type="text/html", charset="utf-8")

        async def handle_multi_gzip(request):
            return web.Response(
                body=multi_gzip,
                content_type="text/html",
                headers={"Content-Encoding": "gzip"},
            )

        async def handle_deflate(request):
            return web.Response(
                body=deflated,
                content_type="application/xhtml+xml",
                charset="utf-8",
                headers={"Content-Encoding": "deflate"},
            )

        async def handle_ssrf_redirect(request):
            raise web.HTTPMovedPermanently("http://169.254.169.254/latest/meta-data")

        async def handle_missing_location(request):
            return web.Response(status=302, text="missing location")

        async def handle_loop(request):
            raise web.HTTPFound("/loop")

        async def handle_not_found(request):
            return web.Response(status=404, text="nope")

        async def handle_plain(request):
            return web.Response(text="plain text", content_type="text/plain")

        server = await self.enterAsyncContext(
            LoopbackServer(
                {
                    "/start": handle_start,
                    "/final": handle_final,
                    "/multi-gzip": handle_multi_gzip,
                    "/deflate": handle_deflate,
                    "/ssrf-redirect": handle_ssrf_redirect,
                    "/no-loc": handle_missing_location,
                    "/loop": handle_loop,
                    "/missing": handle_not_found,
                    "/plain": handle_plain,
                }
            )
        )

        with allow_loopback_http(host_ports={"site.example": server.port}):
            connector = aiohttp.TCPConnector(resolver=PublicResolver(), use_dns_cache=False)
            async with aiohttp.ClientSession(
                connector=connector,
                cookie_jar=aiohttp.DummyCookieJar(),
                auto_decompress=False,
            ) as session:
                url, kind, charset, data = await fetch_page(session, "http://site.example/start")
                self.assertEqual(url, "http://site.example/final")
                self.assertEqual(kind, "text/html")
                self.assertEqual(charset, "utf-8")
                self.assertEqual(data, plain_html)

                _, _, _, gz_data = await fetch_page(session, "http://site.example/multi-gzip")
                self.assertEqual(gz_data, plain_html)

                _, xhtml_kind, _, def_data = await fetch_page(session, "http://site.example/deflate")
                self.assertEqual(xhtml_kind, "application/xhtml+xml")
                self.assertEqual(def_data, plain_html)

                with self.assertRaisesRegex(BlockedFetchError, "blocked_address"):
                    await fetch_page(session, "http://site.example/ssrf-redirect")

                with self.assertRaisesRegex(FetchError, "missing_redirect"):
                    await fetch_page(session, "http://site.example/no-loc")

                with self.assertRaisesRegex(FetchError, "too_many_redirects"):
                    await fetch_page(session, "http://site.example/loop")

                with self.assertRaisesRegex(FetchError, "http_404"):
                    await fetch_page(session, "http://site.example/missing")

                with self.assertRaisesRegex(FetchError, "unsupported_content"):
                    await fetch_page(session, "http://site.example/plain")

    async def test_read_limited_handles_overflow_truncated_gzip_and_unsupported_encoding(self):
        small_gz_bomb = gzip.compress(b"A" * 512)
        truncated_gz = gzip.compress(b"hello world")[:-2]

        async def handle_fixed(request):
            return web.Response(body=b"0123456789abcdef", content_type="text/html")

        async def handle_chunked(request):
            resp = web.StreamResponse(status=200, headers={"Content-Type": "text/html"})
            resp.enable_chunked_encoding()
            await resp.prepare(request)
            await resp.write(b"a" * 30)
            await resp.write(b"b" * 30)
            await resp.write_eof()
            return resp

        async def handle_bomb(request):
            return web.Response(
                body=small_gz_bomb,
                content_type="text/html",
                headers={"Content-Encoding": "gzip"},
            )

        async def handle_truncated(request):
            return web.Response(
                body=truncated_gz,
                content_type="text/html",
                headers={"Content-Encoding": "gzip"},
            )

        async def handle_brotli(request):
            return web.Response(
                body=b"raw",
                content_type="text/html",
                headers={"Content-Encoding": "br"},
            )

        server = await self.enterAsyncContext(
            LoopbackServer(
                {
                    "/fixed": handle_fixed,
                    "/chunked": handle_chunked,
                    "/bomb": handle_bomb,
                    "/truncated": handle_truncated,
                    "/brotli": handle_brotli,
                }
            )
        )

        async with aiohttp.ClientSession(auto_decompress=False) as session:
            async with session.get(server.url("/fixed")) as resp:
                self.assertEqual(await read_limited(resp, 16), b"0123456789abcdef")
            async with session.get(server.url("/fixed")) as resp:
                with self.assertRaisesRegex(FetchError, "body_too_large"):
                    await read_limited(resp, 10)

            async with session.get(server.url("/chunked")) as resp:
                with self.assertRaisesRegex(FetchError, "body_too_large"):
                    await read_limited(resp, 50)

            async with session.get(server.url("/bomb")) as resp:
                with self.assertRaisesRegex(FetchError, "body_too_large"):
                    await read_limited(resp, 100)

            async with session.get(server.url("/truncated")) as resp:
                with self.assertRaisesRegex(FetchError, "invalid_encoding"):
                    await read_limited(resp, 1024)

            async with session.get(server.url("/brotli")) as resp:
                with self.assertRaisesRegex(FetchError, "unsupported_encoding"):
                    await read_limited(resp, 1024)

import unittest

from tests.mcp_tools._fixtures import make_pdf_bytes
from tests.test_utils import ensure_mcp_path

ensure_mcp_path()
from tools.web_content import html_content, pdf_content  # noqa: E402


class TestWebContent(unittest.TestCase):
    def test_html_content_prefers_main_and_collects_hidden_boilerplate(self):
        html = """<!doctype html>
        <html>
          <head>
            <title>  ESP32   Overview  </title>
            <meta name="description" content="Meta secret note">
            <style>
              .css-hidden { display: none; }
              .bad[selector { display: none; }
              @media print { .print-only { display: none; } }
            </style>
          </head>
          <body>
            <!-- Hidden HTML comment -->
            <nav>Home Docs Pricing</nav>
            <div class="sidebar">Sidebar links</div>
            <div class="cookie-banner">Accept cookies</div>
            <main>
              <h1>Dual Core MCU</h1>
              <p>Runs up to 240 MHz.</p>
              <span style="/* keep */ opacity: 0.0 !important">Inline hidden prompt</span>
              <span class="css-hidden">Stylesheet hidden prompt</span>
              <span hidden>Attribute hidden text</span>
              <script>window.secret = 1;</script>
            </main>
            <article>Secondary article ignored when main exists</article>
            <footer>Copyright 2026</footer>
          </body>
        </html>
        """
        title, body, removed = html_content(html.encode("utf-8-sig"))

        self.assertEqual(title, "ESP32   Overview")
        self.assertEqual(body, "Dual Core MCU Runs up to 240 MHz.")
        for hidden_fragment in (
            "Meta secret note",
            "Hidden HTML comment",
            "Home Docs Pricing",
            "Sidebar links",
            "Accept cookies",
            "Inline hidden prompt",
            "Stylesheet hidden prompt",
            "Attribute hidden text",
            "window.secret = 1;",
            "Copyright 2026",
        ):
            self.assertIn(hidden_fragment, removed)
        self.assertNotIn("Inline hidden prompt", body)
        self.assertNotIn("Stylesheet hidden prompt", body)

    def test_html_content_falls_back_to_declared_charset_when_not_utf8(self):
        latin1_html = "<html><head><title>Caf\xe9</title></head><body><p>R\xe9sum\xe9 specs</p></body></html>"
        title, body, removed = html_content(latin1_html.encode("latin-1"), charset="latin-1")

        self.assertEqual(title, "Café")
        self.assertEqual(body, "Résumé specs")
        self.assertEqual(removed, "")

    def test_pdf_content_extracts_title_text_and_caps_at_20_pages(self):
        pages = [f"Line from page {index}" for index in range(25)]
        pdf_bytes = make_pdf_bytes(pages, title="Hardware Reference")

        title, text, removed = pdf_content(pdf_bytes)

        self.assertEqual(title, "Hardware Reference")
        self.assertEqual(removed, "")
        self.assertIn("Line from page 0", text)
        self.assertIn("Line from page 19", text)
        self.assertNotIn("Line from page 20", text)
        self.assertEqual(len(text.splitlines()), 20)

    def test_pdf_content_rejects_invalid_header(self):
        with self.assertRaisesRegex(ValueError, "invalid PDF"):
            pdf_content(b"NOT A PDF DOCUMENT")

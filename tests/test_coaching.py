"""Exercise provider contracts offline. No account secrets or remote calls."""

import json
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from aiohttp import web
from aiohttp.test_utils import TestServer

import coaching


class Providers(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        coaching._models.clear()
        self.body = {
            "provider": "Gemini",
            "key": "example-key",
            "note": "A steady ride before work",
        }

    def tearDown(self):
        coaching._models.clear()

    async def test_discovery_schema_pagination_and_cache(self):
        def entry(model, method="generateContent"):
            return {"name": "models/" + model, "supportedGenerationMethods": [method]}

        reply = {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {"thought": True, "text": "hidden"},
                            {"text": '{"minutes":45,'},
                            {"text": '"focus":"sweet","maxIf":0.9}'},
                        ]
                    }
                }
            ]
        }
        send = AsyncMock(
            side_effect=[
                {
                    "models": [
                        entry("gemini-2.5-flash"),
                        entry("gemini-4-flash-tts"),
                        entry("gemini-5-flash", "embedContent"),
                    ],
                    "nextPageToken": "A+B",
                },
                {"models": [entry("gemini-3.5-flash-lite"), entry("gemini-3.5-flash")]},
                reply,
                reply,
            ]
        )
        with patch("coaching.request", send):
            result = await coaching.coach(self.body)
            self.assertEqual(
                result,
                {
                    "model": "gemini-3.5-flash-lite",
                    "minutes": 45,
                    "focus": "sweet",
                    "maxIf": 0.9,
                },
            )
            await coaching.coach(self.body)
        self.assertEqual(send.await_count, 4)
        self.assertIn("pageToken=A%2BB", send.await_args_list[1].args[1])
        _, url, headers, payload = send.await_args.args
        self.assertNotIn(self.body["key"], url + json.dumps(payload))
        self.assertEqual(headers, {"x-goog-api-key": self.body["key"]})
        self.assertTrue(url.endswith("/gemini-3.5-flash-lite:generateContent"))
        self.assertEqual(
            payload["generationConfig"]["responseJsonSchema"], coaching.SCHEMA
        )
        self.assertEqual(
            payload["generationConfig"]["responseMimeType"], "application/json"
        )
        self.assertIn(self.body["note"], payload["contents"][0]["parts"][0]["text"])

    async def test_model_not_allowed_to_control_hardware(self):
        self.assertEqual(
            coaching.validate(
                '```json\n{"minutes":"45","zone":5,"tired":false,"watts":300,"action":"start"}\n```'
            ),
            {"minutes": 45, "zone": 5, "tired": False},
        )
        self.assertEqual(
            coaching.validate(
                '{"zone":30,"minutes":true,"focus":"sweet","maxIf":8,"tired":"false"}'
            ),
            {"focus": "sweet"},
        )
        # A health warning alone is an answer, and "none" is not.
        self.assertEqual(
            coaching.validate('{"health":"doctor"}'), {"health": "doctor"}
        )
        self.assertEqual(
            coaching.validate('{"health":"none","minutes":45}'), {"minutes": 45}
        )
        for bad in [
            "",
            "[]",
            '{"watts":230}',
            '{"minutes":0,"zone":true}',
            '{"maxTss":NaN}',
            "Sorry",
        ]:
            with self.assertRaises(ValueError):
                coaching.validate(bad)

    async def test_errors_are_actionable_and_do_not_echo_provider_content(self):
        for data, reason in [
            ({"candidates": []}, "didn’t answer"),
            ({"promptFeedback": {"blockReason": "secret text"}}, "blocked"),
            (TimeoutError(), "time"),
        ]:
            send = AsyncMock(side_effect=[data])
            with (
                patch("coaching.request", send),
                self.assertRaisesRegex(ValueError, reason) as error,
            ):
                await coaching.coach({**self.body, "model": "models/gemini-test"})
            self.assertNotIn("secret", str(error.exception))
            self.assertNotIn(self.body["key"], str(error.exception))
        with self.assertRaisesRegex(ValueError, "model ID"):
            await coaching.coach({**self.body, "model": "../foo?key=secret"})

    async def test_http_error_code_only(self):
        session = MagicMock()
        session.request.return_value.__aenter__.return_value.status = 429
        with self.assertRaisesRegex(ValueError, "Usage limit.*429"):
            await coaching.request(session, "https://test.invalid", {})
        self.assertEqual(session.request.call_args.kwargs["allow_redirects"], False)

    async def test_other_formats(self):
        for provider, response in [
            ("Ollama", {"message": {"content": '{"tired":true}'}}),
            ("OpenAI", {"choices": [{"message": {"content": '{"tired":true}'}}]}),
            ("Anthropic", {"content": [{"type": "text", "text": '{"tired":true}'}]}),
        ]:
            with patch("coaching.request", AsyncMock(return_value=response)) as call:
                self.assertTrue(
                    (
                        await coaching.coach(
                            {**self.body, "provider": provider, "model": "model"}
                        )
                    )["tired"]
                )
                if provider == "Ollama":
                    self.assertNotIn(self.body["key"], str(call.await_args))
                    self.assertIn("127.0.0.1", call.await_args.args[1])

    async def test_loopback_compatible_request(self):
        app = web.Application()
        calls = []

        async def answer(req):
            calls.append((req.headers.get("Authorization"), await req.json()))
            return web.json_response(
                {"choices": [{"message": {"content": '{"focus":"over","minutes":60}'}}]}
            )

        app.router.add_post("/v1/chat/completions", answer)
        async with TestServer(app) as server:
            result = await coaching.coach(
                {
                    "provider": "Compatible",
                    "note": "Over-unders in an hour",
                    "model": "local",
                    "endpoint": str(server.make_url("/v1/")),
                }
            )
        self.assertEqual(result, {"model": "local", "focus": "over", "minutes": 60})
        self.assertEqual(len(calls), 1)
        self.assertIsNone(calls[0][0])
        self.assertIn("Over-unders in an hour", calls[0][1]["messages"][0]["content"])
        for url in [
            "http://example.com",
            "https://user:pass@example.com",
            "https://example.com?token=1",
            "http://localhost.attacker/",
        ]:
            with self.assertRaises(ValueError):
                coaching.compatible_endpoint(url)

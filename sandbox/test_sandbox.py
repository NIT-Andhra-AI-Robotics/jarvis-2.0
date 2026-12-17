"""Tests for sandbox timeout and memory limits, nsjail command generation, and local fallback."""

from __future__ import annotations

import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from sandbox.limits import resolve_limits  # noqa: E402
from sandbox.runner import (  # noqa: E402
    _BWRAP_WORKDIR,
    _ProcessOutcome,
    _build_bwrap_cmd,
    _build_nsjail_cmd,
    _outcome_to_result,
    detect_backend,
    run_code,
    run_file,
)


class LimitsValidationTests(unittest.TestCase):
    def test_default_limits(self):
        limits = resolve_limits()
        self.assertEqual(limits.timeout_seconds, 5)
        self.assertEqual(limits.cpu_seconds, 5)
        self.assertEqual(limits.memory_mb, 128)

    def test_custom_cpu_limit(self):
        limits = resolve_limits(timeout_seconds=10, cpu_seconds=3, memory_mb=256)
        self.assertEqual(limits.timeout_seconds, 10)
        self.assertEqual(limits.cpu_seconds, 3)
        self.assertEqual(limits.memory_mb, 256)

    def test_rejects_out_of_bounds(self):
        for bad_timeout in (0, -5, 31, True, "5"):
            with self.assertRaises(ValueError):
                resolve_limits(timeout_seconds=bad_timeout)  # type: ignore[arg-type]
            with self.assertRaises(ValueError):
                resolve_limits(cpu_seconds=bad_timeout)  # type: ignore[arg-type]
        for bad_mem in (0, 15, 1025, False, 128.5):
            with self.assertRaises(ValueError):
                resolve_limits(memory_mb=bad_mem)  # type: ignore[arg-type]


class NsjailCommandTests(unittest.TestCase):
    def test_nsjail_command_flags_and_cgroupv2(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            with patch("sandbox.runner._nsjail_bin", return_value="/usr/local/bin/nsjail"), patch.dict(
                os.environ,
                {"SANDBOX_USE_SUDO": "true", "SANDBOX_NSJAIL_CGROUPV2": "true"},
            ):
                cmd = _build_nsjail_cmd(
                    rootfs=Path("/opt/ai-sandbox/python-rootfs"),
                    timeout_seconds=7,
                    memory_mb=256,
                    log_path=tmp_path / "nsjail.log",
                    bind_ro=[(tmp_path / "main.py", "/work/main.py")],
                    bind_rw=[],
                    inner_cmd=["/usr/local/bin/python3", "/work/main.py"],
                )

        self.assertEqual(cmd[:3], ["sudo", "-n", "/usr/local/bin/nsjail"])
        self.assertIn("-Mo", cmd)
        self.assertIn("10001", cmd)
        self.assertIn("7", cmd)
        self.assertIn("256", cmd)
        self.assertIn("--rlimit_as", cmd)
        self.assertIn("--rlimit_cpu", cmd)
        self.assertIn("--use_cgroupv2", cmd)
        self.assertIn(str(256 * 1024 * 1024), cmd)
        self.assertEqual(cmd[-2:], ["/usr/local/bin/python3", "/work/main.py"])

    def test_nsjail_timeout_log_detection(self):
        limits = resolve_limits(timeout_seconds=2, memory_mb=128)
        outcome = _ProcessOutcome(
            stdout="",
            stderr="",
            exit_code=137,
            execution_time=2.01,
            memory_usage=4096,
            timed_out=False,
        )
        res = _outcome_to_result(
            outcome,
            limits,
            backend="nsjail",
            nsjail_log="[W] run time >= time limit (2 sec), killing PID 42",
        )
        self.assertTrue(res.timed_out)
        self.assertEqual(res.error, "timeout")

    def test_nsjail_backend_requires_binary_and_rootfs(self):
        with tempfile.TemporaryDirectory() as tmp:
            py_rootfs = Path(tmp) / "python-rootfs"
            py_rootfs.mkdir()
            with patch("sandbox.runner._nsjail_bin", return_value="/usr/bin/nsjail"), patch.dict(
                os.environ,
                {"SANDBOX_BACKEND": "nsjail", "SANDBOX_PYTHON_ROOTFS": str(py_rootfs)},
            ):
                self.assertEqual(detect_backend("python"), "nsjail")
                self.assertEqual(detect_backend("cpp"), "none")

    def test_bwrap_command_uses_writable_tmp_workdir_and_prlimit(self):
        with tempfile.TemporaryDirectory() as tmp:
            cmd = _build_bwrap_cmd(
                workdir=Path(tmp),
                inner_cmd=["/usr/bin/python3", f"{_BWRAP_WORKDIR}/main.py"],
                timeout_seconds=5,
                memory_mb=128,
            )
        self.assertIn("--tmpfs", cmd)
        self.assertIn("/tmp/work", cmd)
        self.assertIn("--unshare-net", cmd)
        self.assertEqual(cmd[-2:], ["/usr/bin/python3", "/tmp/work/main.py"])
        if any("prlimit" in part for part in cmd):
            self.assertIn(f"--as={128 * 1024 * 1024}", cmd)
            self.assertIn("--cpu=5:6", cmd)


class LocalSandboxExecutionTests(unittest.IsolatedAsyncioTestCase):
    async def test_python_success_metrics(self):
        res = await run_code("python", "print('hello sandbox')\nprint(6 * 7)", timeout_seconds=5, memory_mb=128)
        self.assertEqual(res.exit_code, 0)
        self.assertEqual(res.stdout.strip(), "hello sandbox\n42")
        self.assertEqual(res.stderr, "")
        self.assertFalse(res.timed_out)
        self.assertFalse(res.memory_exceeded)
        self.assertIsNone(res.error)
        self.assertGreaterEqual(res.execution_time, 0.0)
        self.assertGreater(res.memory_usage, 0)

    async def test_python_timeout_enforced(self):
        res = await run_code("python", "import time\ntime.sleep(10)", timeout_seconds=1, memory_mb=128)
        self.assertTrue(res.timed_out)
        self.assertEqual(res.error, "timeout")
        self.assertNotEqual(res.exit_code, 0)
        self.assertLess(res.execution_time, 3.0)

    async def test_python_memory_limit_enforced(self):
        res = await run_code("python", "data = bytearray(200 * 1024 * 1024)", timeout_seconds=5, memory_mb=64)
        self.assertTrue(res.memory_exceeded)
        self.assertEqual(res.error, "memory_limit_exceeded")
        self.assertNotEqual(res.exit_code, 0)

    async def test_output_truncation(self):
        res = await run_code("python", "print('A' * 100000)", timeout_seconds=5, memory_mb=128)
        self.assertEqual(res.exit_code, 0)
        self.assertIn("...[output truncated]", res.stdout)

    async def test_cpp_compile_run_and_limits(self):
        ok_code = (
            "#include <iostream>\n"
            "int main() { std::cout << \"cpp_ok:\" << (21 * 2) << std::endl; return 0; }\n"
        )
        ok = await run_code("cpp", ok_code, timeout_seconds=5, memory_mb=128)
        self.assertEqual(ok.exit_code, 0)
        self.assertEqual(ok.stdout.strip(), "cpp_ok:42")
        self.assertIsNone(ok.error)
        self.assertGreater(ok.memory_usage, 0)

        bad_compile = await run_code("cpp", "int main() { broken_syntax }", timeout_seconds=5, memory_mb=128)
        self.assertNotEqual(bad_compile.exit_code, 0)
        self.assertEqual(bad_compile.error, "compile_error")

        timeout_cpp = await run_code("cpp", "int main() { while (true) {} return 0; }", timeout_seconds=1, memory_mb=128)
        self.assertTrue(timeout_cpp.timed_out)
        self.assertEqual(timeout_cpp.error, "timeout")

        oom_cpp = await run_code(
            "cpp",
            "#include <vector>\nint main() { std::vector<char> v(200 * 1024 * 1024, 1); return 0; }\n",
            timeout_seconds=5,
            memory_mb=64,
        )
        self.assertTrue(oom_cpp.memory_exceeded)
        self.assertEqual(oom_cpp.error, "memory_limit_exceeded")

    async def test_c_execution(self):
        c_code = '#include <stdio.h>\nint main(void) { printf("c_ok\\n"); return 0; }\n'
        res = await run_code("c", c_code, timeout_seconds=5, memory_mb=128)
        self.assertEqual(res.exit_code, 0)
        self.assertEqual(res.stdout.strip(), "c_ok")

    async def test_run_file_example(self):
        res = await run_file(
            REPO_ROOT / "sandbox" / "examples" / "hello.py",
            timeout_seconds=5,
            cpu_seconds=3,
            memory_mb=128,
        )
        self.assertEqual(res.exit_code, 0)
        self.assertIn("Hello Raj", res.stdout)


if __name__ == "__main__":
    unittest.main()


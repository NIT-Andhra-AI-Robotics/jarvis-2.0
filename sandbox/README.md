# Sandbox (`nsjail` + `rootfs`)

A lightweight, Docker-free runtime sandbox on WSL2 Ubuntu powered by **`nsjail`** for executing untrusted Python and C/C++ code safely. Docker is used **only at build time** to assemble isolated root filesystems (`rootfs`), while execution runs purely through `nsjail` with Linux namespace isolation, a non-root user (`10001:10001`), read-only mounts, timeouts, and `cgroup v2` limits.

## Architecture Overview

- **Build Time (Docker):** Builds minimal environments and exports them into local `rootfs` directories (`/opt/ai-sandbox/python-rootfs` and `/opt/ai-sandbox/cpp-rootfs`). No Docker registry login is required when building from standard base images.
- **Run Time (`nsjail`):** Runs code directly against the exported `rootfs` folders without running a Docker container at execution time.
- **Planned Runner Layer (5 Metrics):** A wrapper/runner script will invoke `nsjail` and collect:
  1. `stdout`
  2. `stderr`
  3. `exit_code`
  4. `execution_time`
  5. `memory_usage`

## Project Structure

```text
sandbox/
├── build/
│   ├── Dockerfile          # Build-time image definition for Python rootfs
│   └── Dockerfile.cpp      # Build-time image definition for C/C++ (gcc, g++, binutils, libc6-dev)
├── examples/
│   └── hello.py            # Sample test script
└── README.md
```

## Build & Export `rootfs`

Run these commands from inside the `sandbox/` directory. The exported root filesystems are stored outside the repository under `/opt/ai-sandbox/` and are not committed to Git.

### 1. Python `rootfs`

```bash
docker build -f build/Dockerfile -t sandbox-python .
sudo mkdir -p /opt/ai-sandbox/python-rootfs
sudo rm -rf /opt/ai-sandbox/python-rootfs/*
docker create --name temp-py sandbox-python
docker export temp-py | sudo tar -xC /opt/ai-sandbox/python-rootfs
docker rm temp-py
```

### 2. C/C++ `rootfs`

```bash
docker build --no-cache -f build/Dockerfile.cpp -t sandbox-cpp:phase2 .
sudo mkdir -p /opt/ai-sandbox/cpp-rootfs
sudo rm -rf /opt/ai-sandbox/cpp-rootfs/*
docker create --name temp-cpp sandbox-cpp:phase2
docker export temp-cpp | sudo tar -xC /opt/ai-sandbox/cpp-rootfs
docker rm temp-cpp
sudo ln -sf x86_64-linux-gnu-ld.bfd /opt/ai-sandbox/cpp-rootfs/usr/bin/ld
```

## Verify Execution with `nsjail`

### 1. Python Test

```bash
cat << 'EOF' > /tmp/test_py.py
print("Python test inside nsjail works!")
EOF

sudo nsjail -Mo \
  -c /opt/ai-sandbox/python-rootfs \
  -R /tmp/test_py.py:/work/main.py \
  -D /work \
  -u 10001 -g 10001 \
  -t 5 \
  -- /usr/local/bin/python3 /work/main.py
```

### 2. C++ Compile & Run Test

```bash
cat << 'EOF' > /tmp/test_cpp.cpp
#include <iostream>
int main() {
    std::cout << "C++ test inside nsjail works!" << std::endl;
    return 0;
}
EOF

# Compile
sudo nsjail -Mo \
  -c /opt/ai-sandbox/cpp-rootfs \
  -R /tmp/test_cpp.cpp:/work/main.cpp \
  -B /tmp \
  -D /work \
  -E PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
  -u 10001 -g 10001 \
  -t 5 \
  -- /usr/bin/g++ -B/usr/bin /work/main.cpp -o /tmp/test_cpp_out

# Run
sudo nsjail -Mo \
  -c /opt/ai-sandbox/cpp-rootfs \
  -R /tmp/test_cpp_out:/work/app \
  -D /work \
  -E PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
  -u 10001 -g 10001 \
  -t 5 \
  -- /work/app
```

### 3. Cleanup

```bash
sudo rm -f /tmp/test_py.py /tmp/test_cpp.cpp /tmp/test_cpp_out
```
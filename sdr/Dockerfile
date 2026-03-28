# ── Stage 1: Build ─────────────────────────────────────
FROM python:3.13-slim-bookworm AS builder

# Build-time deps: compilers + dev headers for native Python extensions
RUN echo 'Acquire::Retries "3";' > /etc/apt/apt.conf.d/80-retries \
    && echo "deb https://nexus.grizzlygeek.net/repository/apt-debian-proxy/ bookworm main" > /etc/apt/sources.list.d/nexus.list \
    && echo "deb https://nexus.grizzlygeek.net/repository/apt-debian-security-proxy/ bookworm-security main" >> /etc/apt/sources.list.d/nexus.list \
    && echo "deb https://nexus.grizzlygeek.net/repository/apt-debian-proxy/ bookworm-updates main" >> /etc/apt/sources.list.d/nexus.list \
    && rm -f /etc/apt/sources.list.d/debian.sources \
    && apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    librtlsdr-dev \
    portaudio19-dev \
    libsndfile1-dev \
    && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv

WORKDIR /app

# Copy project metadata first (cache-friendly layer)
COPY pyproject.toml ./
COPY src/ ./src/

# Non-editable install into system site-packages for clean multi-stage copy
RUN uv pip install --system \
    --group transcribe \
    --group monitor \
    .

# ── Stage 2: Runtime ──────────────────────────────────
FROM python:3.13-slim-bookworm

# Runtime-only system libs (no compilers, no -dev headers)
RUN echo 'Acquire::Retries "3";' > /etc/apt/apt.conf.d/80-retries \
    && echo "deb https://nexus.grizzlygeek.net/repository/apt-debian-proxy/ bookworm main" > /etc/apt/sources.list.d/nexus.list \
    && echo "deb https://nexus.grizzlygeek.net/repository/apt-debian-security-proxy/ bookworm-security main" >> /etc/apt/sources.list.d/nexus.list \
    && echo "deb https://nexus.grizzlygeek.net/repository/apt-debian-proxy/ bookworm-updates main" >> /etc/apt/sources.list.d/nexus.list \
    && rm -f /etc/apt/sources.list.d/debian.sources \
    && apt-get update && apt-get install -y --no-install-recommends \
    librtlsdr0 \
    rtl-sdr \
    ffmpeg \
    libportaudio2 \
    libsndfile1 \
    && rm -rf /var/lib/apt/lists/*

# Blacklist kernel DVB driver so rtl-sdr can claim the USB device
RUN echo 'blacklist dvb_usb_rtl28xxu' > /etc/modprobe.d/blacklist-rtlsdr.conf

# Copy installed Python packages + console-script entry points from builder
COPY --from=builder /usr/local/lib/python3.13/site-packages /usr/local/lib/python3.13/site-packages
COPY --from=builder /usr/local/bin/vtms-sdr /usr/local/bin/vtms-sdr

WORKDIR /app

# Audio WebSocket port
EXPOSE 9003

# Default: show help. Override CMD at runtime.
ENTRYPOINT ["vtms-sdr"]
CMD ["--help"]

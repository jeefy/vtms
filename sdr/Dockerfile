# ── Stage 0: Build rtl-sdr-blog from source ────────────
#
# The upstream Debian librtlsdr0 has a PLL locking bug when called from
# Python/ctypes — the R820T tuner fails to lock and drifts ~600 kHz.
# The rtl-sdr-blog fork fixes PLL handling and adds rtlsdr_set_dithering
# which pyrtlsdr expects.  Building from source eliminates our ctypes
# CDLL shim and — critically — fixes signal reception.
#
# We apply a unified patch (patches/0001-vtms-osmocom-pll-batch-write.patch)
# that makes four changes to the blog fork v1.3.6 source:
#
#   1. Replace r82xx_set_pll() with osmocom's batch-write version
#      The blog fork writes PLL registers 0x10-0x16 individually
#      (7+ separate I2C-over-USB transactions).  On the Pi 3B+'s
#      shared USB 2.0 bus (SMSC LAN7515), individual writes have
#      too much timing variance and intermediate register states
#      leave the PLL in an undefined state.  Osmocom batches all
#      7 registers into a single r82xx_write() call.  This also
#      replaces the blog's iterative SDM calculation with osmocom's
#      cleaner fixed-point math, adds the mask_reg8 helper, restores
#      osmocom progressive VCO current (0x80/0xe0 initial, 0x60/0xe0
#      retry), and adds a 50 ms usleep for PLL settle time.
#
#   2. Fix init array reg 0x06: 0x30 → 0x32 (tuner_r82xx.c)
#      Restores bit 1 (LNA discharge current) to osmocom's value.
#
#   3. Add #include <unistd.h> (tuner_r82xx.c)
#      Required for usleep().
#
#   4. Disable auto direct-sampling for R820T (librtlsdr.c)
#      Prevents auto-DS from corrupting PLL during init sequence.
FROM python:3.13-slim-bookworm AS rtl-sdr-builder

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    cmake \
    pkg-config \
    libusb-1.0-0-dev \
    git \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY patches/0001-vtms-osmocom-pll-batch-write.patch /tmp/vtms.patch

ARG RTL_SDR_BLOG_TAG=v1.3.6
RUN git clone --depth 1 --branch "${RTL_SDR_BLOG_TAG}" \
        https://github.com/rtlsdrblog/rtl-sdr-blog.git /tmp/rtl-sdr-blog \
    && cd /tmp/rtl-sdr-blog \
    && git apply /tmp/vtms.patch \
    && mkdir -p build \
    && cd build \
    && cmake .. \
        -DCMAKE_INSTALL_PREFIX=/usr/local \
        -DCMAKE_BUILD_TYPE=Release \
        -DINSTALL_UDEV_RULES=OFF \
        -DDETACH_KERNEL_DRIVER=ON \
    && make -j"$(nproc)" \
    && make install \
    && ldconfig \
    && rm -rf /tmp/rtl-sdr-blog /tmp/vtms.patch

# ── Stage 1: Build ─────────────────────────────────────
FROM python:3.13-slim-bookworm AS builder

# Copy rtl-sdr-blog libs + headers from stage 0 (replaces librtlsdr-dev)
COPY --from=rtl-sdr-builder /usr/local/lib/librtlsdr* /usr/local/lib/
COPY --from=rtl-sdr-builder /usr/local/include/rtl-sdr*.h /usr/local/include/
COPY --from=rtl-sdr-builder /usr/local/lib/pkgconfig/librtlsdr.pc /usr/local/lib/pkgconfig/
RUN ldconfig

# Build-time deps: compilers + dev headers for native Python extensions
RUN echo 'Acquire::Retries "3";' > /etc/apt/apt.conf.d/80-retries \
    && echo "deb https://nexus.grizzlygeek.net/repository/apt-debian-proxy/ bookworm main" > /etc/apt/sources.list.d/nexus.list \
    && echo "deb https://nexus.grizzlygeek.net/repository/apt-debian-security-proxy/ bookworm-security main" >> /etc/apt/sources.list.d/nexus.list \
    && echo "deb https://nexus.grizzlygeek.net/repository/apt-debian-proxy/ bookworm-updates main" >> /etc/apt/sources.list.d/nexus.list \
    && rm -f /etc/apt/sources.list.d/debian.sources \
    && apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    libusb-1.0-0-dev \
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

# Copy rtl-sdr-blog shared lib + CLI tools from stage 0 (replaces librtlsdr0 + rtl-sdr)
COPY --from=rtl-sdr-builder /usr/local/lib/librtlsdr* /usr/local/lib/
COPY --from=rtl-sdr-builder /usr/local/bin/rtl_* /usr/local/bin/
RUN ldconfig

RUN echo 'Acquire::Retries "3";' > /etc/apt/apt.conf.d/80-retries \
    && echo "deb https://nexus.grizzlygeek.net/repository/apt-debian-proxy/ bookworm main" > /etc/apt/sources.list.d/nexus.list \
    && echo "deb https://nexus.grizzlygeek.net/repository/apt-debian-security-proxy/ bookworm-security main" >> /etc/apt/sources.list.d/nexus.list \
    && echo "deb https://nexus.grizzlygeek.net/repository/apt-debian-proxy/ bookworm-updates main" >> /etc/apt/sources.list.d/nexus.list \
    && rm -f /etc/apt/sources.list.d/debian.sources \
    && apt-get update && apt-get install -y --no-install-recommends \
    libusb-1.0-0 \
    ffmpeg \
    libportaudio2 \
    libsndfile1 \
    && rm -rf /var/lib/apt/lists/*

# Blacklist kernel DVB driver so rtl-sdr can claim the USB device
RUN mkdir -p /etc/modprobe.d && echo 'blacklist dvb_usb_rtl28xxu' > /etc/modprobe.d/blacklist-rtlsdr.conf

# Copy installed Python packages + console-script entry points from builder
COPY --from=builder /usr/local/lib/python3.13/site-packages /usr/local/lib/python3.13/site-packages
COPY --from=builder /usr/local/bin/vtms-sdr /usr/local/bin/vtms-sdr

WORKDIR /app

# Audio WebSocket port
EXPOSE 9003

# Default: show help. Override CMD at runtime.
ENTRYPOINT ["vtms-sdr"]
CMD ["--help"]

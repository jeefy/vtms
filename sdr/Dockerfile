# ── Stage 0: Build rtl-sdr-blog from source ────────────
#
# The upstream Debian librtlsdr0 has a PLL locking bug when called from
# Python/ctypes — the R820T tuner fails to lock and drifts ~600 kHz.
# The rtl-sdr-blog fork fixes PLL handling and adds rtlsdr_set_dithering
# which pyrtlsdr expects.  Building from source eliminates our ctypes
# CDLL shim and — critically — fixes signal reception.
#
# We apply four source patches before building:
#
#   1. PLL lock delay (tuner_r82xx.c)
#      The blog fork comments out usleep_range() in r82xx_set_pll().
#      Without a delay the code reads the PLL lock bit before the
#      synthesizer has settled, producing "[R82XX] PLL not locked!"
#      on slower USB buses (e.g. Raspberry Pi 3B+ whose USB 2.0 bus
#      is shared with Ethernet via the SMSC LAN7515).  We restore a
#      50 ms usleep() — generous enough for the Pi's slower USB.
#
#   2. VCO current revert (tuner_r82xx.c)
#      The blog fork writes 0x06 with mask 0xff to register 0x12,
#      clobbering ALL bits (including pw_sdm at bit 3).  Worse, the
#      retry path writes the same value again — so if PLL fails to
#      lock on the first try, the retry changes nothing.  We revert
#      to the osmocom progressive approach: 0x80/0xe0 initially
#      (VCO current = 100), increasing to 0x60/0xe0 on retry
#      (VCO current = 011).  Only bits 7:5 are touched.
#
#   3. Auto direct-sampling guard (librtlsdr.c)
#      rtlsdr_set_center_freq() automatically enables Q-branch direct
#      sampling for R820T tuners when freq < 24 MHz.  This can corrupt
#      the PLL during the pyrtlsdr init sequence (DEFAULT_FC = 80 MHz,
#      but the tuner calibration passes through lower frequencies).
#      We force the auto-DS result to 0 so direct sampling is never
#      engaged unless the application explicitly requests it.
#
#   4. unistd.h include (tuner_r82xx.c)
#      Required for usleep() — the blog fork's source doesn't include
#      it since the usleep_range call was commented out.
FROM python:3.13-slim-bookworm AS rtl-sdr-builder

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    cmake \
    pkg-config \
    libusb-1.0-0-dev \
    git \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

ARG RTL_SDR_BLOG_TAG=v1.3.6
RUN git clone --depth 1 --branch "${RTL_SDR_BLOG_TAG}" \
        https://github.com/rtlsdrblog/rtl-sdr-blog.git /tmp/rtl-sdr-blog \
    # ── Patch 1: Add <unistd.h> for usleep() ────────────────────────
    && sed -i '/#include <string.h>/a #include <unistd.h>' \
        /tmp/rtl-sdr-blog/src/tuner_r82xx.c \
    # ── Patch 2: Restore PLL lock delay (50 ms for Pi USB) ──────────
    && sed -i 's|//\t\tusleep_range(sleep_time, sleep_time + 1000);|\t\tusleep(50000);|' \
        /tmp/rtl-sdr-blog/src/tuner_r82xx.c \
    # ── Patch 3: Revert VCO current to osmocom progressive values ───
    # Initial VCO current: uncomment original 0x80/0xe0
    && sed -i 's|/\* rc = r82xx_write_reg_mask(priv, 0x12, 0x80, 0xe0); \*/|rc = r82xx_write_reg_mask(priv, 0x12, 0x80, 0xe0);|' \
        /tmp/rtl-sdr-blog/src/tuner_r82xx.c \
    # Retry VCO current: uncomment original 0x60/0xe0
    && sed -i 's|/\* rc = r82xx_write_reg_mask(priv, 0x12, 0x60, 0xe0); \*/|rc = r82xx_write_reg_mask(priv, 0x12, 0x60, 0xe0);|' \
        /tmp/rtl-sdr-blog/src/tuner_r82xx.c \
    # Comment out both blog VCO overrides (0x06 with 0xff mask)
    && sed -i 's|rc = r82xx_write_reg_mask(priv, 0x12, 0x06, 0xff);|/* rc = r82xx_write_reg_mask(priv, 0x12, 0x06, 0xff); */|' \
        /tmp/rtl-sdr-blog/src/tuner_r82xx.c \
    # ── Patch 4: Disable auto direct-sampling for R820T ─────────────
    && sed -i 's|dev->direct_sampling = (freq < 24000000 && dev->tuner_type == RTLSDR_TUNER_R820T) ? 2 : 0;|dev->direct_sampling = 0; /* VTMS: auto-DS disabled */|' \
        /tmp/rtl-sdr-blog/src/librtlsdr.c \
    && mkdir -p /tmp/rtl-sdr-blog/build \
    && cd /tmp/rtl-sdr-blog/build \
    && cmake .. \
        -DCMAKE_INSTALL_PREFIX=/usr/local \
        -DCMAKE_BUILD_TYPE=Release \
        -DINSTALL_UDEV_RULES=OFF \
        -DDETACH_KERNEL_DRIVER=ON \
    && make -j"$(nproc)" \
    && make install \
    && ldconfig \
    && rm -rf /tmp/rtl-sdr-blog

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

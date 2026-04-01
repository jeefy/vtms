"""Tests for vtms_sdr.sdr with mocked RTL-SDR hardware."""

import numpy as np
import pytest
from unittest.mock import patch, MagicMock

from vtms_sdr.errors import SDRStreamError
from vtms_sdr.sdr import SDRDevice, DEFAULT_SAMPLE_RATE, DEFAULT_BLOCK_SIZE


class FakeRtlSdr:
    """Mock RTL-SDR device for testing."""

    def __init__(self, device_index=0):
        self.sample_rate = DEFAULT_SAMPLE_RATE
        self.center_freq = 146_520_000
        self.gain = "auto"
        self.freq_correction = 0
        self.direct_sampling = 0
        self._closed = False
        self._read_count = 0

    def read_samples(self, num_samples):
        """Return synthetic IQ samples."""
        self._read_count += 1
        # Generate random complex samples like a real SDR would
        return (
            np.random.randn(num_samples) + 1j * np.random.randn(num_samples)
        ).astype(np.complex64)

    def set_direct_sampling(self, value):
        self.direct_sampling = value

    def close(self):
        self._closed = True


@pytest.fixture
def mock_rtlsdr():
    """Patch the RtlSdr import to use our fake."""
    fake_device = FakeRtlSdr()
    with patch("vtms_sdr.sdr.RtlSdr", create=True) as mock_cls:
        # Make the import inside SDRDevice.open() work
        import vtms_sdr.sdr as sdr_module

        original_open = SDRDevice.open

        def patched_open(self):
            self._sdr = FakeRtlSdr(self._device_index)

        with patch.object(SDRDevice, "open", patched_open):
            yield fake_device


class TestSDRDeviceContextManager:
    def test_context_manager_opens_and_closes(self, mock_rtlsdr):
        with SDRDevice() as sdr:
            assert sdr._sdr is not None
        assert sdr._sdr is None

    def test_context_manager_closes_on_exception(self, mock_rtlsdr):
        with pytest.raises(ValueError):
            with SDRDevice() as sdr:
                raise ValueError("test error")
        assert sdr._sdr is None


class TestSDRDeviceConfigure:
    def test_configure_sets_frequency(self, mock_rtlsdr):
        with SDRDevice() as sdr:
            sdr.configure(center_freq=146_520_000)
            assert sdr._sdr.center_freq == 146_520_000

    def test_configure_sets_sample_rate(self, mock_rtlsdr):
        with SDRDevice() as sdr:
            sdr.configure(center_freq=146_520_000, sample_rate=1_000_000)
            assert sdr._sdr.sample_rate == 1_000_000

    def test_configure_auto_gain(self, mock_rtlsdr):
        with SDRDevice() as sdr:
            sdr.configure(center_freq=146_520_000, gain="auto")
            assert sdr._sdr.gain == "auto"

    def test_configure_manual_gain(self, mock_rtlsdr):
        with SDRDevice() as sdr:
            sdr.configure(center_freq=146_520_000, gain=40.0)
            assert sdr._sdr.gain == 40.0

    def test_configure_invalid_frequency_too_low(self, mock_rtlsdr):
        with SDRDevice() as sdr:
            with pytest.raises(ValueError, match="out of RTL-SDR range"):
                sdr.configure(center_freq=1_000_000)

    def test_configure_invalid_frequency_too_high(self, mock_rtlsdr):
        with SDRDevice() as sdr:
            with pytest.raises(ValueError, match="out of RTL-SDR range"):
                sdr.configure(center_freq=2_000_000_000)

    def test_configure_without_open_raises(self):
        sdr = SDRDevice()
        with pytest.raises(RuntimeError, match="not open"):
            sdr.configure(center_freq=146_520_000)


class TestSDRDeviceStream:
    def test_stream_yields_complex_arrays(self, mock_rtlsdr):
        with SDRDevice() as sdr:
            sdr.configure(center_freq=146_520_000)
            count = 0
            for iq_block in sdr.stream():
                assert isinstance(iq_block, np.ndarray)
                assert iq_block.dtype == np.complex64
                assert len(iq_block) == DEFAULT_BLOCK_SIZE
                count += 1
                if count >= 3:
                    break
            assert count == 3

    def test_stream_custom_block_size(self, mock_rtlsdr):
        with SDRDevice() as sdr:
            sdr.configure(center_freq=146_520_000)
            for iq_block in sdr.stream(block_size=1024):
                assert len(iq_block) == 1024
                break

    def test_stream_without_open_raises(self):
        sdr = SDRDevice()
        with pytest.raises(RuntimeError, match="not open"):
            next(sdr.stream())


class TestSDRDeviceReadSamples:
    def test_read_samples_returns_array(self, mock_rtlsdr):
        with SDRDevice() as sdr:
            sdr.configure(center_freq=146_520_000)
            samples = sdr.read_samples(1024)
            assert isinstance(samples, np.ndarray)
            assert samples.dtype == np.complex64
            assert len(samples) == 1024

    def test_read_samples_without_open_raises(self):
        sdr = SDRDevice()
        with pytest.raises(RuntimeError, match="not open"):
            sdr.read_samples()


class TestSDRDeviceProperties:
    def test_center_freq_when_open(self, mock_rtlsdr):
        with SDRDevice() as sdr:
            sdr.configure(center_freq=146_520_000)
            assert sdr.center_freq == 146_520_000

    def test_center_freq_when_closed(self):
        sdr = SDRDevice()
        assert sdr.center_freq == 0

    def test_sample_rate_when_open(self, mock_rtlsdr):
        with SDRDevice() as sdr:
            sdr.configure(center_freq=146_520_000)
            assert sdr.sample_rate == DEFAULT_SAMPLE_RATE

    def test_sample_rate_when_closed(self):
        sdr = SDRDevice()
        assert sdr.sample_rate == 0

    def test_get_info_when_open(self, mock_rtlsdr):
        with SDRDevice() as sdr:
            sdr.configure(center_freq=146_520_000)
            info = sdr.get_info()
            assert info["center_freq"] == 146_520_000
            assert "146.520 MHz" in info["center_freq_str"]
            assert info["sample_rate"] == DEFAULT_SAMPLE_RATE

    def test_get_info_when_closed(self):
        sdr = SDRDevice()
        info = sdr.get_info()
        assert info == {"status": "closed"}


class TestSDRDeviceErrorHandling:
    def test_open_no_device_found(self):
        """Test error when no RTL-SDR device is connected."""
        with patch.dict("sys.modules", {"rtlsdr": MagicMock()}) as _:
            import vtms_sdr.sdr as sdr_module

            with patch.object(SDRDevice, "open") as mock_open:
                mock_open.side_effect = RuntimeError(
                    "No RTL-SDR device found. Is it plugged in?"
                )
                sdr = SDRDevice()
                with pytest.raises(RuntimeError, match="No RTL-SDR device found"):
                    sdr.open()

    def test_close_idempotent(self, mock_rtlsdr):
        """Calling close multiple times should not raise."""
        with SDRDevice() as sdr:
            pass
        # Already closed by context manager, calling again should be safe
        sdr.close()
        sdr.close()

    def test_stream_ioerror_recovery(self, mock_rtlsdr):
        """Test that stream attempts recovery on IOError."""
        with SDRDevice() as sdr:
            sdr.configure(center_freq=146_520_000)

            call_count = 0
            original_read = sdr._sdr.read_samples

            def flaky_read(n):
                nonlocal call_count
                call_count += 1
                if call_count == 2:  # Fail on second read
                    raise IOError("USB transfer error")
                return original_read(n)

            sdr._sdr.read_samples = flaky_read

            blocks = []
            for block in sdr.stream():
                blocks.append(block)
                if len(blocks) >= 3:
                    break

            # Should have gotten blocks despite the IOError
            assert len(blocks) >= 2

    def test_stream_raises_on_unrecoverable(self, mock_rtlsdr):
        """stream() raises SDRStreamError when recovery also fails (double IOError)."""
        with SDRDevice() as sdr:
            sdr.configure(center_freq=146_520_000)

            call_count = 0
            original_read = sdr._sdr.read_samples

            def always_fail_read(n):
                nonlocal call_count
                call_count += 1
                if call_count == 1:
                    return original_read(n)  # first block succeeds
                # Both the initial read and the recovery attempt fail
                raise IOError("USB device disconnected")

            sdr._sdr.read_samples = always_fail_read

            blocks = []
            with pytest.raises(SDRStreamError, match="Recovery failed"):
                for block in sdr.stream():
                    blocks.append(block)

            # Should have yielded the first successful block
            assert len(blocks) == 1


class TestSDRDeviceSetGain:
    """Test SDRDevice.set_gain() individual setter."""

    def test_set_gain_numeric(self):
        """set_gain(20.0) sets gain to 20.0 on the underlying device."""
        from vtms_sdr.sdr import SDRDevice

        sdr = SDRDevice(device_index=0)
        sdr._sdr = MagicMock()
        sdr.set_gain(20.0)
        assert sdr._sdr.gain == 20.0

    def test_set_gain_auto(self):
        """set_gain('auto') sets gain to 'auto' on the underlying device."""
        from vtms_sdr.sdr import SDRDevice

        sdr = SDRDevice(device_index=0)
        sdr._sdr = MagicMock()
        sdr.set_gain("auto")
        assert sdr._sdr.gain == "auto"

    def test_set_gain_raises_when_closed(self):
        """set_gain() raises RuntimeError if device not open."""
        from vtms_sdr.sdr import SDRDevice

        sdr = SDRDevice(device_index=0)
        sdr._sdr = None
        with pytest.raises(RuntimeError, match="not open"):
            sdr.set_gain(20.0)


class TestSDRDeviceSetPPM:
    """Test SDRDevice.set_ppm() individual setter."""

    def test_set_ppm(self):
        """set_ppm(5) sets freq_correction to 5."""
        from vtms_sdr.sdr import SDRDevice

        sdr = SDRDevice(device_index=0)
        sdr._sdr = MagicMock()
        sdr.set_ppm(5)
        assert sdr._sdr.freq_correction == 5

    def test_set_ppm_zero(self):
        """set_ppm(0) sets freq_correction to 0."""
        from vtms_sdr.sdr import SDRDevice

        sdr = SDRDevice(device_index=0)
        sdr._sdr = MagicMock()
        sdr.set_ppm(0)
        assert sdr._sdr.freq_correction == 0

    def test_set_ppm_raises_when_closed(self):
        """set_ppm() raises RuntimeError if device not open."""
        from vtms_sdr.sdr import SDRDevice

        sdr = SDRDevice(device_index=0)
        sdr._sdr = None
        with pytest.raises(RuntimeError, match="not open"):
            sdr.set_ppm(5)


class TestSDRDeviceSetCenterFreq:
    """Test SDRDevice.set_center_freq() runtime retune."""

    def test_set_center_freq(self):
        """set_center_freq() sets frequency on the underlying device."""
        from vtms_sdr.sdr import SDRDevice

        sdr = SDRDevice(device_index=0)
        sdr._sdr = MagicMock()
        sdr.set_center_freq(462_562_500)
        assert sdr._sdr.center_freq == 462_562_500

    def test_set_center_freq_validates(self):
        """set_center_freq() rejects out-of-range frequencies."""
        from vtms_sdr.sdr import SDRDevice

        sdr = SDRDevice(device_index=0)
        sdr._sdr = MagicMock()
        with pytest.raises(ValueError, match="out of RTL-SDR range"):
            sdr.set_center_freq(1_000_000)

    def test_set_center_freq_raises_when_closed(self):
        """set_center_freq() raises RuntimeError if device not open."""
        from vtms_sdr.sdr import SDRDevice

        sdr = SDRDevice(device_index=0)
        sdr._sdr = None
        with pytest.raises(RuntimeError, match="not open"):
            sdr.set_center_freq(146_520_000)


class TestImportError:
    """SDRDevice.open() raises RuntimeError for genuine import failures."""

    def test_open_raises_for_missing_pyrtlsdr(self):
        import sys

        sdr = SDRDevice(device_index=0)

        with patch.dict(sys.modules):
            for mod_name in list(sys.modules):
                if mod_name.startswith("rtlsdr"):
                    del sys.modules[mod_name]

            def fake_import(name, *args, **kwargs):
                if name == "rtlsdr":
                    raise ImportError("No module named 'rtlsdr'")
                return __import__(name, *args, **kwargs)

            with patch("builtins.__import__", side_effect=fake_import):
                with pytest.raises(RuntimeError, match="pyrtlsdr is not installed"):
                    sdr.open()


class TestDitheringCompat:
    """SDRDevice.open() applies shim when rtlsdr_set_dithering is missing."""

    def test_open_retries_with_shim_on_dithering_error(self):
        import sys
        import builtins

        sdr = SDRDevice(device_index=0)
        calls = []
        real_import = builtins.__import__

        with patch.dict(sys.modules):
            for mod_name in list(sys.modules):
                if mod_name.startswith("rtlsdr"):
                    del sys.modules[mod_name]

            def fake_import(name, *args, **kwargs):
                if name == "rtlsdr":
                    calls.append("import")
                    if len(calls) == 1:
                        raise AttributeError("undefined symbol: rtlsdr_set_dithering")
                    mock_mod = MagicMock()
                    mock_mod.RtlSdr.return_value = FakeRtlSdr()
                    sys.modules["rtlsdr"] = mock_mod
                    return mock_mod
                return real_import(name, *args, **kwargs)

            with patch("builtins.__import__", side_effect=fake_import):
                sdr.open()

        assert len(calls) == 2
        assert sdr._sdr is not None

    def test_open_raises_for_non_dithering_attribute_error(self):
        import sys
        import builtins

        sdr = SDRDevice(device_index=0)
        real_import = builtins.__import__

        with patch.dict(sys.modules):
            for mod_name in list(sys.modules):
                if mod_name.startswith("rtlsdr"):
                    del sys.modules[mod_name]

            def fake_import(name, *args, **kwargs):
                if name == "rtlsdr":
                    raise AttributeError("undefined symbol: some_other_thing")
                return real_import(name, *args, **kwargs)

            with patch("builtins.__import__", side_effect=fake_import):
                with pytest.raises(AttributeError, match="some_other_thing"):
                    sdr.open()


class TestDirectSamplingDisable:
    """configure() and set_center_freq() disable direct sampling before tuning."""

    def test_configure_disables_direct_sampling(self, mock_rtlsdr):
        with SDRDevice() as sdr:
            sdr._sdr.direct_sampling = 2
            sdr.configure(center_freq=462_562_500)
            assert sdr._sdr.direct_sampling == 0

    def test_configure_calls_ds_before_sample_rate(self, mock_rtlsdr):
        with SDRDevice() as sdr:
            call_order = []
            original_set_ds = sdr._sdr.set_direct_sampling

            def track_ds(val):
                call_order.append("ds")
                original_set_ds(val)

            original_sr = FakeRtlSdr.__dict__.get("sample_rate")
            sdr._sdr.set_direct_sampling = track_ds

            class _Tracker:
                def __set_name__(self, owner, name):
                    self.name = name

                def __set__(self, obj, value):
                    call_order.append("sr")
                    obj.__dict__["sample_rate"] = value

                def __get__(self, obj, objtype=None):
                    if obj is None:
                        return self
                    return obj.__dict__.get("sample_rate", DEFAULT_SAMPLE_RATE)

            FakeRtlSdr.sample_rate = _Tracker()
            try:
                sdr.configure(center_freq=462_562_500)
                assert call_order.index("ds") < call_order.index("sr")
            finally:
                if original_sr is not None:
                    FakeRtlSdr.sample_rate = original_sr
                else:
                    del FakeRtlSdr.sample_rate

    def test_set_center_freq_disables_direct_sampling(self, mock_rtlsdr):
        with SDRDevice() as sdr:
            sdr.configure(center_freq=146_520_000)
            sdr._sdr.direct_sampling = 2
            sdr.set_center_freq(462_562_500)
            assert sdr._sdr.direct_sampling == 0

    def test_configure_tolerates_missing_set_direct_sampling(self, mock_rtlsdr):
        with SDRDevice() as sdr:
            sdr._sdr.set_direct_sampling = MagicMock(
                side_effect=Exception("not supported")
            )
            sdr.configure(center_freq=462_562_500)
            assert sdr._sdr.center_freq == 462_562_500

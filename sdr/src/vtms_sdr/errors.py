"""Custom exceptions for vtms-sdr."""


class SDRStreamError(IOError):
    """Raised when the SDR stream encounters an unrecoverable failure.

    This exception is raised by :meth:`SDRDevice.stream` when a USB read error
    occurs and the single-retry recovery also fails.  Callers (e.g. the session
    reconnect loop) can catch this to trigger device reconnection.
    """

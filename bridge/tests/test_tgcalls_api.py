"""Checks our use of the installed py-tgcalls / ntgcalls API shapes (no network, no Telegram account)."""

import inspect

import pytest

pytgcalls = pytest.importorskip("pytgcalls")
ntgcalls = pytest.importorskip("ntgcalls")

from pytgcalls.methods.utilities.stream_params import StreamParams  # noqa: E402

from bridge.telegram import PyTgCallsBackend, _mix_pcm16, make_client  # noqa: E402


class Cfg:
    tg_api_id = 1
    tg_api_hash = "0" * 32


@pytest.fixture
async def backend():
    app = make_client(Cfg(), session_string=None, name="test")
    return PyTgCallsBackend(app, audio_channels=1)


async def test_capture_stream_with_and_without_video(backend):
    desc = await StreamParams.get_stream_params(backend._capture_stream(True))
    assert desc.microphone.media_source == ntgcalls.MediaSource.EXTERNAL
    assert desc.microphone.sample_rate == 48000 and desc.microphone.channel_count == 1
    assert desc.camera.media_source == ntgcalls.MediaSource.EXTERNAL
    assert (desc.camera.width, desc.camera.height, desc.camera.fps) == (1280, 720, 30)

    audio_only = await StreamParams.get_stream_params(backend._capture_stream(False))
    assert audio_only.microphone is not None and audio_only.camera is None


async def test_playback_stream(backend):
    desc = await StreamParams.get_record_params(backend._playback_stream())
    assert desc.microphone.media_source == ntgcalls.MediaSource.EXTERNAL
    assert desc.camera.media_source == ntgcalls.MediaSource.EXTERNAL
    assert desc.screen is None


def test_library_methods_we_rely_on():
    from pytgcalls import PyTgCalls, filters
    from pytgcalls.exceptions import CallBusy, CallDeclined, NotInCallError, TimedOutAnswer  # noqa: F401
    from pytgcalls.types import CallConfig, ChatUpdate, Device, Direction, ExternalMedia, Frame  # noqa: F401

    for name in ("play", "record", "send_frame", "leave_call", "on_update", "start"):
        assert hasattr(PyTgCalls, name), name
    assert "timeout" in inspect.signature(CallConfig).parameters
    assert {"capture_time", "width", "height", "rotation"} <= set(inspect.signature(Frame.Info).parameters)
    assert ChatUpdate.Status.INCOMING_CALL and ChatUpdate.Status.DISCARDED_CALL and ChatUpdate.Status.BUSY_CALL
    assert hasattr(filters, "stream_frame") and hasattr(filters, "chat_update")
    assert hasattr(ntgcalls.NTgCalls, "on_remote_source_change")


def test_mix_pcm16():
    import numpy as np

    a = np.array([1000, -1000, 30000], np.int16).tobytes()
    b = np.array([1000, -1000, 30000], np.int16).tobytes()
    assert np.frombuffer(_mix_pcm16([a, b]), np.int16).tolist() == [2000, -2000, 32767]

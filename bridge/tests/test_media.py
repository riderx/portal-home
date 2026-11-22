import asyncio
import time

import av
import numpy as np
import pytest
from aiortc.mediastreams import MediaStreamError

from bridge.media_bridge import (
    FpsLimiter, LatestSlot, PcmChunker, TelegramAudioTrack, TelegramVideoTrack, consume_audio, consume_video,
    fit_within, i420_size, i420_to_video_frame, video_frame_to_i420,
)


def test_fit_within():
    assert fit_within(1280, 720) == (1280, 720)
    assert fit_within(1920, 1080) == (1280, 720)
    assert fit_within(720, 1280) == (720, 1280)  # portrait keeps orientation
    assert fit_within(1080, 1920) == (720, 1280)
    assert fit_within(640, 480) == (640, 480)
    assert fit_within(641, 481) == (640, 480)  # even dims
    assert fit_within(4000, 1000) == (1280, 320)
    assert fit_within(0, 10) == (0, 0)


def _i420(w, h, y=100, u=50, v=200):
    cw, ch = (w + 1) // 2, (h + 1) // 2
    return bytes([y]) * (w * h) + bytes([u]) * (cw * ch) + bytes([v]) * (cw * ch)


def test_i420_roundtrip_and_odd_sizes():
    data = _i420(640, 360)
    assert len(data) == i420_size(640, 360)
    f = i420_to_video_frame(data, 640, 360)
    assert (f.width, f.height, f.format.name) == (640, 360, "yuv420p")
    out, w, h = video_frame_to_i420(f)
    assert (w, h) == (640, 360) and out == data

    odd = i420_to_video_frame(_i420(321, 241), 321, 241)
    assert (odd.width, odd.height) == (320, 240)


def test_i420_rotation():
    w, h = 4, 2
    y = np.arange(w * h, dtype=np.uint8).reshape(h, w)
    data = y.tobytes() + bytes(2 * 2) + bytes(2 * 2)
    f = i420_to_video_frame(data, w, h, rotation=90)
    assert (f.width, f.height) == (2, 4)
    rotated = f.to_ndarray(format="yuv420p")[:4, :2]
    assert (rotated == np.rot90(y, -1)).all()  # clockwise


def test_downscale_1080p_to_720p():
    f = av.VideoFrame(1920, 1080, "yuv420p")
    data, w, h = video_frame_to_i420(f)
    assert (w, h) == (1280, 720) and len(data) == 1280 * 720 * 3 // 2


def test_pcm_chunker_bounded():
    c = PcmChunker(4, max_chunks=2)
    assert c.push(b"12") == []
    assert c.push(b"345678") == [b"1234", b"5678"]
    assert c.push(b"a" * 40) == [b"aaaa", b"aaaa"]  # overflow dropped, stays bounded
    assert c.dropped > 0 and len(c) == 0


def test_fps_limiter_zero_means_unlimited():
    lim = FpsLimiter(0)
    assert all(lim.allow(1.0) for _ in range(10))


def test_fps_limiter():
    lim = FpsLimiter(10)
    t = 100.0
    allowed = sum(lim.allow(t + i * 0.01) for i in range(100))  # 1 s of 100 fps input
    assert 9 <= allowed <= 12


async def test_latest_slot_overwrites():
    s = LatestSlot()
    s.put(1)
    s.put(2)
    assert await s.get() == 2 and s.overwritten == 1


async def test_audio_track_paces_and_fills_silence():
    tr = TelegramAudioTrack(channels=1)
    tr.push(b"\x01\x00" * 480)  # 10 ms
    tr.push(b"\x01\x00" * 480)  # -> one 20 ms frame
    t0 = time.monotonic()
    f1 = await tr.recv()
    f2 = await tr.recv()
    f3 = await tr.recv()
    assert f1.samples == 960 and f1.sample_rate == 48000
    assert f1.to_ndarray()[0, 0] == 1
    assert f2.to_ndarray().max() == 0 and tr.underruns >= 1  # silence on underrun
    assert f3.pts == 1920
    assert time.monotonic() - t0 >= 0.035  # real-time pacing


async def test_audio_track_never_grows():
    tr = TelegramAudioTrack(channels=1, max_buffer=0.1)
    for _ in range(500):  # 5 s of audio pushed at once
        tr.push(b"\x00\x00" * 480)
    assert len(tr._frames) <= 5


async def test_video_track_latest_frame_and_pts():
    tr = TelegramVideoTrack(max_fps=0)  # 0 = no fps limit, so back-to-back pushes are kept
    tr.push(_i420(320, 240, y=10), 320, 240)
    tr.push(_i420(1920, 1080, y=20), 1920, 1080)
    f = await asyncio.wait_for(tr.recv(), 5)
    assert (f.width, f.height) == (1280, 720)  # newest frame, downscaled
    tr.push(_i420(320, 240), 320, 240)
    g = await asyncio.wait_for(tr.recv(), 5)
    assert g.pts > f.pts
    tr.stop()
    with pytest.raises(MediaStreamError):
        await tr.recv()


class QueueTrack:
    """Mimics aiortc RemoteStreamTrack (unbounded _queue, None = end)."""

    def __init__(self, kind, frames):
        self.kind = kind
        self._queue = asyncio.Queue()
        for f in frames:
            self._queue.put_nowait(f)
        self._queue.put_nowait(None)

    async def recv(self):
        f = await self._queue.get()
        if f is None:
            raise MediaStreamError
        return f


async def test_consume_audio_resamples_to_10ms_chunks():
    frames = []
    for i in range(3):
        f = av.AudioFrame.from_ndarray(np.zeros((1, 1920), np.int16), format="s16", layout="stereo")
        f.sample_rate = 48000
        f.pts = i * 960
        frames.append(f)
    out = []

    async def sink(pcm):
        out.append(pcm)

    await consume_audio(QueueTrack("audio", frames), sink, channels=1)
    assert out and all(len(c) == 960 for c in out)  # 10 ms of 48 kHz mono s16


async def test_consume_video_skips_stale_and_bounds_size():
    frames = [av.VideoFrame(1920, 1080, "yuv420p") for _ in range(5)]
    out = []

    async def sink(data, w, h):
        out.append((w, h, len(data)))

    await consume_video(QueueTrack("video", frames), sink)
    assert out[0] == (1280, 720, 1280 * 720 * 3 // 2)
    assert len(out) < 5  # queued stale frames were dropped


async def test_consume_video_respects_enabled():
    out = []

    async def sink(*a):
        out.append(a)

    await consume_video(QueueTrack("video", [av.VideoFrame(64, 64, "yuv420p")]), sink, enabled=lambda: False)
    assert out == []

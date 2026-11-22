"""Media plumbing between ntgcalls raw frames and aiortc tracks.

Telegram → Portal: ntgcalls delivers PCM16LE (10 ms chunks at 48 kHz) and I420 frames; they are
pushed into :class:`TelegramAudioTrack` / :class:`TelegramVideoTrack`, which aiortc encodes and
sends to the Portal.

Portal → Telegram: :func:`consume_audio` / :func:`consume_video` read the Portal's inbound aiortc
tracks, convert to what ntgcalls expects (PCM16LE 48 kHz in 10 ms chunks; I420 bounded to
1280×720 at ≤30 fps) and hand them to a sink coroutine.

Latency policy: every buffer is small and bounded; when we fall behind we drop the oldest data.
"""

from __future__ import annotations

import asyncio
import fractions
import logging
import time
from collections import deque
from typing import Awaitable, Callable

import av
import numpy as np
from aiortc.mediastreams import MediaStreamError, MediaStreamTrack

log = logging.getLogger("bridge.media")

AUDIO_RATE = 48000
AUDIO_PTIME = 0.020  # aiortc packetizes 20 ms Opus frames
VIDEO_CLOCK = 90000


# ---------------------------------------------------------------------------
# Pure helpers
# ---------------------------------------------------------------------------


def fit_within(width: int, height: int, max_long: int = 1280, max_short: int = 720) -> tuple[int, int]:
    """Scale (w, h) down (never up) so the long edge ≤ max_long and short edge ≤ max_short.
    Result dimensions are even (required by I420) and at least 2."""
    if width <= 0 or height <= 0:
        return 0, 0
    long_, short = max(width, height), min(width, height)
    scale = min(1.0, max_long / long_, max_short / short)
    w = max(2, int(width * scale) & ~1)
    h = max(2, int(height * scale) & ~1)
    return w, h


def i420_size(width: int, height: int) -> int:
    cw, ch = (width + 1) // 2, (height + 1) // 2
    return width * height + 2 * cw * ch


def i420_planes(data: bytes, width: int, height: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Split packed I420 bytes into Y, U, V numpy planes (handles odd sizes)."""
    cw, ch = (width + 1) // 2, (height + 1) // 2
    need = width * height + 2 * cw * ch
    buf = np.frombuffer(data, dtype=np.uint8, count=need)
    y = buf[: width * height].reshape(height, width)
    u = buf[width * height: width * height + cw * ch].reshape(ch, cw)
    v = buf[width * height + cw * ch: need].reshape(ch, cw)
    return y, u, v


def rotate_planes(y: np.ndarray, u: np.ndarray, v: np.ndarray, rotation: int):
    """Apply a WebRTC rotation (degrees clockwise needed for correct display)."""
    k = {90: -1, 180: 2, 270: 1}.get(int(rotation) % 360, 0)
    if k == 0:
        return y, u, v
    return np.rot90(y, k), np.rot90(u, k), np.rot90(v, k)


def i420_to_video_frame(data: bytes, width: int, height: int, rotation: int = 0) -> av.VideoFrame:
    """Packed I420 → av.VideoFrame (yuv420p), cropping odd edges and applying rotation."""
    y, u, v = i420_planes(data, width, height)
    y, u, v = rotate_planes(y, u, v, rotation)
    h, w = y.shape
    w2, h2 = w & ~1, h & ~1
    y = y[:h2, :w2]
    u = u[: h2 // 2, : w2 // 2]
    v = v[: h2 // 2, : w2 // 2]
    packed = np.concatenate([np.ascontiguousarray(p).reshape(-1) for p in (y, u, v)])
    return av.VideoFrame.from_ndarray(packed.reshape(h2 * 3 // 2, w2), format="yuv420p")


def video_frame_to_i420(frame: av.VideoFrame, max_long: int = 1280, max_short: int = 720) -> tuple[bytes, int, int]:
    """Any av.VideoFrame → packed I420 bytes, downscaled to fit the bounds. Returns (data, w, h)."""
    w, h = fit_within(frame.width, frame.height, max_long, max_short)
    if (w, h) != (frame.width, frame.height) or frame.format.name != "yuv420p":
        frame = frame.reformat(width=w, height=h, format="yuv420p")
    arr = frame.to_ndarray(format="yuv420p")
    return arr.tobytes(), w, h


class PcmChunker:
    """Accumulates PCM16 bytes and yields fixed-size chunks; bounded (drops oldest when full)."""

    def __init__(self, chunk_bytes: int, max_chunks: int = 10):
        self.chunk_bytes = chunk_bytes
        self.max_bytes = chunk_bytes * max_chunks
        self._buf = bytearray()
        self.dropped = 0

    def push(self, data: bytes) -> list[bytes]:
        self._buf.extend(data)
        if len(self._buf) > self.max_bytes:
            excess = len(self._buf) - self.max_bytes
            excess -= excess % self.chunk_bytes
            del self._buf[:excess]
            self.dropped += excess
        out = []
        while len(self._buf) >= self.chunk_bytes:
            out.append(bytes(self._buf[: self.chunk_bytes]))
            del self._buf[: self.chunk_bytes]
        return out

    def __len__(self) -> int:
        return len(self._buf)


class FpsLimiter:
    def __init__(self, max_fps: float):
        self.interval = 1.0 / max_fps if max_fps > 0 else 0.0
        self._next = 0.0

    def allow(self, now: float | None = None) -> bool:
        now = time.monotonic() if now is None else now
        if now + 1e-4 >= self._next:
            # schedule from the ideal grid but never accumulate debt
            self._next = max(self._next + self.interval, now + self.interval * 0.5)
            return True
        return False


class LatestSlot:
    """Single-item mailbox: put() overwrites, get() waits for a new item. Never grows."""

    def __init__(self):
        self._item = None
        self._event = asyncio.Event()
        self.overwritten = 0

    def put(self, item) -> None:
        if self._event.is_set():
            self.overwritten += 1
        self._item = item
        self._event.set()

    async def get(self):
        await self._event.wait()
        self._event.clear()
        item, self._item = self._item, None
        return item


# ---------------------------------------------------------------------------
# Telegram → Portal tracks
# ---------------------------------------------------------------------------


class TelegramAudioTrack(MediaStreamTrack):
    """Outbound audio to the Portal, fed with PCM16 from ntgcalls; paced in real time.

    Keeps at most ``max_buffer`` seconds of audio; plays silence on underrun (no added latency).
    """

    kind = "audio"

    def __init__(self, channels: int = 1, rate: int = AUDIO_RATE, max_buffer: float = 0.12):
        super().__init__()
        self.channels = channels
        self.rate = rate
        self.samples = int(rate * AUDIO_PTIME)
        self.frame_bytes = self.samples * channels * 2
        self._chunker = PcmChunker(self.frame_bytes, max_chunks=max(2, int(max_buffer / AUDIO_PTIME)))
        self._frames: deque[bytes] = deque(maxlen=max(2, int(max_buffer / AUDIO_PTIME)))
        self._pts = 0
        self._start: float | None = None
        self._silence = bytes(self.frame_bytes)
        self.underruns = 0

    def push(self, pcm: bytes) -> None:
        for chunk in self._chunker.push(pcm):
            self._frames.append(chunk)  # deque(maxlen) drops the oldest

    async def recv(self) -> av.AudioFrame:
        if self.readyState != "live":
            raise MediaStreamError
        if self._start is None:
            self._start = time.monotonic()
        else:
            wait = self._start + (self._pts / self.rate) - time.monotonic()
            if wait > 0:
                await asyncio.sleep(wait)
            elif wait < -0.2:  # we were stalled; re-anchor instead of bursting
                self._start = time.monotonic() - self._pts / self.rate
        if self._frames:
            data = self._frames.popleft()
        else:
            data = self._silence
            self.underruns += 1
        arr = np.frombuffer(data, dtype=np.int16).reshape(1, -1)
        frame = av.AudioFrame.from_ndarray(arr, format="s16", layout="mono" if self.channels == 1 else "stereo")
        frame.sample_rate = self.rate
        frame.pts = self._pts
        frame.time_base = fractions.Fraction(1, self.rate)
        self._pts += self.samples
        return frame


class TelegramVideoTrack(MediaStreamTrack):
    """Outbound video to the Portal: always the most recent Telegram frame, never queued."""

    kind = "video"

    def __init__(self, max_long: int = 1280, max_short: int = 720, max_fps: int = 30):
        super().__init__()
        self.max_long = max_long
        self.max_short = max_short
        self._slot = LatestSlot()
        self._limiter = FpsLimiter(max_fps)
        self._start = time.monotonic()
        self._last_pts = -1

    def push(self, i420: bytes, width: int, height: int, rotation: int = 0) -> None:
        if not self._limiter.allow():
            return
        self._slot.put((i420, width, height, rotation))

    async def recv(self) -> av.VideoFrame:
        if self.readyState != "live":
            raise MediaStreamError
        i420, w, h, rot = await self._slot.get()
        frame = i420_to_video_frame(i420, w, h, rot)
        tw, th = fit_within(frame.width, frame.height, self.max_long, self.max_short)
        if (tw, th) != (frame.width, frame.height):
            frame = frame.reformat(width=tw, height=th)
        pts = int((time.monotonic() - self._start) * VIDEO_CLOCK)
        if pts <= self._last_pts:
            pts = self._last_pts + 1
        self._last_pts = pts
        frame.pts = pts
        frame.time_base = fractions.Fraction(1, VIDEO_CLOCK)
        return frame


# ---------------------------------------------------------------------------
# Portal → Telegram consumers
# ---------------------------------------------------------------------------


def _drain_stale(track: MediaStreamTrack, keep: int = 0) -> int:
    """aiortc's RemoteStreamTrack queue is unbounded; skip frames we can't keep up with."""
    q = getattr(track, "_queue", None)
    dropped = 0
    if isinstance(q, asyncio.Queue):
        while q.qsize() > keep:
            try:
                item = q.get_nowait()
            except asyncio.QueueEmpty:
                break
            if item is None:  # end-of-stream marker: put it back
                q.put_nowait(None)
                break
            dropped += 1
    return dropped


def _newest(track: MediaStreamTrack, frame):
    """Return the newest already-decoded frame, discarding older queued ones."""
    q = getattr(track, "_queue", None)
    if isinstance(q, asyncio.Queue):
        while not q.empty():
            item = q.get_nowait()
            if item is None:
                q.put_nowait(None)
                break
            frame = item
    return frame


AudioSink = Callable[[bytes], Awaitable[None]]
VideoSink = Callable[[bytes, int, int], Awaitable[None]]


async def consume_audio(track: MediaStreamTrack, sink: AudioSink, channels: int = 1,
                        rate: int = AUDIO_RATE) -> None:
    """Portal mic → 10 ms PCM16LE chunks at 48 kHz → sink (ntgcalls send_frame)."""
    resampler = av.AudioResampler(format="s16", layout="mono" if channels == 1 else "stereo", rate=rate)
    chunk_bytes = rate // 100 * channels * 2
    chunker = PcmChunker(chunk_bytes, max_chunks=12)
    while True:
        try:
            frame = await track.recv()
        except MediaStreamError:
            return
        # Audio backlog beyond ~100 ms means we stalled; drop it rather than add delay.
        if _drain_stale(track, keep=5):
            chunker = PcmChunker(chunk_bytes, max_chunks=12)
        for out in resampler.resample(frame):
            pcm = out.to_ndarray().tobytes()
            for chunk in chunker.push(pcm):
                await sink(chunk)


async def consume_video(track: MediaStreamTrack, sink: VideoSink, *, max_long: int = 1280,
                        max_short: int = 720, max_fps: int = 30,
                        enabled: Callable[[], bool] = lambda: True) -> None:
    """Portal camera → I420 ≤1280×720 ≤30 fps → sink (ntgcalls send_frame)."""
    limiter = FpsLimiter(max_fps)
    while True:
        try:
            frame = await track.recv()
        except MediaStreamError:
            return
        frame = _newest(track, frame)
        if not enabled() or not limiter.allow():
            continue
        data, w, h = video_frame_to_i420(frame, max_long, max_short)
        await sink(data, w, h)

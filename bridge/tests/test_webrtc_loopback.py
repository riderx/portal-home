"""End-to-end WebRTC on localhost: a fake Portal (aiortc) ↔ RtcSession, with media both ways.

No Telegram involved: a stub manager stands in for the call manager.
"""

import asyncio
import fractions

import av
import numpy as np
from aiortc import RTCPeerConnection, RTCSessionDescription
from aiortc.mediastreams import AudioStreamTrack, VideoStreamTrack

from bridge.webrtc import RtcSession, parse_candidate


def test_parse_candidate():
    c = parse_candidate({"candidate": "candidate:1 1 udp 2122260223 192.168.1.2 54321 typ host",
                         "sdpMid": "0", "sdpMLineIndex": 0})
    assert c.ip == "192.168.1.2" and c.port == 54321 and c.type == "host" and c.sdpMid == "0"
    assert parse_candidate({"candidate": ""}) is None


class ToneTrack(AudioStreamTrack):
    async def recv(self):
        frame = await super().recv()  # paced silence frame (20 ms, 48 kHz)
        t = (np.arange(frame.samples) + frame.pts) / 48000
        tone = (np.sin(2 * np.pi * 440 * t) * 8000).astype(np.int16)
        f = av.AudioFrame.from_ndarray(tone.reshape(1, -1), format="s16", layout="mono")
        f.sample_rate, f.pts, f.time_base = 48000, frame.pts, fractions.Fraction(1, 48000)
        return f


class PatternTrack(VideoStreamTrack):
    async def recv(self):
        pts, tb = await self.next_timestamp()
        f = av.VideoFrame.from_ndarray(np.full((240, 320, 3), 128, np.uint8), format="rgb24")
        f.pts, f.time_base = pts, tb
        return f


class StubManager:
    def __init__(self):
        self.audio = []
        self.video = []

    async def portal_audio(self, call, pcm):
        self.audio.append(pcm)

    async def portal_video(self, call, data, w, h):
        self.video.append((w, h))

    async def on_rtc_failed(self, call):
        pass


class StubCall:
    id = "c-test"


async def test_loopback_media_both_ways():
    mgr = StubManager()
    session = RtcSession(StubCall(), mgr, [], audio_channels=1)
    portal = RTCPeerConnection()
    portal.addTrack(ToneTrack())
    portal.addTrack(PatternTrack())
    got = {"audio": 0, "video": 0, "size": None}

    @portal.on("track")
    def on_track(track):
        async def read():
            while True:
                try:
                    f = await track.recv()
                except Exception:
                    return
                got[track.kind] += 1
                if track.kind == "video":
                    got["size"] = (f.width, f.height)

        asyncio.ensure_future(read())

    try:
        offer = await portal.createOffer()
        await portal.setLocalDescription(offer)
        answer = await session.handle_offer(portal.localDescription.sdp)
        assert "a=candidate" in answer  # aiortc puts all candidates in the answer
        await portal.setRemoteDescription(RTCSessionDescription(sdp=answer, type="answer"))

        # Telegram side → Portal: feed PCM + I420 like ntgcalls would
        w, h = 640, 360
        i420 = bytes([90]) * (w * h) + bytes([128]) * (w * h // 2)
        for _ in range(150):
            session.push_audio(b"\x10\x00" * 480)
            if _ % 3 == 0:
                session.push_video(i420, w, h, 0)
            await asyncio.sleep(0.01)
            if mgr.audio and mgr.video and got["audio"] > 5 and got["video"] > 2:
                break

        assert mgr.audio, "no Portal audio reached the Telegram sink"
        assert all(len(c) == 960 for c in mgr.audio)
        assert mgr.video and mgr.video[0] == (320, 240)
        assert got["audio"] > 0 and got["video"] > 0, got
        assert got["size"] == (640, 360)
    finally:
        await session.close()
        await portal.close()

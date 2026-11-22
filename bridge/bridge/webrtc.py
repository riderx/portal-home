"""aiortc peer connection towards the Portal for one call.

The Portal is the offerer (``rtc_offer``); the bridge answers (``rtc_answer``).
aiortc gathers all ICE candidates before ``setLocalDescription`` resolves, so the answer SDP
already contains the bridge's candidates (no outbound ``rtc_ice`` is needed). Inbound trickled
Portal candidates (``rtc_ice``) are applied with ``addIceCandidate``.
"""

from __future__ import annotations

import asyncio
import logging
from typing import TYPE_CHECKING, Any

from aiortc import RTCConfiguration, RTCIceServer, RTCPeerConnection, RTCSessionDescription
from aiortc.sdp import candidate_from_sdp

from .config import IceServer
from .media_bridge import TelegramAudioTrack, TelegramVideoTrack, consume_audio, consume_video

if TYPE_CHECKING:
    from .calls import Call, CallManager

log = logging.getLogger("bridge.webrtc")


def build_rtc_configuration(servers: list[IceServer]) -> RTCConfiguration:
    return RTCConfiguration(
        iceServers=[RTCIceServer(urls=s.urls, username=s.username, credential=s.credential) for s in servers]
    )


def parse_candidate(candidate: dict[str, Any]):
    """Browser RTCIceCandidateInit → aiortc RTCIceCandidate (None for end-of-candidates)."""
    line = (candidate or {}).get("candidate") or ""
    if not line.strip():
        return None
    if line.startswith("candidate:"):
        line = line[len("candidate:"):]
    cand = candidate_from_sdp(line)
    cand.sdpMid = candidate.get("sdpMid")
    idx = candidate.get("sdpMLineIndex")
    cand.sdpMLineIndex = int(idx) if idx is not None else None
    return cand


class RtcSession:
    def __init__(
        self,
        call: "Call",
        manager: "CallManager",
        ice_servers: list[IceServer],
        *,
        audio_channels: int = 1,
        max_long: int = 1280,
        max_short: int = 720,
        max_fps: int = 30,
    ):
        self.call = call
        self.manager = manager
        self.pc = RTCPeerConnection(build_rtc_configuration(ice_servers))
        self.audio_out = TelegramAudioTrack(channels=audio_channels)
        self.video_out = TelegramVideoTrack(max_long=max_long, max_short=max_short, max_fps=max_fps)
        self.audio_channels = audio_channels
        self.max_long, self.max_short, self.max_fps = max_long, max_short, max_fps
        self._send_video = True
        self._tasks: list[asyncio.Task] = []
        self._closed = False
        self._remote_set = asyncio.Event()

        @self.pc.on("track")
        def on_track(track):
            log.info("portal track", extra={"callId": call.id, "kind": track.kind})
            if track.kind == "audio":
                self._tasks.append(asyncio.create_task(
                    consume_audio(track, self._to_tg_audio, channels=self.audio_channels),
                    name=f"rtc-audio-in-{call.id}"))
            elif track.kind == "video":
                self._tasks.append(asyncio.create_task(
                    consume_video(track, self._to_tg_video, max_long=self.max_long, max_short=self.max_short,
                                  max_fps=self.max_fps, enabled=lambda: self._send_video),
                    name=f"rtc-video-in-{call.id}"))

        @self.pc.on("connectionstatechange")
        async def on_state():
            state = self.pc.connectionState
            log.info("portal webrtc state", extra={"callId": call.id, "state": state})
            if state == "failed" and not self._closed:
                await self.manager.on_rtc_failed(self.call)

    async def _to_tg_audio(self, pcm: bytes) -> None:
        await self.manager.portal_audio(self.call, pcm)

    async def _to_tg_video(self, data: bytes, w: int, h: int) -> None:
        await self.manager.portal_video(self.call, data, w, h)

    async def handle_offer(self, sdp: str) -> str:
        await self.pc.setRemoteDescription(RTCSessionDescription(sdp=sdp, type="offer"))
        self._remote_set.set()
        have_audio = have_video = False
        for t in self.pc.getTransceivers():
            if t.kind == "audio" and not have_audio:
                self.pc.addTrack(self.audio_out)
                have_audio = True
            elif t.kind == "video" and not have_video:
                self.pc.addTrack(self.video_out)
                have_video = True
        answer = await self.pc.createAnswer()
        await self.pc.setLocalDescription(answer)
        return self.pc.localDescription.sdp

    async def add_ice(self, candidate: dict[str, Any] | None) -> None:
        if not candidate:
            return
        try:
            # candidates may race ahead of the offer being applied
            await asyncio.wait_for(self._remote_set.wait(), timeout=15)
        except asyncio.TimeoutError:
            return
        if self._closed:
            return
        try:
            cand = parse_candidate(candidate)
            if cand is not None:
                await self.pc.addIceCandidate(cand)
        except Exception as e:
            log.debug("bad ice candidate", extra={"error": str(e)})

    def push_audio(self, pcm: bytes) -> None:
        self.audio_out.push(pcm)

    def push_video(self, i420: bytes, width: int, height: int, rotation: int = 0) -> None:
        self.video_out.push(i420, width, height, rotation)

    def set_send_video(self, enabled: bool) -> None:
        self._send_video = enabled

    async def close(self) -> None:
        if self._closed:
            return
        self._closed = True
        for t in self._tasks:
            t.cancel()
        self.audio_out.stop()
        self.video_out.stop()
        try:
            await self.pc.close()
        except Exception as e:
            log.debug("pc close failed", extra={"error": str(e)})
        for t in self._tasks:
            try:
                await t
            except BaseException:
                pass

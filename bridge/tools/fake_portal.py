#!/usr/bin/env python3
"""Fake Portal: connects to the bridge like the real Portal app and tests calls end to end.

It sends a moving test-pattern video and a 440 Hz tone over WebRTC (aiortc), prints every
message from the bridge, and reports what it receives back from Telegram.

Examples
--------
Call a contact (video) and hang up after 60 s:
    python tools/fake_portal.py --url ws://BRIDGE:8080/portal --token $DEVICE_TOKEN call tg_123456 --duration 60

Wait for an incoming call and answer it automatically:
    python tools/fake_portal.py --url ws://BRIDGE:8080/portal --token $DEVICE_TOKEN answer

Just watch events (contacts_changed, new_message, incoming_call):
    python tools/fake_portal.py --url ws://BRIDGE:8080/portal --token $DEVICE_TOKEN listen

Add ``--record out.mp4`` to save what Telegram sends (audio + video).
"""

from __future__ import annotations

import argparse
import asyncio
import fractions
import json
import math
import sys
import time
from pathlib import Path

import aiohttp
import av
import numpy as np
from aiortc import RTCConfiguration, RTCIceServer, RTCPeerConnection, RTCSessionDescription
from aiortc.contrib.media import MediaBlackhole, MediaRecorder
from aiortc.mediastreams import AudioStreamTrack, VideoStreamTrack

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def ts() -> str:
    return time.strftime("%H:%M:%S")


def say(*a) -> None:
    print(ts(), *a, flush=True)


class ToneTrack(AudioStreamTrack):
    """440 Hz beep, 0.5 s on / 0.5 s off, 48 kHz mono."""

    async def recv(self):
        frame = await super().recv()  # paced 20 ms frame
        n = frame.samples
        t = (np.arange(n) + frame.pts) / 48000.0
        on = ((frame.pts // 24000) % 2) == 0
        samples = (np.sin(2 * math.pi * 440 * t) * (9000 if on else 0)).astype(np.int16)
        out = av.AudioFrame.from_ndarray(samples.reshape(1, -1), format="s16", layout="mono")
        out.sample_rate = 48000
        out.pts = frame.pts
        out.time_base = fractions.Fraction(1, 48000)
        return out


class PatternTrack(VideoStreamTrack):
    """Moving colour bars with a sweeping white line, 1280×720 @ 30 fps."""

    def __init__(self, width: int = 1280, height: int = 720):
        super().__init__()
        self.w, self.h = width, height
        bars = np.array([[192, 192, 192], [192, 192, 0], [0, 192, 192], [0, 192, 0],
                         [192, 0, 192], [192, 0, 0], [0, 0, 192]], np.uint8)
        idx = (np.arange(width) * len(bars) // width)
        self.base = np.repeat(bars[idx][None, :, :], height, axis=0)
        self.n = 0

    async def recv(self):
        pts, tb = await self.next_timestamp()
        img = np.roll(self.base, self.n * 4, axis=1).copy()
        x = (self.n * 8) % self.w
        img[:, x:x + 6] = 255
        self.n += 1
        frame = av.VideoFrame.from_ndarray(img, format="rgb24")
        frame.pts, frame.time_base = pts, tb
        return frame


class Stats:
    def __init__(self):
        self.audio_frames = 0
        self.audio_peak = 0
        self.video_frames = 0
        self.video_size = None

    def line(self) -> str:
        return (f"received from Telegram: audio {self.audio_frames} frames (peak {self.audio_peak}), "
                f"video {self.video_frames} frames {self.video_size or ''}")


async def run(args) -> int:
    url = f"{args.url}{'&' if '?' in args.url else '?'}token={args.token}"
    ice = [RTCIceServer(urls=["stun:stun.l.google.com:19302"])]
    if args.ice:
        ice = [RTCIceServer(**s) for s in json.loads(args.ice)]
    stats = Stats()
    state = {"call_id": None, "pc": None, "recorder": None, "done": asyncio.Event()}

    async with aiohttp.ClientSession() as http:
        try:
            ws = await http.ws_connect(url, heartbeat=20)
        except aiohttp.WSServerHandshakeError as e:
            say(f"connection refused by bridge: HTTP {e.status} (bad token?)")
            return 1
        say("connected to", args.url)

        async def send(msg):
            say("->", json.dumps(msg)[:200])
            await ws.send_json(msg)

        async def start_webrtc(call_id: str):
            pc = RTCPeerConnection(RTCConfiguration(iceServers=ice))
            state["pc"] = pc
            pc.addTrack(ToneTrack())
            if args.video:
                pc.addTrack(PatternTrack())
            else:
                pc.addTransceiver("video", direction="recvonly")
            recorder = MediaRecorder(args.record) if args.record else MediaBlackhole()
            state["recorder"] = recorder

            @pc.on("track")
            def on_track(track):
                say("remote track:", track.kind)

                async def read():
                    while True:
                        try:
                            f = await track.recv()
                        except Exception:
                            return
                        if track.kind == "audio":
                            stats.audio_frames += 1
                            stats.audio_peak = max(stats.audio_peak, int(np.abs(f.to_ndarray()).max()))
                        else:
                            stats.video_frames += 1
                            stats.video_size = f"{f.width}x{f.height}"

                if args.record:
                    recorder.addTrack(track)
                else:
                    asyncio.ensure_future(read())

            @pc.on("connectionstatechange")
            async def on_state():
                say("webrtc:", pc.connectionState)

            @pc.on("icecandidate")
            async def on_ice(c):  # aiortc does not trickle, kept for completeness
                pass

            offer = await pc.createOffer()
            await pc.setLocalDescription(offer)
            await send({"type": "rtc_offer", "callId": call_id, "sdp": pc.localDescription.sdp})
            if args.record:
                await recorder.start()

        async def reader():
            async for msg in ws:
                if msg.type != aiohttp.WSMsgType.TEXT:
                    continue
                data = json.loads(msg.data)
                t = data.get("type")
                if t != "pong":
                    shown = dict(data)
                    if "sdp" in shown:
                        shown["sdp"] = f"<{len(shown['sdp'])} bytes>"
                    say("<-", json.dumps(shown))
                if t == "call_state":
                    cid = data["callId"]
                    st = data["state"]
                    if args.mode == "call" and state["call_id"] is None and st in ("ringing", "connecting"):
                        state["call_id"] = cid
                        await start_webrtc(cid)
                    if cid == state["call_id"] and st in ("ended", "declined", "busy", "no_answer", "failed"):
                        state["done"].set()
                    if cid == state["call_id"] and st == "active":
                        say("CALL ACTIVE — media should flow now")
                        tasks.append(asyncio.create_task(hangup_after(cid, args.duration)))
                        if args.toggle_video:
                            tasks.append(asyncio.create_task(toggler(cid)))
                elif t == "rtc_answer" and state["pc"] is not None and data.get("callId") == state["call_id"]:
                    await state["pc"].setRemoteDescription(RTCSessionDescription(sdp=data["sdp"], type="answer"))
                elif t == "incoming_call" and args.mode == "answer" and state["call_id"] is None:
                    state["call_id"] = data["callId"]
                    say(f"incoming call from {data.get('name')} (video={data.get('video')}) — answering")
                    await send({"type": "answer", "callId": data["callId"]})
                    await start_webrtc(data["callId"])
            state["done"].set()

        async def pinger():
            while True:
                await asyncio.sleep(20)
                await ws.send_json({"type": "ping"})

        async def hangup_after(cid, seconds):
            await asyncio.sleep(seconds)
            say(f"{seconds:.0f} s elapsed — hanging up")
            await send({"type": "hangup", "callId": cid})

        async def toggler(cid):
            enabled = True
            while True:
                await asyncio.sleep(10)
                enabled = not enabled
                await send({"type": "set_video", "callId": cid, "enabled": enabled})

        async def stats_printer():
            while True:
                await asyncio.sleep(5)
                if state["call_id"]:
                    say(stats.line())

        tasks = [asyncio.create_task(reader()), asyncio.create_task(pinger()), asyncio.create_task(stats_printer())]
        if args.mode == "call":
            await send({"type": "start_call", "contactId": args.contact, "video": args.video})

        try:
            if args.mode == "listen":
                await state["done"].wait()
            else:
                timeout = args.duration + 15 + (args.wait if args.mode == "answer" else 60)
                try:
                    await asyncio.wait_for(state["done"].wait(), timeout=timeout)
                except asyncio.TimeoutError:
                    if state["call_id"]:
                        await send({"type": "hangup", "callId": state["call_id"]})
                        await asyncio.sleep(1)
        except asyncio.CancelledError:
            pass
        finally:
            say(stats.line())
            for t in tasks:
                t.cancel()
            if state["recorder"] is not None:
                await state["recorder"].stop()
            if state["pc"] is not None:
                await state["pc"].close()
            await ws.close()
    return 0


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--url", default="ws://127.0.0.1:8080/portal")
    p.add_argument("--token", required=True, help="DEVICE_TOKEN")
    p.add_argument("--ice", help='ICE servers JSON, e.g. \'[{"urls":["turn:t:3478"],"username":"u","credential":"p"}]\'')
    p.add_argument("--record", help="save the media received from Telegram to this file (e.g. out.mp4)")
    p.add_argument("--no-video", dest="video", action="store_false", help="audio-only call")
    p.add_argument("--toggle-video", action="store_true", help="turn the camera off/on every 10 s (tests set_video)")
    sub = p.add_subparsers(dest="mode", required=True)
    c = sub.add_parser("call", help="start a call to a contact id (tg_<user id>)")
    c.add_argument("contact")
    c.add_argument("--duration", type=float, default=60, help="hang up after this many seconds of call")
    a = sub.add_parser("answer", help="wait for an incoming call and answer it")
    a.add_argument("--duration", type=float, default=60)
    a.add_argument("--wait", type=float, default=600, help="how long to wait for a call")
    sub.add_parser("listen", help="print events only")
    args = p.parse_args()
    try:
        return asyncio.run(run(args))
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    sys.exit(main())

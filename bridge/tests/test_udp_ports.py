import asyncio

import aioice.ice
from aiortc import RTCPeerConnection

from bridge.udp_ports import install_port_range, uninstall_port_range


async def test_candidates_use_port_range():
    try:
        install_port_range(41000, 41020)
        pc = RTCPeerConnection()
        pc.addTransceiver("audio")
        await asyncio.wait_for(pc.setLocalDescription(await pc.createOffer()), 15)
        ports = [int(line.split()[5]) for line in pc.localDescription.sdp.splitlines()
                 if line.startswith("a=candidate") and " host" in line]
        assert ports and all(41000 <= p <= 41020 for p in ports), ports
        await pc.close()
    finally:
        uninstall_port_range()
        assert aioice.ice.asyncio is asyncio

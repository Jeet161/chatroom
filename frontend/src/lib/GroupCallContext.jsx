import { createContext, useContext, useRef, useState, useEffect } from "react";
import { socket } from "./socket";

const GroupCallContext = createContext(null);

const ICE_SERVERS = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };

export function GroupCallProvider({ children }) {
  const [inCall, setInCall] = useState(false);
  const [callRoomId, setCallRoomId] = useState(null);
  const [callType, setCallType] = useState("video");
  const [localStream, setLocalStream] = useState(null);
  const [peers, setPeers] = useState({}); // { socketId: { username, stream } }
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);

  const pcsRef = useRef({}); // socketId -> RTCPeerConnection
  const localStreamRef = useRef(null);
  const screenStreamRef = useRef(null);

  const createPeerConnection = (targetSocketId, username) => {
    const pc = new RTCPeerConnection(ICE_SERVERS);

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        socket.emit("group_call:signal", {
          toSocketId: targetSocketId,
          data: { type: "ice-candidate", candidate: e.candidate },
        });
      }
    };

    pc.ontrack = (e) => {
      setPeers((prev) => ({
        ...prev,
        [targetSocketId]: { ...prev[targetSocketId], username, stream: e.streams[0] },
      }));
    };

    pc.onconnectionstatechange = () => {
      if (["disconnected", "failed", "closed"].includes(pc.connectionState)) {
        removePeer(targetSocketId);
      }
    };

    const currentStream = screenStreamRef.current || localStreamRef.current;
    if (currentStream) {
      currentStream.getTracks().forEach((track) => pc.addTrack(track, currentStream));
    }

    pcsRef.current[targetSocketId] = pc;
    return pc;
  };

  const removePeer = (socketId) => {
    pcsRef.current[socketId]?.close();
    delete pcsRef.current[socketId];
    setPeers((prev) => {
      const next = { ...prev };
      delete next[socketId];
      return next;
    });
  };

  const joinGroupCall = async (roomId, type) => {
    try {
      const constraints = type === "video" ? { video: true, audio: true } : { video: false, audio: true };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      localStreamRef.current = stream;
      setLocalStream(stream);
      setCallType(type);
      setCallRoomId(roomId);
      setInCall(true);
      socket.emit("group_call:join", { roomId, callType: type });
    } catch (err) {
      console.error("Could not join group call:", err);
      alert("Couldn't access your camera/microphone.");
    }
  };

  const leaveGroupCall = () => {
    socket.emit("group_call:leave", { roomId: callRoomId });
    Object.keys(pcsRef.current).forEach(removePeer);
    
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;

    setLocalStream(null);
    setPeers({});
    setInCall(false);
    setCallRoomId(null);
    setMuted(false);
    setCameraOff(false);
    setIsScreenSharing(false);
  };

  const toggleMute = () => {
    const stream = screenStreamRef.current || localStreamRef.current;
    stream?.getAudioTracks().forEach((t) => (t.enabled = muted));
    setMuted((m) => !m);
  };

  const toggleCamera = () => {
    const stream = screenStreamRef.current || localStreamRef.current;
    stream?.getVideoTracks().forEach((t) => (t.enabled = cameraOff));
    setCameraOff((c) => !c);
  };

  const startScreenShare = async () => {
    if (isScreenSharing) {
      // Stop sharing screen, switch back to camera
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      setIsScreenSharing(false);

      // Re-add camera tracks to peer connections
      if (localStreamRef.current) {
        setLocalStream(localStreamRef.current);
        Object.values(pcsRef.current).forEach((pc) => {
          const senders = pc.getSenders();
          localStreamRef.current.getTracks().forEach((track) => {
            const sender = senders.find((s) => s.track?.kind === track.kind);
            if (sender) sender.replaceTrack(track);
          });
        });
      }
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      screenStreamRef.current = stream;
      setLocalStream(stream);
      setIsScreenSharing(true);

      // When user clicks "Stop Sharing" browser banner:
      stream.getVideoTracks()[0].onended = () => {
        startScreenShare(); // switches back
      };

      // Replace track for active peer connections
      Object.values(pcsRef.current).forEach((pc) => {
        const senders = pc.getSenders();
        stream.getTracks().forEach((track) => {
          const sender = senders.find((s) => s.track?.kind === track.kind);
          if (sender) sender.replaceTrack(track);
        });
      });
    } catch (err) {
      console.error("Screen share failed:", err);
    }
  };

  useEffect(() => {
    const onExisting = ({ participants }) => {
      const placeholders = {};
      participants.forEach((p) => {
        placeholders[p.socketId] = { username: p.username, stream: null };
      });
      setPeers((prev) => ({ ...prev, ...placeholders }));
    };

    const onNewParticipant = async ({ socketId, username }) => {
      const pc = createPeerConnection(socketId, username);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit("group_call:signal", { toSocketId: socketId, data: { type: "offer", offer } });
      setPeers((prev) => ({ ...prev, [socketId]: { username, stream: null } }));
    };

    const onSignal = async ({ fromSocketId, fromUsername, data }) => {
      let pc = pcsRef.current[fromSocketId];

      if (data.type === "offer") {
        if (!pc) pc = createPeerConnection(fromSocketId, fromUsername);
        await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit("group_call:signal", { toSocketId: fromSocketId, data: { type: "answer", answer } });
      } else if (data.type === "answer") {
        await pc?.setRemoteDescription(new RTCSessionDescription(data.answer));
      } else if (data.type === "ice-candidate") {
        try {
          await pc?.addIceCandidate(new RTCIceCandidate(data.candidate));
        } catch (err) {
          console.error("Failed to add ICE candidate:", err);
        }
      }
    };

    const onParticipantLeft = ({ socketId }) => removePeer(socketId);

    socket.on("group_call:existing_participants", onExisting);
    socket.on("group_call:new_participant", onNewParticipant);
    socket.on("group_call:signal", onSignal);
    socket.on("group_call:participant_left", onParticipantLeft);

    return () => {
      socket.off("group_call:existing_participants", onExisting);
      socket.off("group_call:new_participant", onNewParticipant);
      socket.off("group_call:signal", onSignal);
      socket.off("group_call:participant_left", onParticipantLeft);
    };
  }, []);

  return (
    <GroupCallContext.Provider
      value={{
        inCall,
        callRoomId,
        callType,
        localStream,
        peers,
        muted,
        cameraOff,
        isScreenSharing,
        joinGroupCall,
        leaveGroupCall,
        toggleMute,
        toggleCamera,
        startScreenShare,
      }}
    >
      {children}
    </GroupCallContext.Provider>
  );
}

export function useGroupCall() {
  return useContext(GroupCallContext);
}

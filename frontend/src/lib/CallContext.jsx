import { createContext, useContext, useEffect, useRef, useState } from "react";
import { socket } from "./socket";

const CallContext = createContext(null);

// Free public STUN server (Google's) — helps two browsers discover how to
// reach each other directly. Works for most home networks. Some networks
// with strict firewalls may need a TURN relay server to connect reliably —
// that's a paid-at-scale piece we can add later if a specific call fails.
const ICE_SERVERS = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };

export function CallProvider({ children }) {
  // "idle" | "calling" | "ringing" | "in-call"
  const [callState, setCallState] = useState("idle");
  const [callType, setCallType] = useState("video"); // "video" | "audio"
  const [remoteUser, setRemoteUser] = useState(null); // { id, username }
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);

  const pcRef = useRef(null);
  const pendingOfferRef = useRef(null);
  const remoteUserIdRef = useRef(null);

  const cleanup = () => {
    pcRef.current?.close();
    pcRef.current = null;
    localStream?.getTracks().forEach((t) => t.stop());
    setLocalStream(null);
    setRemoteStream(null);
    setCallState("idle");
    setRemoteUser(null);
    setMuted(false);
    setCameraOff(false);
    pendingOfferRef.current = null;
    remoteUserIdRef.current = null;
  };

  const createPeerConnection = (targetUserId) => {
    const pc = new RTCPeerConnection(ICE_SERVERS);

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        socket.emit("call:ice-candidate", { toUserId: targetUserId, candidate: e.candidate });
      }
    };

    pc.ontrack = (e) => {
      setRemoteStream(e.streams[0]);
    };

    pc.onconnectionstatechange = () => {
      if (["disconnected", "failed", "closed"].includes(pc.connectionState)) {
        cleanup();
      }
    };

    pcRef.current = pc;
    return pc;
  };

  const getMedia = async (type) => {
    const constraints = type === "video" ? { video: true, audio: true } : { video: false, audio: true };
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    setLocalStream(stream);
    return stream;
  };

  // Start an outgoing call
  const startCall = async (targetUser, type) => {
    try {
      setCallType(type);
      setRemoteUser(targetUser);
      remoteUserIdRef.current = targetUser.id;
      setCallState("calling");

      const stream = await getMedia(type);
      const pc = createPeerConnection(targetUser.id);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      socket.emit("call:invite", { toUserId: targetUser.id, offer, callType: type });
    } catch (err) {
      console.error("Could not start call:", err);
      cleanup();
    }
  };

  // Accept an incoming call
  const acceptCall = async () => {
    try {
      const { offer, fromUserId } = pendingOfferRef.current;
      const stream = await getMedia(callType);
      const pc = createPeerConnection(fromUserId);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      socket.emit("call:answer", { toUserId: fromUserId, answer });
      setCallState("in-call");
    } catch (err) {
      console.error("Could not accept call:", err);
      declineCall();
    }
  };

  const declineCall = () => {
    if (remoteUserIdRef.current) {
      socket.emit("call:decline", { toUserId: remoteUserIdRef.current });
    }
    cleanup();
  };

  const endCall = () => {
    if (remoteUserIdRef.current) {
      socket.emit("call:end", { toUserId: remoteUserIdRef.current });
    }
    cleanup();
  };

  const toggleMute = () => {
    localStream?.getAudioTracks().forEach((t) => (t.enabled = muted));
    setMuted((m) => !m);
  };

  const toggleCamera = () => {
    localStream?.getVideoTracks().forEach((t) => (t.enabled = cameraOff));
    setCameraOff((c) => !c);
  };

  useEffect(() => {
    const onIncoming = ({ fromUserId, fromUsername, offer, callType: type }) => {
      // If already busy, auto-decline
      if (callState !== "idle") {
        socket.emit("call:decline", { toUserId: fromUserId });
        return;
      }
      pendingOfferRef.current = { offer, fromUserId };
      remoteUserIdRef.current = fromUserId;
      setCallType(type);
      setRemoteUser({ id: fromUserId, username: fromUsername });
      setCallState("ringing");
    };

    const onAnswered = async ({ answer }) => {
      await pcRef.current?.setRemoteDescription(new RTCSessionDescription(answer));
      setCallState("in-call");
    };

    const onIceCandidate = async ({ candidate }) => {
      try {
        await pcRef.current?.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.error("Failed to add ICE candidate:", err);
      }
    };

    const onDeclined = () => cleanup();
    const onEnded = () => cleanup();

    socket.on("call:incoming", onIncoming);
    socket.on("call:answered", onAnswered);
    socket.on("call:ice-candidate", onIceCandidate);
    socket.on("call:declined", onDeclined);
    socket.on("call:ended", onEnded);

    return () => {
      socket.off("call:incoming", onIncoming);
      socket.off("call:answered", onAnswered);
      socket.off("call:ice-candidate", onIceCandidate);
      socket.off("call:declined", onDeclined);
      socket.off("call:ended", onEnded);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callState]);

  return (
    <CallContext.Provider
      value={{
        callState,
        callType,
        remoteUser,
        localStream,
        remoteStream,
        muted,
        cameraOff,
        startCall,
        acceptCall,
        declineCall,
        endCall,
        toggleMute,
        toggleCamera,
      }}
    >
      {children}
    </CallContext.Provider>
  );
}

export function useCall() {
  return useContext(CallContext);
}

import { useEffect, useRef } from "react";
import { useCall } from "../lib/CallContext";

export default function CallOverlay() {
  const {
    callState,
    callType,
    remoteUser,
    localStream,
    remoteStream,
    muted,
    cameraOff,
    acceptCall,
    declineCall,
    endCall,
    toggleMute,
    toggleCamera,
  } = useCall();

  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const remoteAudioRef = useRef(null);

  useEffect(() => {
    if (localVideoRef.current && localStream) localVideoRef.current.srcObject = localStream;
  }, [localStream]);

  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) remoteVideoRef.current.srcObject = remoteStream;
    if (remoteAudioRef.current && remoteStream) remoteAudioRef.current.srcObject = remoteStream;
  }, [remoteStream]);

  if (callState === "idle") return null;

  // Incoming call ringing screen
  if (callState === "ringing") {
    return (
      <div className="fixed inset-0 bg-[#07050d]/95 z-50 flex flex-col items-center justify-center text-white px-4 relative overflow-hidden">
        {/* Glow ambient background */}
        <div className="absolute w-96 h-96 ambient-glow rounded-full pointer-events-none"></div>

        <div className="glass-panel p-8 rounded-3xl w-full max-w-sm flex flex-col items-center shadow-2xl border border-white/5 relative z-10">
          <div className="w-20 h-20 rounded-full purple-gradient-bg flex items-center justify-center text-2xl font-bold mb-4 shadow-lg border border-purple-400/20 uppercase">
            {remoteUser?.username?.[0]}
          </div>
          <p className="text-xl font-bold tracking-tight mb-1 text-white">{remoteUser?.username}</p>
          <p className="text-xs text-purple-300 mb-8 animate-pulse">Incoming {callType} call...</p>
          
          <div className="flex gap-6">
            <button
              onClick={declineCall}
              className="bg-red-600 hover:bg-red-700 text-white rounded-2xl w-14 h-14 flex items-center justify-center text-xl shadow-lg shadow-red-600/35 transition-all hover:scale-105"
              title="Decline"
            >
              ✕
            </button>
            <button
              onClick={acceptCall}
              className="bg-emerald-500 hover:bg-emerald-600 text-white rounded-2xl w-14 h-14 flex items-center justify-center text-xl shadow-lg shadow-emerald-500/35 transition-all hover:scale-105"
              title="Accept"
            >
              ✓
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Outgoing call — waiting for answer
  if (callState === "calling") {
    return (
      <div className="fixed inset-0 bg-[#07050d]/95 z-50 flex flex-col items-center justify-center text-white px-4 relative overflow-hidden">
        {/* Glow ambient background */}
        <div className="absolute w-96 h-96 ambient-glow rounded-full pointer-events-none"></div>

        <div className="glass-panel p-8 rounded-3xl w-full max-w-sm flex flex-col items-center shadow-2xl border border-white/5 relative z-10">
          <div className="w-20 h-20 rounded-full purple-gradient-bg flex items-center justify-center text-2xl font-bold mb-4 animate-pulse shadow-lg border border-purple-400/20 uppercase">
            {remoteUser?.username?.[0]}
          </div>
          <p className="text-xl font-bold tracking-tight mb-1 text-white">{remoteUser?.username}</p>
          <p className="text-xs text-purple-300 mb-8">Outgoing call, waiting to connect...</p>
          
          <button
            onClick={endCall}
            className="bg-red-600 hover:bg-red-700 text-white rounded-2xl w-14 h-14 flex items-center justify-center text-xl shadow-lg shadow-red-600/35 transition-all hover:scale-105"
            title="Cancel Call"
          >
            ✕
          </button>
        </div>
      </div>
    );
  }

  // Active call
  return (
    <div className="fixed inset-0 bg-[#07050d] z-50 flex flex-col text-white">
      <audio ref={remoteAudioRef} autoPlay hidden={callType === "video"} />

      {/* Main Stream Area */}
      <div className="flex-1 relative flex items-center justify-center p-4">
        {callType === "video" ? (
          <div className="w-full h-full max-w-5xl relative rounded-3xl overflow-hidden shadow-2xl border border-white/5 bg-[#0f0b1e]">
            {/* Remote video background fill */}
            <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full object-cover rounded-3xl" />
            
            {/* Float PIP Local camera window */}
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className="absolute bottom-6 right-6 w-32 h-44 object-cover rounded-2xl border-2 border-white/10 shadow-2xl transition-all"
            />
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center glass-panel p-10 rounded-3xl shadow-2xl border border-white/5">
            <div className="w-24 h-24 rounded-full purple-gradient-bg flex items-center justify-center text-3xl font-bold mb-4 shadow-lg border border-purple-400/20 uppercase">
              {remoteUser?.username?.[0]}
            </div>
            <p className="text-xl font-bold tracking-tight text-white">{remoteUser?.username}</p>
            <p className="text-xs text-purple-300 mt-1">In voice call</p>
          </div>
        )}
      </div>

      {/* Controller actions bar */}
      <div className="p-6 flex justify-center items-center gap-4 bg-[#0f0b1e]/90 border-t border-white/5 glass-panel">
        
        {/* Toggle Mute */}
        <button
          onClick={toggleMute}
          className={`rounded-2xl w-12 h-12 flex items-center justify-center transition-all ${
            muted ? "bg-red-500/20 text-red-300 border border-red-500/30" : "bg-white/5 hover:bg-white/10 text-white border border-white/10"
          }`}
          title="Mute Microphone"
        >
          {muted ? "🔇" : "🎙️"}
        </button>

        {/* Toggle Video Camera */}
        {callType === "video" && (
          <button
            onClick={toggleCamera}
            className={`rounded-2xl w-12 h-12 flex items-center justify-center transition-all ${
              cameraOff ? "bg-red-500/20 text-red-300 border border-red-500/30" : "bg-white/5 hover:bg-white/10 text-white border border-white/10"
            }`}
            title="Toggle Video"
          >
            {cameraOff ? "📷" : "🎥"}
          </button>
        )}

        {/* Decline/Hangup Call */}
        <button
          onClick={endCall}
          className="bg-red-600 hover:bg-red-700 text-white rounded-2xl w-14 h-14 flex items-center justify-center text-xl shadow-lg shadow-red-600/30 transition-all hover:scale-105"
          title="Hang Up"
        >
          ✕
        </button>
      </div>
    </div>
  );
}

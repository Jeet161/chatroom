import { useEffect, useRef } from "react";
import { useGroupCall } from "../lib/GroupCallContext";

function Tile({ stream, username, muted: isMutedTile, isLocal, callType }) {
  const videoRef = useRef(null);
  useEffect(() => {
    if (videoRef.current && stream) videoRef.current.srcObject = stream;
  }, [stream]);

  return (
    <div className="bg-[#0f0b1e]/90 rounded-2xl overflow-hidden relative aspect-video flex items-center justify-center border border-white/5 shadow-2xl glass-card">
      {callType === "video" && stream ? (
        <video ref={videoRef} autoPlay playsInline muted={isLocal} className="w-full h-full object-cover rounded-2xl" />
      ) : (
        <div className="w-16 h-16 rounded-full purple-gradient-bg flex items-center justify-center text-xl font-bold text-white shadow-lg border border-purple-400/20 uppercase">
          {username?.[0] || "?"}
        </div>
      )}
      <span className="absolute bottom-2 left-3 text-[10px] font-bold text-white bg-black/60 backdrop-blur px-2.5 py-1 rounded-lg">
        {isLocal ? "You (Presenter)" : username || "Connecting..."}
      </span>
    </div>
  );
}

export default function GroupCallOverlay() {
  const { inCall, callType, localStream, peers, muted, cameraOff, isScreenSharing, leaveGroupCall, toggleMute, toggleCamera, startScreenShare } =
    useGroupCall();

  if (!inCall) return null;

  const peerEntries = Object.entries(peers);

  return (
    <div className="fixed inset-0 bg-[#07050d] z-50 flex flex-col text-white">
      {/* Active Call Header */}
      <header className="p-4 border-b border-white/5 flex justify-between items-center glass-panel">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse"></span>
          <span className="text-xs font-bold uppercase tracking-wider text-purple-300">Live Group Call Session</span>
        </div>
        <div className="text-xs text-gray-400">
          Participants: {peerEntries.length + 1}
        </div>
      </header>

      {/* Conference Room Tiles Grid */}
      <div className="flex-1 p-6 grid grid-cols-1 md:grid-cols-2 gap-4 content-start overflow-y-auto max-w-5xl mx-auto w-full">
        <Tile stream={localStream} username="You" isLocal callType={callType} />
        {peerEntries.map(([socketId, p]) => (
          <Tile key={socketId} stream={p.stream} username={p.username} callType={callType} />
        ))}
      </div>

      {/* Call controls panel */}
      <div className="p-6 flex justify-center items-center gap-4 bg-[#0f0b1e]/90 border-t border-white/5 glass-panel">
        
        {/* Toggle Mute */}
        <button
          onClick={toggleMute}
          className={`rounded-2xl w-12 h-12 flex items-center justify-center transition-all ${
            muted ? "bg-red-500/20 text-red-300 border border-red-500/30" : "bg-white/5 hover:bg-white/10 text-white border border-white/10"
          }`}
          title="Mute microphone"
        >
          {muted ? "🔇" : "🎙️"}
        </button>

        {/* Toggle Video */}
        {callType === "video" && (
          <button
            onClick={toggleCamera}
            className={`rounded-2xl w-12 h-12 flex items-center justify-center transition-all ${
              cameraOff ? "bg-red-500/20 text-red-300 border border-red-500/30" : "bg-white/5 hover:bg-white/10 text-white border border-white/10"
            }`}
            title="Toggle video camera"
          >
            {cameraOff ? "📷" : "🎥"}
          </button>
        )}

        {/* Screen sharing toggles */}
        {callType === "video" && (
          <button
            onClick={startScreenShare}
            className={`rounded-2xl w-12 h-12 flex items-center justify-center transition-all ${
              isScreenSharing ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30" : "bg-white/5 hover:bg-white/10 text-white border border-white/10"
            }`}
            title="Share screen"
          >
            🖥️
          </button>
        )}

        {/* Hang up button */}
        <button
          onClick={leaveGroupCall}
          className="bg-red-600 hover:bg-red-700 text-white rounded-2xl w-14 h-14 flex items-center justify-center text-xl shadow-lg shadow-red-600/30 transition-all hover:scale-[1.03]"
          title="Hang up"
        >
          ✕
        </button>
      </div>
    </div>
  );
}

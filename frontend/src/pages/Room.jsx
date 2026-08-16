import { useEffect, useRef, useState, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { api, uploadFile, mediaUrl } from "../lib/api";
import { socket } from "../lib/socket";
import { useAuth } from "../lib/AuthContext";
import { useCall } from "../lib/CallContext";
import { useGroupCall } from "../lib/GroupCallContext";

const REACTION_EMOJIS = ["👍","❤️","😂","😮","🎉","🔥"];

/* ── Markdown helper ── */
function parseMarkdown(text) {
  if (!text) return "";
  return text
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") // escape HTML
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>") // bold **text**
    .replace(/\*(.*?)\*/g, "<em>$1</em>") // italic *text*
    .replace(/_(.*?)_/g, "<em>$1</em>") // italic _text_
    .replace(/~(.*?)~/g, "<del>$1</del>") // strikethrough ~text~
    .replace(/`(.*?)`/g, "<code class='bg-black/5 text-[#2b5748] rounded px-1 font-mono text-[10px]'>$1</code>"); // code `text`
}

/* ── helpers ── */
function fmtTime(iso) {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function fmtDate(iso) {
  const d = new Date(iso);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return "Today";
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

/* ── Avatar helper ── */
function Avatar({ user, size = "sm" }) {
  const cls = size === "md" ? "w-10 h-10" : "w-8 h-8";
  if (user?.avatarUrl) {
    return <img src={mediaUrl(user.avatarUrl)} className={`${cls} rounded-full object-cover border border-gray-100 flex-shrink-0`} alt="" />;
  }
  return (
    <div className={`${cls} rounded-full bg-[#eef5f2] flex items-center justify-center text-[10px] font-bold text-[#2b5748] uppercase flex-shrink-0 border border-gray-100`}>
      {user?.username?.slice(0,2)}
    </div>
  );
}

export default function Room() {
  const { id: roomId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { startCall } = useCall();
  const { joinGroupCall, inCall: inGroupCall } = useGroupCall();

  const [room, setRoom]         = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft]       = useState("");
  const [typingUsers, setTypingUsers] = useState(new Set());
  const [openPickerFor, setOpenPickerFor] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [showSearch, setShowSearch]   = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const [replyingTo, setReplyingTo]   = useState(null);
  const [editingMsg, setEditingMsg]   = useState(null);
  const [editDraft, setEditDraft]     = useState("");
  const [readReceipts, setReadReceipts] = useState({});
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [toasts, setToasts] = useState([]);

  const bottomRef     = useRef(null);
  const fileInputRef  = useRef(null);
  const mediaRecRef   = useRef(null);
  const audioChunks   = useRef([]);
  const recTimerRef   = useRef(null);
  const typingTimers  = useRef({});

  const addToast = useCallback((msg, type = "info") => {
    const id = Date.now();
    setToasts(p => [...p, { id, msg, type }]);
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), 3500);
  }, []);

  /* ── initial load ── */
  useEffect(() => {
    let active = true;
    const setup = async () => {
      const [roomRes, msgRes] = await Promise.all([
        api.get(`/rooms/${roomId}`).catch(() => null),
        api.get(`/rooms/${roomId}/messages`).catch(() => ({ data: [] })),
      ]);
      if (!active) return;
      if (roomRes) setRoom(roomRes.data);
      setMessages(msgRes.data);
      await api.post(`/rooms/${roomId}/join`).catch(() => {});
      socket.emit("join_room", { roomId });
    };
    setup();
    return () => { active = false; socket.emit("leave_room", { roomId }); };
  }, [roomId]);

  /* ── socket events ── */
  useEffect(() => {
    const onNew = (m) => {
      if (m.roomId !== roomId) return;
      setMessages(p => [...p, m]);
      socket.emit("mark_read", { roomId, messageId: m.id });
    };
    const onEdited   = (m) => { if (m.roomId === roomId) setMessages(p => p.map(x => x.id === m.id ? m : x)); };
    const onDeleted  = (m) => { if (m.roomId === roomId) setMessages(p => p.map(x => x.id === m.id ? m : x)); };
    const onReaction = (m) => { if (m.roomId === roomId) setMessages(p => p.map(x => x.id === m.id ? m : x)); };
    const onTyping   = ({ username }) => {
      setTypingUsers(s => new Set([...s, username]));
      clearTimeout(typingTimers.current[username]);
      typingTimers.current[username] = setTimeout(() => {
        setTypingUsers(s => { const n = new Set(s); n.delete(username); return n; });
      }, 2500);
    };
    const onReceipt = ({ userId, lastReadMessageId }) => {
      setReadReceipts(p => ({ ...p, [userId]: lastReadMessageId }));
    };
    const onError = ({ error }) => addToast(error, "error");

    socket.on("new_message",     onNew);
    socket.on("message_edited",  onEdited);
    socket.on("message_deleted", onDeleted);
    socket.on("reaction_updated", onReaction);
    socket.on("user_typing",     onTyping);
    socket.on("receipt_updated", onReceipt);
    socket.on("message_error",   onError);

    return () => {
      socket.off("new_message",     onNew);
      socket.off("message_edited",  onEdited);
      socket.off("message_deleted", onDeleted);
      socket.off("reaction_updated", onReaction);
      socket.off("user_typing",     onTyping);
      socket.off("receipt_updated", onReceipt);
      socket.off("message_error",   onError);
    };
  }, [roomId, addToast]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  /* ── search ── */
  const handleSearch = async (e) => {
    e.preventDefault();
    if (!searchQuery.trim()) { setSearchResults([]); return; }
    const res = await api.get(`/rooms/${roomId}/search?q=${encodeURIComponent(searchQuery.trim())}`).catch(() => ({ data: [] }));
    setSearchResults(res.data);
  };
  const clearSearch = () => { setSearchQuery(""); setSearchResults([]); setShowSearch(false); };

  /* ── send ── */
  const sendMessage = (e) => {
    e.preventDefault();
    if (!draft.trim()) return;
    socket.emit("send_message", { roomId, content: draft.trim(), parentId: replyingTo?.id || null });
    setDraft(""); setReplyingTo(null);
  };

  /* ── edit ── */
  const saveEdit = (e) => {
    e.preventDefault();
    if (!editDraft.trim()) return;
    socket.emit("edit_message", { messageId: editingMsg.id, content: editDraft.trim() });
    setEditingMsg(null); setEditDraft("");
  };

  /* ── delete ── */
  const deleteMessage = (msgId) => {
    if (!confirm("Delete this message?")) return;
    socket.emit("delete_message", { messageId: msgId });
    setOpenPickerFor(null);
  };

  /* ── typing ── */
  const handleTyping = (e) => {
    setDraft(e.target.value);
    socket.emit("typing", { roomId });
  };

  /* ── reactions ── */
  const toggleReaction = (messageId, emoji) => {
    socket.emit("toggle_reaction", { messageId, emoji });
    setOpenPickerFor(null);
  };
  const groupReactions = (reactions = []) => {
    const g = {};
    for (const r of reactions) {
      if (!g[r.emoji]) g[r.emoji] = { count: 0, mine: false };
      g[r.emoji].count++;
      if (r.user.id === user?.id) g[r.emoji].mine = true;
    }
    return g;
  };

  /* ── file upload ── */
  const handleFilePicked = async (e) => {
    const file = e.target.files[0]; e.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      const { url, type, name } = await uploadFile(file);
      socket.emit("send_message", { roomId, fileUrl: url, fileType: type, fileName: name, parentId: replyingTo?.id || null });
      setReplyingTo(null);
    } catch { addToast("Upload failed (max 25MB)", "error"); }
    finally { setUploading(false); }
  };

  /* ── voice recording ── */
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunks.current = [];
      recorder.ondataavailable = (e) => audioChunks.current.push(e.data);
      recorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        clearInterval(recTimerRef.current);
        setRecordingSeconds(0);
        const blob = new Blob(audioChunks.current, { type: "audio/webm" });
        const f = new File([blob], `voice-${Date.now()}.webm`, { type: "audio/webm" });
        setUploading(true);
        try {
          const { url, type, name } = await uploadFile(f);
          socket.emit("send_message", { roomId, fileUrl: url, fileType: type, fileName: name, parentId: replyingTo?.id || null });
          setReplyingTo(null);
        } finally { setUploading(false); }
      };
      recorder.start();
      mediaRecRef.current = recorder;
      setRecording(true);
      recTimerRef.current = setInterval(() => setRecordingSeconds(s => s + 1), 1000);
    } catch { addToast("Couldn't access microphone.", "error"); }
  };

  const stopRecording = () => { mediaRecRef.current?.stop(); setRecording(false); };

  /* ── receipt helpers ── */
  const getReaders = (msgId) => {
    const readers = [];
    Object.entries(readReceipts).forEach(([uid, lastId]) => {
      if (lastId === msgId && uid !== user?.id) {
        const m = room?.members.find(m => m.user.id === uid);
        if (m) readers.push(m.user);
      }
    });
    return readers;
  };

  /* ── message grouping (consecutive same sender) ── */
  const groupedMessages = (() => {
    const displayed = showSearch ? searchResults : messages;
    const out = [];
    let prev = null;
    for (const m of displayed) {
      const sameAuthor = prev && prev.user.id === m.user.id && !m.parent;
      const sameDay    = prev && fmtDate(prev.createdAt) === fmtDate(m.createdAt);
      if (!sameDay) out.push({ type: "date", label: fmtDate(m.createdAt) });
      out.push({ type: "msg", msg: m, grouped: !!sameAuthor });
      prev = m;
    }
    return out;
  })();

  const typingList = [...typingUsers].filter(u => u !== user?.username);

  return (
    <div className="h-screen flex flex-col bg-[#f4f8fa] text-[#273338] overflow-hidden max-w-md md:max-w-4xl lg:max-w-6xl mx-auto relative border-x border-gray-100 shadow-sm font-sans">
      
      {/* ── toast stack ── */}
      <div className="fixed top-4 right-4 z-[999] flex flex-col gap-2 max-w-xs">
        {toasts.map(t => (
          <div key={t.id} className="toast bg-white border border-gray-100 rounded-2xl px-4 py-3 shadow-xl text-xs flex items-center gap-2 font-semibold">
            <span>{t.type === "error" ? "🔴" : "ℹ️"}</span>{t.msg}
          </div>
        ))}
      </div>

      {/* ════════════════ TOP HEADER BAR ════════════════ */}
      <header className="flex-shrink-0 px-4 py-3 bg-white border-b border-gray-100 flex items-center justify-between sticky top-0 z-40">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={() => navigate("/")} className="text-[#2b5748] text-xl font-bold flex items-center justify-center p-1 hover:bg-gray-50 rounded-full" title="Back">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          
          <div className="relative">
            <div className="w-10 h-10 rounded-full bg-[#eef5f2] flex items-center justify-center text-sm font-bold text-[#2b5748]">
              {room?.name?.slice(0,2).toUpperCase() || "#"}
            </div>
            <span className="status-dot online border-white" />
          </div>
          
          <div className="min-w-0">
            <h1 className="text-sm font-extrabold text-[#273338] truncate leading-tight">{room?.name || "Loading…"}</h1>
            <p className="text-[10px] text-gray-500 font-bold mt-0.5">
              Active now
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Audio call shortcut */}
          <button 
            onClick={() => joinGroupCall(roomId, "audio")} 
            disabled={inGroupCall}
            className="w-9 h-9 rounded-full hover:bg-[#eef5f2] hover:text-[#2b5748] flex items-center justify-center text-gray-500 transition-colors"
            title="Audio call"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.94.725l.548 2.2a1 1 0 01-.321.988l-1.305.98a10.582 10.582 0 004.872 4.872l.98-1.305a1 1 0 01.988-.321l2.2.548a1 1 0 01.725.94V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
            </svg>
          </button>

          {/* Video call shortcut */}
          <button 
            onClick={() => joinGroupCall(roomId, "video")} 
            disabled={inGroupCall}
            className="w-9 h-9 rounded-full hover:bg-[#eef5f2] hover:text-[#2b5748] flex items-center justify-center text-gray-500 transition-colors"
            title="Video call"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
            </svg>
          </button>

          {/* Search within Room */}
          {showSearch ? (
            <form onSubmit={handleSearch} className="absolute inset-x-0 bg-white px-4 py-2 border-b border-gray-100 flex items-center gap-2 z-50">
              <input value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="Search room messages…" className="flex-1 glass-input rounded-xl px-3 py-1.5 text-xs focus:outline-none" autoFocus />
              <button type="submit" className="text-xs px-3 py-1.5 bg-[#2b5748] text-white rounded-xl font-bold">Go</button>
              <button type="button" onClick={clearSearch} className="text-xs text-gray-400">✕</button>
            </form>
          ) : (
            <button onClick={() => setShowSearch(true)} className="w-9 h-9 rounded-full hover:bg-gray-50 flex items-center justify-center text-gray-500" title="Search">
              🔍
            </button>
          )}

          <button onClick={() => setShowMembers(!showMembers)} className={`w-9 h-9 rounded-full flex items-center justify-center text-gray-500 hover:bg-gray-50 ${showMembers ? "bg-[#eef5f2] text-[#2b5748]" : ""}`} title="Members">
            👥
          </button>
        </div>
      </header>

      {/* Members side drawer overlay */}
      {showMembers && (
        <div className="absolute inset-y-14 right-0 w-64 bg-white border-l border-gray-100 shadow-2xl z-30 p-4 space-y-4 fade-up">
          <div className="flex items-center justify-between border-b border-gray-50 pb-2">
            <h3 className="text-xs font-black text-[#2b5748] uppercase tracking-wider">Room Members</h3>
            <span className="text-[10px] text-gray-400 font-bold">Invite Code: {room?.inviteCode}</span>
          </div>
          <div className="space-y-2 overflow-y-auto max-h-[75vh]">
            {room?.members?.map(m => (
              <div key={m.user.id} className="flex items-center gap-2 py-1.5">
                <Avatar user={m.user} size="sm" />
                <span className="text-xs font-bold text-[#273338] truncate flex-1">{m.user.username}</span>
                <span className={`w-2 h-2 rounded-full ${m.user.status === "online" ? "bg-emerald-500" : "bg-gray-300"}`} />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ════════════════ MESSAGE STREAM ════════════════ */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3.5 bg-[#f4f8fa]">
        {groupedMessages.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-center opacity-40 py-20">
            <span className="text-4xl mb-3">💬</span>
            <p className="text-xs font-semibold text-gray-400">{showSearch ? "No results" : "No messages yet — say hello!"}</p>
          </div>
        )}

        {groupedMessages.map((item, idx) => {
          if (item.type === "date") {
            return (
              <div key={`d-${idx}`} className="flex items-center gap-3 my-4">
                <div className="flex-1 h-[1px] bg-gray-100" />
                <span className="text-[9px] font-bold text-gray-400 uppercase tracking-widest px-1">{item.label}</span>
                <div className="flex-1 h-[1px] bg-gray-100" />
              </div>
            );
          }

          const { msg: m, grouped } = item;
          const mine = m.user.id === user?.id;
          const isDeleted = m.deletedAt != null;
          const rxGroups  = groupReactions(m.reactions);
          const readers   = getReaders(m.id);

          return (
            <div key={m.id} className={`group flex items-end gap-2.5 ${mine ? "flex-row-reverse" : "flex-row"} ${grouped ? "mt-0.5" : "mt-3"}`}>

              {/* avatar (hidden when grouped) */}
              <div className="flex-shrink-0 w-8">
                {!grouped && !mine && <Avatar user={m.user} size="sm" />}
              </div>

              <div className={`flex flex-col max-w-[70%] ${mine ? "items-end" : "items-start"}`}>

                {/* username + time (only first in group) */}
                {!grouped && !mine && (
                  <div className="flex items-baseline gap-1.5 mb-1 px-1">
                    <span className="text-[10px] font-bold text-[#618764]">{m.user.username}</span>
                    <span className="text-[8px] text-gray-400 font-bold">{fmtTime(m.createdAt)}</span>
                  </div>
                )}

                {/* reply preview */}
                {m.parent && (
                  <div className={`flex items-center gap-1.5 text-[10px] text-gray-500 bg-[#eef5f2] border border-gray-100 rounded-xl px-2.5 py-1 mb-1 max-w-full ${mine ? "flex-row-reverse" : ""}`}>
                    <span className="font-bold text-[#2b5748]">{m.parent.user.username}:</span>
                    <span className="truncate max-w-[150px]">{m.parent.content}</span>
                  </div>
                )}

                {/* bubble */}
                <div className={`msg-bubble ${mine ? "mine" : "theirs"} relative shadow-sm`}>
                  {/* file display */}
                  {!isDeleted && m.fileType === "image" && (
                    <img src={mediaUrl(m.fileUrl)} alt={m.fileName} className="rounded-xl max-w-full max-h-64 mb-1.5 border border-gray-100 block" />
                  )}
                  {!isDeleted && m.fileType === "video" && (
                    <video src={mediaUrl(m.fileUrl)} controls className="rounded-xl max-w-full max-h-52 mb-1.5 border border-gray-100 block" />
                  )}
                  {!isDeleted && m.fileType === "audio" && (
                    <audio src={mediaUrl(m.fileUrl)} controls className="mb-1.5 w-56 block" />
                  )}
                  {!isDeleted && m.fileType === "file" && (
                    <a href={mediaUrl(m.fileUrl)} target="_blank" rel="noreferrer" className={`flex items-center gap-2 text-xs font-bold mb-1.5 hover:underline ${mine ? "text-white" : "text-[#2b5748]"}`}>
                      📎 <span>{m.fileName}</span>
                    </a>
                  )}

                  {/* text */}
                  {isDeleted
                    ? <span className="text-xs text-gray-400 italic">Message deleted</span>
                    : <span className="break-words whitespace-pre-wrap leading-relaxed" dangerouslySetInnerHTML={{ __html: parseMarkdown(m.content) }} />
                  }

                  {/* edited */}
                  {m.editedAt && !isDeleted && (
                    <span className="text-[8px] opacity-60 block mt-1">(edited)</span>
                  )}

                  {/* hover actions */}
                  {!isDeleted && (
                    <div className={`opacity-0 group-hover:opacity-100 absolute -top-4.5 flex gap-1 bg-white border border-gray-100 rounded-xl px-1.5 py-0.5 shadow z-20 transition-opacity ${mine ? "right-0" : "left-0"}`}>
                      <button onClick={() => setReplyingTo(m)} className="text-[10px] text-gray-500 hover:text-[#2b5748]" title="Reply">↩</button>
                      <button onClick={() => setOpenPickerFor(openPickerFor === m.id ? null : m.id)} className="text-[10px]" title="React">😊</button>
                      <button onClick={() => { navigator.clipboard.writeText(m.content); addToast("Copied to clipboard", "success"); }} className="text-[10px]" title="Copy">📋</button>
                      {mine && <>
                        <button onClick={() => { setEditingMsg(m); setEditDraft(m.content); setOpenPickerFor(null); }} className="text-[10px]" title="Edit">✏️</button>
                        <button onClick={() => deleteMessage(m.id)} className="text-[10px] text-red-500" title="Delete">🗑</button>
                      </>}
                    </div>
                  )}

                  {/* emoji picker */}
                  {openPickerFor === m.id && (
                    <div className={`absolute z-30 bg-white border border-gray-100 rounded-2xl shadow-xl px-2 py-1 flex gap-1.5 ${mine ? "right-0" : "left-0"} -top-11`}>
                      {REACTION_EMOJIS.map(emoji => (
                        <button key={emoji} onClick={() => toggleReaction(m.id, emoji)} className="text-sm hover:scale-125 transition">
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* reactions */}
                {Object.keys(rxGroups).length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1 px-1">
                    {Object.entries(rxGroups).map(([emoji, { count, mine: m2 }]) => (
                      <button key={emoji} onClick={() => toggleReaction(m.id, emoji)} className={`text-[10px] rounded-full px-2 py-0.5 border transition ${m2 ? "bg-[#eef5f2] border-[#2b5748]/30 text-[#2b5748]" : "bg-white border-gray-100 text-gray-500 hover:bg-gray-50"}`}>
                        {emoji} {count}
                      </button>
                    ))}
                  </div>
                )}

                {/* read receipts & double check */}
                <div className="flex items-center gap-1.5 mt-0.5 px-1 justify-end w-full">
                  <span className="text-[8px] text-gray-400 font-bold">{fmtTime(m.createdAt)}</span>
                  {mine && (
                    <span className="text-[#2b5748] text-[9px] font-bold" title="Read by members">✓✓</span>
                  )}
                  {readers.length > 0 && (
                    <div className="flex -space-x-1.5 items-center">
                      {readers.slice(0,2).map(r => <Avatar key={r.id} user={r} size="xs" />)}
                      {readers.length > 2 && <span className="text-[8px] text-gray-400 font-bold ml-1">+{readers.length - 2}</span>}
                    </div>
                  )}
                </div>

              </div>
            </div>
          );
        })}
        <div ref={bottomRef} className="h-2" />
      </div>

      {/* typing indicator */}
      <div className="h-5 px-4 flex items-center bg-[#f4f8fa]">
        {typingList.length > 0 && (
          <div className="flex items-center gap-1.5 text-[10px] text-[#2b5748] font-semibold">
            <div className="flex gap-0.5">
              <span className="typing-dot w-1 h-1 bg-[#2b5748] rounded-full" />
              <span className="typing-dot w-1 h-1 bg-[#2b5748] rounded-full" />
              <span className="typing-dot w-1 h-1 bg-[#2b5748] rounded-full" />
            </div>
            <span>{typingList.join(", ")} typing…</span>
          </div>
        )}
      </div>

      {/* ════════════════ BOTTOM COMPOSE / INPUT AREA ════════════════ */}
      <div className="flex-shrink-0 bg-white border-t border-gray-100 p-3 space-y-2 sticky bottom-0 z-40">
        
        {/* edit bar */}
        {editingMsg && (
          <form onSubmit={saveEdit} className="flex gap-2 items-center bg-gray-50 rounded-2xl px-3 py-2 border-l-4 border-[#2b5748]">
            <span className="text-[9px] text-[#2b5748] font-bold flex-shrink-0">Editing</span>
            <input value={editDraft} onChange={e => setEditDraft(e.target.value)} autoFocus className="flex-1 bg-transparent text-xs focus:outline-none" />
            <button type="submit" className="text-xs px-2.5 py-1 bg-[#2b5748] text-white rounded-lg font-bold">Save</button>
            <button type="button" onClick={() => setEditingMsg(null)} className="text-[10px] text-gray-400">Cancel</button>
          </form>
        )}

        {/* reply preview bar */}
        {replyingTo && (
          <div className="flex items-center justify-between bg-[#eef5f2] rounded-2xl px-3 py-2 border-l-4 border-[#2b5748]">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[#2b5748] text-xs">↩</span>
              <span className="text-[10px] text-gray-600 truncate">
                <span className="font-bold text-[#2b5748]">@{replyingTo.user.username}</span> — {replyingTo.content || replyingTo.fileName || "Attachment"}
              </span>
            </div>
            <button onClick={() => setReplyingTo(null)} className="text-gray-400 hover:text-gray-600 text-xs">✕</button>
          </div>
        )}

        {/* uploading bar */}
        {uploading && (
          <div className="px-3 py-1.5 bg-[#eef5f2] rounded-2xl flex items-center gap-2 text-xs text-[#2b5748] font-bold">
            <span className="inline-block w-3 h-3 rounded-full border-2 border-[#2b5748] border-t-transparent animate-spin" />
            Uploading attachment…
          </div>
        )}

        {/* composer form */}
        <form onSubmit={sendMessage} className="flex items-center gap-2">
          <input ref={fileInputRef} type="file" hidden onChange={handleFilePicked} />

          {/* Plus icon button for attachments */}
          <button 
            type="button" 
            onClick={() => fileInputRef.current?.click()} 
            className="w-9 h-9 rounded-full bg-gray-50 hover:bg-gray-100 flex items-center justify-center text-gray-500 font-bold transition-colors"
            title="Attach file"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
            </svg>
          </button>

          {/* Text compose input */}
          <div className="flex-1 relative bg-gray-50 rounded-2xl flex items-center px-3 py-2 border border-transparent focus-within:border-gray-200">
            <input
              value={draft}
              onChange={handleTyping}
              onKeyDown={e => { if (e.key === "Escape") { setReplyingTo(null); setEditingMsg(null); } }}
              placeholder={recording ? "Recording audio…" : replyingTo ? `Reply to @${replyingTo.user.username}…` : `Type a message…`}
              disabled={recording}
              className="flex-1 bg-transparent text-xs text-[#273338] placeholder-gray-400 focus:outline-none min-w-0"
            />
            {/* Smile icon inside input */}
            <button 
              type="button"
              className="text-gray-400 hover:text-gray-600 text-sm ml-1 flex-shrink-0"
              onClick={() => addToast("Emoji picker shortcut inside text field", "info")}
            >
              😊
            </button>
          </div>

          {/* Audio voice hold/Send button */}
          {draft.trim() ? (
            <button
              type="submit"
              className="w-9 h-9 rounded-full bg-[#2b5748] hover:bg-[#1f4035] text-white flex items-center justify-center transition-transform hover:scale-105 active:scale-95 flex-shrink-0"
              title="Send message"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4.5 w-4.5 transform rotate-45 -translate-x-0.5 translate-y-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
              </svg>
            </button>
          ) : (
            <div className="flex items-center gap-1.5 flex-shrink-0">
              {recording && <span className="text-[10px] text-red-500 font-bold animate-pulse">{recordingSeconds}s</span>}
              <button
                type="button"
                onMouseDown={startRecording}
                onMouseUp={stopRecording}
                onMouseLeave={() => recording && stopRecording()}
                onTouchStart={startRecording}
                onTouchEnd={stopRecording}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-all ${
                  recording 
                    ? "bg-red-50 text-red-500 border border-red-200 recording-pulse-btn" 
                    : "bg-[#2b5748] hover:bg-[#1f4035] text-white"
                }`}
                title="Hold to record audio"
              >
                🎙️
              </button>
            </div>
          )}
        </form>
      </div>

    </div>
  );
}

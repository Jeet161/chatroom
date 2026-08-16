import { useEffect, useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { api, uploadFile, mediaUrl } from "../lib/api";
import { socket } from "../lib/socket";
import { useAuth } from "../lib/AuthContext";
import { enablePushNotifications, getPushStatus } from "../lib/push";

export default function Home() {
  const [rooms, setRooms]               = useState([]);
  const [dms, setDms]                   = useState([]);
  const [friends, setFriends]           = useState([]);
  const [friendRequests, setFriendRequests] = useState([]);
  const [newRoomName, setNewRoomName]   = useState("");
  const [newFriendUsername, setNewFriendUsername] = useState("");
  const [inviteCodeInput, setInviteCodeInput] = useState("");
  const [dbLive, setDbLive]             = useState(null);
  const [activeTab, setActiveTab]       = useState("chats"); // chats, meetings, contacts, settings
  const [unread, setUnread]             = useState({});
  const [toasts, setToasts]             = useState([]);
  const [pushStatus, setPushStatus]     = useState("default");
  const [isPrivateRoom, setIsPrivateRoom] = useState(false);
  const [socialError, setSocialError]   = useState("");
  const [socialSuccess, setSocialSuccess] = useState("");
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState("");
  const [contactSearchQuery, setContactSearchQuery] = useState("");
  const [chatFilter, setChatFilter] = useState("all"); // all, unread, groups
  const [typingInRoom, setTypingInRoom] = useState({}); // { roomId: Set(usernames) }
  const [pinnedChats, setPinnedChats] = useState(() => {
    try { return JSON.parse(localStorage.getItem("pinnedChats")) || []; } catch { return []; }
  });

  const navigate      = useNavigate();
  const { user, logout, login } = useAuth();
  const avatarInputRef = useRef(null);

  /* ── helpers ── */
  const addToast = (msg, type = "info") => {
    const id = Date.now();
    setToasts(p => [...p, { id, msg, type }]);
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), 4500);
  };

  const flash = (ok, msg) => {
    if (ok) { setSocialSuccess(msg); setTimeout(() => setSocialSuccess(""), 3200); }
    else     { setSocialError(msg);   setTimeout(() => setSocialError(""), 3200); }
  };

  /* ── data loading ── */
  const loadData = async () => {
    try {
      const [roomsR, dmsR, friendsR, reqsR] = await Promise.all([
        api.get("/rooms"),
        api.get("/social/dms"),
        api.get("/social/friends"),
        api.get("/social/friends/requests"),
      ]);
      setRooms(roomsR.data);
      setDms(dmsR.data);
      setFriends(friendsR.data);
      setFriendRequests(reqsR.data);
    } catch { /* silent */ }
  };

  const checkHealth = async () => {
    try {
      const r = await api.get("/health");
      setDbLive(r.data.database === "connected");
    } catch { setDbLive(false); }
  };

  useEffect(() => {
    getPushStatus().then(setPushStatus);
    checkHealth();
    loadData();
    const onStatus = () => loadData();
    socket.on("user_status_change", onStatus);
    return () => socket.off("user_status_change", onStatus);
  }, []);

  /* ── live notifications ── */
  useEffect(() => {
    const onNotif = ({ roomId, roomName, fromUsername, preview }) => {
      setUnread(p => ({ ...p, [roomId]: (p[roomId] || 0) + 1 }));
      addToast(`${fromUsername} in #${roomName}: ${preview}`, "message");
      loadData();
    };
    
    const onTyping = ({ roomId, username, isTyping }) => {
      if (username === user?.username) return;
      setTypingInRoom(prev => {
        const next = { ...prev };
        if (!next[roomId]) next[roomId] = new Set();
        if (isTyping) next[roomId].add(username);
        else next[roomId].delete(username);
        return next;
      });
    };

    socket.on("notification", onNotif);
    socket.on("typing", onTyping);
    return () => {
      socket.off("notification", onNotif);
      socket.off("typing", onTyping);
    };
  }, [user]);

  /* ── actions ── */
  const handleEnableNotifications = async () => {
    try { await enablePushNotifications(); setPushStatus("granted"); }
    catch (e) { alert(e.message); setPushStatus(await getPushStatus()); }
  };

  const handleAvatarChange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    setUploadingAvatar(true);
    try {
      const { url } = await uploadFile(file);
      const res = await api.post("/auth/profile", { avatarUrl: url });
      const token = localStorage.getItem("chatapp_token");
      login(token, res.data);
      loadData();
      addToast("Profile picture updated!", "success");
    } catch { addToast("Failed to upload avatar", "error"); }
    finally { setUploadingAvatar(false); }
  };

  const createRoom = async (e) => {
    e.preventDefault();
    if (!newRoomName.trim()) return;
    try {
      const res = await api.post("/rooms", { name: newRoomName.trim(), isPrivate: isPrivateRoom });
      setNewRoomName(""); setIsPrivateRoom(false); setShowCreateModal(false);
      loadData();
      navigate(`/rooms/${res.data.id}`);
    } catch { addToast("Failed to create room", "error"); }
  };

  const joinByInvite = async (e) => {
    e.preventDefault();
    if (!inviteCodeInput.trim()) return;
    try {
      const res = await api.post(`/rooms/by-invite/${inviteCodeInput.trim()}/join`);
      setInviteCodeInput("");
      navigate(`/rooms/${res.data.room.id}`);
    } catch { flash(false, "Invalid or expired invite code"); }
  };

  const sendFriendRequest = async (e) => {
    e.preventDefault();
    if (!newFriendUsername.trim()) return;
    try {
      await api.post("/social/friends/request", { username: newFriendUsername.trim() });
      setNewFriendUsername("");
      flash(true, `Friend request sent to ${newFriendUsername}!`);
      loadData();
    } catch (err) { flash(false, err.response?.data?.error || "Failed to send request"); }
  };

  const acceptFriend = async (requestId) => {
    try { await api.post("/social/friends/accept", { requestId }); loadData(); }
    catch { /* silent */ }
  };

  const startDM = async (friendId) => {
    try {
      const res = await api.post("/social/dms", { userId: friendId });
      loadData(); navigate(`/rooms/${res.data.id}`);
    } catch { /* silent */ }
  };

  const openRoom = (roomId) => {
    setUnread(p => ({ ...p, [roomId]: 0 }));
    navigate(`/rooms/${roomId}`);
  };

  const togglePin = (e, chatId) => {
    e.stopPropagation();
    setPinnedChats(prev => {
      const newPinned = prev.includes(chatId) ? prev.filter(id => id !== chatId) : [...prev, chatId];
      localStorage.setItem("pinnedChats", JSON.stringify(newPinned));
      return newPinned;
    });
  };

  /* ── avatar helper ── */
  const AvatarCircle = ({ user: u, size = "sm" }) => {
    const cls = size === "md" ? "w-11 h-11" : "w-9 h-9";
    return u?.avatarUrl
      ? <img src={mediaUrl(u.avatarUrl)} className={`${cls} rounded-full object-cover border border-[#2b5748]/10 shadow-sm`} alt="" />
      : <div className={`${cls} rounded-full bg-[#eef5f2] flex items-center justify-center text-xs font-bold text-[#2b5748] uppercase border border-[#2b5748]/10`}>{u?.username?.slice(0,2)}</div>;
  };

  /* ── helper: group contacts by alphabet ── */
  const getAlphabeticalContacts = () => {
    const filtered = friends.filter(f => f.username.toLowerCase().includes(contactSearchQuery.toLowerCase()));
    const groups = {};
    filtered.sort((a, b) => a.username.localeCompare(b.username)).forEach(f => {
      const letter = f.username.charAt(0).toUpperCase();
      if (!groups[letter]) groups[letter] = [];
      groups[letter].push(f);
    });
    return groups;
  };

  return (
    <div className="min-h-screen bg-[#f4f8fa] text-[#273338] flex flex-col items-center justify-start pb-20 relative font-sans">
      
      {/* ── toast stack ── */}
      <div className="fixed top-4 right-4 z-[999] flex flex-col gap-2 max-w-[320px]">
        {toasts.map(t => (
          <div key={t.id} className="toast bg-white border border-gray-100 rounded-2xl px-4 py-3 shadow-xl flex items-start gap-3">
            <span className="text-lg mt-0.5">{t.type === "error" ? "🔴" : t.type === "success" ? "✅" : "💬"}</span>
            <p className="text-xs leading-snug text-[#273338] font-medium">{t.msg}</p>
          </div>
        ))}
      </div>

      {/* ════════════════════════ TOP HEADER ════════════════════════ */}
      <header className="w-full max-w-md md:max-w-full md:px-8 bg-white border-b border-gray-100 px-4 py-3 flex items-center justify-between sticky top-0 z-50">
        <div className="flex items-center gap-3">
          <div className="relative cursor-pointer group" onClick={() => avatarInputRef.current?.click()}>
            <input type="file" ref={avatarInputRef} hidden accept="image/*" onChange={handleAvatarChange} />
            <AvatarCircle user={user} size="sm" />
            <span className="status-dot online" />
          </div>
          <div>
            <h1 className="text-lg font-black text-[#2b5748] tracking-tight font-sans">Connect</h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {dbLive ? (
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" title="Connected to Database" />
          ) : (
            <span className="w-2.5 h-2.5 rounded-full bg-red-500" title="Database Offline" />
          )}
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="w-8 h-8 rounded-full hover:bg-gray-50 flex items-center justify-center text-[#2b5748] text-lg font-bold"
            title="Create/Add"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
            </svg>
          </button>
        </div>
      </header>

      {/* ════════════════════════ MAIN CONTENT AREA ════════════════════════ */}
      <main className="w-full max-w-md md:max-w-4xl lg:max-w-6xl px-4 md:px-8 pt-4 flex-1">
        
        {/* Social Feedback alerts */}
        {socialError && (
          <div className="mb-4 px-4 py-3 rounded-2xl bg-red-50 border border-red-100 text-red-800 text-xs flex items-center gap-2 font-medium">
            <span>🔴</span> {socialError}
          </div>
        )}
        {socialSuccess && (
          <div className="mb-4 px-4 py-3 rounded-2xl bg-emerald-50 border border-emerald-100 text-[#2b5748] text-xs flex items-center gap-2 font-medium">
            <span>✅</span> {socialSuccess}
          </div>
        )}

        {/* ── CHATS TAB ── */}
        {activeTab === "chats" && (
          <div className="space-y-4 fade-up">
            {/* Search */}
            <div className="relative">
              <span className="absolute inset-y-0 left-4 flex items-center text-gray-400">
                🔍
              </span>
              <input 
                type="text" 
                placeholder="Search chats..."
                value={chatSearchQuery}
                onChange={e => setChatSearchQuery(e.target.value)}
                className="w-full pl-11 pr-4 py-3 rounded-2xl bg-white border border-gray-100 text-sm focus:outline-none focus:border-[#2b5748] focus:ring-1 focus:ring-[#2b5748]"
              />
            </div>

            {/* Chat Filters */}
            <div className="flex gap-2 overflow-x-auto pb-1 hide-scrollbar">
              {["all", "unread", "groups"].map(f => (
                <button 
                  key={f}
                  onClick={() => setChatFilter(f)}
                  className={`px-4 py-1.5 rounded-full text-xs font-bold capitalize transition-colors ${chatFilter === f ? "bg-[#2b5748] text-white" : "bg-[#eef5f2] text-[#2b5748] hover:bg-[#d8ebd2]"}`}
                >
                  {f}
                </button>
              ))}
            </div>

            {/* Chats List */}
            <div className="space-y-1.5">
              {/* Combine Rooms and DMs */}
              {[
                ...rooms.map(r => ({ ...r, type: "room" })),
                ...dms.map(d => ({ ...d, type: "dm" }))
              ]
                .filter(c => {
                  const name = c.type === "room" ? c.name : (c.members.find(m => m.user.id !== user?.id)?.user.username || "Direct Chat");
                  if (!name.toLowerCase().includes(chatSearchQuery.toLowerCase())) return false;
                  if (chatFilter === "unread" && !(unread[c.id] > 0)) return false;
                  if (chatFilter === "groups" && c.type !== "room") return false;
                  return true;
                })
                .sort((a, b) => {
                  const aPinned = pinnedChats.includes(a.id);
                  const bPinned = pinnedChats.includes(b.id);
                  if (aPinned && !bPinned) return -1;
                  if (!aPinned && bPinned) return 1;
                  return 0; // fallback to original order
                })
                .map(chat => {
                  const isRoom = chat.type === "room";
                  const partner = !isRoom ? chat.members.find(m => m.user.id !== user?.id)?.user : null;
                  const chatName = isRoom ? chat.name : (partner?.username || "Direct Chat");
                  const hasUnread = unread[chat.id] > 0;
                  const isPinned = pinnedChats.includes(chat.id);

                  return (
                    <div 
                      key={chat.id} 
                      onClick={() => openRoom(chat.id)}
                      className={`flex items-center gap-3.5 p-3.5 rounded-2xl bg-white border border-transparent hover:border-gray-100 hover:bg-white/80 cursor-pointer transition relative group ${
                        hasUnread ? "border-l-4 border-l-[#2b5748]" : ""
                      }`}
                    >
                      <div className="relative flex-shrink-0">
                        {isRoom ? (
                          <div className="w-11 h-11 rounded-full bg-[#eef5f2] flex items-center justify-center text-lg font-bold text-[#2b5748]">
                            #
                          </div>
                        ) : (
                          <>
                            <AvatarCircle user={partner} size="md" />
                            <span className={`status-dot ${partner?.status === "online" ? "online" : "offline"}`} />
                          </>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                          <h4 className="text-sm font-bold text-[#273338] truncate flex items-center gap-1.5">
                            {isPinned && <span className="text-[10px] text-[#2b5748]" title="Pinned">📌</span>}
                            {chatName}
                          </h4>
                          <span className="text-[10px] text-gray-400">
                            {isRoom ? `${chat._count?.members ?? 0} members` : partner?.status || "offline"}
                          </span>
                        </div>
                        {typingInRoom[chat.id]?.size > 0 ? (
                          <p className="text-[11px] text-[#2b5748] font-bold truncate mt-0.5 animate-pulse">
                            {[...typingInRoom[chat.id]].join(", ")} typing...
                          </p>
                        ) : (
                          <p className="text-xs text-gray-500 truncate mt-0.5">
                            {isRoom ? "Tap to chat with channel members" : "Open direct conversation"}
                          </p>
                        )}
                      </div>
                      
                      <div className="flex items-center gap-2 flex-shrink-0">
                        {/* Pin Button (shows on hover) */}
                        <button 
                          onClick={(e) => togglePin(e, chat.id)}
                          className="opacity-0 group-hover:opacity-100 transition-opacity w-7 h-7 rounded-full bg-gray-50 hover:bg-gray-200 flex items-center justify-center text-xs"
                          title={isPinned ? "Unpin chat" : "Pin chat"}
                        >
                          {isPinned ? "📍" : "📌"}
                        </button>
                        
                        {hasUnread && (
                          <span className="badge flex-shrink-0 bg-[#2b5748] text-white text-[10px] w-5 h-5 rounded-full flex items-center justify-center font-bold">
                            {unread[chat.id]}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              
              {rooms.length === 0 && dms.length === 0 && (
                <div className="text-center py-12">
                  <p className="text-sm text-gray-400">No active chats. Start one below!</p>
                </div>
              )}
            </div>

            {/* FAB for creating chat */}
            <button 
              onClick={() => setShowCreateModal(true)}
              className="fixed bottom-24 right-6 w-14 h-14 rounded-2xl bg-[#2b5748] hover:bg-[#1f4035] text-white flex items-center justify-center shadow-xl transition-all hover:scale-105 active:scale-95"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
              </svg>
            </button>
          </div>
        )}

        {/* ── MEETINGS TAB ── */}
        {activeTab === "meetings" && (
          <div className="space-y-4 fade-up">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-extrabold text-[#273338]">Upcoming Meetings</h2>
                <p className="text-xs text-gray-500">Join any room video or audio call instantly.</p>
              </div>
              <span className="text-xs font-bold px-2.5 py-1 bg-[#eef5f2] text-[#2b5748] rounded-full">
                {rooms.length} Active
              </span>
            </div>

            {/* Meetings Cards */}
            <div className="space-y-3">
              {rooms.map((room, idx) => (
                <div key={room.id} className="p-5 rounded-3xl bg-white border border-gray-100 shadow-sm space-y-4 relative overflow-hidden">
                  {idx === 0 && (
                    <div className="absolute top-0 right-0 bg-[#eef5f2] text-[#2b5748] text-[10px] font-bold px-3 py-1 rounded-bl-xl uppercase tracking-wider">
                      Happening Now
                    </div>
                  )}
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                      <span className="text-xs text-[#2b5748] font-bold">10:00 AM - 11:30 AM</span>
                    </div>
                    <h3 className="text-base font-black text-[#273338]">{room.name}</h3>
                    <p className="text-xs text-gray-500">Join call to sync with {room._count?.members ?? 0} other members.</p>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <div className="flex -space-x-2">
                      <div className="w-7 h-7 rounded-full bg-[#9cb080] text-white flex items-center justify-center text-[10px] font-bold border border-white">U1</div>
                      <div className="w-7 h-7 rounded-full bg-[#618764] text-white flex items-center justify-center text-[10px] font-bold border border-white">U2</div>
                      <div className="w-7 h-7 rounded-full bg-[#2b5748] text-white flex items-center justify-center text-[10px] font-bold border border-white">U3</div>
                      <div className="w-7 h-7 rounded-full bg-gray-100 text-gray-400 flex items-center justify-center text-[10px] font-bold border border-white">+{room._count?.members ?? 0}</div>
                    </div>

                    <button 
                      onClick={() => openRoom(room.id)}
                      className="px-4 py-2 bg-[#2b5748] hover:bg-[#1f4035] text-white text-xs font-bold rounded-2xl flex items-center gap-1.5 transition-all"
                    >
                      🎥 Join Meeting
                    </button>
                  </div>
                </div>
              ))}

              {rooms.length === 0 && (
                <div className="text-center py-12">
                  <p className="text-sm text-gray-400">No rooms available for meetings. Create a room first!</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── CONTACTS TAB ── */}
        {activeTab === "contacts" && (
          <div className="space-y-4 fade-up">
            {/* Search */}
            <div className="relative">
              <span className="absolute inset-y-0 left-4 flex items-center text-gray-400">
                🔍
              </span>
              <input 
                type="text" 
                placeholder="Search Contacts"
                value={contactSearchQuery}
                onChange={e => setContactSearchQuery(e.target.value)}
                className="w-full pl-11 pr-4 py-3 rounded-2xl bg-white border border-gray-100 text-sm focus:outline-none focus:border-[#2b5748] focus:ring-1 focus:ring-[#2b5748]"
              />
            </div>

            {/* Invite Friends Card */}
            <div className="p-4 rounded-2xl bg-white border border-gray-100 flex items-center justify-between cursor-pointer hover:bg-gray-50/50 transition">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[#eef5f2] flex items-center justify-center text-[#2b5748]">
                  👤
                </div>
                <div>
                  <h4 className="text-xs font-bold text-[#273338]">Invite Friends</h4>
                  <p className="text-[10px] text-gray-500 mt-0.5">Share a link to connect instantly</p>
                </div>
              </div>
              <span className="text-gray-400 text-sm">➔</span>
            </div>

            {/* Friend Requests */}
            {friendRequests.length > 0 && (
              <div className="space-y-2">
                <h3 className="section-label">Pending Requests ({friendRequests.length})</h3>
                <div className="space-y-1.5">
                  {friendRequests.map(req => (
                    <div key={req.id} className="p-3 bg-white rounded-2xl border border-gray-100 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <AvatarCircle user={req.sender} />
                        <span className="text-xs font-bold text-[#273338]">{req.sender.username}</span>
                      </div>
                      <button 
                        onClick={() => acceptFriend(req.id)}
                        className="px-3 py-1.5 bg-[#2b5748] hover:bg-[#1f4035] text-white text-[10px] font-bold rounded-xl transition"
                      >
                        Accept
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Contacts List Grouped by Alphabet */}
            <div className="space-y-4">
              {Object.entries(getAlphabeticalContacts()).map(([letter, groupContacts]) => (
                <div key={letter} className="space-y-2">
                  <h3 className="text-xs font-black text-[#2b5748] tracking-widest pl-1">{letter}</h3>
                  <div className="bg-white rounded-3xl border border-gray-100 divide-y divide-gray-50 overflow-hidden">
                    {groupContacts.map(friend => (
                      <div 
                        key={friend.id} 
                        className="p-3.5 flex items-center justify-between hover:bg-gray-50/50 transition cursor-pointer"
                        onClick={() => startDM(friend.id)}
                      >
                        <div className="flex items-center gap-3">
                          <div className="relative">
                            <AvatarCircle user={friend} size="sm" />
                            <span className={`status-dot ${friend.status === "online" ? "online" : "offline"}`} />
                          </div>
                          <div>
                            <h4 className="text-xs font-bold text-[#273338]">{friend.username}</h4>
                            <p className="text-[10px] text-gray-500 capitalize">{friend.status}</p>
                          </div>
                        </div>
                        <button 
                          className="w-8 h-8 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-400"
                          title="Send Direct Message"
                        >
                          💬
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              {friends.length === 0 && (
                <div className="text-center py-12">
                  <p className="text-sm text-gray-400">No contacts found.</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── SETTINGS TAB ── */}
        {activeTab === "settings" && (
          <div className="space-y-4 fade-up">
            {/* Jordan Smith style profile card */}
            <div className="p-6 rounded-3xl bg-[#eef5f2] border border-[#2b5748]/10 text-center space-y-4 flex flex-col items-center">
              <div className="relative group cursor-pointer" onClick={() => avatarInputRef.current?.click()}>
                <AvatarCircle user={user} size="md" />
                <button className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-[#2b5748] text-white flex items-center justify-center border-2 border-white shadow">
                  ✏️
                </button>
              </div>
              <div className="space-y-1">
                <h3 className="text-lg font-black text-[#2b5748]">{user?.username}</h3>
                <p className="text-xs text-gray-500 font-medium">Senior Designer / Chat App user</p>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-white rounded-full border border-gray-100 shadow-sm text-xs font-bold mt-1 text-[#2b5748]">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  Online
                </div>
              </div>
            </div>

            {/* Setting Options List */}
            <div className="space-y-2">
              <div className="p-4 bg-white rounded-2xl border border-gray-100 flex items-center justify-between cursor-pointer hover:bg-gray-50/50 transition">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#eef5f2] flex items-center justify-center text-[#2b5748] text-sm">
                    👤
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-[#273338]">Account</h4>
                    <p className="text-[10px] text-gray-500">Personal information, email, and password</p>
                  </div>
                </div>
                <span className="text-gray-400 text-xs">➔</span>
              </div>

              <div className="p-4 bg-white rounded-2xl border border-gray-100 flex items-center justify-between cursor-pointer hover:bg-gray-50/50 transition">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 flex items-center justify-center text-[#2b5748] text-sm">
                    🔔
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-[#273338]">Notifications</h4>
                    <p className="text-[10px] text-gray-500">Push alerts, email digests, and sounds</p>
                  </div>
                </div>
                <span className="text-gray-400 text-xs">➔</span>
              </div>

              <div className="p-4 bg-white rounded-2xl border border-gray-100 flex items-center justify-between cursor-pointer hover:bg-gray-50/50 transition">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-red-50 flex items-center justify-center text-red-500 text-sm">
                    🛡️
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-[#273338]">Privacy</h4>
                    <p className="text-[10px] text-gray-500">Security, block contacts, and visibility</p>
                  </div>
                </div>
                <span className="text-gray-400 text-xs">➔</span>
              </div>

              <div className="p-4 bg-white rounded-2xl border border-gray-100 flex items-center justify-between cursor-pointer hover:bg-gray-50/50 transition">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-amber-50 flex items-center justify-center text-amber-600 text-sm">
                    🎨
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-[#273338]">Appearance</h4>
                    <p className="text-[10px] text-gray-500">Customize UI theme and colors</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-gray-400">Dark Mode</span>
                  <div className="w-9 h-5 bg-gray-200 rounded-full relative cursor-pointer">
                    <span className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow-sm" />
                  </div>
                </div>
              </div>
            </div>

            {/* Enable Push Button */}
            {pushStatus !== "granted" && pushStatus !== "unsupported" && (
              <button 
                onClick={handleEnableNotifications} 
                className="w-full py-3 bg-[#2b5748] hover:bg-[#1f4035] text-white text-xs font-bold rounded-2xl shadow transition"
              >
                🔔 Enable Push Notifications
              </button>
            )}

            {/* Logout Button */}
            <div className="pt-4 flex justify-center">
              <button 
                onClick={logout} 
                className="px-6 py-2.5 bg-white hover:bg-red-50 text-red-600 border border-red-200 hover:border-red-300 text-xs font-bold rounded-2xl flex items-center gap-1.5 transition"
              >
                🚪 Log Out
              </button>
            </div>
          </div>
        )}

      </main>

      {/* ════════════════════════ CREATE / ADD DIALOG MODAL ════════════════════════ */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-[#273338]/60 backdrop-blur-sm flex items-center justify-center p-4 z-[9999] fade-up">
          <div className="bg-white rounded-3xl p-6 w-full max-w-sm border border-gray-100 shadow-2xl space-y-5 relative">
            <button 
              onClick={() => setShowCreateModal(false)}
              className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 text-lg font-bold"
            >
              ✕
            </button>
            
            <div className="space-y-4">
              <h3 className="text-base font-black text-[#2b5748]">New Connection</h3>
              
              <div className="border-t border-gray-100 pt-3 space-y-4">
                {/* Create Room form */}
                <form onSubmit={createRoom} className="space-y-2">
                  <h4 className="text-xs font-bold text-gray-500">Create a Channel Room</h4>
                  <div className="flex gap-2">
                    <input 
                      value={newRoomName} 
                      onChange={e => setNewRoomName(e.target.value)} 
                      placeholder="Room name..." 
                      className="flex-1 glass-input rounded-xl px-3 py-2 text-xs"
                    />
                    <button type="submit" className="text-xs px-3 py-2 bg-[#2b5748] hover:bg-[#1f4035] text-white rounded-xl font-bold">
                      Create
                    </button>
                  </div>
                  <label className="flex items-center justify-between text-[10px] text-gray-400 cursor-pointer pt-1">
                    <span>Private Room (invite only)</span>
                    <div onClick={() => setIsPrivateRoom(!isPrivateRoom)} className={`relative w-8 h-4 rounded-full transition-colors ${isPrivateRoom ? "bg-[#2b5748]" : "bg-gray-200"}`}>
                      <span className={`absolute top-0.5 w-3 h-3 bg-white rounded-full shadow transition-all ${isPrivateRoom ? "left-4" : "left-0.5"}`} />
                    </div>
                  </label>
                </form>

                {/* Add Friend form */}
                <form onSubmit={sendFriendRequest} className="space-y-2 border-t border-gray-50 pt-3">
                  <h4 className="text-xs font-bold text-gray-500">Add a Friend</h4>
                  <div className="flex gap-2">
                    <input 
                      value={newFriendUsername} 
                      onChange={e => setNewFriendUsername(e.target.value)} 
                      placeholder="Username..." 
                      className="flex-1 glass-input rounded-xl px-3 py-2 text-xs"
                    />
                    <button type="submit" className="text-xs px-3 py-2 bg-[#2b5748] hover:bg-[#1f4035] text-white rounded-xl font-bold">
                      Request
                    </button>
                  </div>
                </form>

                {/* Join Invite form */}
                <form onSubmit={joinByInvite} className="space-y-2 border-t border-gray-50 pt-3">
                  <h4 className="text-xs font-bold text-gray-500">Join by Room Invite Code</h4>
                  <div className="flex gap-2">
                    <input 
                      value={inviteCodeInput} 
                      onChange={e => setInviteCodeInput(e.target.value)} 
                      placeholder="Code..." 
                      className="flex-1 glass-input rounded-xl px-3 py-2 text-xs"
                    />
                    <button type="submit" className="text-xs px-3 py-2 bg-[#2b5748] hover:bg-[#1f4035] text-white rounded-xl font-bold">
                      Join
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════ RESPONSIVE NAV BAR (BOTTOM MOBILE, SIDE DESKTOP) ════════════════════════ */}
      <nav className="fixed bottom-0 left-0 right-0 md:top-0 md:bottom-0 md:right-auto md:w-24 md:flex-col md:justify-start md:pt-6 bg-white border-t md:border-t-0 md:border-r border-gray-100 px-6 md:px-0 py-2 md:py-0 flex items-center justify-around z-50 shadow-lg md:shadow-none max-w-md md:max-w-full mx-auto">
        
        {/* Desktop Logo Space */}
        <div className="hidden md:flex flex-col items-center mb-8 text-[#2b5748]">
          <span className="text-2xl font-black">C</span>
        </div>

        <div className="flex md:flex-col items-center justify-around md:justify-start w-full gap-0 md:gap-4">
          <button 
            onClick={() => setActiveTab("chats")}
            className={`flex flex-col items-center gap-1 py-1 md:py-3 px-4 w-full rounded-2xl transition ${
              activeTab === "chats" ? "bg-[#eef5f2] text-[#2b5748]" : "text-gray-400 hover:text-gray-600 hover:bg-gray-50"
            }`}
          >
            <span className="text-lg">💬</span>
            <span className="text-[10px] font-bold">Chats</span>
          </button>

          <button 
            onClick={() => setActiveTab("meetings")}
            className={`flex flex-col items-center gap-1 py-1 md:py-3 px-4 w-full rounded-2xl transition ${
              activeTab === "meetings" ? "bg-[#eef5f2] text-[#2b5748]" : "text-gray-400 hover:text-gray-600 hover:bg-gray-50"
            }`}
          >
            <span className="text-lg">📅</span>
            <span className="text-[10px] font-bold">Meetings</span>
          </button>

          <button 
            onClick={() => setActiveTab("contacts")}
            className={`flex flex-col items-center gap-1 py-1 md:py-3 px-4 w-full rounded-2xl transition ${
              activeTab === "contacts" ? "bg-[#eef5f2] text-[#2b5748]" : "text-gray-400 hover:text-gray-600 hover:bg-gray-50"
            }`}
          >
            <span className="text-lg">👤</span>
            <span className="text-[10px] font-bold">Contacts</span>
          </button>

          <button 
            onClick={() => setActiveTab("settings")}
            className={`flex flex-col items-center gap-1 py-1 md:py-3 px-4 w-full rounded-2xl transition ${
              activeTab === "settings" ? "bg-[#eef5f2] text-[#2b5748]" : "text-gray-400 hover:text-gray-600 hover:bg-gray-50"
            }`}
          >
            <span className="text-lg">⚙️</span>
            <span className="text-[10px] font-bold">Settings</span>
          </button>
        </div>
      </nav>

    </div>
  );
}

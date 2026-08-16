import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/AuthContext";

export default function Register() {
  const [username, setUsername]   = useState("");
  const [email, setEmail]         = useState("");
  const [password, setPassword]   = useState("");
  const [showPw, setShowPw]       = useState(false);
  const [error, setError]         = useState("");
  const [loading, setLoading]     = useState(false);
  const { login }  = useAuth();
  const navigate   = useNavigate();

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (password.length < 6) { setError("Password must be at least 6 characters."); return; }
    setLoading(true);
    try {
      const res = await api.post("/auth/register", { username, email, password });
      login(res.data.token, res.data.user);
      navigate("/");
    } catch (err) {
      setError(err.response?.data?.error || "Registration failed. Try again.");
    } finally {
      setLoading(false);
    }
  };

  /* password strength helper */
  const strength = password.length === 0 ? 0
    : password.length < 6  ? 1
    : password.length < 10 ? 2
    : 3;
  const strengthLabel = ["", "Weak", "Fair", "Strong"][strength];
  const strengthColor = ["", "bg-red-500", "bg-amber-500", "bg-emerald-500"][strength];

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f4f8fa] px-4 font-sans">
      <div className="w-full max-w-sm relative z-10 fade-up">
        
        {/* brand */}
        <div className="flex items-center gap-3 justify-center mb-8">
          <div className="w-11 h-11 rounded-2xl bg-[#eef5f2] border border-[#2b5748]/10 flex items-center justify-center text-[#2b5748] text-xl font-bold">
            💬
          </div>
          <div>
            <h1 className="text-xl font-black text-[#2b5748] tracking-tight">Connect</h1>
            <p className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">Design with AI</p>
          </div>
        </div>

        <form onSubmit={submit} className="bg-white border border-gray-100 rounded-3xl p-8 shadow-sm space-y-5">
          <div>
            <h2 className="text-xl font-black text-[#273338] tracking-tight">Create account</h2>
            <p className="text-xs text-gray-400 mt-0.5">Start connecting instantly</p>
          </div>

          {error && (
            <div className="flex items-start gap-2.5 text-xs text-red-800 bg-red-50 border border-red-100 rounded-2xl px-4 py-3 font-semibold">
              <span className="flex-shrink-0 mt-0.5">🔴</span>
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label className="text-xs font-bold text-gray-400 block mb-1.5 uppercase tracking-wider">Username</label>
              <input
                value={username}
                onChange={e => setUsername(e.target.value)}
                placeholder="janesmith"
                autoComplete="username"
                required
                className="w-full glass-input rounded-2xl px-4 py-3 text-xs"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-gray-400 block mb-1.5 uppercase tracking-wider">Email Address</label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="jane@example.com"
                autoComplete="email"
                required
                className="w-full glass-input rounded-2xl px-4 py-3 text-xs"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">Password</label>
                {strength > 0 && <span className={`text-[10px] font-bold ${["","text-red-500","text-amber-500","text-emerald-500"][strength]}`}>{strengthLabel}</span>}
              </div>
              <div className="relative">
                <input
                  type={showPw ? "text" : "password"}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="•••••••• (min 6 chars)"
                  autoComplete="new-password"
                  required
                  className="w-full glass-input rounded-2xl px-4 py-3 text-xs pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowPw(p => !p)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition text-xs"
                  tabIndex={-1}
                >
                  {showPw ? "🙈" : "👁️"}
                </button>
              </div>
              {/* strength bar */}
              {strength > 0 && (
                <div className="flex gap-1 mt-2">
                  {[1,2,3].map(i => (
                    <div key={i} className={`h-1 flex-1 rounded-full transition-all ${i <= strength ? strengthColor : "bg-gray-100"}`} />
                  ))}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 bg-[#2b5748] hover:bg-[#1f4035] text-white font-bold rounded-2xl hover:opacity-95 disabled:opacity-50 transition-all text-xs shadow-sm mt-2"
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="w-3.5 h-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" />
                  Creating account…
                </span>
              ) : "Create account ➔"}
            </button>
          </div>

          <p className="text-xs text-gray-500 text-center pt-1 font-semibold">
            Already have an account?{" "}
            <Link to="/login" className="text-[#2b5748] hover:underline font-bold transition">
              Sign in
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}

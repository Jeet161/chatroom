import { Routes, Route } from "react-router-dom";
import { AuthProvider } from "./lib/AuthContext";
import { CallProvider } from "./lib/CallContext";
import { GroupCallProvider } from "./lib/GroupCallContext";
import ProtectedRoute from "./lib/ProtectedRoute";
import CallOverlay from "./components/CallOverlay";
import GroupCallOverlay from "./components/GroupCallOverlay";
import Home from "./pages/Home";
import Room from "./pages/Room";
import Login from "./pages/Login";
import Register from "./pages/Register";

export default function App() {
  return (
    <AuthProvider>
      <CallProvider>
        <GroupCallProvider>
          <CallOverlay />
          <GroupCallOverlay />
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <Home />
                </ProtectedRoute>
              }
            />
            <Route
              path="/rooms/:id"
              element={
                <ProtectedRoute>
                  <Room />
                </ProtectedRoute>
              }
            />
          </Routes>
        </GroupCallProvider>
      </CallProvider>
    </AuthProvider>
  );
}

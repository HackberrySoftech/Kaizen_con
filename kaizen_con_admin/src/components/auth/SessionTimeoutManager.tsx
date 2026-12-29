import { useEffect } from "react";
import { useNavigate } from "react-router";
import { LOGOUT_CHANNEL, clearAuthSession } from "../../services/sessionManager";

/**
 * There is no automatic logout. This only signs the admin out here when they click
 * Sign Out in another open tab.
 */
export default function SessionTimeoutManager() {
  const navigate = useNavigate();

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(LOGOUT_CHANNEL);
    channel.onmessage = () => {
      clearAuthSession();
      navigate("/signin", { replace: true });
    };
    return () => channel.close();
  }, [navigate]);

  return null;
}

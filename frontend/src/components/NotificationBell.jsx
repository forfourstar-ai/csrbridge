import React, { useEffect, useState, useRef } from "react";
import { Link } from "react-router-dom";
import api from "../lib/api";
import { Bell, CheckCheck } from "lucide-react";

export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ unread: 0, items: [] });
  const ref = useRef(null);

  const load = async () => {
    try {
      const { data } = await api.get("/notifications");
      setData(data);
    } catch {}
  };
  useEffect(() => {
    load();
    const t = setInterval(load, 25000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const readOne = async (id) => {
    await api.post(`/notifications/${id}/read`);
    load();
  };
  const readAll = async () => { await api.post("/notifications/read-all"); load(); };

  const timeAgo = (iso) => {
    const d = new Date(iso);
    const s = Math.floor((Date.now() - d.getTime()) / 1000);
    if (s < 60) return `${s}s ago`;
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        data-testid="notif-bell-btn"
        className="relative h-9 w-9 inline-flex items-center justify-center rounded-md hover:bg-[#F9F9F7] transition-colors"
        title="Notifications"
      >
        <Bell className="w-4.5 h-4.5 text-[#4A5550]" />
        {data.unread > 0 && (
          <span data-testid="notif-badge" className="absolute -top-0.5 -right-0.5 h-4 min-w-[16px] px-1 rounded-full bg-[#D97757] text-white text-[10px] font-semibold flex items-center justify-center">
            {data.unread > 9 ? "9+" : data.unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-11 w-[360px] bg-white border border-[#E2E8F0] rounded-lg shadow-xl z-50 overflow-hidden" data-testid="notif-dropdown">
          <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between">
            <div className="font-heading font-semibold text-[#1A231E] text-sm">Notifications</div>
            {data.unread > 0 && (
              <button onClick={readAll} data-testid="notif-read-all" className="text-xs text-[#2B4C3B] font-semibold inline-flex items-center gap-1 hover:underline">
                <CheckCheck className="w-3.5 h-3.5" /> Mark all read
              </button>
            )}
          </div>
          <div className="max-h-[420px] overflow-y-auto">
            {data.items.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-[#718096]">No notifications yet.</div>
            ) : data.items.map((n) => (
              <Link
                key={n.id}
                to={n.link || "#"}
                onClick={() => { readOne(n.id); setOpen(false); }}
                data-testid={`notif-item-${n.id}`}
                className={`block px-4 py-3 border-b border-[#E2E8F0] last:border-0 hover:bg-[#F9F9F7] ${!n.read ? "bg-[#E8F3EE]/40" : ""}`}
              >
                <div className="flex items-start gap-2">
                  {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-[#D97757] mt-1.5 flex-shrink-0" />}
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-[#1A231E] truncate">{n.title}</div>
                    <div className="text-xs text-[#4A5550] line-clamp-2 mt-0.5">{n.body}</div>
                    <div className="text-[10px] text-[#8FB9A8] mt-1 uppercase tracking-wider">{timeAgo(n.created_at)}</div>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

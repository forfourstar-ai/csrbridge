import React, { useEffect, useState } from "react";
import api from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";
import { toast } from "sonner";
import { Megaphone, Image as ImageIcon, Send } from "lucide-react";

function timeAgo(iso) {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/** Public feed of impact updates. NGO owner sees a posting composer. */
export default function ImpactFeed({ projectId, ngoUserId }) {
  const { user } = useAuth();
  const [updates, setUpdates] = useState([]);
  const [form, setForm] = useState({ title: "", body: "", image_url: "" });
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const { data } = await api.get(`/projects/${projectId}/updates`);
      setUpdates(data);
    } catch {}
  };
  useEffect(() => { load(); }, [projectId]);

  const canPost = user && user.role === "ngo" && ngoUserId && user.id === ngoUserId;

  const submit = async (e) => {
    e.preventDefault();
    if (!form.title || !form.body) { toast.error("Title and body required"); return; }
    setBusy(true);
    try {
      await api.post(`/projects/${projectId}/updates`, { project_id: projectId, ...form });
      toast.success("Impact update posted");
      setForm({ title: "", body: "", image_url: "" });
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Failed");
    } finally { setBusy(false); }
  };

  return (
    <section className="mt-10" data-testid="impact-feed">
      <div className="flex items-center gap-2 mb-5">
        <Megaphone className="w-4 h-4 text-[#D97757]" />
        <h3 className="font-heading font-semibold text-[#1A231E] text-lg">Impact Updates</h3>
        <span className="text-xs text-[#718096]">· {updates.length} post{updates.length === 1 ? "" : "s"}</span>
      </div>

      {canPost && (
        <form onSubmit={submit} className="bg-white border border-[#E2E8F0] rounded-lg p-5 mb-6" data-testid="impact-composer">
          <Label className="text-xs text-[#8FB9A8] uppercase tracking-wider font-semibold">Post a new update</Label>
          <Input
            placeholder="Short title (e.g. Phase 1 complete — 4 wells commissioned)"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            className="mt-2"
            data-testid="impact-title-input"
          />
          <Textarea
            rows={3}
            placeholder="What's new? Share the progress, numbers and what's next…"
            value={form.body}
            onChange={(e) => setForm({ ...form, body: e.target.value })}
            className="mt-2"
            data-testid="impact-body-input"
          />
          <div className="mt-2 flex gap-2">
            <Input
              placeholder="Image URL (optional)"
              value={form.image_url}
              onChange={(e) => setForm({ ...form, image_url: e.target.value })}
              data-testid="impact-image-input"
            />
            <Button type="submit" disabled={busy} className="bg-[#2B4C3B] hover:bg-[#1E362A] text-white" data-testid="impact-submit-btn">
              <Send className="w-4 h-4 mr-1.5" /> {busy ? "Posting…" : "Post update"}
            </Button>
          </div>
          <p className="text-[11px] text-[#718096] mt-2">Funded companies are notified in-app and via email.</p>
        </form>
      )}

      {updates.length === 0 ? (
        <div className="text-center text-sm text-[#718096] py-10 bg-white border border-dashed border-[#E2E8F0] rounded-lg">
          No impact updates yet. {canPost ? "Share your first milestone!" : "Check back soon — the NGO will post progress here."}
        </div>
      ) : (
        <div className="space-y-4">
          {updates.map((u) => (
            <article key={u.id} className="bg-white border border-[#E2E8F0] rounded-lg p-5" data-testid={`impact-post-${u.id}`}>
              <div className="flex items-center justify-between">
                <div className="text-[10px] uppercase tracking-wider text-[#8FB9A8] font-semibold">{u.ngo_name}</div>
                <div className="text-[10px] text-[#718096]">{timeAgo(u.created_at)}</div>
              </div>
              <h4 className="mt-2 font-heading font-semibold text-[#1A231E]">{u.title}</h4>
              <p className="mt-1.5 text-sm text-[#4A5550] leading-relaxed whitespace-pre-line">{u.body}</p>
              {u.image_url && (
                <img src={u.image_url} alt={u.title} className="mt-3 w-full max-h-80 object-cover rounded-md border border-[#E2E8F0]" onError={(e) => { e.currentTarget.style.display = "none"; }} />
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

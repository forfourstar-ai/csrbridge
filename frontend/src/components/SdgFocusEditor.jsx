import React, { useEffect, useState } from "react";
import api, { formatApiError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "./ui/dialog";
import { Pencil, Check, Target } from "lucide-react";
import SdgChip, { loadSdgGoals } from "./SdgChip";
import { toast } from "sonner";

/**
 * Shows the user's chosen SDGs as colored chips with an Edit button (opens an interactive grid).
 * Reuses /api/onboarding/sdg for both onboarding and editing.
 */
export default function SdgFocusEditor() {
  const { user, refresh } = useAuth();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState([]);
  const [selected, setSelected] = useState(new Set(user?.sdg_goals || []));
  const [busy, setBusy] = useState(false);

  useEffect(() => { loadSdgGoals().then(setList); }, []);
  useEffect(() => { setSelected(new Set(user?.sdg_goals || [])); }, [user?.sdg_goals]);

  if (!user || (user.role !== "ngo" && user.role !== "company")) return null;

  const toggle = (id) => setSelected((s) => {
    const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n;
  });

  const save = async () => {
    if (selected.size === 0) { toast.error("Pick at least one SDG"); return; }
    setBusy(true);
    try {
      await api.post("/onboarding/sdg", { sdg_goals: Array.from(selected) });
      toast.success("SDG focus updated");
      await refresh();
      setOpen(false);
    } catch (e) { toast.error(formatApiError(e.response?.data?.detail)); }
    finally { setBusy(false); }
  };

  return (
    <section className="bg-white border border-[#E2E8F0] rounded-lg p-5 mt-6" data-testid="sdg-focus-panel">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <Target className="w-4 h-4 text-[#D97757]" />
          <h3 className="font-heading font-semibold text-[#1A231E]">{user.role === "ngo" ? "Mission Focus" : "CSR Focus"} — UN SDGs</h3>
        </div>
        <Button size="sm" variant="outline" onClick={() => setOpen(true)} data-testid="sdg-edit-btn" className="border-[#E2E8F0] text-[#2B4C3B]">
          <Pencil className="w-3.5 h-3.5 mr-1" /> Edit
        </Button>
      </div>
      <div className="mt-3">
        {(user.sdg_goals || []).length === 0 ? (
          <p className="text-xs text-[#718096]">No SDGs set yet — click Edit to choose your focus areas.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5" data-testid="sdg-focus-chips">
            {(user.sdg_goals || []).map((id) => <SdgChip key={id} goalId={id} size="md" showTitle />)}
          </div>
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Update your SDG focus</DialogTitle>
            <DialogDescription>Pick all goals that drive your {user.role === "ngo" ? "mission" : "CSR strategy"}.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2" data-testid="sdg-edit-grid">
            {list.map((g) => {
              const isSel = selected.has(g.id);
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => toggle(g.id)}
                  data-testid={`sdg-edit-${g.id}`}
                  className={`relative aspect-square rounded-md overflow-hidden transition-all ${isSel ? "ring-2 ring-offset-2 ring-[#2B4C3B]" : "opacity-85 hover:opacity-100"}`}
                  style={{ backgroundColor: g.color }}
                  title={`SDG ${g.number}: ${g.title}`}
                >
                  {g.icon_url && (
                    <img
                      src={g.icon_url}
                      alt={`SDG ${g.number} ${g.title}`}
                      loading="lazy"
                      className="absolute inset-0 w-full h-full object-cover"
                      onError={(e) => { e.currentTarget.style.display = "none"; }}
                    />
                  )}
                  {isSel && (
                    <div className="absolute top-1.5 right-1.5 h-5 w-5 rounded-full bg-white flex items-center justify-center shadow-md">
                      <Check className="w-3 h-3 text-[#2B4C3B]" strokeWidth={3} />
                    </div>
                  )}
                </button>
              );
            })}
          </div>
          <div className="text-xs text-[#4A5550]"><span className="font-bold text-[#1A231E]">{selected.size}</span> of 17 selected</div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={save} disabled={busy} data-testid="sdg-save-btn" className="bg-[#2B4C3B] hover:bg-[#1E362A] text-white">
              {busy ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

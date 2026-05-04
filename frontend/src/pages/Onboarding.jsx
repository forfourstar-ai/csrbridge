import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import api, { formatApiError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { toast } from "sonner";
import { Check, Upload, FileText, Trash2, ShieldCheck } from "lucide-react";

const CA_DOC_TYPES = [
  "ICAI Membership Certificate",
  "PAN Card",
  "CoP (Certificate of Practice)",
  "Firm Registration (FRN)",
  "Address Proof",
];

export default function Onboarding() {
  const { user, refresh } = useAuth();
  const nav = useNavigate();
  const [sdgList, setSdgList] = useState([]);
  const [selected, setSelected] = useState(new Set());
  const [busy, setBusy] = useState(false);

  // CA state
  const [caForm, setCaForm] = useState({ icai_membership_number: "", firm_name: user?.organization || "", years_of_experience: "", specialization: "Tax & Audit" });
  const [myFiles, setMyFiles] = useState([]);
  const [docCategory, setDocCategory] = useState(CA_DOC_TYPES[0]);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef(null);

  useEffect(() => {
    if (!user) { nav("/login"); return; }
    if (user.onboarded) { nav("/dashboard", { replace: true }); return; }
    if (user.role === "ngo" || user.role === "company") {
      api.get("/onboarding/sdg-goals").then(({ data }) => setSdgList(data)).catch(() => {});
    }
    if (user.role === "ca") {
      api.get("/files/mine").then(({ data }) => setMyFiles(data)).catch(() => {});
      setCaForm((f) => ({ ...f, firm_name: user.organization || "" }));
    }
  }, [user, nav]);

  if (!user) return null;

  const toggle = (id) => setSelected((prev) => {
    const s = new Set(prev);
    s.has(id) ? s.delete(id) : s.add(id);
    return s;
  });

  const submitSdg = async () => {
    if (selected.size === 0) { toast.error("Pick at least one SDG"); return; }
    setBusy(true);
    try {
      await api.post("/onboarding/sdg", { sdg_goals: Array.from(selected) });
      toast.success("Welcome aboard!");
      await refresh();
      nav("/dashboard", { replace: true });
    } catch (e) { toast.error(formatApiError(e.response?.data?.detail)); }
    finally { setBusy(false); }
  };

  const uploadDoc = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const form = new FormData();
    form.append("file", f);
    form.append("category", docCategory);
    setUploading(true);
    try {
      await api.post("/files/upload", form, { headers: { "Content-Type": "multipart/form-data" } });
      toast.success("Document uploaded");
      const { data } = await api.get("/files/mine");
      setMyFiles(data);
    } catch (e) { toast.error(formatApiError(e.response?.data?.detail)); }
    finally { setUploading(false); if (fileInput.current) fileInput.current.value = ""; }
  };

  const removeDoc = async (id) => {
    try { await api.delete(`/files/${id}`); const { data } = await api.get("/files/mine"); setMyFiles(data); } catch {}
  };

  const submitCa = async () => {
    if (!caForm.icai_membership_number && myFiles.length === 0) {
      toast.error("Enter ICAI membership number or upload at least one document");
      return;
    }
    setBusy(true);
    try {
      await api.post("/onboarding/ca-docs", {
        icai_membership_number: caForm.icai_membership_number,
        firm_name: caForm.firm_name,
        years_of_experience: parseInt(caForm.years_of_experience) || 0,
        specialization: caForm.specialization,
        uploaded_file_ids: myFiles.map((f) => f.id),
      });
      toast.success("CA profile submitted for verification");
      await refresh();
      nav("/dashboard", { replace: true });
    } catch (e) { toast.error(formatApiError(e.response?.data?.detail)); }
    finally { setBusy(false); }
  };

  // ---- NGO / Company: SDG picker ----
  if (user.role === "ngo" || user.role === "company") {
    return (
      <div className="max-w-6xl mx-auto px-6 lg:px-8 py-12">
        <div className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8FB9A8]">Step 2 of 2</div>
        <h1 className="mt-2 text-4xl lg:text-5xl font-heading font-bold text-[#1A231E] tracking-tight">
          Which UN Sustainable Development Goals drive your {user.role === "ngo" ? "mission" : "CSR strategy"}?
        </h1>
        <p className="mt-3 text-[#4A5550] max-w-2xl">
          Pick all that apply — we use this to match you to the right {user.role === "ngo" ? "corporate partners" : "verified projects"}.
        </p>

        <div className="mt-8 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3" data-testid="sdg-grid">
          {sdgList.map((g) => {
            const isSel = selected.has(g.id);
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => toggle(g.id)}
                data-testid={`sdg-${g.id}`}
                className={`relative aspect-square rounded-md overflow-hidden transition-all border-2 ${isSel ? "ring-2 ring-offset-2 ring-[#2B4C3B] scale-[1.02]" : "border-transparent hover:scale-[1.02] opacity-90 hover:opacity-100"}`}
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
                  <div className="absolute top-2 right-2 h-6 w-6 rounded-full bg-white flex items-center justify-center shadow-md">
                    <Check className="w-3.5 h-3.5 text-[#2B4C3B]" strokeWidth={3} />
                  </div>
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-8 flex items-center justify-between flex-wrap gap-4">
          <div className="text-sm text-[#4A5550]">
            <span className="font-heading font-bold text-[#1A231E]">{selected.size}</span> of 17 goals selected
          </div>
          <Button
            onClick={submitSdg}
            disabled={busy || selected.size === 0}
            data-testid="sdg-submit-btn"
            className="bg-[#2B4C3B] hover:bg-[#1E362A] text-white h-11 px-7"
          >
            {busy ? "Saving…" : "Continue to dashboard"}
          </Button>
        </div>
      </div>
    );
  }

  // ---- CA: Documents ----
  return (
    <div className="max-w-3xl mx-auto px-6 lg:px-8 py-12">
      <div className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8FB9A8]">Step 2 of 2</div>
      <h1 className="mt-2 text-4xl lg:text-5xl font-heading font-bold text-[#1A231E] tracking-tight">Verify your CA credentials</h1>
      <p className="mt-3 text-[#4A5550] max-w-2xl">
        Only verified Chartered Accountants can approve NGO profiles on CSR Bridge. Provide your ICAI details and upload supporting documents.
      </p>

      <div className="mt-8 bg-white border border-[#E2E8F0] rounded-lg p-6 space-y-5" data-testid="ca-onboarding-form">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div>
            <Label>ICAI Membership Number *</Label>
            <Input value={caForm.icai_membership_number} onChange={(e) => setCaForm({ ...caForm, icai_membership_number: e.target.value })} placeholder="e.g. 123456" className="mt-1.5" data-testid="ca-icai-input" />
          </div>
          <div>
            <Label>Firm Name</Label>
            <Input value={caForm.firm_name} onChange={(e) => setCaForm({ ...caForm, firm_name: e.target.value })} className="mt-1.5" data-testid="ca-firm-input" />
          </div>
          <div>
            <Label>Years of Experience</Label>
            <Input type="number" value={caForm.years_of_experience} onChange={(e) => setCaForm({ ...caForm, years_of_experience: e.target.value })} placeholder="5" className="mt-1.5" data-testid="ca-years-input" />
          </div>
          <div>
            <Label>Specialization</Label>
            <Select value={caForm.specialization} onValueChange={(v) => setCaForm({ ...caForm, specialization: v })}>
              <SelectTrigger className="mt-1.5" data-testid="ca-spec-select"><SelectValue /></SelectTrigger>
              <SelectContent>
                {["Tax & Audit", "CSR Advisory", "Statutory Audit", "Forensic Audit", "Internal Audit", "Other"].map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div>
          <Label>Upload credentials</Label>
          <div className="mt-2 flex gap-2">
            <Select value={docCategory} onValueChange={setDocCategory}>
              <SelectTrigger className="flex-1" data-testid="ca-doc-category-select"><SelectValue /></SelectTrigger>
              <SelectContent>{CA_DOC_TYPES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
            </Select>
            <input ref={fileInput} type="file" onChange={uploadDoc} className="hidden" accept=".pdf,.png,.jpg,.jpeg" data-testid="ca-doc-file-input" />
            <Button onClick={() => fileInput.current?.click()} disabled={uploading} data-testid="ca-doc-upload-btn" className="bg-[#2B4C3B] hover:bg-[#1E362A] text-white">
              <Upload className="w-4 h-4 mr-1.5" /> {uploading ? "Uploading…" : "Upload"}
            </Button>
          </div>
          {myFiles.length > 0 && (
            <div className="mt-3 space-y-1.5" data-testid="ca-doc-list">
              {myFiles.map((f) => (
                <div key={f.id} className="flex items-center gap-2 text-sm px-3 py-2 bg-[#F9F9F7] border border-[#E2E8F0] rounded-md" data-testid={`ca-doc-${f.id}`}>
                  <FileText className="w-4 h-4 text-[#2B4C3B]" />
                  <span className="flex-1 text-[#1A231E] truncate">{f.original_filename}</span>
                  <span className="text-xs text-[#718096]">{f.category}</span>
                  <button onClick={() => removeDoc(f.id)} className="text-[#DC2626] hover:text-[#B91C1C]" data-testid={`ca-doc-remove-${f.id}`}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <p className="text-[11px] text-[#718096] mt-2">PDF / image · Max 15MB each. At minimum upload the ICAI Membership certificate.</p>
        </div>

        <div className="flex items-start gap-3 p-3 rounded-md bg-[#F9F9F7] border border-[#E2E8F0]">
          <ShieldCheck className="w-4 h-4 text-[#1F7A54] flex-shrink-0 mt-0.5" />
          <p className="text-xs text-[#4A5550] leading-relaxed">Documents are stored securely and visible only to the platform compliance team for verification. You'll unlock the CA review queue immediately after submission.</p>
        </div>
      </div>

      <div className="mt-6 flex justify-end">
        <Button onClick={submitCa} disabled={busy} data-testid="ca-onboarding-submit-btn" className="bg-[#2B4C3B] hover:bg-[#1E362A] text-white h-11 px-7">
          {busy ? "Submitting…" : "Submit & access dashboard"}
        </Button>
      </div>
    </div>
  );
}

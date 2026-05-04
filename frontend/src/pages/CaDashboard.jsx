import React, { useEffect, useState } from "react";
import api, { formatApiError } from "../lib/api";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Textarea } from "../components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../components/ui/dialog";
import NgoBrand from "../components/NgoBrand";
import StarRating from "../components/StarRating";
import { toast } from "sonner";
import { BadgeCheck, Clock, XCircle, FileText } from "lucide-react";

const StatusBadge = ({ s }) => {
  if (s === "verified") return <Badge className="bg-[#E8F3EE] text-[#1F7A54] border border-[#1F7A54]/20"><BadgeCheck className="w-3 h-3 mr-1" />Verified</Badge>;
  if (s === "rejected") return <Badge className="bg-[#FEE2E2] text-[#DC2626] border-0"><XCircle className="w-3 h-3 mr-1" />Rejected</Badge>;
  return <Badge className="bg-[#FEF3C7] text-[#92400E] border-0"><Clock className="w-3 h-3 mr-1" />Pending</Badge>;
};

export default function CaDashboard() {
  const [stats, setStats] = useState({ pending: 0, verified: 0, rejected: 0 });
  const [ngos, setNgos] = useState([]);
  const [filter, setFilter] = useState("pending");
  const [selected, setSelected] = useState(null);
  const [notes, setNotes] = useState("");
  const [docs, setDocs] = useState([]);

  const load = async () => {
    try {
      const [s, n] = await Promise.all([api.get("/stats/ca"), api.get("/ca/ngos", { params: { status: filter === "all" ? undefined : filter } })]);
      setStats(s.data);
      setNgos(n.data);
    } catch (e) { /* ignore */ }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [filter]);

  const openReview = async (ngo) => {
    setSelected(ngo);
    setNotes(ngo.verification_notes || "");
    try {
      const { data } = await api.get(`/ca/ngo/${ngo.user_id}/files`);
      setDocs(data);
    } catch { setDocs([]); }
  };

  const recomputeScore = async () => {
    if (!selected) return;
    try {
      const { data } = await api.post(`/ngo/${selected.user_id}/impact-score/recompute`);
      toast.success(`Recomputed: ${data.star_rating}★ (${data.impact_score}/4)`);
      // Update the row in ngos list
      setNgos((prev) => prev.map((x) => x.user_id === selected.user_id ? { ...x, star_rating: data.star_rating, impact_score: data.impact_score, impact_score_rationale: data.rationale } : x));
      setSelected((prev) => prev ? { ...prev, star_rating: data.star_rating, impact_score: data.impact_score, impact_score_rationale: data.rationale } : prev);
    } catch (e) { toast.error("Recompute failed"); }
  };

  const doAction = async (action) => {
    try {
      await api.post("/ca/verify", { ngo_user_id: selected.user_id, action, notes });
      toast.success(`NGO ${action === "approve" ? "approved" : "rejected"}`);
      setSelected(null);
      load();
    } catch (e) { toast.error(formatApiError(e.response?.data?.detail)); }
  };

  return (
    <div className="max-w-7xl mx-auto px-6 lg:px-8 py-10">
      <div>
        <div className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8FB9A8]">CA Dashboard</div>
        <h1 className="mt-2 text-4xl font-heading font-bold text-[#1A231E] tracking-tight">Verification Queue</h1>
        <p className="mt-1 text-[#4A5550] text-sm">Review NGO submissions, approve eligibility, and protect the integrity of every CSR rupee.</p>
      </div>

      <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          { l: "Pending review", v: stats.pending, c: "text-[#F59E0B]" },
          { l: "Verified NGOs", v: stats.verified, c: "text-[#1F7A54]" },
          { l: "Rejected", v: stats.rejected, c: "text-[#DC2626]" },
        ].map((s, i) => (
          <div key={i} className="bg-white border border-[#E2E8F0] rounded-lg p-5" data-testid={`ca-stat-${i}`}>
            <div className="text-xs uppercase tracking-wider text-[#8FB9A8] font-semibold">{s.l}</div>
            <div className={`mt-2 text-3xl font-heading font-bold ${s.c}`}>{s.v}</div>
          </div>
        ))}
      </div>

      <Tabs value={filter} onValueChange={setFilter} className="mt-10">
        <TabsList className="bg-white border border-[#E2E8F0]">
          <TabsTrigger value="pending" data-testid="ca-tab-pending">Pending</TabsTrigger>
          <TabsTrigger value="verified" data-testid="ca-tab-verified">Verified</TabsTrigger>
          <TabsTrigger value="rejected" data-testid="ca-tab-rejected">Rejected</TabsTrigger>
          <TabsTrigger value="all" data-testid="ca-tab-all">All</TabsTrigger>
        </TabsList>
        <TabsContent value={filter} className="mt-4">
          {ngos.length === 0 ? (
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-10 text-center text-sm text-[#718096]">No NGOs in this queue.</div>
          ) : (
            <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-[#F9F9F7] text-left text-xs uppercase tracking-wider text-[#8FB9A8] font-semibold">
                  <tr>
                    <th className="px-4 py-3">Organisation</th>
                    <th className="px-4 py-3">Reg. Number</th>
                    <th className="px-4 py-3">Contact</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3"></th>
                  </tr>
                </thead>
                <tbody>
                  {ngos.map((n) => (
                    <tr key={n.user_id} className="border-t border-[#E2E8F0]" data-testid={`ca-ngo-row-${n.user_id}`}>
                      <td className="px-4 py-3">
                        <NgoBrand name={n.org_name} website={n.website} logoUrl={n.logo_url} size="sm" testId={`ca-ngo-brand-${n.user_id}`} />
                        {n.star_rating > 0 && <div className="mt-1"><StarRating rating={n.star_rating} size="sm" /></div>}
                      </td>
                      <td className="px-4 py-3 text-[#4A5550] font-mono text-xs">{n.registration_number || "—"}</td>
                      <td className="px-4 py-3 text-[#4A5550] text-xs">{n.contact_email}</td>
                      <td className="px-4 py-3"><StatusBadge s={n.verification_status} /></td>
                      <td className="px-4 py-3 text-right">
                        <Button size="sm" variant="outline" onClick={() => openReview(n)} data-testid={`ca-review-btn-${n.user_id}`}>Review</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={!!selected} onOpenChange={(v) => !v && setSelected(null)}>
        <DialogContent className="max-w-2xl" data-testid="ca-review-dialog">
          <DialogHeader>
            <DialogTitle>
              <NgoBrand name={selected?.org_name} website={selected?.website} logoUrl={selected?.logo_url} size="md" testId="ca-dialog-brand" />
            </DialogTitle>
            <DialogDescription>Review this NGO's profile and uploaded documents, then approve or reject verification.</DialogDescription>
          </DialogHeader>
          {selected && (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div><div className="text-xs text-[#8FB9A8] uppercase tracking-wider font-semibold">Registration</div><div className="text-[#1A231E]">{selected.registration_number || "—"}</div></div>
                <div><div className="text-xs text-[#8FB9A8] uppercase tracking-wider font-semibold">Contact</div><div className="text-[#1A231E]">{selected.contact_email}</div></div>
                <div className="col-span-2"><div className="text-xs text-[#8FB9A8] uppercase tracking-wider font-semibold">About</div><div className="text-[#4A5550]">{selected.about || "—"}</div></div>
                <div className="col-span-2"><div className="text-xs text-[#8FB9A8] uppercase tracking-wider font-semibold">CSR Eligibility</div><div className="text-[#4A5550]">{selected.csr_eligibility_proof || "—"}</div></div>
                <div className="col-span-2"><div className="text-xs text-[#8FB9A8] uppercase tracking-wider font-semibold">Past work</div><div className="text-[#4A5550]">{selected.past_work || "—"}</div></div>
              </div>

              <div>
                <div className="text-xs text-[#8FB9A8] uppercase tracking-wider font-semibold mb-2">Uploaded documents</div>
                {docs.length === 0 ? (
                  <div className="text-xs text-[#718096]">No documents uploaded.</div>
                ) : (
                  <div className="space-y-2">
                    {docs.map((d) => (
                      <div key={d.id} className="flex items-center gap-2 text-xs p-2 border border-[#E2E8F0] rounded">
                        <FileText className="w-3.5 h-3.5 text-[#2B4C3B]" /> {d.original_filename} <span className="text-[#718096] ml-auto">{d.category}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="text-xs font-semibold mb-1">Verification notes</div>
                <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} data-testid="ca-notes-input" />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={recomputeScore} data-testid="ca-recompute-score-btn" className="mr-auto border-[#E2E8F0] text-[#2B4C3B]">Recompute Impact Score</Button>
            <Button variant="outline" onClick={() => doAction("reject")} className="border-[#DC2626] text-[#DC2626] hover:bg-[#FEE2E2]" data-testid="ca-reject-btn">Reject</Button>
            <Button onClick={() => doAction("approve")} className="bg-[#1F7A54] hover:bg-[#155E40] text-white" data-testid="ca-approve-btn">Approve Verification</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import api, { formatApiError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { Button } from "../components/ui/button";
import { Badge } from "../components/ui/badge";
import { Textarea } from "../components/ui/textarea";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../components/ui/dialog";
import NgoBrand from "../components/NgoBrand";
import StarRating from "../components/StarRating";
import { SdgChipRow } from "../components/SdgChip";
import Schedule7Check from "../components/Schedule7Check";
import ImpactFeed from "../components/ImpactFeed";
import { toast } from "sonner";
import { BadgeCheck, MapPin, Clock, Target, ArrowLeft, HeartHandshake, IndianRupee } from "lucide-react";

function formatINR(n) {
  if (!n) return "₹0";
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)} Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)} L`;
  return `₹${n.toLocaleString("en-IN")}`;
}

export default function ProjectDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const [p, setP] = useState(null);
  const [open, setOpen] = useState(false);
  const [pledge, setPledge] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [myInterest, setMyInterest] = useState(null);
  const [paying, setPaying] = useState(false);

  useEffect(() => {
    api.get(`/projects/${id}`).then(({ data }) => setP(data)).catch((e) => toast.error(formatApiError(e.response?.data?.detail)));
  }, [id]);

  // Load user's existing interest on this project (so we can show Pay button)
  useEffect(() => {
    if (!user || user.role !== "company") return;
    api.get("/interests/mine").then(({ data }) => {
      const mine = data.find((i) => i.project_id === id);
      setMyInterest(mine || null);
    }).catch(() => {});
  }, [user, id]);

  const interest = async () => {
    if (!user) { nav("/login"); return; }
    if (user.role !== "company") { toast.error("Only company accounts can express interest."); return; }
    setBusy(true);
    try {
      const { data } = await api.post("/interests", { project_id: id, message, pledge_amount: pledge ? parseFloat(pledge) : null });
      setMyInterest(data);
      toast.success("Interest submitted! The NGO will be notified.");
      setOpen(false);
      setMessage(""); setPledge("");
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail));
    } finally {
      setBusy(false);
    }
  };

  const payNow = async () => {
    if (!myInterest) return;
    if (!myInterest.pledge_amount) { toast.error("Pledge amount required — express interest with an amount first."); return; }
    setPaying(true);
    try {
      const { data: cfg } = await api.get("/payments/config");
      const { data: order } = await api.post("/payments/create-order", { interest_id: myInterest.id });
      if (order.mock) {
        // Simulated success
        await new Promise((r) => setTimeout(r, 700));
        await api.post("/payments/verify", { interest_id: myInterest.id });
        toast.success("Payment successful (sandbox) — NGO notified");
        const { data } = await api.get("/interests/mine");
        setMyInterest(data.find((i) => i.project_id === id) || null);
      } else {
        // Real Razorpay flow — inject the checkout script, open modal
        if (!window.Razorpay) {
          await new Promise((resolve, reject) => {
            const s = document.createElement("script");
            s.src = "https://checkout.razorpay.com/v1/checkout.js";
            s.onload = resolve; s.onerror = reject;
            document.body.appendChild(s);
          });
        }
        const rz = new window.Razorpay({
          key: cfg.key_id,
          amount: order.amount,
          currency: order.currency,
          name: "CSR Bridge",
          description: `Pledge for ${p.title}`,
          order_id: order.order_id,
          prefill: { email: user.email, name: user.name },
          theme: { color: "#2B4C3B" },
          handler: async (resp) => {
            try {
              await api.post("/payments/verify", {
                interest_id: myInterest.id,
                razorpay_order_id: resp.razorpay_order_id,
                razorpay_payment_id: resp.razorpay_payment_id,
                razorpay_signature: resp.razorpay_signature,
              });
              toast.success("Payment successful — NGO notified");
              const { data } = await api.get("/interests/mine");
              setMyInterest(data.find((i) => i.project_id === id) || null);
            } catch (e) { toast.error(formatApiError(e.response?.data?.detail)); }
          },
          modal: { ondismiss: () => toast.info("Payment cancelled") },
        });
        rz.open();
      }
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail));
    } finally { setPaying(false); }
  };

  if (!p) return <div className="max-w-5xl mx-auto px-6 py-16 text-center text-[#718096]">Loading…</div>;

  const prof = p.ngo_profile || {};
  const verified = prof.verification_status === "verified";
  const isPaid = myInterest?.payment_status === "paid";

  return (
    <div className="max-w-5xl mx-auto px-6 lg:px-8 py-10">
      <button onClick={() => nav(-1)} className="text-sm text-[#4A5550] hover:text-[#1A231E] flex items-center gap-1 mb-6" data-testid="project-back-btn">
        <ArrowLeft className="w-4 h-4" /> Back
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2">
          {p.image_url && (
            <img src={p.image_url} alt={p.title} className="w-full h-[360px] object-cover rounded-lg" />
          )}
          <div className="mt-6 flex items-center gap-2 flex-wrap">
            <Badge className="bg-[#F9F9F7] text-[#2B4C3B] border border-[#E2E8F0]">{p.category}</Badge>
            {verified && (
              <Badge className="bg-[#E8F3EE] text-[#1F7A54] border border-[#1F7A54]/20"><BadgeCheck className="w-3 h-3 mr-1" />Verified NGO</Badge>
            )}
          </div>
          <h1 className="mt-3 text-3xl lg:text-4xl font-heading font-bold text-[#1A231E] tracking-tight">{p.title}</h1>

          {p.sdg_goals && p.sdg_goals.length > 0 && (
            <div className="mt-4" data-testid="project-detail-sdgs"><SdgChipRow goalIds={p.sdg_goals} size="md" showTitle max={5} /></div>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-6 text-sm text-[#4A5550]">
            <span className="flex items-center gap-1.5"><MapPin className="w-4 h-4 text-[#8FB9A8]" />{p.location}</span>
            <span className="flex items-center gap-1.5"><Clock className="w-4 h-4 text-[#8FB9A8]" />{p.timeline_months} months</span>
            <span className="flex items-center gap-1.5"><Target className="w-4 h-4 text-[#8FB9A8]" />{p.impact_metric}</span>
          </div>

          <h3 className="mt-8 font-heading font-semibold text-[#1A231E]">Project brief</h3>
          <p className="mt-3 text-[#4A5550] leading-relaxed whitespace-pre-line">{p.description}</p>

          {/* Schedule VII eligibility */}
          <div className="mt-6">
            <Schedule7Check projectId={id} />
          </div>

          <div className="mt-10 bg-white border border-[#E2E8F0] rounded-lg p-6">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <h3 className="font-heading font-semibold text-[#1A231E]">About the NGO</h3>
              {prof.star_rating > 0 && (
                <div className="text-right" data-testid="project-ngo-stars">
                  <div className="text-[10px] uppercase tracking-wider text-[#8FB9A8] font-semibold">AI Impact rating</div>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <StarRating rating={prof.star_rating} size="md" />
                    <span className="text-xs font-semibold text-[#4A5550]">{(prof.impact_score || 0).toFixed(1)}/4</span>
                  </div>
                </div>
              )}
            </div>
            <div className="mt-3">
              <NgoBrand name={p.ngo_name} website={prof.website} logoUrl={prof.logo_url} size="lg" testId="project-ngo-brand" />
            </div>
            {prof.about && <p className="mt-3 text-sm text-[#4A5550] leading-relaxed">{prof.about}</p>}
            {prof.past_work && (
              <>
                <div className="mt-4 text-xs uppercase tracking-wider text-[#8FB9A8] font-semibold">Track Record</div>
                <p className="mt-1 text-sm text-[#4A5550]">{prof.past_work}</p>
              </>
            )}
            {prof.impact_score_rationale && (
              <div className="mt-4 p-3 rounded-md bg-[#F9F9F7] border border-[#E2E8F0] text-xs text-[#4A5550] italic">
                <span className="font-semibold text-[#1A231E] not-italic">Rating rationale:</span> {prof.impact_score_rationale}
              </div>
            )}
          </div>
        </div>

        <aside className="lg:col-span-1">
          <div className="sticky top-24 bg-white border border-[#E2E8F0] rounded-lg p-6">
            <div className="text-xs uppercase tracking-wider text-[#8FB9A8] font-semibold">Funding required</div>
            <div className="mt-1 text-3xl font-heading font-bold text-[#2B4C3B]">{formatINR(p.funding_required)}</div>
            <div className="mt-1 text-xs text-[#718096]">{p.timeline_months} month deployment</div>

            <Button
              onClick={() => { if (!user) nav("/login"); else setOpen(true); }}
              disabled={user && user.role !== "company"}
              className="mt-6 w-full bg-[#D97757] hover:bg-[#C26649] text-white h-11"
              data-testid="project-express-interest-btn"
            >
              <HeartHandshake className="w-4 h-4 mr-1.5" />
              {myInterest ? "Update Interest" : "Express Interest"}
            </Button>

            {myInterest && !isPaid && (
              <Button
                onClick={payNow}
                disabled={paying || !myInterest.pledge_amount}
                className="mt-2 w-full bg-[#2B4C3B] hover:bg-[#1E362A] text-white h-11"
                data-testid="project-pay-now-btn"
              >
                <IndianRupee className="w-4 h-4 mr-1" /> {paying ? "Processing…" : `Pay ₹${(myInterest.pledge_amount || 0).toLocaleString("en-IN")} now`}
              </Button>
            )}
            {isPaid && (
              <div className="mt-2 text-center text-xs font-semibold text-[#1F7A54] bg-[#E8F3EE] border border-[#1F7A54]/20 rounded-md py-2" data-testid="project-paid-badge">
                ✓ Funded · Payment completed
              </div>
            )}

            {user && user.role !== "company" && (
              <p className="mt-3 text-xs text-[#718096] text-center">Only Company accounts can fund projects.</p>
            )}
            {!user && (
              <p className="mt-3 text-xs text-[#718096] text-center">Sign in as a Company to fund this project.</p>
            )}

            <div className="mt-6 pt-6 border-t border-[#E2E8F0] text-xs text-[#718096] space-y-2">
              <div className="flex items-center gap-2"><BadgeCheck className={`w-3.5 h-3.5 ${verified ? "text-[#1F7A54]" : "text-[#718096]"}`} /> CA-verified NGO</div>
              <div className="flex items-center gap-2"><BadgeCheck className="w-3.5 h-3.5 text-[#1F7A54]" /> CSR-eligible activity (Schedule VII)</div>
              <div className="flex items-center gap-2"><BadgeCheck className="w-3.5 h-3.5 text-[#1F7A54]" /> Audit trail enabled</div>
            </div>
          </div>
        </aside>
      </div>

      {/* Impact Updates feed — public */}
      <ImpactFeed projectId={id} ngoUserId={p.ngo_user_id} />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="interest-dialog">
          <DialogHeader>
            <DialogTitle>Express Interest — {p.title}</DialogTitle>
            <DialogDescription>Pledge an amount and send a message to {p.ngo_name}. They will be notified immediately.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Pledge amount (₹, optional)</Label>
              <Input type="number" min="0" value={pledge} onChange={(e) => setPledge(e.target.value)} placeholder={String(p.funding_required)} data-testid="interest-pledge-input" />
            </div>
            <div>
              <Label>Message to the NGO</Label>
              <Textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={4} placeholder="Tell the NGO about your CSR focus and how you'd like to engage." data-testid="interest-message-input" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={busy} onClick={interest} data-testid="interest-submit-btn" className="bg-[#2B4C3B] hover:bg-[#1E362A] text-white">
              {busy ? "Submitting..." : "Submit Interest"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

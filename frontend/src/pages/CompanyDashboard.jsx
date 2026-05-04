import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api, { formatApiError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Badge } from "../components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../components/ui/dialog";
import { toast } from "sonner";
import { Sparkles, TrendingUp, HeartHandshake, Download, ArrowUpRight, Pencil, Calendar, AlertCircle } from "lucide-react";
import SdgFocusEditor from "../components/SdgFocusEditor";
import { SdgChipRow } from "../components/SdgChip";

function formatINR(n) {
  if (!n) return "₹0";
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)} Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)} L`;
  return `₹${n.toLocaleString("en-IN")}`;
}

const INDUSTRIES = ["IT Services", "Manufacturing", "Banking & Finance", "Pharma & Healthcare", "FMCG", "Energy", "Telecom", "Other"];
const FOCUS = ["Education", "Healthcare", "Environment", "Livelihood", "Gender Equality", "Sanitation"];

export default function CompanyDashboard() {
  const { user } = useAuth();
  const [stats, setStats] = useState({ interests_count: 0, active_projects: 0, total_pledged: 0, recent_interests: [], csr_profile: null, mandated_csr: 0, avg_net_profit: 0, unspent: 0, pct_committed: 0 });
  const [matchForm, setMatchForm] = useState({ budget: "10000000", industry: "IT Services", focus_areas: [] });
  const [recs, setRecs] = useState(null);
  const [matching, setMatching] = useState(false);
  const [csrOpen, setCsrOpen] = useState(false);
  const [csrForm, setCsrForm] = useState({ net_profit_y1: "", net_profit_y2: "", net_profit_y3: "", fiscal_year: "2025-26" });

  const load = async () => {
    try {
      const { data } = await api.get("/stats/company");
      setStats(data);
      if (data.csr_profile) {
        setCsrForm({
          net_profit_y1: String(data.csr_profile.net_profit_y1 || ""),
          net_profit_y2: String(data.csr_profile.net_profit_y2 || ""),
          net_profit_y3: String(data.csr_profile.net_profit_y3 || ""),
          fiscal_year: data.csr_profile.fiscal_year || "2025-26",
        });
      }
    } catch (e) { /* noop */ }
  };
  useEffect(() => { load(); }, []);

  const saveCsrProfile = async () => {
    const y1 = parseFloat(csrForm.net_profit_y1);
    const y2 = parseFloat(csrForm.net_profit_y2);
    const y3 = parseFloat(csrForm.net_profit_y3);
    if (isNaN(y1) || isNaN(y2) || isNaN(y3)) { toast.error("Enter all 3 years of net profit"); return; }
    try {
      await api.put("/company/csr-profile", { net_profit_y1: y1, net_profit_y2: y2, net_profit_y3: y3, fiscal_year: csrForm.fiscal_year });
      toast.success("CSR profile saved");
      setCsrOpen(false);
      load();
    } catch (e) { toast.error(formatApiError(e.response?.data?.detail)); }
  };

  // Days left until 31 March of the FY end (if FY is 2025-26, end = 31 Mar 2026)
  const fyEndYear = parseInt((stats.csr_profile?.fiscal_year || "2025-26").split("-")[1], 10) + 2000;
  const fyEndDate = new Date(fyEndYear, 2, 31); // March (0-indexed 2)
  const daysLeft = Math.max(0, Math.ceil((fyEndDate - new Date()) / (1000 * 60 * 60 * 24)));

  const toggleFocus = (f) => {
    setMatchForm((m) => ({ ...m, focus_areas: m.focus_areas.includes(f) ? m.focus_areas.filter(x => x !== f) : [...m.focus_areas, f] }));
  };

  const runMatch = async () => {
    setMatching(true);
    try {
      const { data } = await api.post("/ai/match", {
        budget: parseFloat(matchForm.budget) || 0,
        industry: matchForm.industry,
        focus_areas: matchForm.focus_areas,
      });
      setRecs(data);
    } catch (e) {
      toast.error(formatApiError(e.response?.data?.detail));
    } finally {
      setMatching(false);
    }
  };

  const exportCsv = () => {
    const rows = [["Project", "NGO", "Pledge (INR)", "Status", "Date"], ...stats.recent_interests.map(i => [
      i.project_title, i.ngo_name, i.pledge_amount || 0, i.status, i.created_at,
    ])];
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "csr-report.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  const exportPdf = async () => {
    try {
      const res = await api.get("/reports/section135/pdf", { responseType: "blob" });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url; a.download = `CSR-Section135-${(user.organization || "report").replace(/\s+/g, "_")}.pdf`; a.click();
      URL.revokeObjectURL(url);
      toast.success("Section 135 report downloaded");
    } catch (e) {
      toast.error("Could not generate PDF");
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-6 lg:px-8 py-10">
      <div className="flex items-end justify-between flex-wrap gap-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8FB9A8]">Company Dashboard</div>
          <h1 className="mt-2 text-4xl font-heading font-bold text-[#1A231E] tracking-tight">Hi {user.name.split(" ")[0]}</h1>
          <p className="mt-1 text-[#4A5550] text-sm">{user.organization} · CSR Section 135</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button onClick={exportPdf} data-testid="export-pdf-btn" className="bg-[#2B4C3B] hover:bg-[#1E362A] text-white">
            <Download className="w-4 h-4 mr-1.5" /> Section 135 PDF
          </Button>
          <Button onClick={exportCsv} variant="outline" data-testid="export-csr-btn" className="border-[#2B4C3B] text-[#2B4C3B]">
            <Download className="w-4 h-4 mr-1.5" /> Export CSV
          </Button>
        </div>
      </div>

      {/* Stat tiles */}
      <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          { l: "Active interests", v: stats.interests_count, icon: HeartHandshake },
          { l: "Active projects", v: stats.active_projects, icon: TrendingUp },
          { l: "Total pledged", v: formatINR(stats.total_pledged), icon: ArrowUpRight },
        ].map((s, i) => (
          <div key={i} className="bg-white border border-[#E2E8F0] rounded-lg p-5 card-hover" data-testid={`company-stat-${i}`}>
            <div className="flex items-center justify-between">
              <div className="text-xs uppercase tracking-wider text-[#8FB9A8] font-semibold">{s.l}</div>
              <s.icon className="w-4 h-4 text-[#8FB9A8]" />
            </div>
            <div className="mt-2 text-3xl font-heading font-bold text-[#1A231E]">{s.v}</div>
          </div>
        ))}
      </div>

      <SdgFocusEditor />

      {/* CSR Spend Progress Tracker (Section 135) */}
      <section className="mt-8 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden" data-testid="csr-tracker-panel">
        <div className="p-6 flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-heading font-semibold text-[#1A231E] text-lg">CSR Spend Tracker — FY {stats.csr_profile?.fiscal_year || "—"}</h2>
              <Badge className="bg-[#FEF3C7] text-[#92400E] border-0 text-[10px]">Section 135</Badge>
              {stats.csr_profile && (
                <Badge className="bg-[#EFF6FF] text-[#1E40AF] border-0 text-[10px]"><Calendar className="w-3 h-3 mr-1" />{daysLeft} days to FY-end</Badge>
              )}
            </div>
            <p className="text-sm text-[#4A5550] mt-1">Mandated CSR is 2% of your 3-year average net profit per Companies Act 2013, Schedule VII.</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => setCsrOpen(true)} data-testid="csr-edit-btn" className="border-[#E2E8F0] text-[#2B4C3B]">
            <Pencil className="w-3.5 h-3.5 mr-1.5" /> {stats.csr_profile ? "Update figures" : "Set up tracker"}
          </Button>
        </div>

        {!stats.csr_profile ? (
          <div className="px-6 pb-6">
            <div className="flex items-start gap-3 p-4 rounded-md bg-[#FEF3C7]/50 border border-[#F59E0B]/30">
              <AlertCircle className="w-4 h-4 text-[#92400E] flex-shrink-0 mt-0.5" />
              <div className="text-sm text-[#4A5550]">
                Enter your last 3 fiscal years' net profit to activate the tracker. We'll calculate mandated CSR and show a live spend-vs-target visual.
              </div>
            </div>
          </div>
        ) : (
          <div className="px-6 pb-6 grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
            <div className="lg:col-span-3">
              {/* Progress bar */}
              <div className="w-full h-3 rounded-full bg-[#F9F9F7] overflow-hidden border border-[#E2E8F0]" data-testid="csr-progress-bar">
                <div
                  className="h-full bg-gradient-to-r from-[#1F7A54] to-[#2B4C3B] transition-all duration-700"
                  style={{ width: `${Math.min(100, stats.pct_committed)}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-[#4A5550]">
                <span>{stats.pct_committed}% committed</span>
                <span>{(100 - Math.min(100, stats.pct_committed)).toFixed(1)}% unspent</span>
              </div>

              <div className="mt-6 grid grid-cols-3 gap-4">
                <div className="border-l-2 border-[#2B4C3B] pl-3" data-testid="csr-mandated">
                  <div className="text-[10px] uppercase tracking-wider text-[#8FB9A8] font-semibold">Mandated CSR</div>
                  <div className="mt-1 text-xl font-heading font-bold text-[#1A231E]">{formatINR(stats.mandated_csr)}</div>
                  <div className="text-[10px] text-[#718096] mt-0.5">2% of ₹{(stats.avg_net_profit / 10000000).toFixed(1)} Cr avg</div>
                </div>
                <div className="border-l-2 border-[#1F7A54] pl-3" data-testid="csr-allocated">
                  <div className="text-[10px] uppercase tracking-wider text-[#8FB9A8] font-semibold">Allocated</div>
                  <div className="mt-1 text-xl font-heading font-bold text-[#1F7A54]">{formatINR(stats.total_pledged)}</div>
                  <div className="text-[10px] text-[#718096] mt-0.5">{stats.interests_count} pledge{stats.interests_count === 1 ? "" : "s"}</div>
                </div>
                <div className="border-l-2 border-[#D97757] pl-3" data-testid="csr-unspent">
                  <div className="text-[10px] uppercase tracking-wider text-[#8FB9A8] font-semibold">Unspent</div>
                  <div className="mt-1 text-xl font-heading font-bold text-[#D97757]">{formatINR(stats.unspent)}</div>
                  <div className="text-[10px] text-[#718096] mt-0.5">to commit by 31 Mar</div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-2 bg-[#F9F9F7] rounded-md p-4 border border-[#E2E8F0]">
              <div className="text-[10px] uppercase tracking-wider text-[#8FB9A8] font-semibold">3-year net profit</div>
              <div className="mt-2 space-y-1.5 text-sm">
                <div className="flex justify-between"><span className="text-[#4A5550]">Y-3 (oldest)</span><span className="font-semibold text-[#1A231E]">{formatINR(stats.csr_profile.net_profit_y1)}</span></div>
                <div className="flex justify-between"><span className="text-[#4A5550]">Y-2</span><span className="font-semibold text-[#1A231E]">{formatINR(stats.csr_profile.net_profit_y2)}</span></div>
                <div className="flex justify-between"><span className="text-[#4A5550]">Y-1 (most recent)</span><span className="font-semibold text-[#1A231E]">{formatINR(stats.csr_profile.net_profit_y3)}</span></div>
                <div className="pt-2 mt-2 border-t border-[#E2E8F0] flex justify-between">
                  <span className="text-[#4A5550] text-xs">3-yr average</span>
                  <span className="font-heading font-bold text-[#2B4C3B]">{formatINR(stats.avg_net_profit)}</span>
                </div>
              </div>
              {stats.unspent > 0 && daysLeft < 90 && (
                <div className="mt-3 text-[11px] text-[#92400E] bg-[#FEF3C7] rounded px-2 py-1.5" data-testid="csr-fy-warning">
                  <AlertCircle className="w-3 h-3 inline mr-1" /> Only {daysLeft} days to commit {formatINR(stats.unspent)} — browse projects now.
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* CSR Profile Dialog */}
      <Dialog open={csrOpen} onOpenChange={setCsrOpen}>
        <DialogContent data-testid="csr-edit-dialog">
          <DialogHeader>
            <DialogTitle>Set up your CSR Tracker</DialogTitle>
            <DialogDescription>Enter your company's net profit for the last 3 fiscal years. We compute mandated CSR as 2% of the 3-year average (Companies Act 2013, Section 135).</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Fiscal Year</Label>
              <Select value={csrForm.fiscal_year} onValueChange={(v) => setCsrForm({ ...csrForm, fiscal_year: v })}>
                <SelectTrigger className="mt-1.5" data-testid="csr-fy-select"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {["2024-25", "2025-26", "2026-27"].map((f) => <SelectItem key={f} value={f}>FY {f}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Net profit — Year Y-3 (oldest) — ₹</Label>
              <Input type="number" value={csrForm.net_profit_y1} onChange={(e) => setCsrForm({ ...csrForm, net_profit_y1: e.target.value })} placeholder="e.g. 750000000" className="mt-1.5" data-testid="csr-y1-input" />
            </div>
            <div>
              <Label>Net profit — Year Y-2 — ₹</Label>
              <Input type="number" value={csrForm.net_profit_y2} onChange={(e) => setCsrForm({ ...csrForm, net_profit_y2: e.target.value })} placeholder="e.g. 850000000" className="mt-1.5" data-testid="csr-y2-input" />
            </div>
            <div>
              <Label>Net profit — Year Y-1 (most recent) — ₹</Label>
              <Input type="number" value={csrForm.net_profit_y3} onChange={(e) => setCsrForm({ ...csrForm, net_profit_y3: e.target.value })} placeholder="e.g. 950000000" className="mt-1.5" data-testid="csr-y3-input" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCsrOpen(false)}>Cancel</Button>
            <Button onClick={saveCsrProfile} className="bg-[#2B4C3B] hover:bg-[#1E362A] text-white" data-testid="csr-save-btn">Save & compute mandated CSR</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* AI Matching */}
      <section className="mt-10 bg-white border border-[#E2E8F0] rounded-lg p-6" data-testid="ai-match-panel">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#D97757]" />
          <h2 className="font-heading font-semibold text-[#1A231E] text-lg">AI Budget Matcher</h2>
          <Badge className="bg-[#E8F3EE] text-[#1F7A54] border border-[#1F7A54]/20 text-[10px]">Claude Sonnet 4.5</Badge>
        </div>
        <p className="text-sm text-[#4A5550] mt-1">Tell us your CSR budget & focus, we'll match verified NGO projects.</p>

        <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <Label>CSR Budget (₹)</Label>
            <Input type="number" value={matchForm.budget} onChange={(e) => setMatchForm({ ...matchForm, budget: e.target.value })} className="mt-1.5" data-testid="ai-match-budget-input" />
          </div>
          <div>
            <Label>Industry</Label>
            <Select value={matchForm.industry} onValueChange={(v) => setMatchForm({ ...matchForm, industry: v })}>
              <SelectTrigger className="mt-1.5" data-testid="ai-match-industry-select"><SelectValue /></SelectTrigger>
              <SelectContent>{INDUSTRIES.map((i) => <SelectItem key={i} value={i}>{i}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="flex items-end">
            <Button disabled={matching} onClick={runMatch} className="w-full bg-[#2B4C3B] hover:bg-[#1E362A] text-white h-10" data-testid="ai-match-run-btn">
              {matching ? "Matching…" : "Run AI Match"}
            </Button>
          </div>
        </div>

        <div className="mt-4">
          <Label>Focus Areas</Label>
          <div className="flex flex-wrap gap-2 mt-2">
            {FOCUS.map((f) => (
              <button key={f} onClick={() => toggleFocus(f)} data-testid={`ai-match-focus-${f.toLowerCase().replace(" ", "-")}`}
                className={`px-3 py-1.5 text-xs rounded-full border transition-colors ${matchForm.focus_areas.includes(f) ? "bg-[#2B4C3B] text-white border-[#2B4C3B]" : "bg-white text-[#4A5550] border-[#E2E8F0] hover:border-[#2B4C3B]"}`}>
                {f}
              </button>
            ))}
          </div>
        </div>

        {recs && (
          <div className="mt-6 pt-6 border-t border-[#E2E8F0]" data-testid="ai-match-results">
            <div className="text-sm text-[#4A5550] italic">“{recs.rationale}”</div>
            <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
              {recs.recommendations.map((r) => {
                const overlap = (r.sdg_goals || []).filter((s) => (recs.company_sdgs || []).includes(s));
                return (
                  <Link key={r.id} to={`/projects/${r.id}`} data-testid={`ai-match-rec-${r.id}`} className="bg-[#F9F9F7] border border-[#E2E8F0] rounded-lg p-4 card-hover">
                    <div className="text-[10px] uppercase tracking-wider text-[#8FB9A8] font-semibold">{r.category}</div>
                    <div className="mt-1 font-heading font-semibold text-[#1A231E] leading-snug line-clamp-2">{r.title}</div>
                    {r.sdg_goals && r.sdg_goals.length > 0 && (
                      <div className="mt-2"><SdgChipRow goalIds={r.sdg_goals} size="sm" showTitle={false} max={3} /></div>
                    )}
                    <div className="mt-2 text-xs text-[#4A5550]">{r.location} · {r.timeline_months} mo</div>
                    <div className="mt-3 text-[#2B4C3B] font-semibold">{formatINR(r.funding_required)}</div>
                    {overlap.length > 0 ? (
                      <div className="mt-3 pt-3 border-t border-[#E2E8F0]" data-testid={`ai-match-rationale-${r.id}`}>
                        <div className="text-[10px] uppercase tracking-wider text-[#1F7A54] font-semibold inline-flex items-center gap-1">
                          <Sparkles className="w-3 h-3" /> Matches {overlap.length} of your SDG{overlap.length === 1 ? "" : "s"}
                        </div>
                        <div className="mt-1.5"><SdgChipRow goalIds={overlap} size="sm" showTitle={true} max={4} /></div>
                      </div>
                    ) : (recs.company_sdgs || []).length > 0 ? (
                      <div className="mt-3 pt-3 border-t border-[#E2E8F0] text-[10px] text-[#718096]">
                        Different focus from your SDGs — included for budget fit.
                      </div>
                    ) : null}
                  </Link>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Interests */}
      <section className="mt-10">
        <h2 className="font-heading font-semibold text-[#1A231E] text-xl">My CSR Activities</h2>
        <div className="mt-4 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
          {stats.recent_interests.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#718096]">No activities yet. <Link to="/marketplace" className="text-[#2B4C3B] font-semibold">Explore projects →</Link></div>
          ) : (
            <table className="w-full text-sm" data-testid="interests-table">
              <thead className="bg-[#F9F9F7] text-left text-xs uppercase tracking-wider text-[#8FB9A8] font-semibold">
                <tr><th className="px-4 py-3">Project</th><th className="px-4 py-3">NGO</th><th className="px-4 py-3">Pledge</th><th className="px-4 py-3">Status</th></tr>
              </thead>
              <tbody>
                {stats.recent_interests.map((i) => (
                  <tr key={i.id} className="border-t border-[#E2E8F0]">
                    <td className="px-4 py-3 font-medium text-[#1A231E]">{i.project_title}</td>
                    <td className="px-4 py-3 text-[#4A5550]">{i.ngo_name}</td>
                    <td className="px-4 py-3">{formatINR(i.pledge_amount || 0)}</td>
                    <td className="px-4 py-3"><Badge className="bg-[#FEF3C7] text-[#92400E] border-0">{i.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
